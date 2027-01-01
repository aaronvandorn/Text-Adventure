/* The automap. It learns only from moves the player actually makes, so it never shows a room
   before it has been visited. Rooms are keyed by the game's own object number, which means
   look-alike rooms (the mazes) are still told apart. */
const DIRS = { // property number: [name, short, dx, dy, dz]
  31: ['north', 'N', 0, -1, 0], 30: ['east', 'E', 1, 0, 0], 29: ['west', 'W', -1, 0, 0], 28: ['south', 'S', 0, 1, 0],
  27: ['northeast', 'NE', 1, -1, 0], 26: ['northwest', 'NW', -1, -1, 0], 25: ['southeast', 'SE', 1, 1, 0], 24: ['southwest', 'SW', -1, 1, 0],
  23: ['up', 'Up', 0, 0, 1], 22: ['down', 'Down', 0, 0, -1], 21: ['in', 'In', 0, 0, 0], 20: ['out', 'Out', 0, 0, 0],
  19: ['land', 'Land', 0, 0, 0], 18: ['cross', 'Cross', 0, 0, 0],
  17: ['fore', 'Fore', 0, -1, 0], 16: ['aft', 'Aft', 0, 1, 0], 15: ['port', 'Port', -1, 0, 0], 14: ['starboard', 'Stbd', 1, 0, 0],
};
const OPPOSITE = { 31: 28, 28: 31, 30: 29, 29: 30, 27: 24, 24: 27, 26: 25, 25: 26, 23: 22, 22: 23, 21: 20, 20: 21, 17: 16, 16: 17, 15: 14, 14: 15 };
const DIR_WORDS = { n: 31, e: 30, w: 29, s: 28, ne: 27, nw: 26, se: 25, sw: 24, u: 23, d: 22, enter: 21, exit: 20, sb: 14, p: 15 };
for (const d in DIRS) DIR_WORDS[DIRS[d][0]] = +d;

