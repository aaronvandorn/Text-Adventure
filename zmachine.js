/* A version 3 Z-machine, the virtual computer the 1980s Infocom games were compiled for.
   It runs the unmodified story files. run() executes until the game wants a line of input. */
class ZMachine {
  constructor(story, opts = {}) {
    this.orig = story;
    this.rng = opts.rng || Math.random;
    this.onInsert = opts.onInsert || null; // (object, destination) after every object move
    this.onPlace = opts.onPlace || null;   // (object) when the game sets its current location
    this.restart();
    this.alpha = ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ' \n0123456789.,!?_#\'"/\\-:()'];
    this.readDictionary();
  }
  restart() {
    this.mem = this.orig.slice();
    this.hi = this.w(4); this.dict = this.w(8); this.objs = this.w(10); this.globals = this.w(12);
    this.statics = this.w(14); this.abbr = this.w(24);
    this.pc = this.w(6);
    this.frames = [{ ret: 0, store: -1, locals: [], stack: [] }];
    this.out = ''; this.state = 'run'; this.streams3 = []; this.window = 0; this.upper = ''; this.split = 0;
    this.mem[1] = (this.mem[1] & ~0x70) | 0x20; this.mem[0x20] = 255; this.mem[0x21] = 80;
  }
  // memory
  b(a) { return this.mem[a]; }
  w(a) { return (this.mem[a] << 8) | this.mem[a + 1]; }
  // The originals do have a few commands that corrupt memory (Zork III, "take footpad").
  // Throwing lets the page undo that turn; other interpreters just crash there.
  guard(a) { if (a >= this.statics) throw Error('write outside dynamic memory'); }
  sb(a, v) { this.guard(a); this.mem[a] = v; }
  sw(a, v) { this.guard(a); this.mem[a] = (v >> 8) & 255; this.mem[a + 1] = v & 255; }
  static s(v) { return v > 32767 ? v - 65536 : v; }
  // variables
  get frame() { return this.frames[this.frames.length - 1]; }
  getVar(n) { return n === 0 ? this.frame.stack.pop() : n < 16 ? this.frame.locals[n - 1] : this.w(this.globals + (n - 16) * 2); }
  setVar(n, v) { v &= 65535; if (n === 0) this.frame.stack.push(v); else if (n < 16) this.frame.locals[n - 1] = v; else { this.sw(this.globals + (n - 16) * 2, v); if (n === 16 && this.onPlace) this.onPlace(v); } }
  peekVar(n) { return n === 0 ? this.frame.stack[this.frame.stack.length - 1] : this.getVar(n); }
  pokeVar(n, v) { if (n === 0) this.frame.stack[this.frame.stack.length - 1] = v & 65535; else this.setVar(n, v); }
  global(i) { return this.w(this.globals + i * 2); }
  // text
  text(a, depth = 0) {
    let out = '', shift = 0, abbr = 0, z = [], end = false;
    while (!end) { const v = this.w(a); a += 2; end = !!(v & 0x8000); z.push((v >> 10) & 31, (v >> 5) & 31, v & 31); }
    for (let i = 0; i < z.length; i++) {
      const c = z[i];
      if (abbr) { if (!depth) out += this.text(this.w(this.abbr + 2 * (32 * (abbr - 1) + c)) * 2, 1).s; abbr = 0; continue; }
      if (c === 0) { out += ' '; shift = 0; }
      else if (c < 4) abbr = c;
      else if (c < 6) shift = c - 3;
      else if (shift === 2 && c === 6) { if (i + 2 < z.length) out += this.zscii((z[i + 1] << 5) | z[i + 2]); i += 2; shift = 0; }
      else { out += this.alpha[shift][c - 6]; shift = 0; }
    }
    return { s: out, end: a };
  }
  zscii(c) { return c === 13 ? '\n' : c === 0 ? '' : String.fromCharCode(c); }
  print(s) {
    const t = this.streams3[this.streams3.length - 1];
    if (t) { for (const ch of s) this.sb(t.at++, ch === '\n' ? 13 : ch.charCodeAt(0)); return; }
    if (this.window === 0) this.out += s; else this.upper += s; // the upper window is Seastalker's sonar
    if (this.out.length > 1e5) throw Error('runaway output');
  }
  // dictionary
  readDictionary() {
    let a = this.dict; const n = this.b(a++);
    this.seps = ''; for (let i = 0; i < n; i++) this.seps += String.fromCharCode(this.b(a++));
    const len = this.b(a++), count = this.w(a); a += 2;
    this.words = new Map();
    for (let i = 0; i < count; i++, a += len) this.words.set(this.text(a).s, { at: a, flags: this.b(a + 4) });
  }
  // The dictionary stores 6 z-characters; digits and punctuation cost two each.
  trim(word) {
    let z = 0, s = '';
    for (const ch of word) { z += /[a-z]/.test(ch) ? 1 : this.alpha[2].includes(ch) ? 2 : 4; if (z > 6) break; s += ch; }
    return s;
  }
  lookup(word) { return this.words.get(this.trim(word.toLowerCase())); }
  tokens(line) {
    const out = []; let cur = '', start = 0;
    const flush = () => { if (cur) out.push([cur, start]); cur = ''; };
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === ' ') flush();
      else if (this.seps.includes(ch)) { flush(); out.push([ch, i]); }
      else { if (!cur) start = i; cur += ch; }
    }
    flush(); return out;
  }
  // objects
  obj(n) { return this.objs + 62 + (n - 1) * 9; }
  parent(n) { return n ? this.b(this.obj(n) + 4) : 0; }
  sibling(n) { return n ? this.b(this.obj(n) + 5) : 0; }
  child(n) { return n ? this.b(this.obj(n) + 6) : 0; }
  children(n) { const r = []; for (let c = this.child(n); c && r.length < 256; c = this.sibling(c)) r.push(c); return r; }
  name(n) { const p = this.w(this.obj(n) + 7); return n && this.b(p) ? this.text(p + 1).s : ''; }
  attr(n, a) { return n ? !!(this.b(this.obj(n) + (a >> 3)) & (128 >> (a & 7))) : false; }
  setAttr(n, a, on) { if (!n) return; const p = this.obj(n) + (a >> 3), m = 128 >> (a & 7); this.sb(p, on ? this.b(p) | m : this.b(p) & ~m); }
  props(n) { const p = this.w(this.obj(n) + 7); return p + 1 + this.b(p) * 2; }
  prop(n, want) { // {at, len} of a property's data, or null
    if (!n) return null;
    for (let p = this.props(n), s; (s = this.b(p)); p += 2 + (s >> 5)) { if ((s & 31) === want) return { at: p + 1, len: (s >> 5) + 1 }; if ((s & 31) < want) return null; }
    return null;
  }
  remove(n) {
    const p = this.parent(n); if (!p) return;
    if (this.child(p) === n) this.sb(this.obj(p) + 6, this.sibling(n));
    else { let c = this.child(p); while (this.sibling(c) !== n) c = this.sibling(c); this.sb(this.obj(c) + 5, this.sibling(n)); }
    this.sb(this.obj(n) + 4, 0); this.sb(this.obj(n) + 5, 0);
  }
  insert(n, d) {
    if (!n) return;
    this.remove(n);
    this.sb(this.obj(n) + 5, this.child(d)); this.sb(this.obj(n) + 4, d); this.sb(this.obj(d) + 6, n);
    if (this.onInsert) this.onInsert(n, d);
  }
  // control flow
  store(v) { this.setVar(this.b(this.pc++), v); }
  branch(cond) {
    const b = this.b(this.pc++); let off = b & 63;
    if (!(b & 64)) { off = (off << 8) | this.b(this.pc++); if (off > 8191) off -= 16384; }
    if (!!cond === !!(b & 128)) { if (off === 0 || off === 1) this.ret(off); else this.pc += off - 2; }
  }
  call(addr, args) {
    const store = this.b(this.pc++);
    if (!addr) return this.setVar(store, 0);
    let a = addr * 2; const n = this.b(a++), locals = [];
    for (let i = 0; i < n; i++, a += 2) locals.push(i < args.length ? args[i] : this.w(a));
    this.frames.push({ ret: this.pc, store, locals, stack: [] }); this.pc = a;
    if (this.frames.length > 2000) throw Error('call stack overflow');
  }
  ret(v) { const f = this.frames.pop(); this.pc = f.ret; this.setVar(f.store, v); }

  run() {
    this.state = 'run';
    for (let n = 0; this.state === 'run'; n++) { if (n > 2e7) throw Error('the game is stuck in a loop'); this.step(); }
    return this.state; // read, quit or restart
  }
  takeOutput() { const s = this.out; this.out = ''; return s; }

  send(line) {
    if (this.state !== 'read') throw Error('not waiting for input');
    const { text, parse, next } = this.pending, max = this.b(text) - 1;
    line = line.toLowerCase().replace(/[^\x20-\x7e]/g, '').slice(0, max);
    for (let i = 0; i < line.length; i++) this.sb(text + 1 + i, line.charCodeAt(i));
    this.sb(text + 1 + line.length, 0);
    const t = this.tokens(line).slice(0, this.b(parse)); this.sb(parse + 1, t.length);
    t.forEach(([word, at], i) => {
      const p = parse + 2 + i * 4, e = this.lookup(word);
      this.sw(p, e ? e.at : 0); this.sb(p + 2, word.length); this.sb(p + 3, at + 1);
    });
    this.pc = next;
    return this.run();
  }

  step() {
    const start = this.pc, op = this.b(this.pc++), args = [];
    const operand = t => { if (t === 0) { args.push(this.w(this.pc)); this.pc += 2; } else if (t === 1) args.push(this.b(this.pc++)); else if (t === 2) args.push(this.getVar(this.b(this.pc++))); };
    if (op < 128) { operand(op & 64 ? 2 : 1); operand(op & 32 ? 2 : 1); return this.op2(op & 31, args); }
    if (op < 176) { operand((op >> 4) & 3); return this.op1(op & 15, args[0]); }
    if (op < 192) return this.op0(op & 15);
    const types = this.b(this.pc++);
    for (let i = 6; i >= 0; i -= 2) { const t = (types >> i) & 3; if (t === 3) break; operand(t); }
    return op < 224 ? this.op2(op & 31, args) : this.opv(op & 31, args, start);
  }
  op2(op, a) {
    const s = ZMachine.s, [x, y] = a;
    switch (op) {
      case 1: return this.branch(a.slice(1).includes(x));
      case 2: return this.branch(s(x) < s(y));
      case 3: return this.branch(s(x) > s(y));
      case 4: { const v = s(this.peekVar(x)) - 1; this.pokeVar(x, v); return this.branch(s(v & 65535) < s(y)); }
      case 5: { const v = s(this.peekVar(x)) + 1; this.pokeVar(x, v); return this.branch(s(v & 65535) > s(y)); }
      case 6: return this.branch(this.parent(x) === y);
      case 7: return this.branch((x & y) === y);
      case 8: return this.store(x | y);
      case 9: return this.store(x & y);
      case 10: return this.branch(this.attr(x, y));
      case 11: return this.setAttr(x, y, true);
      case 12: return this.setAttr(x, y, false);
      case 13: return this.pokeVar(x, y);
      case 14: return this.insert(x, y);
      case 15: return this.store(this.w((x + 2 * y) & 65535));
      case 16: return this.store(this.b((x + y) & 65535));
      case 17: { const p = this.prop(x, y); return this.store(!p ? this.w(this.objs + (y - 1) * 2) : p.len === 1 ? this.b(p.at) : this.w(p.at)); }
      case 18: { const p = this.prop(x, y); return this.store(p ? p.at : 0); }
      case 19: { // next property
        if (!y) return this.store(this.b(this.props(x)) & 31);
        const p = this.prop(x, y); return this.store(this.b(p.at + p.len) & 31);
      }
      case 20: return this.store(x + y);
      case 21: return this.store(x - y);
      case 22: return this.store(Math.imul(s(x), s(y)));
      case 23: if (!y) throw Error('division by zero'); return this.store(Math.trunc(s(x) / s(y)));
      case 24: if (!y) throw Error('division by zero'); return this.store(s(x) % s(y));
    }
    throw Error('unknown instruction 2OP:' + op);
  }
  op1(op, x) {
    switch (op) {
      case 0: return this.branch(x === 0);
      case 1: { const v = this.sibling(x); this.store(v); return this.branch(v); }
      case 2: { const v = this.child(x); this.store(v); return this.branch(v); }
      case 3: return this.store(this.parent(x));
      case 4: return this.store(x ? (this.b(x - 1) >> 5) + 1 : 0);
      case 5: return this.pokeVar(x, this.peekVar(x) + 1);
      case 6: return this.pokeVar(x, this.peekVar(x) - 1);
      case 7: return this.print(this.text(x).s);
      case 9: return this.remove(x);
      case 10: return this.print(this.name(x));
      case 11: return this.ret(x);
      case 12: this.pc += ZMachine.s(x) - 2; return;
      case 13: return this.print(this.text(x * 2).s);
      case 14: return this.store(this.peekVar(x));
      case 15: return this.store(~x);
    }
    throw Error('unknown instruction 1OP:' + op);
  }
  op0(op) {
    switch (op) {
      case 0: return this.ret(1);
      case 1: return this.ret(0);
      case 2: case 3: { const t = this.text(this.pc); this.pc = t.end; this.print(t.s); if (op === 3) { this.print('\n'); this.ret(1); } return; }
      case 4: return;
      case 5: case 6: return this.branch(false); // the page handles save and restore itself
      case 7: this.state = 'restart'; return;
      case 8: return this.ret(this.getVar(0));
      case 9: this.getVar(0); return;
      case 10: this.state = 'quit'; return;
      case 11: return this.print('\n');
      case 12: return; // status line: the page draws its own
      case 13: return this.branch(true);
    }
    throw Error('unknown instruction 0OP:' + op);
  }
  opv(op, a, start) {
    const [x, y, v] = a;
    switch (op) {
      case 0: return this.call(x, a.slice(1));
      case 1: return this.sw((x + 2 * y) & 65535, v);
      case 2: return this.sb((x + y) & 65535, v & 255);
      case 3: { const p = this.prop(x, y); if (!p) throw Error('missing property'); return p.len === 1 ? this.sb(p.at, v & 255) : this.sw(p.at, v); }
      case 4: this.pending = { text: x, parse: y, next: this.pc }; this.pc = start; this.state = 'read'; return;
      case 5: return this.print(this.zscii(x));
      case 6: return this.print(String(ZMachine.s(x)));
      case 7: return this.store(ZMachine.s(x) > 0 ? 1 + Math.floor(this.rng() * x) : 0);
      case 8: this.frame.stack.push(x); return;
      case 9: return this.setVar(x, this.getVar(0));
      case 10: this.split = x; if (!x) this.upper = ''; return;
      case 11: this.window = x; if (x) this.upper = ''; return;
      case 19: { const n = ZMachine.s(x); if (n === 3) this.streams3.push({ base: y, at: y + 2 }); else if (n === -3) { const t = this.streams3.pop(); if (t) this.sw(t.base, t.at - t.base - 2); } return; }
      case 20: case 21: return;
    }
    throw Error('unknown instruction VAR:' + op);
  }

  // Saved state: changed bytes of dynamic memory plus the call stack, always taken at an input prompt.
  snapshot() { return { pc: this.pc, mem: this.mem.slice(0, this.statics), frames: this.frames.map(f => ({ ...f, locals: f.locals.slice(), stack: f.stack.slice() })) }; }
  restore(s) {
    this.mem.set(s.mem); this.pc = s.pc;
    this.frames = s.frames.map(f => ({ ...f, locals: f.locals.slice(), stack: f.stack.slice() }));
    this.out = ''; this.streams3 = []; this.window = 0; if (this.afterRestore) this.afterRestore();
    return this.run(); // re-executes the input instruction
  }
  pack(s) {
    const o = []; // xor against the original file, with runs of zeros as (0, length)
    for (let i = 0, z = 0; i <= s.mem.length; i++) {
      const d = i < s.mem.length ? s.mem[i] ^ this.orig[i] : -1;
      if (d === 0 && z < 255) { z++; continue; }
      if (z) o.push(0, z);
      z = 0;
      if (d === 0) z = 1; else if (d > 0) o.push(d);
    }
    let bin = ''; for (let i = 0; i < o.length; i += 8192) bin += String.fromCharCode(...o.slice(i, i + 8192));
    return { pc: s.pc, m: btoa(bin), f: s.frames.map(f => f.argc === undefined ? [f.ret, f.store, f.locals, f.stack] : [f.ret, f.store, f.locals, f.stack, f.argc]) };
  }
  unpack(p) {
    const mem = this.orig.slice(0, this.statics), d = atob(p.m);
    for (let i = 0, at = 0; i < d.length; i++) { const c = d.charCodeAt(i); if (c) { mem[at++] ^= c; } else at += d.charCodeAt(++i); }
    return { pc: p.pc, mem, frames: p.f.map(([ret, store, locals, stack, argc]) => ({ ret, store, locals, stack, ...(argc === undefined ? {} : { argc }) })) };
  }
}
if (typeof module !== 'undefined') module.exports = ZMachine;
