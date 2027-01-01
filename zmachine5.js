if (typeof module !== 'undefined') globalThis.ZMachine = require('./zmachine.js');
/* Versions 4, 5, 7 and 8 of the Z-machine: Infocom's later games and most fan-made ones since.
   Adds larger tables, more instructions, a screen with a fixed upper window, and single-key input.
   Text styles travel inside the output as private-use characters, which the page turns into markup. */
const ZS = {
  STYLE: 0xe000, BOX: '\ue010', BOXEND: '\ue011', // U+E000 plus style bits: 1 reverse, 2 bold, 4 italic, 8 fixed
  strip: s => String(s || '').replace(/[\ue000-\ue01f]/g, ''),
  EXTRA: 'äöüÄÖÜß»«ëïÿËÏáéíóúýÁÉÍÓÚÝàèìòùÀÈÌÒÙâêîôûÂÊÎÔÛåÅøØãñõÃÑÕæÆçÇþðÞÐ£œŒ¡¿',
  KEYS: { Enter: 13, Escape: 27, Backspace: 8, Delete: 8, ArrowUp: 129, ArrowDown: 130, ArrowLeft: 131, ArrowRight: 132, F1: 133, F2: 134, F3: 135, F4: 136, F5: 137, F6: 138, F7: 139, F8: 140, F9: 141, F10: 142, F11: 143, F12: 144 },
};
class ZMachine5 extends ZMachine {
  get version() { return this.orig[0]; }
  restart() {
    super.restart(); const v = this.version, m = this.mem, o = this.orig;
    this.scale = { 4: 4, 5: 4, 7: 4, 8: 8 }[v]; this.codeAt = v === 7 ? this.w(40) * 8 : 0; this.textAt = v === 7 ? this.w(42) * 8 : 0;
    this.cols = 80; this.rows = 24;
    m[1] = (o[1] & ~0xa3) | 0x1c;            // bold, italic and fixed-width text; no color, pictures, sound or timers
    m[0x10] = o[0x10]; m[0x11] = o[0x11] & ~0xb8;
    m[0x1e] = 1; m[0x1f] = 70; // claims to be a plain text terminal, so games avoid IBM graphics
    m[0x20] = this.rows; m[0x21] = this.cols;
    if (v >= 5) { m[0x22] = 0; m[0x23] = this.cols; m[0x24] = 0; m[0x25] = this.rows; m[0x26] = 1; m[0x27] = 1; m[0x2c] = 2; m[0x2d] = 9; }
    m[0x32] = 1; m[0x33] = 1;
    this.scr = { split: 0, grid: [], x: 1, y: 1, style: 0, font: 1, seen: true }; this.screen = true; this.limit = 1e8;
    this.ext = v >= 5 ? this.w(0x36) : 0;
  }
  setup() {
    const at = this.version >= 5 ? this.w(0x34) : 0;
    if (at) { const s = i => Array.from({ length: 26 }, (_, k) => this.zscii(this.b(at + i * 26 + k))).join(''); this.alpha = [s(0), s(1), ' \n' + s(2).slice(2)]; }
  }
  // characters
  extra() {
    if (this._extra) return this._extra;
    const t = this.ext && this.w(this.ext) >= 3 ? this.w(this.ext + 6) : 0;
    return this._extra = t ? Array.from({ length: this.b(t) }, (_, i) => String.fromCharCode(this.w(t + 1 + i * 2))) : [...ZS.EXTRA];
  }
  zscii(c) { return c === 13 ? '\n' : c === 9 ? ' ' : c === 11 ? '  ' : c >= 32 && c < 127 ? String.fromCharCode(c) : c >= 155 && c < 252 ? this.extra()[c - 155] || '?' : ''; }
  toZscii(ch) { if (ch === '\n') return 13; const c = ch.charCodeAt(0); if (c >= 32 && c < 127) return c; const i = this.extra().indexOf(ch); return i < 0 ? 63 : 155 + i; }
  // screen
  print(s) {
    const t = this.streams3[this.streams3.length - 1];
    if (t) { for (const ch of s) this.sb(t.at++, this.toZscii(ch)); return; }
    if (!this.screen || !s) return;
    if (this.window === 0) { this.out += s; if (this.out.length > 2e5) throw Error('runaway output'); return; }
    const c = this.scr;
    for (const ch of s) {
      if (ch === '\n') { c.y++; c.x = 1; continue; }
      if (c.x <= this.cols && c.y <= this.rows) { const r = (c.grid[c.y - 1] || '').padEnd(c.x - 1); c.grid[c.y - 1] = r.slice(0, c.x - 1) + ch + r.slice(c.x); if (c.y > 1 && ch !== ' ') c.seen = false; }
      c.x++;
    }
  }
  style(n) { const c = this.scr; c.style = n ? c.style | n : 0; if (this.window === 0 && this.screen && !this.streams3.length) this.out += String.fromCharCode(ZS.STYLE + c.style); }
  splitTo(n) {
    const c = this.scr;
    if (n < c.split) { // a box the player has not seen yet (Trinity's quotations) moves into the story
      const gone = Array.from(c.grid, r => r || '').slice(n);
      if (!c.seen && gone.some(r => r.trim())) { while (!gone[0].trim()) gone.shift(); while (!gone[gone.length - 1].trim()) gone.pop(); const pad = Math.min(...gone.filter(r => r.trim()).map(r => r.search(/\S/))); this.out += ZS.BOX + gone.map(r => r.slice(pad).trimEnd()).join('\n') + ZS.BOXEND; }
      c.grid.length = Math.min(c.grid.length, n); c.seen = true;
    }
    c.split = n; if (c.y > n) c.x = c.y = 1;
  }
  get view() { return Array.from(this.scr.grid, r => (r || '').trimEnd()); } // rows of the upper window
  // tables with larger entries
  obj(n) { return this.objs + 126 + (n - 1) * 14; }
  parent(n) { return n ? this.w(this.obj(n) + 6) : 0; }
  sibling(n) { return n ? this.w(this.obj(n) + 8) : 0; }
  child(n) { return n ? this.w(this.obj(n) + 10) : 0; }
  name(n) { const p = n ? this.w(this.obj(n) + 12) : 0; return n && this.b(p) ? this.text(p + 1).s : ''; }
  props(n) { const p = this.w(this.obj(n) + 12); return p + 1 + this.b(p) * 2; }
  propHead(p) { const s = this.b(p); return s & 128 ? { n: s & 63, len: this.b(p + 1) & 63 || 64, at: p + 2 } : { n: s & 63, len: s & 64 ? 2 : 1, at: p + 1 }; }
  prop(n, want) {
    if (!n) return null;
    for (let p = this.props(n), h; this.b(p); p = h.at + h.len) { h = this.propHead(p); if (h.n === want) return h; if (h.n < want) return null; }
    return null;
  }
  remove(n) {
    const p = this.parent(n); if (!p) return;
    if (this.child(p) === n) this.sw(this.obj(p) + 10, this.sibling(n));
    else { let c = this.child(p); while (c && this.sibling(c) !== n) c = this.sibling(c); if (c) this.sw(this.obj(c) + 8, this.sibling(n)); }
    this.sw(this.obj(n) + 6, 0); this.sw(this.obj(n) + 8, 0);
  }
  insert(n, d) {
    if (!n) return; this.from = this.parent(n); this.remove(n);
    this.sw(this.obj(n) + 8, this.child(d)); this.sw(this.obj(n) + 6, d); this.sw(this.obj(d) + 10, n);
    if (this.onInsert) this.onInsert(n, d);
  }
  // dictionary: nine z-characters to a word
  encode(word) {
    const z = [];
    for (const ch of word) {
      let i; if ((i = this.alpha[0].indexOf(ch)) >= 0) z.push(i + 6); else if ((i = this.alpha[1].indexOf(ch)) >= 0) z.push(4, i + 6); else if ((i = this.alpha[2].indexOf(ch)) > 1) z.push(5, i + 6);
      else { const c = this.toZscii(ch); z.push(5, 6, c >> 5, c & 31); }
      if (z.length >= 9) break;
    }
    while (z.length < 9) z.push(5);
    return [0, 3, 6].map(i => (z[i] << 10) | (z[i + 1] << 5) | z[i + 2] | (i === 6 ? 0x8000 : 0));
  }
  readDictionary() {
    this.setup(); let a = this.dict; const n = this.b(a++);
    this.seps = ''; for (let i = 0; i < n; i++) this.seps += this.zscii(this.b(a++));
    const len = this.b(a++), count = this.w(a); a += 2; this.words = new Map(); this.byCode = new Map();
    for (let i = 0; i < count; i++, a += len) { const e = { at: a, flags: this.b(a + 6) }; this.words.set(this.text(a).s, e); this.byCode.set([this.w(a), this.w(a + 2), this.w(a + 4)].join(), e); }
  }
  lookup(word) { return this.byCode.get(this.encode(word.toLowerCase()).join()); }
  lex(text, parse, dict, keep) {
    let line = '', off = this.version >= 5 ? 2 : 1;
    if (off === 2) for (let i = 0; i < this.b(text + 1); i++) line += this.zscii(this.b(text + 2 + i)) || ' '; else for (let i = 1, c; (c = this.b(text + i)); i++) line += this.zscii(c) || ' ';
    let find = w => this.byCode.get(this.encode(w).join())?.at || 0, seps = this.seps;
    if (dict && dict !== this.dict) { // a game can supply its own word list
      const n = this.b(dict); seps = ''; for (let i = 0; i < n; i++) seps += this.zscii(this.b(dict + 1 + i));
      const len = this.b(dict + n + 1), count = Math.abs(ZMachine.s(this.w(dict + n + 2))), from = dict + n + 4;
      find = w => { const e = this.encode(w); for (let i = 0, a = from; i < count; i++, a += len) if (this.w(a) === e[0] && this.w(a + 2) === e[1] && this.w(a + 4) === e[2]) return a; return 0; };
    }
    const was = this.seps; this.seps = seps; const t = this.tokens(line).slice(0, this.b(parse)); this.seps = was; this.sb(parse + 1, t.length);
    t.forEach(([w, at], i) => { const p = parse + 2 + i * 4, a = find(w); if (a || !keep) this.sw(p, a); this.sb(p + 2, w.length); this.sb(p + 3, at + off); });
  }
  // control flow
  store(v) { this.setVar(this.b(this.pc++), v); }
  invoke(addr, args, store) {
    if (!addr) { if (store >= 0) this.setVar(store, 0); return; }
    let a = addr * this.scale + this.codeAt; const n = this.b(a++), locals = [];
    for (let i = 0; i < n; i++) { locals.push(i < args.length ? args[i] : this.version >= 5 ? 0 : this.w(a)); if (this.version < 5) a += 2; }
    this.frames.push({ ret: this.pc, store, locals, stack: [], argc: args.length }); this.pc = a;
    if (this.frames.length > 5000) throw Error('call stack overflow');
  }
  call(addr, args) { const store = this.b(this.pc++); this.invoke(addr, args, store); }
  ret(v) { const f = this.frames.pop(); if (!this.frames.length) { this.state = 'quit'; return; } this.pc = f.ret; if (f.store >= 0) this.setVar(f.store, v); }
  run() {
    this.state = 'run'; let n = 0;
    while (this.state === 'run') { if (++n > this.limit) throw Error('the game is stuck in a loop'); this.step(); }
    if (this.state === 'read' || this.state === 'key') this.scr.seen = true;
    return this.state; // read, key, quit or restart
  }
  send(line) {
    if (this.state !== 'read') throw Error('not waiting for a line');
    const { text, parse, next, after, had } = this.pending, v5 = this.version >= 5, max = this.b(text) - (v5 ? 0 : 1);
    line = line.toLowerCase().replace(/[\x00-\x1f]/g, '').slice(0, max - had); this.frame.stack = after;
    const at = text + (v5 ? 2 + had : 1); [...line].forEach((ch, i) => this.sb(at + i, this.toZscii(ch)));
    if (v5) this.sb(text + 1, had + line.length); else this.sb(at + line.length, 0);
    if (parse) this.lex(text, parse); this.pc = next; if (v5) this.store(13);
    return this.run();
  }
  key(code) { if (this.state !== 'key') throw Error('not waiting for a key'); this.frame.stack = this.pending.after; this.pc = this.pending.next; this.store(code); return this.run(); }