class Atlas {
  constructor(data) {
    const d = data || {};
    this.rooms = d.rooms || {};   // id: {n: name, x, y, z, v: visits, label?, note?}
    this.exits = d.exits || {};   // "from:dir": to
    this.blocked = d.blocked || {}; // "from:dir": 1, tried and refused
    this.drift = d.drift || {};   // "from:to": 1, carried there by a boat, a basket, a current...
    this.how = d.how || null;     // what was learned about a later game's insides
    this.left = d.left || {};     // object: [name, room], things the player has put down
  }
  toJSON() { return { rooms: this.rooms, exits: this.exits, blocked: this.blocked, drift: this.drift, left: this.left, how: this.how || undefined }; }
  get size() { return Object.keys(this.rooms).length; }
  at(x, y, z, not) { for (const k in this.rooms) { const r = this.rooms[k]; if (r.x === x && r.y === y && r.z === z && +k !== not) return +k; } return 0; }
  free(x, y, z) { // nearest empty cell
    for (let d = 0; ; d++) {
      let best = null;
      for (let i = -d; i <= d; i++) for (let j = -d; j <= d; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== d || this.at(x + i, y + j, z)) continue;
        const cost = Math.abs(i) + Math.abs(j) + (j < 0 ? .1 : 0) + (i < 0 ? .05 : 0);
        if (!best || cost < best[2]) best = [x + i, y + j, cost];
      }
      if (best) return best;
    }
  }
  // Open up a row or column so a new room can sit right next to the one it was reached from.
  push(axis, from, step, z) { for (const k in this.rooms) { const r = this.rooms[k]; if (r.z === z && (step > 0 ? r[axis] >= from : r[axis] <= from)) r[axis] += step; } }
  place(from, dir, drift, name) {
    const a = this.rooms[from];
    if (!a) return [0, 0, 0];
    const v = DIRS[dir];
    // Going up or down inside a maze stays on one level, so the maze draws as one piece.
    if (v && v[4] && a.n === name) { const c = this.free(a.x, a.y, a.z); return [c[0], c[1], a.z]; }
    if (v && v[4]) { const z = a.z + v[4], c = this.free(a.x, a.y, z); return [c[0], c[1], z]; }
    if (v && (v[2] || v[3])) {
      let x = a.x + v[2], y = a.y + v[3];
      if (this.at(x, y, a.z)) { const axis = v[2] ? 'x' : 'y'; this.push(axis, axis === 'x' ? x : y, v[2] || v[3], a.z); }
      return [x, y, a.z];
    }
    if (v || drift) { const c = this.free(a.x, a.y, a.z); return [c[0], c[1], a.z]; }
    let right = -1; // no connection at all (death, magic): start a separate patch of map
    for (const k in this.rooms) if (this.rooms[k].z === a.z) right = Math.max(right, this.rooms[k].x);
    return [right + 2, a.y, a.z];
  }
  visit(id, name, from = 0, dir = 0, drift = false) {
    let r = this.rooms[id];
    if (!r) { const [x, y, z] = this.place(from, dir, drift, name); r = this.rooms[id] = { n: name, x, y, z, v: 0, i: 1 + Math.max(0, ...Object.values(this.rooms).filter(o => o.n === name).map(o => o.i || 0)) }; }
    r.v++;
    if (from && dir) { this.exits[from + ':' + dir] = id; delete this.blocked[from + ':' + dir]; }
    else if (from && drift && from !== id) this.drift[from + ':' + id] = 1;
  }
  rename(id, n) { const r = this.rooms[id]; if (!r || !n || r.n === n) return; r.n = n; r.i = 1 + Math.max(0, ...Object.keys(this.rooms).filter(k => +k !== id && this.rooms[k].n === n).map(k => this.rooms[k].i || 0)); }
  exitsOf(id) { const o = []; for (let d = 31; d >= 14; d--) { const to = this.exits[id + ':' + d]; if (to) o.push([d, to]); } return o; }
  // Look-alike rooms get a number in the order they were found.
  title(id) {
    const r = this.rooms[id]; if (!r) return '';
    if (r.label) return r.label;
    const same = Object.keys(this.rooms).filter(k => this.rooms[k].n === r.n);
    if (same.length < 2) return r.n;
    return r.n + ' ' + r.i;
  }
  route(from, to, more) { // directions along exits already walked, plus any more(room) adds
    const prev = { [from]: null }, q = [from];
    while (q.length) {
      const a = q.shift();
      if (a === to) { const path = []; for (let c = to; prev[c]; c = prev[c][0]) path.unshift([prev[c][1], c]); return path; }
      for (const [d, b] of this.exitsOf(a).concat(more ? more(a) : [])) if (!(b in prev)) { prev[b] = [a, d]; q.push(b); }
    }
    return null;
  }
}

/* The built-in tapes. Game-specific numbers were read out of the original source. */
const GAMES = {
  1: { title: 'Zork I', sub: 'The Great Underground Empire', max: 350, player: 44, walk: 37 },
  2: { title: 'Zork II', sub: 'The Wizard of Frobozz', max: 400, player: 40, walk: 32 },
  3: { title: 'Zork III', sub: 'The Dungeon Master', max: 7, player: 35, walk: 37 },
};

/* For any other version 3 story, work the same things out from the file itself. */
function study(z) {
  // Direction words carry their exit property number in the dictionary (Infocom's compiler did this).
  const prop = {}, seen = new Set();
  for (const d of Object.keys(DIRS).map(Number).sort((a, b) => b - a)) {
    for (const w of [DIRS[d][0], ...Object.keys(DIR_WORDS).filter(w => DIR_WORDS[w] === d)]) {
      const e = z.lookup(w); if (!e || !(e.flags & 16)) continue;
      const p = (e.flags & 3) === 3 ? z.b(e.at + 5) : z.b(e.at + 6);
      if (p > 0 && p < 32 && !seen.has(p)) { prop[d] = p; seen.add(p); break; }
    }
  }
  // Objects run up to the first property table.
  let end = 65535, count = 0;
  for (let n = 1; n < 256 && z.obj(n) + 9 <= end; n++) { end = Math.min(end, z.w(z.obj(n) + 7)); count = n; }
  // Rooms all sit in one container: the one holding the most things with exits.
  const votes = {};
  for (let n = 1; n <= count; n++) if (Object.values(prop).some(p => z.prop(n, p))) votes[z.parent(n)] = (votes[z.parent(n)] || 0) + 1;
  const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
  const infocom = Object.keys(prop).length > 3 && votes[best] > 0;
  return { dirs: infocom ? prop : {}, rooms: infocom ? +best : 0, infocom, count };
}

