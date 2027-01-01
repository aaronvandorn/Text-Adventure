if (typeof module !== 'undefined') { Object.assign(globalThis, require('./zmachine5.js')); const a = require('./atlas.js'); globalThis.DIRS = a.DIRS; globalThis.DIR_WORDS = a.DIR_WORDS; }
/* Later games don't say which room the player is in, so this works it out from how the game behaves.
   Whatever object changes place when a direction is typed and the status line changes is the player;
   whatever it lands in is a room; whichever property of the old room names the new one is that exit. */
class Scout {
  constructor(z) {
    this.z = z; this.scores = {}; this.consts = {}; this.votes = {}; this.boxes = {}; this.lens = {};
    this.count = 0; let end = Infinity;
    for (let n = 1; n < 4000 && z.obj(n) + 14 <= end; n++) { const p = z.w(z.obj(n) + 12); if (p) end = Math.min(end, p); this.count = n; }
    // Infocom's compiler left direction numbers in the dictionary, and keeps all rooms in one container
    this.dirs = {}; const seen = new Set();
    for (const d of Object.keys(DIRS).map(Number).sort((a, b) => b - a)) {
      const e = z.lookup(DIRS[d][0]); if (!e || !(e.flags & 16)) continue;
      const v = [z.b(e.at + 7), z.b(e.at + 8)].filter(x => x > 24 && x < 64 && !seen.has(x)); if (v.length) { this.dirs[d] = v[0]; seen.add(v[0]); }
    }
    this.rooms = null; this.infocom = false;
    if (Object.keys(this.dirs).length > 5) {
      const tally = {}; for (let n = 1; n <= this.count; n++) if (Object.values(this.dirs).filter(p => { const x = z.prop(n, p); return x && x.len >= 2 && x.len <= 6; }).length) { const k = z.parent(n); tally[k] = (tally[k] || 0) + 1; }
      const best = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0]; if (tally[best] > 3) { this.rooms = +best; this.infocom = true; }
    }
    if (!this.infocom) this.dirs = {};
    this.player = 0;
  }
  guess() { // most games give the player object a telltale name, which saves waiting for a first step
    const z = this.z, pool = []; for (let n = 1; n <= this.count; n++) if ((this.infocom ? /^(yourself|you|me|cretin)$/i : /^(yourself|\(self object\)|\(player\))$/i).test(z.name(n)) && z.parent(n)) pool.push(n);
    const good = pool.filter(n => { if (this.infocom && z.parent(this.top(n)) !== this.rooms) return false; for (let i = 0; i < 240; i++) if (z.global(i) === n) return true; return false; });
    if (good.length !== 1) return false; this.player = good[0]; if (!this.infocom) this.rooms = 0; return true;
  }
  static sign(z) { return z.view.join('|').replace(/\d+/g, '').replace(/\s+/g, ' '); } // the status line without its numbers
  begin() { this.moves = new Map(); this.was = Scout.sign(this.z); }
  moved(o, from, to) { if (!this.moves) return; const m = this.moves.get(o); if (m) m[1] = to; else this.moves.set(o, [from, to]); }
  top(o) { for (let i = 0; i < 12; i++) { const p = this.z.parent(o); if (!p || p === this.rooms) return o; o = p; } return 0; } // outermost thing around o
  // After a turn: weigh who moved. Returns true the moment the player becomes known.
  end(dir) {
    const z = this.z, now = Scout.sign(z), blank = !now.trim(), changed = blank || now !== this.was, moves = this.moves; this.moves = null; if (!moves) return false;
    const hops = [...moves].filter(([, [a, b]]) => a && b && a !== b);
    for (const [o, [a, b]] of hops) {
      const e = dir && this.infocom && this.dirs[dir] ? z.prop(a, this.dirs[dir]) : null; // where that exit really leads, if the game says
      if (e && (e.len === 3 || (e.len === 2 && z.w(e.at) !== b))) this.scores[o] = (this.scores[o] || 0) - 1; // a wanderer, not the player
      else if (!dir && blank) this.scores[o] = (this.scores[o] || 0) - 3; // nobody walks by looking around
      else if (dir && changed) {
        this.scores[o] = (this.scores[o] || 0) + (this.infocom && !e ? .2 : 1); (this.boxes[o] ||= []).push([a, b, dir]);
        const held = new Set(); for (let i = 0; i < 240; i++) if (z.global(i) === o) held.add(i); // the game keeps the player in a variable
        this.consts[o] = this.consts[o] ? new Set([...this.consts[o]].filter(i => held.has(i))) : held;
      } else if (!changed && o !== this.player) this.scores[o] = (this.scores[o] || 0) - .5;
      if (this.scores[b] !== undefined && !dir) this.scores[b] += .5; // something was picked up by b
    }
    if (dir && changed && !blank) for (const o in this.scores) if (!moves.has(+o)) this.scores[o] -= 1;
    const rank = o => this.scores[o] + (this.consts[o]?.size ? 1.5 : 0) + (/^(yourself|you|me|\(?self object\)?|cretin|player|myself)$/i.test(z.name(+o)) ? 2 : 0);
    const best = Object.keys(this.scores).filter(o => this.scores[o] >= (this.consts[o]?.size ? 2 : 4)).sort((a, b) => rank(b) - rank(a))[0];
    if (!best || (this.player && (+best === this.player || rank(best) < rank(this.player) + 2))) return false;
    this.player = +best;
    if (!this.infocom) { const t = {}; for (const [, b] of this.boxes[best]) { const k = z.parent(b); t[k] = (t[k] || 0) + 1; } this.rooms = +Object.keys(t).sort((a, b) => t[b] - t[a])[0]; for (const [a, b, d] of this.boxes[best]) this.exit(a, b, d); }
    return true;
  }
  exit(a, b, d) { // learn which property holds the exit in direction d
    if (this.infocom || !a || !b || a === b) return; const z = this.z, v = this.votes[d] ||= {};
    for (let p = z.props(a), h; z.b(p); p = h.at + h.len) { h = z.propHead(p); if (h.len === 2 && z.w(h.at) === b) v[h.n] = (v[h.n] || 0) + 1; }
    const taken = new Set(Object.keys(this.dirs).filter(k => +k !== d).map(k => this.dirs[k])), best = Object.keys(v).filter(n => !taken.has(+n)).sort((x, y) => v[y] - v[x])[0];
    if (best) this.dirs[d] = +best;
    // The Inform library numbers its directions in a fixed order, so two that fit give away the rest
    const order = [31, 28, 30, 29, 27, 25, 26, 24, 23, 22, 21, 20], base = {}; order.forEach((k, i) => { if (this.votes[k] && this.dirs[k]) (base[this.dirs[k] - i] ||= []).push(k); });
    const top = Object.keys(base).sort((x, y) => base[y].length - base[x].length); if (top.length && base[top[0]].length > 1 && base[top[0]].length > (base[top[1]]?.length || 0)) order.forEach((k, i) => this.dirs[k] = +top[0] + i);
  }
  get known() { return { player: this.player, rooms: this.rooms, dirs: this.dirs, infocom: this.infocom }; }
}
/* Walk a hidden copy of the game for a moment so the map is ready when play starts. */
function scoutAhead(story, ms = 600) {
  let seed = 7; const rng = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, until = Date.now() + ms;
  let s; const z = new ZMachine5(story, { rng, onInsert: (o, d) => s && s.moved(o, z.from, d) });
  s = new Scout(z); const order = [31, 30, 28, 29, 20, 27, 25, 24, 26, 23, 22, 21]; let st, i = 0, dry = 0, tries = 0, extra = 0;
  const fresh = () => { z.restart(); z.limit = 5e6; st = z.run(); z.takeOutput(); if (!s.player) s.guess(); dry = 0; tries++; };
  try {
    fresh();
    while (Date.now() < until && tries < 4 && i < 400) {
      for (let k = 0; st === 'key' && k < 25; k++) { st = z.key(k % 5 === 4 ? 13 : 32); z.takeOutput(); }
      if (st !== 'read' || dry > 36) { fresh(); order.push(order.shift()); continue; }
      const d = i % (Scout.sign(z).trim() ? 9 : 3) === 2 ? 0 : rng() < .5 ? order[i % order.length] : order[Math.floor(rng() * order.length)], w = !d ? (i % 2 ? 'take all' : 'look') : [DIRS[d][0], ...Object.keys(DIR_WORDS).filter(x => DIR_WORDS[x] === d && x.length < 3)].find(x => z.lookup(x)) || DIRS[d][0];
      s.begin(); st = z.send(w); z.takeOutput(); i++; const hit = [...s.moves.values()].some(([a, b]) => a && b && a !== b); dry = hit ? 0 : dry + 1;
      if (!s.player) s.guess();
      if (s.player && d) { const m = s.moves.get(s.player); if (m && z.parent(m[1]) === s.rooms) s.exit(m[0], m[1], d); }
      s.end(d); if (s.player && ++extra > (s.infocom ? 6 : 60)) break;
    }
  } catch {}
  return s.player ? s.known : null;
}
if (typeof module !== 'undefined') module.exports = { Scout, scoutAhead };
