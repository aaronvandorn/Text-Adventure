/* A small compiler for version 3 Z-machine story files. Game code is written in a Lisp-like
   notation (see library.js); this file turns it, plus tables of objects and words, into bytes. */
const ZText = {
  A: ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '\0\n0123456789.,!?_#\'"/\\-:()'],
  plain(s) { // the format is ASCII, so fold typographic characters
    return String(s).replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2014/g, '--').replace(/\u2013/g, '-').replace(/\u2026/g, '...').replace(/\u00a0/g, ' ')
      .replace(/\u00e6/g, 'ae').replace(/\u00c6/g, 'AE').replace(/\u0153/g, 'oe').replace(/\u00df/g, 'ss').replace(/\u00f8/g, 'o')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[^\n\x20-\x7e]/g, '?');
  },
  chars(s) {
    const z = [];
    for (const c of s) {
      let i; if (c === ' ') z.push(0);
      else if ((i = this.A[0].indexOf(c)) >= 0) z.push(i + 6);
      else if ((i = this.A[1].indexOf(c)) >= 0) z.push(4, i + 6);
      else if ((i = this.A[2].indexOf(c)) > 0) z.push(5, i + 6);
      else { const k = c.charCodeAt(0); z.push(5, 6, k >> 5, k & 31); }
    }
    return z;
  },
  pack(z) {
    const o = []; if (!z.length) z = [5];
    while (z.length % 3) z.push(5);
    for (let i = 0; i < z.length; i += 3) { const v = (z[i] << 10) | (z[i + 1] << 5) | z[i + 2] | (i + 3 >= z.length ? 0x8000 : 0); o.push(v >> 8, v & 255); }
    return o;
  },
  encode(s) { return this.pack(this.chars(this.plain(s))); },
  word(w) { const z = this.chars(this.plain(w).toLowerCase()).slice(0, 6); while (z.length < 6) z.push(5); return this.pack(z); },
};

function readLisp(src) { // "text" becomes {s}, 'word becomes {w}
  const out = [[]], re = /\s+|;[^\n]*|([()])|"((?:[^"\\]|\\.)*)"|'([^\s()]+)|([^\s()"]+)/gy; let m;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    const top = out[out.length - 1];
    if (m[1] === '(') out.push([]);
    else if (m[1] === ')') { if (out.length < 2) throw Error('extra )'); out.pop(); out[out.length - 1].push(top); }
    else if (m[2] !== undefined) top.push({ s: m[2].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1') });
    else if (m[3]) top.push({ w: m[3] });
    else if (m[4]) top.push(/^-?\d+$/.test(m[4]) ? +m[4] : m[4]);
  }
  if (out.length !== 1) throw Error('missing ) in: ' + JSON.stringify(out[1]).slice(0, 80));
  return out[0];
}

class ZCompiler {
  constructor() {
    this.consts = {}; this.globals = new Map(); this.globalInit = {}; this.arrays = new Map(); this.tables = new Map();
    this.routines = new Map(); this.strings = new Map(); this.words = new Map(); this.objects = []; this.errors = [];
  }
  global(name, init = 0) { if (!this.globals.has(name)) { this.globals.set(name, this.globals.size); if (this.globals.size > 240) throw Error('too many variables'); } this.globalInit[name] = init; }
  array(name, size, init = []) { this.arrays.set(name, { size, init }); }   // writable bytes
  table(name, words) { this.tables.set(name, words); }                       // read-only words; items may be {fix}
  str(s) { s = ZText.plain(s); if (!this.strings.has(s)) this.strings.set(s, 0); return { fix: 'str', key: s }; }
  word(w, flags = 0, b5 = 0, b6 = 0) {
    const bytes = ZText.word(w), key = bytes.join(); let e = this.words.get(key);
    if (!e) this.words.set(key, e = { bytes, flags: 0, b5: 0, b6: 0, text: w });
    e.flags |= flags; if (b5) e.b5 = b5; if (b6) e.b6 = b6; return { fix: 'word', key };
  }
  object(o) { this.objects.push(o); return this.objects.length; } // {name, attrs:[n], props:{n: bytes or {fix}}, parent}
  load(src) {
    for (const f of typeof src === 'string' ? readLisp(src) : src) {
      if (f[0] === 'global') this.global(f[1], f[2] || 0);
      else if (f[0] === 'array') this.array(f[1], f[2], f.slice(3));
      else if (f[0] === 'const') this.consts[f[1]] = f[2];
      else if (f[0] === 'fn') this.routines.set(f[1], { def: f });
      else throw Error('unknown form ' + f[0]);
    }
  }