  step() {
    const start = this.pc, op = this.b(this.pc++), args = [], stack = this.frame.stack, v5 = this.version >= 5;
    const before = op === 228 || op === 246 ? stack.slice() : null;
    const operand = t => { if (t === 0) { args.push(this.w(this.pc)); this.pc += 2; } else if (t === 1) args.push(this.b(this.pc++)); else if (t === 2) args.push(this.getVar(this.b(this.pc++))); };
    const list = (types, more) => { for (let i = 6; i >= 0; i -= 2) { const t = (types >> i) & 3; if (t === 3) return; operand(t); } if (more !== undefined) list(more); };
    if (op < 128) { operand(op & 64 ? 2 : 1); operand(op & 32 ? 2 : 1); return this.op2(op & 31, args); }
    if (op === 190 && v5) { const x = this.b(this.pc++); list(this.b(this.pc++)); return this.opx(x, args); }
    if (op < 176) { operand((op >> 4) & 3); return this.op1(op & 15, args[0]); }
    if (op < 192) return this.op0(op & 15);
    const types = this.b(this.pc++); if (op === 236 || op === 250) list(types, this.b(this.pc++)); else list(types);
    if (op < 224) return this.op2(op & 31, args);
    if (before) { // reading: park at this instruction so that a saved game can run it again
      const key = op === 246, had = !key && v5 ? this.b(args[0] + 1) : 0;
      this.pending = { text: args[0], parse: args[1] || 0, next: this.pc, after: this.frame.stack, had }; this.frame.stack = before; this.pc = start; this.state = key ? 'key' : 'read'; return;
    }
    return this.opv(op & 31, args, start);
  }
  op2(op, a) {
    const [x, y] = a;
    switch (op) {
      case 19: { if (!y) return this.store(this.b(this.props(x)) & 63); const p = this.prop(x, y); return this.store(this.b(p.at + p.len) & 63); }
      case 25: return this.call(x, a.slice(1));
      case 26: return this.invoke(x, a.slice(1), -1);
      case 27: return; // colors
      case 28: this.frames.length = y; return this.ret(x);
    }
    return super.op2(op, a);
  }
  op1(op, x) {
    switch (op) {
      case 4: { if (!x) return this.store(0); const s = this.b(x - 1); return this.store(s & 128 ? s & 63 || 64 : s & 64 ? 2 : 1); }
      case 8: return this.call(x, []);
      case 13: return this.print(this.text(x * this.scale + this.textAt).s);
      case 15: return this.version >= 5 ? this.invoke(x, [], -1) : this.store(~x);
    }
    return super.op1(op, x);
  }
  op0(op) {
    switch (op) {
      case 5: case 6: return this.store(0); // the page saves and restores by itself
      case 9: if (this.version >= 5) return this.store(this.frames.length); break;
      case 15: return this.branch(true);
    }
    return super.op0(op);
  }
  opv(op, a, start) {
    const s = ZMachine.s, [x, y, v, w] = a, c = this.scr;
    switch (op) {
      case 9: return this.pokeVar(x, this.getVar(0)); // pulling onto the stack replaces its top
      case 10: return this.splitTo(x);
      case 11: if (x !== this.window) { this.window = x; if (x) c.x = c.y = 1; } return;
      case 12: return this.call(x, a.slice(1));
      case 13: { const n = s(x); if (n === -1) { c.grid = []; c.split = 0; c.seen = true; this.window = 0; } else if (n === -2 || n === 1) { c.grid = []; c.seen = true; c.x = c.y = 1; } return; }
      case 14: if (this.window && x === 1) c.grid[c.y - 1] = (c.grid[c.y - 1] || '').slice(0, c.x - 1); return;
      case 15: if (this.window) { c.y = Math.max(1, x); c.x = Math.max(1, y || 1); } return;
      case 16: this.sw(x, c.y); return this.sw(x + 2, c.x);
      case 17: return this.style(x);
      case 18: case 20: case 21: return;
      case 19: { const n = s(x); if (n === 1) this.screen = true; if (n === -1) this.screen = false; return super.opv(op, a, start); }
      case 23: { const f = w || 0x82, n = f & 127; let at = 0; for (let i = 0; i < v; i++) { const p = y + i * n; if ((f & 128 ? this.w(p) : this.b(p)) === x) { at = p; break; } } this.store(at); return this.branch(at); }
      case 24: return this.store(~x);
      case 25: case 26: return this.invoke(x, a.slice(1), -1);
      case 27: return this.lex(x, y, v, w);
      case 28: { let t = ''; for (let i = 0; i < y; i++) t += this.zscii(this.b(x + v + i)); this.encode(t).forEach((n, i) => this.sw(w + i * 2, n)); return; }
      case 29: {
        const n = s(v), k = Math.abs(n);
        if (!y) for (let i = 0; i < k; i++) this.sb(x + i, 0);
        else if (n < 0 || x > y) for (let i = 0; i < k; i++) this.sb(y + i, this.b(x + i));
        else for (let i = k - 1; i >= 0; i--) this.sb(y + i, this.b(x + i));
        return;
      }
      case 30: { const left = c.x; for (let r = 0, p = x; r < (v ?? 1); r++, p += y + (w || 0)) { if (r) { if (this.window) { c.y++; c.x = left; } else this.print('\n'); } let t = ''; for (let i = 0; i < y; i++) t += this.zscii(this.b(p + i)); this.print(t); } return; }
      case 31: return this.branch(x <= this.frame.argc);
    }
    return super.opv(op, a, start);
  }
  opx(op, a) {
    const s = ZMachine.s, [x, y] = a;
    switch (op) {
      case 0: case 1: return this.store(0);
      case 2: return this.store(s(y) < 0 ? x >>> -s(y) : x << s(y));
      case 3: return this.store(s(y) < 0 ? s(x) >> -s(y) : x << s(y));
      case 4: { const was = this.scr.font; if (!x) return this.store(was); if (x !== 1 && x !== 4) return this.store(0); this.scr.font = x; if (this.window === 0 && x !== was) { this.scr.style = x === 4 ? this.scr.style | 8 : this.scr.style & ~8; this.out += String.fromCharCode(ZS.STYLE + this.scr.style); } return this.store(was); }
      case 9: return this.store(-1); // the page has its own undo
      case 10: return this.store(0);
      case 11: return this.print(x < 32 || (x >= 0xe000 && x < 0xe020) ? '?' : String.fromCharCode(x));
      case 12: return this.store(x < 32 ? 0 : x < 127 || this.extra().includes(String.fromCharCode(x)) ? 3 : 1);
      case 13: return;
    }
    throw Error('unknown instruction EXT:' + op);
  }
  // saved states also hold what is on the screen
  screenState() { return { ...this.scr, grid: Array.from(this.scr.grid, r => r || ''), window: this.window, on: this.screen }; }
  snapshot() { return { ...super.snapshot(), scr: this.screenState() }; }
  restore(s) { const c = s.scr; if (c) { this.scr = { ...c, grid: c.grid.slice() }; this.screen = c.on; } const r = () => { this.window = c ? c.window : 0; }; this.afterRestore = r; return super.restore(s); }
  pack(s) { return { ...super.pack(s), c: s.scr }; }
  unpack(p) { return { ...super.unpack(p), scr: p.c }; }
}
const makeMachine = (story, opts) => new (story[0] > 3 ? ZMachine5 : ZMachine)(story, opts); // picks the right engine for a file
if (typeof module !== 'undefined') module.exports = { ZMachine5, ZS, makeMachine };