/* Joins a story file to an atlas. */
class Game {
  constructor(id, story, atlas, Z, opts = {}) {
    this.id = id; this.info = GAMES[id] || opts.info || { title: 'Untitled' }; this.atlas = atlas;
    this.big = story[0] > 3; // later formats: their own status line, and a map that has to be learned
    this.z = new (this.big ? ZMachine5 : Z)(story, { ...opts, onInsert: (o, d) => this.moved(o, d), onPlace: o => this.placed(o) });
    this.own = !GAMES[id]; this.study = !this.own ? null : this.big ? { dirs: {}, rooms: -1, infocom: false, count: 0 } : study(this.z);
    this.player = this.info.player || 0; this.clock = !this.big && !!(story[1] & 2); // some games show the time instead of a score
    this.here = 0; this.ended = ''; this.undos = []; this.typed = []; this.line = ''; this.hops = 0;
  }
  adopt(how) { // the scout has worked out who the player is and what counts as a room
    this.player = how.player; this.roomsObj = how.rooms; this.study = { dirs: how.dirs, rooms: how.rooms, infocom: how.infocom, count: this.scout.count };
    Object.assign(this.scout, how); this.atlas.how = how; this.mapped = true;
  }
  start() {
    this.mapped = false;
    this.here = 0; this.ended = ''; this.last = null; this.z.restart(); this.z.run();
    if (this.big) { this.scout = new Scout(this.z); if (this.atlas.how) this.adopt(this.atlas.how); else if (this.scout.guess()) this.adopt(this.scout.known); }
    else this.roomsObj = this.own ? this.study.rooms : this.z.parent(this.z.global(0));
    this.sync(); return this.z.takeOutput();
  }
  isRoom(o) { return this.big ? !!this.mapped && o > 0 && o <= this.scout.count && o !== this.player && this.z.parent(o) === this.roomsObj : o > 0 && o < 256 && this.z.parent(o) === this.roomsObj && (!this.own || (o <= this.study.count && !!this.z.name(o))); }
  where() {
    if (this.big) { let o = this.mapped ? this.z.parent(this.player) : 0; for (let i = 0; o && !this.isRoom(o) && i < 9; i++) o = this.z.parent(o); return o; }
    if (this.own) { const h = this.z.global(0); return this.isRoom(h) ? h : 0; }
    let o = this.z.parent(this.player); for (let i = 0; o && !this.isRoom(o) && i < 9; i++) o = this.z.parent(o); return o || this.z.global(0);
  }
  get dir() { return this.own ? this.typed[this.hops] || this.typed[0] || 0 : this.z.global(this.info.walk); }
  get score() { return this.big ? 0 : ((this.z.global(1) + 32768) & 65535) - 32768; }
  get moves() { return this.big ? this.undos.length : this.z.global(2); }
  get bar() { // a later game's own status line, cut at its wide gaps
    const row = this.z.view.find(r => r.trim()) || '', out = [];
    for (const s of row.trim().split(/\s{2,}/)) if (out.length && /:$/.test(out[out.length - 1])) out[out.length - 1] += ' ' + s; else out.push(s);
    const at = out.findIndex(s => /[a-z]{3}/i.test(s) && !/^(\d+[:.\/]\d+|\d+$|score|moves|time|turn|exits|day|date)/i.test(s)); if (at > 0) out.unshift(...out.splice(at, 1)); // the place comes first, not the clock
    return out;
  }
  get status() { // what the original status line showed
    if (this.big) return [this.bar.slice(1).join('  '), ''];
    if (!this.clock) return [this.score + (this.info.max ? '/' + this.info.max : ' pts'), this.moves + (this.moves === 1 ? ' move' : ' moves')];
    const h = this.z.global(1), m = this.z.global(2); return [(h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h % 24 < 12 ? ' AM' : ' PM'), ''];
  }
  get room() { return this.big ? this.bar[0] || this.info.title || '' : this.z.name(this.own ? this.z.global(0) : this.here); }
  label(o) { // a room's name: its own if it has one, else what the status line calls it
    const n = this.z.name(o).trim(); if (n && !/^[(?<]/.test(n)) return n;
    return o === this.here && this.bar[0] ? this.bar[0].replace(/\s*(\(|, )(on|in|at|under|behind|sitting|standing|lying)\b.*$/i, '').slice(0, 60) || 'Unknown room' : 'Unknown room';
  }
  exit(room, dir) { // what the game data says about an exit: kind and destination
    if (this.big) {
      const k = this.study.dirs[dir], p = k && this.z.prop(room, k); if (!p || p.len < 2) return null; const v = this.z.w(p.at);
      if (this.study.infocom) return { kind: { 2: 'open', 3: 'never', 4: 'rule', 5: 'flag', 6: 'door' }[p.len] || 'never', to: [2, 5, 6].includes(p.len) ? v : 0 };
      return !v || p.len > 2 ? null : this.isRoom(v) ? { kind: 'open', to: v } : { kind: 'rule', to: 0 };
    }
    const n = this.own ? this.study.dirs[dir] : dir, p = n && this.z.prop(room, n); if (!p) return null;
    return { kind: ['', 'open', 'never', 'rule', 'flag', 'door'][p.len] || 'never', to: p.len === 1 || p.len > 3 ? this.z.b(p.at) : 0 };
  }
  moved(obj, dest) {
    if (this.big) {
      if (!this.scout) return; this.scout.moved(obj, this.z.from, dest);
      if (!this.here || (obj !== this.player && obj !== this.z.parent(this.player)) || !this.isRoom(dest) || dest === this.here || this.isRoom(obj)) return;
      this.link(dest); this.here = dest; this.hops++; return;
    }
    if (this.own) { // an unknown game's traveler is whatever moves together with the current location
      if (!this.isRoom(dest)) return;
      this.last = { obj, dest };
      if (this.z.global(0) === dest && this.here !== dest) this.hop(obj, dest);
      return;
    }
    if (!this.here) return;
    if (obj !== this.player && !(obj === this.z.parent(this.player) && !this.isRoom(obj))) return;
    if (!this.isRoom(dest)) return;
    const a = this.here, d = this.dir, e = DIRS[d] && this.exit(a, d);
    const matches = e && (e.to === dest || e.kind === 'rule');
    if (dest === a && !(e && e.to === a)) return;
    this.atlas.visit(dest, this.z.name(dest), a, matches ? d : 0, obj !== this.player);
    this.here = dest; this.hops++;
  }
  placed(o) { if (this.own && this.last && this.last.dest === o && this.here !== o) this.hop(this.last.obj, o); }
  hop(obj, dest) {
    if (!this.player) this.player = obj;
    this.last = null;
    if (!this.here) return; // still setting up
    this.link(dest); this.here = dest; this.hops++;
  }
  link(dest) { // which way was that, in a game whose source we have not read
    const a = this.here, t = this.dir; if (this.big && t) this.scout.exit(a, dest, t);
    const te = DIRS[t] && this.exit(a, t); let d = 0;
    if (te && (te.to === dest || te.kind === 'rule')) d = t;
    else for (let k = 31; k >= 14 && !d; k--) { const e = this.exit(a, k); if (e && e.to === dest) d = k; }
    if (!d && t && !this.study.infocom) d = t;
    const walked = t || /\b(go|walk|run|enter|exit|leave|climb|board|ride|jump|follow|cross|swim|stand|out|in)\b/.test(this.line || '');
    this.atlas.visit(dest, this.big ? this.label(dest) : this.z.name(dest), a, d, !d && walked);
  }
  sync() {
    const h = this.where();
    if (h && h !== this.here) {
      if (this.own && this.here && this.line) this.link(h);
      else if (!this.atlas.rooms[h]) this.atlas.visit(h, this.big ? this.label(h) : this.z.name(h), this.here, 0, false);
      this.here = h;
    }
    if (this.big && !h) this.here = 0;
    if (this.big && h && /^(Unknown room|Darkness|In the dark)$/i.test(this.atlas.rooms[h]?.n)) this.atlas.rename(h, this.label(h));
    this.track();
  }
  say(d) { // some vocabularies know only NE, not NORTHEAST
    return [DIRS[d][0], ...Object.keys(DIR_WORDS).filter(w => DIR_WORDS[w] === +d && w.length < 3)].find(w => this.z.lookup(w)) || DIRS[d][0];
  }
  held() { return (this.player ? this.z.children(this.player) : []).filter(o => this.z.name(o)); }
  track() { // remember where the player puts things down, until they are seen to be gone
    const now = this.held(), L = this.atlas.left;
    for (const o of this.carried || []) if (!now.includes(o) && this.z.parent(o) === this.here) L[o] = [this.z.name(o), this.here];
    for (const o in L) if (now.includes(+o) || (L[o][1] === this.here && this.z.parent(+o) !== this.here)) delete L[o];
    this.carried = now;
  }
  send(line) {
    this.undos.push({ s: this.z.snapshot(), line }); if (this.undos.length > 250) this.undos.shift();
    const a = this.here; this.hops = 0; this.last = null; this.line = line;
    this.typed = line.split(/[.,]|\bthen\b/).map(c => DIR_WORDS[c.trim().replace(/^(go|walk|run) (to )?(the )?/, '')]).filter(Boolean);
    let st; if (this.big) this.scout.begin();
    try { st = this.z.send(line); }
    catch (e) { this.undo(); this.ended = this.z.state === 'quit' ? 'quit' : ''; return null; } // original game bug: take the turn back
    if (st === 'restart') { const out = this.z.takeOutput(); return out + this.start(); }
    if (this.big && this.scout.end(this.typed.length === 1 ? this.typed[0] : 0)) { // just learned: put the steps taken so far on the map
      const back = this.scout.boxes[this.scout.player] || [], first = !this.mapped; this.adopt(this.scout.known);
      if (first) for (const [x, y, t] of back) { if (!this.isRoom(x) || !this.isRoom(y)) continue; if (!this.atlas.rooms[x]) this.atlas.visit(x, this.label(x)); this.here = y; this.atlas.visit(y, this.label(y), x, t); }
      this.hops = 1;
    }
    const single = !/[.,]|\bthen\b/.test(line), d = this.dir;
    if (single && a && this.here === a && !this.hops && DIRS[d] && !this.atlas.exits[a + ':' + d]) this.atlas.blocked[a + ':' + d] = 1;
    this.sync(); this.line = '';
    if (st === 'quit') this.ended = 'quit';
    return this.z.takeOutput();
  }
  key(code) { // some later games wait for a single key instead of a line
    const before = this.z.snapshot(); let st;
    try { st = this.z.key(code); } catch { this.z.restore(before); return null; }
    if (st === 'restart') { const out = this.z.takeOutput(); return out + this.start(); }
    if (st === 'quit') this.ended = 'quit';
    return this.z.takeOutput();
  }
  load(s) { this.z.restore(s); this.ended = ''; this.here = 0; this.line = ''; this.carried = null; this.sync(); }
  // Plain exits that simply retrace a walked one (west after going east), if the game really has them.
  back(a) {
    const o = [];
    for (const k in this.atlas.exits) {
      if (this.atlas.exits[k] !== a) continue;
      const [b, d] = k.split(':').map(Number), r = OPPOSITE[d], e = r && this.exit(a, r);
      if (e && e.kind === 'open' && e.to === b && !this.atlas.exits[a + ':' + r]) o.push([r, b]);
    }
    return o;
  }
  route(to) { return this.atlas.route(this.here, to, a => this.back(a)); }
  untried(a) { // always-open exits not walked yet, for the optional hint markers
    const known = new Set(this.atlas.exitsOf(a).concat(this.back(a)).map(e => e[0])), o = [];
    for (let d = 31; d >= 14; d--) { if (d === 19 || d === 18) continue; const e = this.exit(a, d); if (e && e.kind === 'open' && !known.has(d)) o.push(d); }
    return o;
  }
  undo() { const u = this.undos.pop(); if (!u) return null; this.load(u.s); return u.line; }
  save() { return this.z.pack(this.z.snapshot()); }
}
if (typeof module !== 'undefined') module.exports = { Atlas, Game, GAMES, DIRS, DIR_WORDS, OPPOSITE, study };