  /* ---- code generation for one routine ---- */
  routine([, name, args, locals, ...body]) {
    const L = new Map([...args, ...locals].map((n, i) => [n, i + 1])), code = [L.size], fixes = [], labels = []; if (L.size > 15) throw Error(name + ': too many locals');
    for (let i = 0; i < L.size; i++) code.push(0, 0);
    const lab = () => labels.push(-1) - 1, mark = l => labels[l] = code.length, STACK = { t: 2, v: 0 }, self = this;
    const fail = m => { throw Error(name + ': ' + m); };
    const constant = v => { v &= 65535; return v < 256 ? { t: 1, v } : { t: 0, v }; };
    const fix = f => ({ t: 0, v: 0, f });
    const varNo = n => L.has(n) ? L.get(n) : self.globals.has(n) ? 16 + self.globals.get(n) : fail('unknown variable ' + n);
    const put = o => { if (o.t === 0) { if (o.f) fixes.push({ at: code.length, ...o.f }); code.push(o.v >> 8, o.v & 255); } else code.push(o.v); };
    function op(kind, n, ops, x = {}) {
      if (kind === 2 && ops.length === 2 && ops[0].t && ops[1].t) { code.push((ops[0].t === 2 ? 64 : 0) | (ops[1].t === 2 ? 32 : 0) | n); ops.forEach(put); }
      else if (kind === 2 || kind === 3) { code.push((kind === 2 ? 0xc0 : 0xe0) | n); let t = 0; for (let i = 0; i < 4; i++) t = (t << 2) | (ops[i] ? ops[i].t : 3); code.push(t); ops.forEach(put); }
      else if (kind === 1) { code.push(0x80 | (ops[0].t << 4) | n); put(ops[0]); }
      else code.push(0xb0 | n);
      if (x.store !== undefined) code.push(x.store);
      if (x.to !== undefined) { fixes.push({ at: code.length, fix: 'branch', label: x.to, on: x.on }); code.push(0, 0); }
      if (x.text !== undefined) code.push(...ZText.encode(x.text));
    }
    const jump = l => { code.push(0x8c); fixes.push({ at: code.length, fix: 'jump', label: l }); code.push(0, 0); };
    const V2 = { '+': 20, '-': 21, '*': 22, '/': 23, mod: 24, bitor: 8, bitand: 9, loadw: 15, loadb: 16, prop: 17, propaddr: 18 };
    const V1 = { parent: 3, proplen: 4 };
    const E = { give: [2, 11], ungive: [2, 12], move: [2, 14], storew: [3, 1], storeb: [3, 2], putprop: [3, 3], num: [3, 6], char: [3, 5], remove: [1, 9], name: [1, 10], prints: [1, 13], read: [3, 4], quit: [0, 10], restart: [0, 7], showstatus: [0, 12] };
    const C2 = { '<': 2, '>': 3, in: 6, has: 10 };
    const evals = list => { const r = []; for (let i = list.length - 1; i >= 0; i--) r[i] = val(list[i]); return r; }; // last first, so the first is on top of the stack
    function call(target, list, store) { if (list.length > 3) fail('more than 3 arguments'); const a = evals(list); op(3, 0, [target(), ...a], { store }); }
    function val(e) {
      if (typeof e === 'number') return constant(e);
      if (e && e.fix) return fix(e);
      if (e && e.w) return fix(self.word(e.w));
      if (e && e.s !== undefined) return fix(self.str(e.s));
      if (typeof e === 'string') {
        if (L.has(e) || self.globals.has(e)) return { t: 2, v: varNo(e) };
        if (e in self.consts) return constant(self.consts[e]);
        if (self.arrays.has(e) || self.tables.has(e)) return fix({ fix: 'table', key: e });
        fail('unknown name ' + e);
      }
      const [h, ...a] = e;
      if (h in V2) { op(2, V2[h], evals(a), { store: 0 }); return STACK; }
      if (h in V1) { op(1, V1[h], evals(a), { store: 0 }); return STACK; }
      if (h === 'random') { op(3, 7, evals(a), { store: 0 }); return STACK; }
      if (h === 'child' || h === 'sibling') { const l = lab(); op(1, h === 'child' ? 2 : 1, evals(a), { store: 0, to: l, on: true }); mark(l); return STACK; }
      if (h === 'call') { const t = val(a[0]); if (t === STACK && a.length > 1) fail('computed call with arguments'); call(() => t, a.slice(1), 0); return STACK; }
      if (['and', 'or', 'not', '=', '!=', 'save', 'restore', ...Object.keys(C2)].includes(h)) { const t = lab(), end = lab(); cond(e, t, true); op(3, 8, [constant(0)]); jump(end); mark(t); op(3, 8, [constant(1)]); mark(end); return STACK; }
      if (self.routines.has(h)) { call(() => fix({ fix: 'fn', key: h }), a, 0); return STACK; }
      fail('unknown function ' + h);
    }
    function cond(e, to, on) { // branch to a label when the truth of e equals on
      if (Array.isArray(e)) {
        const [h, ...a] = e;
        if (h === 'not') return cond(a[0], to, !on);
        if (h === 'and' || h === 'or') {
          if ((h === 'or') === on) { for (const x of a) cond(x, to, on); return; }
          const skip = lab(); for (const x of a.slice(0, -1)) cond(x, skip, !on); cond(a[a.length - 1], to, on); mark(skip); return;
        }
        if ((h === '=' || h === '!=') && a.length > 4) { // the machine compares with at most three values at once
          const parts = []; for (let i = 1; i < a.length; i += 3) parts.push(['=', a[0], ...a.slice(i, i + 3)]);
          return cond(h === '=' ? ['or', ...parts] : ['not', ['or', ...parts]], to, on);
        }
        if (h === '=' || h === '!=') { op(2, 1, evals(a), { to, on: h === '=' ? on : !on }); return; }
        if (h in C2) { op(2, C2[h], evals(a), { to, on }); return; }
        if (h === 'save' || h === 'restore') { op(0, h === 'save' ? 5 : 6, [], { to, on }); return; }
      }
      op(1, 0, [val(e)], { to, on: !on }); // jz
    }
    const block = list => list.forEach(eff);
    function print(x) {
      if (x === 'nl') op(0, 11, []);
      else if (x && x.s !== undefined) { if (x.s) op(0, 2, [], { text: x.s }); }
      else eff(x);
    }
    function eff(e) {
      if (!Array.isArray(e)) return;
      const [h, ...a] = e;
      switch (h) {
        case 'do': return block(a);
        case 'when': { const end = lab(); cond(a[0], end, false); block(a.slice(1)); mark(end); return; }
        case 'if': { const no = lab(), end = lab(); cond(a[0], no, false); eff(a[1]); if (a[2]) { jump(end); mark(no); eff(a[2]); mark(end); } else mark(no); return; }
        case 'while': { const top = lab(), end = lab(); mark(top); cond(a[0], end, false); block(a.slice(1)); jump(top); mark(end); return; }
        case 'set': { const v = val(a[1]), n = varNo(a[0]); op(2, 13, [constant(n), v]); return; }
        case 'return': { const x = a.length ? a[0] : 1; if (x === 1) op(0, 0, []); else if (x === 0) op(0, 1, []); else op(1, 11, [val(x)]); return; }
        case 'print': return a.forEach(print);
      }
      if (h in E) return op(E[h][0], E[h][1], evals(a));
      if (h === 'call') { const t = val(a[0]); return call(() => t, a.slice(1), varNo('junk')); }
      if (self.routines.has(h)) return call(() => fix({ fix: 'fn', key: h }), a, varNo('junk'));
      fail('unknown statement ' + h);
    }
    block(body); op(0, 0, []); // fall off the end: return 1
    for (const f of fixes) {
      if (f.fix === 'branch') { const off = labels[f.label] - (f.at + 2) + 2; if (off < -8192 || off > 8191) fail('branch too far'); const o = off & 0x3fff; code[f.at] = (f.on ? 128 : 0) | (o >> 8); code[f.at + 1] = o & 255; }
      else if (f.fix === 'jump') { const o = (labels[f.label] - (f.at + 2) + 2) & 65535; code[f.at] = o >> 8; code[f.at + 1] = o & 255; }
    }
    return { code, fixes: fixes.filter(f => f.fix !== 'branch' && f.fix !== 'jump') };
  }

  /* ---- layout ---- */
  build({ release = 1, serial = '000000', main = 'boot' } = {}) {
    if (this.objects.length > 255) throw Error('Too many rooms and things: ' + this.objects.length + ' of 255');
    for (const [, r] of this.routines) Object.assign(r, this.routine(r.def));
    const out = new Array(64).fill(0), fixes = [], addr = { table: new Map(), fn: new Map(), str: new Map(), word: new Map() };
    const w = (a, v) => { out[a] = (v >> 8) & 255; out[a + 1] = v & 255; }, here = () => out.length, pushw = v => out.push((v >> 8) & 255, v & 255);
    // objects
    const objs = here(); for (let i = 0; i < 31; i++) pushw(0);
    const first = here(), N = this.objects.length; for (let i = 0; i < N * 9; i++) out.push(0);
    const kids = {}; this.objects.forEach((o, i) => { if (o.parent) (kids[o.parent] ||= []).push(i + 1); });
    for (const p in kids) { out[first + (p - 1) * 9 + 6] = kids[p][0]; kids[p].forEach((k, i) => { out[first + (k - 1) * 9 + 4] = +p; out[first + (k - 1) * 9 + 5] = kids[p][i + 1] || 0; }); }
    this.objects.forEach((o, i) => {
      const e = first + i * 9; for (const a of o.attrs || []) out[e + (a >> 3)] |= 128 >> (a & 7);
      w(e + 7, here()); const t = ZText.encode(o.name); out.push(t.length / 2, ...t);
      for (const n of Object.keys(o.props || {}).map(Number).sort((a, b) => b - a)) {
        const items = [].concat(o.props[n]), len = items.reduce((s, x) => s + (x.fix ? 2 : 1), 0);
        out.push(((len - 1) << 5) | n); for (const x of items) if (x.fix) { fixes.push({ at: here(), ...x }); out.push(0, 0); } else out.push(x);
      }
      out.push(0);
    });
    // variables and writable arrays
    const globals = here(); for (let i = 0; i < 240; i++) pushw(0);
    for (const [n, i] of this.globals) w(globals + i * 2, this.globalInit[n]);
    for (const [n, a] of this.arrays) { addr.table.set(n, here()); for (let i = 0; i < a.size; i++) out.push(a.init[i] || 0); }
    if (here() & 1) out.push(0);
    const statics = here();
    for (const [n, t] of this.tables) { addr.table.set(n, here()); for (const x of t) if (x && x.fix) { fixes.push({ at: here(), ...x }); out.push(0, 0); } else pushw(x); }
    // dictionary, sorted by encoded word
    const dict = here(), list = [...this.words].sort((a, b) => { for (let i = 0; i < 4; i++) if (a[1].bytes[i] !== b[1].bytes[i]) return a[1].bytes[i] - b[1].bytes[i]; return 0; });
    out.push(3, 46, 44, 34, 7); pushw(list.length);
    for (const [k, e] of list) { addr.word.set(k, here()); out.push(...e.bytes, e.flags, e.b5, e.b6); }
    if (here() > 65000) throw Error('Too many things and words for this format');
    // code and text
    if (here() & 1) out.push(0);
    const high = here(), start = here(); out.push(0xe0, 0x3f, 0, 0, 16 + this.globals.get('junk'), 0xba); fixes.push({ at: start + 2, fix: 'fn', key: main });
    for (const [n, r] of this.routines) { if (here() & 1) out.push(0); addr.fn.set(n, here() / 2); for (const f of r.fixes) fixes.push({ ...f, at: here() + f.at }); for (const b of r.code) out.push(b); }
    const codeEnd = here();
    for (const s of this.strings.keys()) { if (here() & 1) out.push(0); addr.str.set(s, here() / 2); for (const b of ZText.encode(s)) out.push(b); }
    if (here() & 1) out.push(0);
    if (here() > 131072) throw Error('The game is ' + Math.ceil((here() - 131072) / 1024) + ' KB over the 128 KB limit');
    for (const f of fixes) { const v = addr[f.fix].get(f.key); if (v === undefined) throw Error('missing ' + f.fix + ' ' + f.key); w(f.at, v); }
    out[0] = 3; w(2, release); w(4, high); w(6, start); w(8, dict); w(10, objs); w(12, globals); w(14, statics);
    for (let i = 0; i < 6; i++) out[18 + i] = serial.charCodeAt(i);
    'TAPEDECK'.split('').forEach((c, i) => out[56 + i] = c.charCodeAt(0)); // lets the player show choices as buttons
    w(26, out.length / 2); let sum = 0; for (let i = 64; i < out.length; i++) sum = (sum + out[i]) & 65535; w(28, sum);
    return { bytes: Uint8Array.from(out), stats: { objects: N, size: out.length, code: codeEnd - high, text: out.length - codeEnd, words: list.length } };
  }
}
if (typeof module !== 'undefined') module.exports = { ZCompiler, ZText, readLisp };
