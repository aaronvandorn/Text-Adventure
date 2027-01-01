/* The page: story, controls, saves and map drawing. The game itself runs in zmachine.js,
   and the map's knowledge lives in atlas.js. */
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const LS = { get(k) { try { return JSON.parse(localStorage.getItem('zork:' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('zork:' + k, JSON.stringify(v)); } catch {} } };

/* ---------- saves: this browser first, then the viewer's private cloud copy when there is one ---------- */
const store = {
  docs: LS.get('docs') || {}, db: null, path: '', queue: new Map(), busy: false,
  get(k) { const d = this.docs[k]; return d && !d.del ? JSON.parse(d.j) : null; },
  time(k) { return this.docs[k]?.t || 0; },
  keys(prefix) { return Object.keys(this.docs).filter(k => k.startsWith(prefix) && !this.docs[k].del); },
  put(k, v) { this.write(k, { t: Date.now(), j: JSON.stringify(v) }); },
  del(k) { this.write(k, { t: Date.now(), del: 1, j: '' }); },
  write(k, d) { this.docs[k] = d; LS.set('docs', this.docs); this.queue.set(k, d); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 2500); },
  async flush() {
    if (!this.db || this.busy) return;
    this.busy = true;
    for (const [k, d] of [...this.queue]) {
      try { await this.db.doc(this.path + '/' + k).set(d); if (this.queue.get(k) === d) this.queue.delete(k); } catch { break; }
    }
    this.busy = false;
  },
  connected: null,
  async connect() {
    try {
      if (!window.claude?.use) return;
      const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
      const id = db && user && await user.id(); if (!id) return;
      this.path = 'data/users/' + id; tapes.cloud = k => db.doc('data/users/' + id + '/lists/tapes/' + k);
      const snap = await db.collection(this.path).get(); let fresh = [];
      for (const s of snap.docs) { const d = s.data(); if (d && d.t > this.time(s.id)) { this.docs[s.id] = { ...d }; fresh.push(s.id); } }
      const there = Object.fromEntries(snap.docs.map(s => [s.id, s.data()?.t || 0]));
      for (const k in this.docs) if (this.docs[k].t > (there[k] || 0)) this.queue.set(k, this.docs[k]);
      this.db = db; if (fresh.length) { LS.set('docs', this.docs); arrived(fresh); }
      this.flush();
    } catch {}
  },
};
document.addEventListener('visibilitychange', () => document.hidden && store.flush());

/* ---------- blank tapes: game files the player brings. They never become part of this page. ---------- */
const tapes = {
  cloud: null, mem: new Map(),
  idb(mode, run) { // one request against the browser's file store
    return new Promise((ok, no) => {
      const o = indexedDB.open('zork-tapes', 1); o.onupgradeneeded = () => o.result.createObjectStore('files'); o.onerror = () => no(o.error);
      o.onsuccess = () => { const q = run(o.result.transaction('files', mode).objectStore('files')); q.onsuccess = () => { ok(q.result); o.result.close(); }; q.onerror = () => no(q.error); };
    });
  },
  async put(id, bytes) {
    this.mem.set(id, bytes); let kept = false;
    try { await this.idb('readwrite', s => s.put(bytes, id)); kept = true; } catch {}
    await this.upload(id, bytes); return kept || !!this.cloud;
  },
  async upload(id, bytes) {
    if (!this.cloud) return;
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const b = btoa(s), part = 180000, n = Math.ceil(b.length / part); // one saved document holds at most 256 KB
    try { for (let i = n - 1; i >= 0; i--) await this.cloud(id + (i ? '-' + i : '')).set(i ? { b: b.slice(i * part, (i + 1) * part) } : { b: b.slice(0, part), n }); store.put('tape-' + id, { ...store.get('tape-' + id), up: 1 }); } catch {}
  },
  async get(id) {
    if (this.mem.has(id)) return this.mem.get(id);
    let b = null; try { b = await this.idb('readonly', s => s.get(id)); } catch {}
    if (!b) { // first time on this device: wait for the private cloud copy
      await Promise.race([store.connected, new Promise(r => setTimeout(r, 12000))]);
      const d = this.cloud && (await this.cloud(id).get()).data(); if (!d) throw Error('missing');
      let all = d.b; for (let i = 1; i < (d.n || 1); i++) all += (await this.cloud(id + '-' + i).get()).data().b;
      b = Uint8Array.from(atob(all), c => c.charCodeAt(0)); this.idb('readwrite', s => s.put(b, id)).catch(() => {});
    }
    this.mem.set(id, b); return b;
  },
  async remove(id) {
    for (const k of store.keys('g' + id + '-')) store.del(k);
    store.del('tape-' + id); this.mem.delete(id); if (LS.get('last') === id) LS.set('last', 0);
    try { await this.idb('readwrite', s => s.delete(id)); } catch {} try { if (this.cloud) for (let i = 0, n = Math.min(8, (await this.cloud(id).get()).data()?.n || 1); i < n; i++) await this.cloud(id + (i ? '-' + i : '')).delete(); } catch {}
  },
  async sync() { for (const k of store.keys('tape-')) if (!store.get(k).up) { const id = k.slice(5); try { await this.upload(id, await this.get(id)); } catch {} } },
};
// Just enough zip: the artifact can save .zip but not .z3, and people often have games zipped
function zipOne(name, data) {
  const crc = d => { let c = -1; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const n = new TextEncoder().encode(name), le = (v, k) => Array.from({ length: k }, (_, i) => Math.floor(v / 256 ** i) & 255), L = data.length;
  const info = [...le(20, 2), 0, 0, 0, 0, 0, 0, 0x21, 0x54, ...le(crc(data), 4), ...le(L, 4), ...le(L, 4), ...le(n.length, 2), 0, 0];
  const head = [0x50, 0x4b, 3, 4, ...info, ...n], dir = [0x50, 0x4b, 1, 2, 20, 0, ...info, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...n];
  return new Blob([new Uint8Array(head), data, new Uint8Array([...dir, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, ...le(dir.length, 4), ...le(head.length + L, 4), 0, 0])]);
}
async function unzipGame(buf) { // the first file inside that looks like a game or a project
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.length); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('That zip file is damaged.');
  for (let i = 0, at = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); i < n && v.getUint32(at, true) === 0x02014b50; i++) {
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), full = v.getUint32(at + 24, true), nl = v.getUint16(at + 28, true), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nl)), h = v.getUint32(at + 42, true);
    at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!/\.(z[1-8]|dat|zblorb|zlb|json)$/i.test(name) || full > 4e6) continue;
    const s = h + 30 + v.getUint16(h + 26, true) + v.getUint16(h + 28, true), raw = b.slice(s, s + size);
    const out = how === 0 ? raw : how === 8 ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : null;
    if (out) return new File([out], name.split('/').pop());
  }
  throw Error('There is no game file in that zip.');
}
// Find the story inside whatever file was picked, or say plainly why it cannot be played.
function readTape(buf) {
  let b = new Uint8Array(buf); const str = (a, n) => String.fromCharCode(...b.subarray(a, a + n)), u32 = a => b[a] * 16777216 + (b[a + 1] << 16) + (b[a + 2] << 8) + b[a + 3];
  if (str(0, 4) === 'FORM' && str(8, 4) === 'IFRS') { // a Blorb package
    let at = 12, found = null; while (at + 8 <= b.length) { const n = u32(at + 4); if (str(at, 4) === 'ZCOD') { found = b.slice(at + 8, at + 8 + n); break; } at += 8 + n + (n & 1); }
    if (!found) throw Error('That package has no Z-machine game in it.'); b = found;
  }
  const w = a => (b[a] << 8) | b[a + 1];
  const size = w(26) * (b[0] < 4 ? 2 : b[0] < 6 ? 4 : 8);
  if (b.length < 1024 || b[0] < 1 || b[0] > 8 || w(14) < 64 || w(14) > b.length || w(8) > b.length || !/^[\x20-\x7e\0]{6}$/.test(str(18, 6))) throw Error('That does not look like an Infocom-style game file.');
  if (b[0] === 6) throw Error('That is one of the graphical games (version 6), which this deck can’t play.');
  if (b[0] < 3) throw Error('That game uses version ' + b[0] + ', an early format this deck can’t play. Later releases of the same game usually work.');
  if (size > b.length) throw Error('That file is cut short, so part of the game is missing.');
  if (size) b = b.slice(0, size);
  let sum = 0; for (let i = 64; i < b.length; i++) sum = (sum + b[i]) & 65535;
  return { bytes: b, damaged: !!size && sum !== w(28), id: 'u' + w(2) + 'x' + str(18, 6).replace(/[^A-Za-z0-9]/g, '_') + 'x' + sum.toString(16) };
}
function intro(g) { let out = g.start(); for (let i = 0; i < 4 && g.z.state === 'key' && !/copyright|\(c\)|interactive/i.test(out); i++) out += '\n' + (g.key(32) || ''); return ZS.strip(out); }
function guessTitle(bytes, file) {
  const name = cap(file.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled');
  try {
    const g = new Game('u', bytes, new Atlas(), ZMachine, { info: {} }), L = intro(g).split('\n').map(s => s.trim()).filter(Boolean);
    // Usually the line just above the "interactive fiction" and copyright lines
    const i = L.findIndex(s => /^copyright|\(c\)|interactive (fiction|story|mystery|fantasy|horror)|interlogic/i.test(s));
    const legal = s => /^(an? )?(infocom )?inter(active|logic)|^copyright|\(c\)/i.test(s);
    const line = (i >= 0 && !legal(L[i]) ? L[i] : L.slice(0, Math.max(0, i)).reverse().find(s => !legal(s))) || '';
    let t = line.split(/:\s*(?=.*inter(?:active|logic))/i)[0].replace(/^"|"$/g, '').trim();
    if (t.length < 3 || t.length > 45 || /[.?>!]$/.test(t)) return name;
    if (t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(/ (Of|The|To|And|A|In)(?= )/g, m => m.toLowerCase());
    return t;
  } catch { return name; }
}
let pending = null, ahead = null; // ahead: the spot a rewind left behind, until the next move
async function picked(file) {
  if (!file) return;
  if (file.size < 2e7) { const h = new Uint8Array(await file.slice(0, 2).arrayBuffer()); if (h[0] === 80 && h[1] === 75) try { file = await unzipGame(await file.arrayBuffer()); } catch (e) { return toast(e.message); } }
  if (/\.json$/i.test(file.name) || file.type === 'application/json') { try { return Author.open(Author.clean(JSON.parse(await file.text()))); } catch { return toast('That is not a project file from this page'); } }
  let t; try { if (file.size > 4e6) throw Error('That file is too big to be one of these games.'); t = readTape(await file.arrayBuffer()); } catch (e) { return dialog(`<h2>That tape won’t play</h2><p>${esc(e.message)}</p><div class="row"><button class="btn go" data-do="pick">Pick another file</button><button class="btn" data-do="close">Close</button></div>`); }
  const old = store.get('tape-' + t.id); if (old) { await tapes.put(t.id, t.bytes); return open(t.id); }
  pending = { ...t, title: guessTitle(t.bytes, file.name) };
  dialog(`<h2>Label this tape</h2>${t.damaged ? '<p>This copy fails its own checksum, so it may be damaged or modified. It might not run properly.</p>' : ''}
   <form class="row" id="tapeform"><input id="tapename" aria-label="Title" maxlength="40" value="${esc(pending.title)}"><button class="btn go">Play</button></form>
   <p>The file stays in this browser and, when you are signed in, in your own private saves. It is not added to the page, so nobody you share the page with gets it.</p>`);
}

/* ---------- state ---------- */
let game = null, turns = [], armed = '', history = [], hist = 0, played = false, travelling = false;
const prefs = Object.assign({ scheme: 'light', size: 15, face: 'mono', hints: false }, LS.get('prefs'));
const view = { z: 0, x: 0, y: 0, s: 1, sel: 0, arrange: false };
const K = k => 'g' + game.id + '-' + k;
let toastTimer;
function toast(s) { $('toast').textContent = s; $('toast').className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').className = '', 2200); }
function applyPrefs() {
  document.documentElement.dataset.scheme = prefs.scheme;
  $('log').style.setProperty('--size', prefs.size + 'px'); $('log').dataset.face = prefs.face;
  for (const b of document.querySelectorAll('[data-do=scheme]')) b.textContent = prefs.scheme === 'dark' ? 'Light' : 'Dark';
  LS.set('prefs', prefs);
}

/* ---------- loading a tape ---------- */
function story(id) {
  if (!GAMES[id]) return tapes.get(id);
  const bytes = () => Uint8Array.from(atob(window.STORY[id]), c => c.charCodeAt(0));
  if (window.STORY?.[id]) return Promise.resolve(bytes());
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'story' + id + '.js'; s.onload = () => ok(bytes()); s.onerror = no; document.body.append(s); });
}
async function open(id, fresh) {
  let data; try { data = await story(id); } catch { drawShelf(); $('shelf').hidden = false; return toast(GAMES[id] ? 'That tape did not load. Check your connection and try again.' : 'The game file is not on this device. Load it again to carry on.'); }
  const info = GAMES[id] || store.get('tape-' + id) || { title: 'Untitled' };
  document.body.classList.remove('draft');
  game = new Game(id, data, new Atlas(store.get('g' + id + '-atlas')), ZMachine, { info });
  const auto = !fresh && store.get(K('auto')); let first;
  try { first = game.start(); } catch { game = null; drawShelf(); $('shelf').hidden = false; return toast('That file would not start. It may be damaged.'); }
  turns = []; played = false; LS.set('last', id);
  if (auto) {
    try { game.load(game.z.unpack(auto.st)); turns = auto.turns; game.undos = (auto.undos || []).map(u => ({ s: game.z.unpack(u.s), p: u.s, line: u.line })); }
    catch { game.start(); turns = [{ out: first }]; }
  } else turns = [{ out: first }];
  begin();
}
// A story from the editor, always played fresh so it matches the latest edits
function playDraft(bytes, title) {
  for (const k of store.keys('gdraft-')) store.del(k);
  game = new Game('draft', bytes, new Atlas(), ZMachine, { info: { title } }); game.draft = true;
  turns = [{ out: game.start() }]; played = false; begin(); document.body.classList.add('draft'); $('gname').textContent = 'Edit';
}
function begin() {
  ahead = null;
  game.authored = String.fromCharCode(...game.z.orig.subarray(56, 64)) === 'TAPEDECK';
  document.body.classList.toggle('choicey', game.authored && !game.study?.infocom);
  view.sel = 0; history = turns.map(t => t.cmd).filter(Boolean); hist = history.length;
  $('shelf').hidden = true; $('gname').textContent = game.info.title;
  drawLog(); refresh(true); arm('');
  if (game.big && !game.mapped) { const g = game; setTimeout(() => { // walk a hidden copy to learn this game's rooms; if that fails, the map starts once the player has moved about
    if (g !== game || g.mapped || g.undos.length > 3) return; const how = scoutAhead(g.z.orig); if (!how || g !== game || g.mapped) return;
    g.adopt(how); g.sync(); refresh(true); if (played || store.docs[K('auto')]) autosave();
  }, 80); }
}
// As many rewind steps as fit beside the save, up to 60, so rewinding still works after the page is closed
function keepUndos() {
  const out = []; let size = 0;
  for (let i = game.undos.length - 1; i >= 0 && out.length < 60; i--) { const u = game.undos[i]; u.p ||= game.z.pack(u.s); size += JSON.stringify(u.p).length; if (size > 110000) break; out.unshift({ s: u.p, line: u.line }); }
  return out;
}
function autosave() {
  if (game.draft) return;
  store.put(K('auto'), { ...stamp('Where you left off'), turns: turns.slice(-61), undos: keepUndos() });
  store.put(K('atlas'), game.atlas);
}
const progress = s => s.status || 'move ' + s.moves;
function stamp(name) { return { name, room: game.atlas.title(game.here) || game.room, status: game.status.filter(Boolean).join(', '), st: game.save(), last: turns[turns.length - 1]?.out || '' }; }

/* ---------- story text ---------- */
const wordy = line => line.split(/([A-Za-z][A-Za-z'-]*)/).map((w, i) => { const e = i % 2 && game.z.lookup(w); return e && e.flags & 128 && !/^(..?|you|your|him|her|his|its|the|and|can|all|for|with|that|this|them|number)$/i.test(w) ? '<span class="w">' + esc(w) + '</span>' : esc(w); }).join('');
function prose(out) {
  const names = new Set(Object.values(game.atlas.rooms).map(r => r.n)), M = '\ue000-\ue00f';
  const body = out.replace(new RegExp(`[\\s${M}]*>[\\s${M}]*$`), '').replace(new RegExp(`^[\\n${M}]+`), m => m.replace(/\n/g, '')).replace(/\n{4,}/g, '\n\n\n');
  const plain = t => t.split('\n').map(line => { const c = game.authored && /^(\d+)\. (.+)$/.exec(line); return c ? `<button class="choice" data-say="${c[1]}">${esc(c[2])}</button>` : names.has(line.trim()) ? '<b>' + esc(line) + '</b>' : wordy(line); }).join('\n').replace(/<\/button>\n/g, '</button>');
  if (!/[\ue000-\ue011]/.test(body)) return plain(body);
  let style = 0; // later games mark bold, italic, reversed and fixed-width text, and put quotations in boxes
  return body.split(/([\ue000-\ue00f]|\ue010[^\ue011]*\ue011)/).map(t => {
    if (!t) return ''; const c = t.charCodeAt(0);
    if (c === 0xe010) return '<pre class="box">' + esc(ZS.strip(t)) + '</pre>';
    if (c >= 0xe000 && c < 0xe010) { style = c - 0xe000; return ''; }
    let h = plain(t); if (!t.trim()) return h;
    if (style & 8) h = '<span class="fx">' + h + '</span>'; if (style & 4) h = '<i>' + h + '</i>'; if (style & 2) h = '<b>' + h + '</b>'; if (style & 1) h = '<mark>' + h + '</mark>'; return h;
  }).join('');
}
const choiceText = n => [...$('log').querySelectorAll('.turn:last-child .choice')].find(b => b.dataset.say === n)?.textContent;
const retire = () => $('log').querySelectorAll('.turn:not(:last-child) .choice').forEach(b => b.disabled = true);
function turnHTML(t) {
  const died = /\*{3,4}\s+You have died/.test(ZS.strip(t.out));
  return '<div class="turn">' + (t.cmd ? '<div class="cmd">' + esc(t.label || t.cmd) + '</div>' : '') + (t.note ? '<div class="note">' + esc(t.note) + '</div>' : '') +
    (t.out ? '<div class="out">' + prose(t.out) + '</div>' : '') + (died ? '<p><button class="btn" data-do="undo">Undo that turn</button> <button class="btn" data-do="rewind">Rewind further…</button></p>' : '') + '</div>';
}
function drawLog() { $('log').innerHTML = turns.map(turnHTML).join(''); retire(); requestAnimationFrame(() => $('story').scrollTop = 1e9); }
function addTurn(t) {
  turns.push(t); $('log').insertAdjacentHTML('beforeend', turnHTML(t)); retire();
  while ($('log').children.length > 300) $('log').firstChild.remove();
  const el = $('log').lastChild, s = $('story');
  s.scrollTop = el.offsetHeight > s.clientHeight - 30 ? el.offsetTop - s.offsetTop - 8 : 1e9; // long passages start at the top
}

/* ---------- playing ---------- */
function expand(line) { return game.z.words.has('x') ? line : line.replace(/(^|[.,]\s*|\bthen\s+)x(?=\s)/gi, '$1examine'); }
// A later game waiting for one key. What it prints joins the turn already on screen.
function press(code) {
  if (!game || game.z.state !== 'key') return;
  const out = game.key(code); $('cmd').value = ''; if (out === null) return toast('That key crashes the game, so it was ignored.');
  played = true; ahead = null; const t = turns[turns.length - 1], el = $('log').lastChild;
  if (ZS.strip(out).trim()) { const was = el.offsetHeight, s = $('story'); t.out = (t.out || '').replace(/\s*$/, '\n\n') + out; el.outerHTML = turnHTML(t); const now = $('log').lastChild; s.scrollTop = now.offsetHeight - was > s.clientHeight - 30 ? now.offsetTop - s.offsetTop + was - 30 : 1e9; }
  if (game.ended) t.note ||= 'The game has ended. Undo, rewind, load a save, or restart.';
  refresh(true); autosave();
}
function play(raw) {
  if (game?.z.state === 'key') return press(raw ? raw.charCodeAt(0) : 13);
  const line = raw.trim().replace(/\s+/g, ' '); if (!line || !game) return;
  if (history[history.length - 1] !== line) history.push(line); hist = history.length;
  $('cmd').value = ''; arm('');
  const back = /^(?:rewind|undo) (\d+)(?: (?:moves?|turns?|steps?))?$/i.exec(line); if (back) return rewind(+back[1]);
  const ui = { rewind: 'rewind', save: 'qsave', restore: 'menu', load: 'qload', undo: 'undo', restart: 'restart', quit: 'shelf', q: 'shelf', map: 'openmap' }[line.toLowerCase()];
  if (ui) return act[ui]();
  if (game.ended) return toast('The game is over. Undo, rewind, load a save, or restart.');
  step(line);
}
function step(line) {
  const out = game.send(expand(line)); played = true; ahead = null;
  if (out === null) { toast('That command crashes the original game, so it was taken back.'); return null; }
  const label = game.authored ? choiceText(line) : undefined;
  addTurn({ cmd: line, label, room: game.room, out, ...(game.ended ? { note: 'The game has ended. Undo, rewind, load a save, or restart.' } : {}) });
  $('name').querySelectorAll('.reel').forEach(r => r.style.transform = 'rotate(' + turns.length * 120 + 'deg)');
  refresh(true); autosave(); return out;
}
function travel(to) {
  const path = game.route(to); if (!path || !path.length) return;
  document.body.classList.remove('mapopen');
  for (const [d, room] of path) {
    const out = step(game.say(d));
    if (out === null || game.here !== room) { if (room !== path[path.length - 1][1] || game.here !== to) toast('Stopped: the way is blocked.'); return; }
    if (game.here !== to && (game.z.state === 'key' || game.ended)) return toast('Stopped: the game is waiting for you.');
    if (game.here !== to && /pitch black|you have died|nasty-looking|thief|suspicious-looking|robber|wizard/i.test(out)) return toast('Stopped: something is happening here.');
  }
  toast('Arrived: ' + game.atlas.title(to));
}
function rewind(n) {
  const have = game.undos.length; if (!have) return toast('There are no moves to rewind.');
  n = Math.floor(n); if (!(n > 0)) return toast('Choose how many moves to go back.');
  const all = n > have; n = Math.min(n, have);
  ahead ||= { s: game.z.snapshot(), undos: game.undos.slice(), turns: turns.slice(), ended: game.ended };
  const to = game.undos[have - n]; game.undos.length = have - n; game.load(to.s); played = true;
  turns = turns.slice(0, Math.max(0, turns.length - n)); if (!turns.length) turns = [{ note: 'Earlier text is no longer kept.' }];
  drawLog(); refresh(true); arm(''); autosave(); toast('Back ' + n + (n === 1 ? ' move' : ' moves') + (all ? ', as far as it goes' : '') + ': ' + (game.atlas.title(game.here) || game.room));
}
function rewindDialog() {
  const have = game.undos.length, n = Math.min(5, have);
  const at = i => turns[turns.length - 1 - i]?.room, say = i => { const u = game.undos[have - i], t = turns[turns.length - i]; return u.line === 'load' && !t?.cmd ? 'Before loading a save' : 'Before “' + (t?.label || u.line) + '”'; };
  dialog(`<div class="row"><h2 style="flex:1;margin:0">Rewind</h2><button class="btn" data-do="close">Close</button></div>
   ${ahead ? '<div class="row"><button class="btn" data-do="forward">Return to where I was</button></div>' : ''}
   ${have ? `<form class="row" id="rewindform"><button type="button" class="btn" data-by="-1" aria-label="Fewer moves">−</button><input id="rewindn" type="number" inputmode="numeric" min="1" max="${have}" value="${n}" aria-label="Moves to go back" style="flex:0 1 84px;text-align:center"><button type="button" class="btn" data-by="1" aria-label="More moves">+</button><button class="btn go" style="flex:1">Go back</button></form>
   <p>You can go back up to ${have} ${have === 1 ? 'move' : 'moves'}. Or pick a moment:</p>` + Array.from({ length: Math.min(have, 100) }, (_, i) => i + 1).map(i => `<button class="moment" data-back="${i}"><span>${esc(say(i))}<small>${esc(at(i) || '')}</small></span><em>${i}</em></button>`).join('') : '<p>There are no moves to rewind yet.</p>'}`);
}
function loadSave(k) {
  const s = store.get(k); if (!s) return toast('Nothing saved yet.');
  const before = game.z.snapshot();
  try { const st = game.z.unpack(s.st); game.load(st); } catch { game.load(before); return toast('That save could not be read.'); }
  game.undos.push({ s: before, line: 'load' }); played = true; ahead = null;
  addTurn({ room: game.room, note: 'Loaded ' + s.name + ': ' + s.room + ', ' + progress(s), out: s.last }); refresh(true); autosave();
}

/* ---------- controls ---------- */
const PAD = [26, 31, 27, 23, 21, 29, 'look', 30, 'wait', 'again', 24, 28, 25, 22, 20];
$('pad').innerHTML = PAD.map(d => typeof d === 'string' ? `<button data-say="${d}">${d[0].toUpperCase() + d.slice(1)}</button>` : `<button data-dir="${d}" data-say="${DIRS[d][0]}">${DIRS[d][1]}</button>`).join('');
const SAY = ['inventory', 'take all', 'diagnose', 'score', 'verbose', 'brief'];
const VERBS = ['examine', 'take', 'open', 'read', 'drop', 'close', 'move', 'push', 'turn on', 'turn off', 'attack', 'eat', 'look in', 'look under', 'climb'];
const cap = s => s[0].toUpperCase() + s.slice(1);
// In a game whose workings are unknown, offer only things the story has already mentioned
function heldNames() {
  const n = game.held().map(o => game.z.name(o)); if (!game.own) return n;
  const text = turns.map(t => t.out || '').join(' ').toLowerCase(); return n.filter(s => text.includes(s.toLowerCase()));
}
function arm(verb) {
  armed = verb; document.body.classList.toggle('armed', !!verb);
  $('chips').innerHTML = verb
    ? `<button class="btn" data-verb="">✕</button><span>${cap(verb)} what? Tap a word above${game && heldNames().length ? ', or' : ''}</span>` + (game ? heldNames().map(n => `<button class="btn" data-obj="${esc(n)}">${esc(n)}</button>`).join('') : '')
    : `<button class="btn" data-do="rewind">Rewind…</button><button class="btn" data-say="inventory">Inventory</button>` + VERBS.map(v => `<button class="btn" data-verb="${v}">${cap(v)}…</button>`).join('') + SAY.slice(1).map(s => `<button class="btn" data-say="${s}">${cap(s)}</button>`).join('');
  $('chips').scrollLeft = 0;
}
function refresh(follow) {
  $('room').textContent = game.room; [$('score').textContent, $('moves').textContent] = game.status;
  const waiting = game.z.state === 'key'; document.body.classList.toggle('keys', waiting); document.body.classList.toggle('nomap', game.big && !game.mapped); $('cmd').placeholder = waiting ? 'Press any key' : 'What now?';
  let top = game.big ? game.z.view.slice() : [game.z.split ? game.z.upper : ''];
  if (game.big) { while (top.length && !top[0].trim()) top.shift(); const n = top.filter(r => r.trim()).length; if (n < 2 || (!waiting && n < 4)) top.shift(); while (top.length && !top[0].trim()) top.shift(); const pad = Math.min(...top.filter(r => r.trim()).map(r => r.search(/\S/))); top = top.map(r => r.slice(pad)); if (n < 4 && !waiting) top = top.map(r => r.replace(/ {4,}/g, '    ')); }
  const wide = Math.max(1, ...top.map(r => r.length)); $('upper').textContent = top.join('\n').trimEnd(); $('upper').hidden = !$('upper').textContent.trim();
  $('upper').style.fontSize = game.big ? Math.max(7, Math.min(14, ($('story').clientWidth - 34) / wide / .605)) + 'px' : '';
  $('undo').disabled = !game.undos.length; $('qload').disabled = !store.docs[K('q0')] || !!store.docs[K('q0')].del;
  const a = game.atlas, hints = prefs.hints ? new Set(game.untried(game.here)) : new Set(), back = new Map(game.back(game.here));
  for (const b of $('pad').querySelectorAll('[data-dir]')) {
    const d = +b.dataset.dir, to = a.exits[game.here + ':' + d] || back.get(d);
    b.className = to ? 'walked' : a.blocked[game.here + ':' + d] ? 'blocked' : hints.has(d) ? 'hint' : '';
    b.setAttribute('aria-label', DIRS[d][0] + (to ? ', to ' + a.title(to) : b.className === 'blocked' ? ', blocked when tried' : ''));
  }
  if (follow) { view.z = a.rooms[game.here]?.z || 0; view.sel = 0; center(); }
  drawMaps();
}

/* ---------- map ---------- */
const PX = 150, PY = 92, HW = 54, HH = 24;
function wrap(s) { const o = ['']; for (const w of s.split(' ')) { const l = o[o.length - 1]; if (l && (l + ' ' + w).length > 16) o.push(w); else o[o.length - 1] = l ? l + ' ' + w : w; } return o.slice(0, 3); }
function mapSVG(z) {
  const a = game.atlas, R = a.rooms, E = a.exits, done = new Set(); let lines = '', rooms = '', tags = '';
  const at = (r, d) => { const v = DIRS[d]; return [r.x * PX + v[2] * HW, r.y * PY + v[3] * HH, v[2], v[3]]; };
  const planar = d => DIRS[d][2] || DIRS[d][3];
  const tag = (x, y, t) => tags += `<text class="tag" x="${x}" y="${y}">${t}</text>`;
  for (const k in E) {
    const [f, d] = k.split(':').map(Number), t = E[k], A = R[f], B = R[t];
    if (!A || !B || A.z !== z || done.has(k)) continue;
    if (B.z !== z) {
      const arrow = B.z > z ? '▲' : '▼';
      if (planar(d)) { const p = at(A, d); lines += `<path class="e" d="M${p[0]} ${p[1]}l${p[2] * 16} ${p[3] * 14}"/>`; tag(p[0] + p[2] * 24, p[1] + p[3] * 20 + 5, arrow); }
      continue;
    }
    if (!planar(d)) { // a stair, door or rope that stays on this level of the drawing
      const pair = 'n' + Math.min(f, t) + '-' + Math.max(f, t); if (done.has(pair)) continue; done.add(pair);
      lines += `<path class="e dash" d="M${A.x * PX} ${A.y * PY}L${B.x * PX} ${B.y * PY}"/>`; tag(A.x * PX + (B.x - A.x) * PX * .5, A.y * PY + (B.y - A.y) * PY * .5 + 5, DIRS[d][1].toLowerCase()); continue;
    }
    if (f === t) { const p = at(A, d); lines += `<path class="e" d="M${p[0]} ${p[1]}c${p[2] * 26 - p[3] * 14} ${p[3] * 26 + p[2] * 14} ${p[2] * 26 + p[3] * 14} ${p[3] * 26 - p[2] * 14} 0 0"/>`; continue; }
    const o = OPPOSITE[d], backs = a.exitsOf(t).filter(x => x[1] === f && planar(x[0]) && !done.has(t + ':' + x[0])).map(x => x[0]);
    const r = backs.includes(o) ? o : backs[0]; if (r) done.add(t + ':' + r);
    const p = at(A, d), q = at(B, r || o), m = Math.min(34, Math.hypot(p[0] - q[0], p[1] - q[1]) / 3);
    const oneway = !r && (a.blocked[t + ':' + o] || (E[t + ':' + o] && E[t + ':' + o] !== f));
    let bx = 0, by = 0; // bow around rooms that stand between two far-apart ones
    if (A.y === B.y && Math.abs(A.x - B.x) > 1) { for (let x = Math.min(A.x, B.x) + 1; x < Math.max(A.x, B.x); x++) if (a.at(x, A.y, z)) by = PY * .8; }
    if (A.x === B.x && Math.abs(A.y - B.y) > 1) { for (let y = Math.min(A.y, B.y) + 1; y < Math.max(A.y, B.y); y++) if (a.at(A.x, y, z)) bx = PX * .75; }
    lines += `<path class="e"${oneway ? ' marker-end="url(#arr)"' : ''} d="M${p[0]} ${p[1]}C${p[0] + p[2] * m + bx} ${p[1] + p[3] * m + by} ${q[0] + q[2] * m + bx} ${q[1] + q[3] * m + by} ${q[0]} ${q[1]}"/>`;
  }
  for (const k in a.drift) { const [A, B] = k.split(':').map(i => R[i]); if (A && B && A.z === z && B.z === z) lines += `<path class="e dash" d="M${A.x * PX} ${A.y * PY}L${B.x * PX} ${B.y * PY}"/>`; }
  const items = {}; for (const o in a.left) (items[a.left[o][1]] ||= []).push(a.left[o][0]);
  for (const id in R) {
    const r = R[id]; if (r.z !== z) continue;
    const x = r.x * PX, y = r.y * PY, L = wrap(a.title(id)), ex = new Map([...a.exitsOf(+id), ...game.back(+id)]);
    const up = ex.has(23), dn = ex.has(22);
    if (prefs.hints) for (const d of game.untried(+id)) if (planar(d)) { const p = at(r, d); lines += `<path class="e" d="M${p[0]} ${p[1]}l${p[2] * 12} ${p[3] * 11}"/>`; rooms += `<circle class="h" cx="${p[0] + p[2] * 15}" cy="${p[1] + p[3] * 14}" r="4"/>`; }
    rooms += `<g class="r${+id === game.here ? ' here' : ''}${+id === view.sel ? ' sel' : ''}" data-room="${id}"><rect x="${x - HW}" y="${y - HH}" width="${HW * 2}" height="${HH * 2}" rx="6"/>` +
      L.map((t, i) => `<text x="${x}" y="${y + 5 + (i - (L.length - 1) / 2) * 15}">${esc(t)}</text>`).join('') +
      (items[id] || r.note ? `<circle class="item" cx="${x - HW + 3}" cy="${y - HH + 3}" r="6" stroke-width="2"/>` : '') + '</g>';
    if (up) tag(x + HW + 1, y - 6, '▲'); if (dn) tag(x + HW + 1, y + 17, '▼');
  }
  return `<defs><marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8z" fill="var(--muted)"/></marker></defs>${lines}${rooms}${tags}`;
}
function drawMaps() {
  if (!game) return;
  const h = game.atlas.rooms[game.here] || { x: 0, y: 0, z: 0 }, zs = [0, ...Object.values(game.atlas.rooms).map(r => r.z)];
  $('map').innerHTML = '<g id="cam">' + mapSVG(view.z) + '</g>'; place();
  const W = $('miniwrap').clientWidth || 130, s = .62;
  $('mini').innerHTML = `<g transform="translate(${W / 2} 69) scale(${s}) translate(${-h.x * PX} ${-h.y * PY})">${mapSVG(h.z)}</g>`;
  $('level').textContent = view.z === 0 ? 'Level 0' : 'Level ' + (view.z > 0 ? '+' : '−') + Math.abs(view.z);
  document.querySelector('[data-do=lvup]').disabled = view.z >= Math.max(...zs); document.querySelector('[data-do=lvdown]').disabled = view.z <= Math.min(...zs);
  drawInfo();
}
function place() { const b = $('mapbox'); $('cam')?.setAttribute('transform', `translate(${b.clientWidth / 2} ${b.clientHeight / 2}) scale(${view.s}) translate(${-view.x} ${-view.y})`); }
function center() { const r = game.atlas.rooms[view.sel || game.here]; if (r) { view.x = r.x * PX; view.y = r.y * PY; view.z = r.z; } }
function drawInfo() {
  const a = game.atlas, id = view.sel || game.here, r = a.rooms[id];
  if (!r) { $('info').innerHTML = `<p>${a.size ? 'Your position can’t be placed on the map right now.' : 'Nothing mapped yet. Some games don’t track one location the map can follow.'}</p>`; return; }
  if ($('info').contains(document.activeElement) && $('info').dataset.id == id) return;
  const left = Object.values(a.left).filter(x => x[1] === id).map(x => x[0]), path = id === game.here ? null : game.route(id);
  const ex = [...a.exitsOf(id), ...game.back(id)].map(([d, t]) => DIRS[d][0] + ' to ' + a.title(t));
  $('info').dataset.id = id;
  $('info').innerHTML = `<h3>${esc(a.title(id))}</h3><p>${id === game.here ? 'You are here. ' : ''}${ex.length ? 'Known exits: ' + esc(ex.join(', ')) + '. ' : ''}${left.length ? 'You left: ' + esc(left.join(', ')) + '. ' : ''}${a.size === 1 ? '1 room' : a.size + ' rooms'} mapped.</p>
   <div class="row">${id === game.here ? '' : `<button class="btn go" data-go="${id}"${path ? '' : ' disabled'}>${path ? 'Travel here (' + path.length + (path.length === 1 ? ' move)' : ' moves)') : 'No known route'}</button>`}
   <input id="rlabel" aria-label="Room name on the map" placeholder="Rename" value="${esc(r.label || '')}" maxlength="40"><input id="rnote" aria-label="Note" placeholder="Add a note" value="${esc(r.note || '')}" maxlength="200"></div>`;
}
$('info').addEventListener('input', e => { const r = game.atlas.rooms[$('info').dataset.id]; if (!r) return; r[e.target.id === 'rlabel' ? 'label' : 'note'] = e.target.value.trim() || undefined; $('map').innerHTML = '<g id="cam">' + mapSVG(view.z) + '</g>'; place(); store.put(K('atlas'), game.atlas); });
{
  const box = $('mapbox'), pts = new Map(); let drag = null, moved = 0, pinch = 0;
  box.addEventListener('pointerdown', e => {
    if (e.target.closest('#zoom')) return;
    try { box.setPointerCapture(e.pointerId); } catch {}
    pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0;
    drag = e.target.closest('.r')?.dataset.room || null;
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  box.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom(d / (pinch || d)); pinch = d; view.x -= dx / 2 / view.s; view.y -= dy / 2 / view.s; return place(); }
    if (view.arrange && drag) { const g = $('map').querySelector(`[data-room="${drag}"]`), q = g._d || (g._d = [0, 0]); q[0] += dx / view.s; q[1] += dy / view.s; g.setAttribute('transform', `translate(${q[0]} ${q[1]})`); return; }
    view.x -= dx / view.s; view.y -= dy / view.s; place();
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return;
    if (view.arrange && drag && moved > 8) {
      const q = $('map').querySelector(`[data-room="${drag}"]`)?._d, r = game.atlas.rooms[drag];
      if (q) { const x = r.x + Math.round(q[0] / PX), y = r.y + Math.round(q[1] / PY), other = game.atlas.at(x, y, r.z, +drag); if (other) Object.assign(game.atlas.rooms[other], { x: r.x, y: r.y }); r.x = x; r.y = y; store.put(K('atlas'), game.atlas); }
      drawMaps();
    } else if (moved <= 8 && e.type === 'pointerup') { view.sel = drag ? +drag : 0; drawMaps(); }
    drag = null;
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY / 500)); place(); }, { passive: false });
  const sizes = new ResizeObserver(() => { document.body.classList.toggle('wide', innerWidth >= 820); if (game) { place(); } }); sizes.observe(box); sizes.observe(document.body);
}
function zoom(f) { view.s = Math.min(2.2, Math.max(.25, view.s * f)); }

/* ---------- dialogs ---------- */
const dlg = $('dlg');
function dialog(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function menu() {
  if (!game) return;
  const ks = store.keys(K('q')).concat(store.keys(K('s'))).sort((a, b) => store.time(b) - store.time(a));
  dialog(`<div class="row"><h2 style="flex:1;margin:0">${esc(game.info.title)}</h2><button class="btn" data-do="close">Close</button></div>
  <form class="row" id="slotform"><input id="slotname" aria-label="Name for this save" maxlength="50" value="${esc(game.atlas.title(game.here) || game.room)}"><button class="btn go">Save here</button></form>
  ${ks.map(k => { const s = store.get(k); return `<div class="slot"><div>${esc(s.name)}<small>${esc(s.room)}, ${esc(progress(s))}, ${esc(when(store.time(k)))}</small></div><button class="btn" data-load="${esc(k)}">Load</button><button class="btn" data-del="${esc(k)}" aria-label="Delete ${esc(s.name)}">✕</button></div>`; }).join('') || '<p>No saves yet. The game also keeps your place by itself after every move.</p>'}
  <h3>Display</h3><div class="row"><button class="btn" data-do="scheme"></button><button class="btn" data-do="smaller">Smaller text</button><button class="btn" data-do="larger">Larger text</button><button class="btn" data-do="face">${prefs.face === 'mono' ? 'Book type' : 'Terminal type'}</button></div>
  ${game.big && !game.mapped ? '' : '<h3>Map</h3>'}<div class="row"${game.big && !game.mapped ? ' hidden' : ''}><button class="btn" data-do="hints">${prefs.hints ? 'Hide' : 'Show'} untried exits</button></div>
  <h3>Game</h3><div class="row"><button class="btn" data-do="rewind">Rewind…</button><button class="btn" data-do="restart">Restart</button><button class="btn" data-do="copy">Copy transcript</button><button class="btn" data-do="shelf">Change tape</button><button class="btn" data-do="about">About</button></div>
  <h3>Keyboard</h3><p>Up and down recall commands. Ctrl+S saves. Type “rewind 5” to go back five moves. With an empty line, Ctrl+Z undoes and the number pad walks. “x” means examine.</p>`);
  applyPrefs();
}
const act = {
  scheme() { prefs.scheme = prefs.scheme === 'dark' ? 'light' : 'dark'; applyPrefs(); },
  smaller() { prefs.size = Math.max(13, prefs.size - 1); applyPrefs(); }, larger() { prefs.size = Math.min(24, prefs.size + 1); applyPrefs(); },
  face() { prefs.face = prefs.face === 'mono' ? 'book' : 'mono'; applyPrefs(); menu(); },
  hints() { prefs.hints = !prefs.hints; applyPrefs(); refresh(); menu(); },
  close() { dlg.close(); }, menu,
  pick() { if (dlg.open) dlg.close(); $('file').value = ''; $('file').click(); },
  shelf() { dlg.close?.(); if (game?.draft && $('shelf').hidden) { game = null; return Author.show(); } drawShelf(); $('shelf').hidden = false; },
  rewind() { if (game) rewindDialog(); },
  forward() { if (!ahead) return; const a = ahead; dlg.close(); game.load(a.s); game.undos = a.undos; game.ended = a.ended; turns = a.turns; ahead = null; drawLog(); refresh(true); arm(''); autosave(); toast('Back where you were'); },
  undo() {
    const line = game.undo(); if (line === null) return toast('Nothing to undo.');
    ahead = null;
    turns.pop(); if (!turns.length) turns = [{ note: 'Earlier text is no longer kept.' }];
    drawLog(); refresh(true); autosave(); toast('Took back: ' + line);
  },
  qsave() {
    for (let i = 2; i > 0; i--) { const d = store.docs[K('q' + (i - 1))]; if (d && !d.del) { const s = JSON.parse(d.j); s.name = i === 1 ? 'Previous quick save' : 'Older quick save'; store.write(K('q' + i), { t: d.t, j: JSON.stringify(s) }); } }
    store.put(K('q0'), stamp('Quick save')); refresh(); toast('Saved: ' + (game.atlas.title(game.here) || game.room));
  },
  qload() { loadSave(K('q0')); },
  restart() { dialog(`<h2>Restart ${esc(game.info.title)}?</h2><p>Your current place is kept as a save, in case you want it back.</p><div class="row"><button class="btn go" data-do="again1">Keep my map</button><button class="btn" data-do="again0">Blank map</button><button class="btn" data-do="close">Cancel</button></div>`); },
  again1() { restart(true); }, again0() { restart(false); },
  openmap() { if (game?.big && !game.mapped) return toast('The map starts once you’ve moved around a little.'); document.body.classList.add('mapopen'); $('cmd').blur(); view.sel = 0; center(); drawMaps(); }, closemap() { document.body.classList.remove('mapopen'); },
  lvup() { view.z++; view.sel = 0; drawMaps(); }, lvdown() { view.z--; view.sel = 0; drawMaps(); },
  arrange() { view.arrange = !view.arrange; $('arrange').setAttribute('aria-pressed', view.arrange); $('arrange').classList.toggle('go', view.arrange); toast(view.arrange ? 'Drag rooms to move them' : 'Rooms locked'); },
  zin() { zoom(1.3); place(); }, zout() { zoom(1 / 1.3); place(); }, center() { view.sel = 0; center(); drawMaps(); },
  async copy() { try { await navigator.clipboard.writeText(turns.map(t => (t.cmd ? '> ' + t.cmd + '\n' : '') + (t.note ? t.note + '\n' : '') + ZS.strip(t.out).replace(/\s*>\s*$/, '')).join('\n\n')); toast('Transcript copied'); } catch { toast('Copying is blocked here'); } },
  about() {
    dialog(`<div class="row"><h2 style="flex:1;margin:0">About</h2><button class="btn" data-do="close">Close</button></div>
    <p>Zork was written by Marc Blank, Dave Lebling, Bruce Daniels and Tim Anderson, and published by Infocom. This page runs the unmodified compiled files from the open-source release of <a href="https://github.com/historicalsource/zork1">Zork I</a>, <a href="https://github.com/historicalsource/zork2">Zork II</a> and <a href="https://github.com/historicalsource/zork3">Zork III</a>, <a href="https://opensource.microsoft.com/blog/2025/11/20/preserving-code-that-shaped-generations-zork-i-ii-and-iii-go-open-source/">announced by Microsoft</a> in November 2025. The player, map and artwork are new. The blank tape plays your own copies of other Z-machine games (versions 3, 4, 5, 7 and 8); none are included, because only the Zork trilogy has been released under an open license. This is an unofficial page; the Zork name and trademark belong to their owners.</p>
    <p>Saves stay in this browser. When you are signed in, a private copy also follows you to your other devices.</p><h3>License for the games</h3>
    <pre>MIT License

Copyright (c) 2025 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.</pre>`);
  },
};
async function restart(keep) {
  dlg.close(); const id = game.id;
  if (game.undos.length) store.put(K('s' + Date.now()), stamp('Before restart'));
  if (!keep) store.put(K('atlas'), new Atlas());
  await open(id, true); autosave();
}
addEventListener('click', e => {
  if (e.target.closest('#author,[data-a]')) return; // the editor handles its own
  const b = e.target.closest('button,.w'); if (!b) return; const d = b.dataset;
  if (b.classList.contains('w')) { if (armed) return play(armed + ' ' + b.textContent.toLowerCase()); const c = $('cmd'); c.value = (c.value.trimEnd() + ' ' + b.textContent.toLowerCase()).trimStart() + ' '; return; }
  if (d.do) act[d.do]();
  else if (d.dir) play(game.say(d.dir));
  else if (d.back) { dlg.close(); rewind(+d.back); }
  else if (d.by) { const i = $('rewindn'); i.value = Math.max(1, Math.min(+i.max, (+i.value || 0) + +d.by)); }
  else if (d.key) press(+d.key);
  else if (d.say) play(d.say);
  else if ('verb' in d) { arm(d.verb); $('cmd').value = d.verb ? d.verb + ' ' : ''; }
  else if (d.obj) play(armed + ' ' + d.obj);
  else if (d.go) travel(+d.go);
  else if (d.load) { dlg.close(); loadSave(d.load); }
  else if (d.del) { store.del(d.del); refresh(); menu(); }
  else if (d.tape) open(GAMES[d.tape] ? +d.tape : d.tape);
  else if (d.edit) editTape(d.edit);
  else if (d.eject) { tapes.remove(d.eject).then(drawShelf); dlg.close(); toast('Tape removed'); }
});
addEventListener('submit', e => {
  e.preventDefault(); if (e.target.closest('#author')) return;
  if (e.target.id === 'tapeform' && pending) {
    const p = pending, title = $('tapename').value.trim() || p.title; pending = null; dlg.close();
    store.put('tape-' + p.id, { title }); tapes.put(p.id, p.bytes).then(ok => ok || toast('This browser can’t keep files, so the tape lasts until you close the page')); open(p.id);
  }
  if (e.target.id === 'renameform') { const k = 'tape-' + e.target.dataset.id; store.put(k, { ...store.get(k), title: $('tapename').value.trim() || store.get(k).title }); dlg.close(); drawShelf(); }
  if (e.target.id === 'rewindform') { const n = +$('rewindn').value; dlg.close(); rewind(n); }
  if (e.target.id === 'form') play($('cmd').value);
  if (e.target.id === 'slotform') { const s = stamp($('slotname').value.trim() || game.room); store.put(K('s' + Date.now()), s); dlg.close(); toast('Saved: ' + s.name); }
});
// Keep the newest text in view when the keyboard or the compass changes the room there is
let stick = true;
$('story').addEventListener('scroll', () => { const s = $('story'); if (s.clientHeight === s._h) stick = s.scrollHeight - s.scrollTop - s.clientHeight < 40; }, { passive: true });
const fit = new ResizeObserver(() => { const s = $('story'); if (stick && s._h) s.scrollTop = 1e9; s._h = s.clientHeight; }); fit.observe($('story'));
$('cmd').addEventListener('input', () => {
  if (game?.z.state === 'key') { const v = $('cmd').value; return v ? press(v.charCodeAt(v.length - 1)) : 0; }
  if (armed && !$('cmd').value.startsWith(armed)) arm(''); });
$('cmd').addEventListener('focus', () => { if (matchMedia('(pointer:coarse)').matches) document.body.classList.add('typing'); requestAnimationFrame(() => $('story').scrollTop = 1e9); });
$('cmd').addEventListener('blur', () => setTimeout(() => document.activeElement !== $('cmd') && document.body.classList.remove('typing'), 150));
addEventListener('keydown', e => {
  if (!game || !$('shelf').hidden || !$('author').hidden || dlg.open) return;
  const c = $('cmd'), mod = e.ctrlKey || e.metaKey, other = /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement !== c;
  if (mod && e.key === 's') { e.preventDefault(); return act.qsave(); }
  if (other) return;
  if (game.z.state === 'key' && !mod && !e.altKey && !(document.activeElement?.tagName === 'BUTTON' && /^(Enter| )$/.test(e.key))) { const k = ZS.KEYS[e.key] || (e.key.length === 1 ? e.key.charCodeAt(0) : 0); if (k) { e.preventDefault(); return press(k); } }
  if (mod && e.key === 'z' && !c.value) { e.preventDefault(); return act.undo(); }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { if (document.activeElement !== c) return; e.preventDefault(); hist = Math.max(0, Math.min(history.length, hist + (e.key === 'ArrowUp' ? -1 : 1))); c.value = history[hist] || ''; return; }
  const n = /^Numpad([1-9])$/.exec(e.code);
  if (n && !c.value && !mod) { e.preventDefault(); return play(['', 'southwest', 'south', 'southeast', 'west', 'look', 'east', 'northwest', 'north', 'northeast'][n[1]]); }
  if (e.key === 'Escape') { act.closemap(); arm(''); c.value = ''; return; }
  if (e.key.length === 1 && !mod && !e.altKey && e.key !== ' ' && document.activeElement !== c) c.focus();
});
// iOS keeps the page at full height under its keyboard, so follow the visible part instead
visualViewport?.addEventListener('resize', () => { if (visualViewport.scale === 1) document.body.style.height = visualViewport.height + 'px'; });

/* ---------- shelf ---------- */
const ART = {
  1: `<rect width="300" height="118" fill="#9cc9e6"/><circle cx="246" cy="30" r="15" fill="#fbe7a1"/><path d="M0 74Q60 48 130 66T300 56V118H0z" fill="#6ba36c"/><g fill="#2f6b4f"><path d="M18 88l16-52 16 52zM44 92l13-42 13 42zM244 86l15-48 15 48zM268 92l16-56 16 56z"/></g><path d="M0 84Q150 70 300 84V118H0z" fill="#8cbf6a"/><path d="M112 50l42-24 42 24v40h-84z" fill="#fbfaf5"/><path d="M154 26l42 24v40h-42z" fill="#dfe3e6"/><path d="M104 54l50-30 50 30-5 5-45-27-45 27z" fill="#8c4a3a"/><path d="M144 62h20v28h-20z" fill="#7b5539"/><path d="M140 67h28v5h-28zM140 78h28v5h-28z" fill="#c99a63"/><path d="M120 62h14v13h-14zM174 62h14v13h-14z" fill="#35506b"/><path d="M78 74h3v20h-3z" fill="#6d4f38"/><path d="M70 66q0-7 7-7h12v14H70z" fill="#3b76b3"/><path d="M88 60h2v-8h6v4h-4v4z" fill="#c0392b"/>`,
  2: `<rect width="300" height="118" fill="#4a3a6b"/><path d="M0 64h300v54H0z" fill="#7d4a7a"/><circle cx="52" cy="26" r="9" fill="#f6e6c2"/><path d="M78 118L134 42h36l58 76z" fill="#37263f"/><path d="M134 42h36l58 76h-52z" fill="#25182d"/><path d="M134 42q18 9 36 0l-4 10-8-3-5 22-7-20-8 2z" fill="#ff8a3d"/><path d="M140 40q-16-22 8-30 6 10 18 6 12 12-4 24z" fill="#c9a7b8" opacity=".55"/><path d="M0 100q70-16 150 0t150-4v22H0z" fill="#1d1324"/><path d="M226 52c-18-14-14-40 8-40s26 26 8 40l-4 8h-8z" fill="#e2574c"/><path d="M234 12c-7 10-7 30-3 48h6c4-18 4-38-3-48z" fill="#f4c95d"/><path d="M230 60l1 8M238 60l-1 8" stroke="#e8d8b0"/><path d="M228 68h12v8h-12z" fill="#b98a55"/>`,
  3: `<rect width="300" height="118" fill="#123b45"/><path d="M0 0h300v34Q220 52 150 34T0 42z" fill="#0b2229"/><path d="M40 0l10 34L60 0zM96 0l7 26 8-26zM206 0l8 32 9-32zM262 0l7 24 8-24z" fill="#081a20"/><path d="M0 76h300v42H0z" fill="#1f6b73"/><path d="M150 84h110M176 94h98M140 104h70" stroke="#6fc1b4" stroke-width="2" opacity=".6"/><g fill="#8a7a66"><path d="M0 44h34v10H0zM0 54h54v11H0zM0 65h76v12H0zM0 77h98v13H0zM0 90h118v28H0z"/></g><path d="M34 44v10h20v11h22v12h22v13h20v28" fill="none" stroke="#c7b495" stroke-width="2"/><path d="M196 80h62l-10 15h-44z" fill="#6d3f2a"/><path d="M225 80V42" stroke="#d8c7a0" stroke-width="3"/><path d="M228 44q26 10 22 32h-22z" fill="#e8dcc0"/><path d="M222 48q-18 10-16 28h16z" fill="#c9543f"/><path d="M58 32h10v4h-10zM56 38h14v14H56z" fill="#f2c94c"/><circle cx="63" cy="45" r="16" fill="#f8e39a" opacity=".28"/>`,
};
// Tapes the player adds get a handwritten-style label; the blank one invites a file
function label(title) {
  const L = ['']; for (const w of title.split(/\s+/)) { const l = L[L.length - 1]; if (l && (l + ' ' + w).length > 17) L.push(w); else L[L.length - 1] = l ? l + ' ' + w : w; }
  const n = L.slice(0, 3), size = Math.min(36, 480 / Math.max(...n.map(s => s.length)));
  return `<rect width="300" height="118" fill="#f4efe2"/><path d="M0 34h300M0 62h300M0 90h300" stroke="#b9cbd8"/><path d="M0 0h300v10H0z" fill="#c0392b"/>` + n.map((t, i) => `<text x="150" y="${70 + (i - (n.length - 1) / 2) * 34}" fill="#26324a" text-anchor="middle" style="font:800 ${size}px var(--display)">${esc(t)}</text>`).join('');
}
const BLANK = `<rect width="300" height="118" fill="#f4efe2"/><path d="M0 34h300M0 62h300M0 90h300" stroke="#b9cbd8"/><path d="M0 0h300v10H0z" fill="#8a94a0"/><path d="M150 40v44M128 62h44" stroke="#3b76b3" stroke-width="7" stroke-linecap="round"/>`;
function cassette(id, meta) {
  const g = meta ? { title: '', max: 0 } : GAMES[id], c = meta ? (id ? '#3f4f63' : '#5d6670') : ['', '#2f5f8f', '#6b3a62', '#1b5b60'][id];
  const reel = x => `<circle cx="${x}" cy="153" r="15" fill="#f4f1e8"/><circle cx="${x}" cy="153" r="7" fill="#23272c"/>${[0, 60, 120, 180, 240, 300].map(a => `<path d="M${x - 1.5} 139h3v6h-3z" fill="#23272c" transform="rotate(${a} ${x} 153)"/>`).join('')}`;
  return `<svg viewBox="0 0 340 226" aria-hidden="true"><rect x="2" y="2" width="336" height="222" rx="14" fill="#2b3036"/><path d="M16 2h308a14 14 0 0 1 14 14v6H2v-6A14 14 0 0 1 16 2z" fill="#454c54"/><svg x="20" y="18" width="300" height="118" viewBox="0 0 300 118">${meta ? (id ? label(meta.title) : BLANK) : ART[id]}</svg><path d="M20 126h300v56H20z" fill="${c}"/><rect x="100" y="131" width="140" height="44" rx="22" fill="#15181b"/><path d="M146 138h48v30h-48z" fill="#5a4030"/>${reel(124)}${reel(216)}<text x="32" y="161" fill="#fff" style="font:800 27px var(--display)">${g.title.slice(5)}</text><text x="308" y="160" fill="#fff" text-anchor="end" style="font:600 17px var(--ui)">${g.max ? g.max + ' pts' : ''}</text><path d="M76 224l10-30h168l10 30z" fill="#3a4148"/><g fill="#15181b"><circle cx="112" cy="210" r="6"/><circle cx="228" cy="210" r="6"/><circle cx="14" cy="212" r="4"/><circle cx="326" cy="212" r="4"/></g></svg>`;
}
function drawShelf() {
  const place = id => { const s = store.get('g' + id + '-auto'); return [s ? esc(s.room) + ', ' + esc(progress(s)) : 'Not started', s ? 'Continue' : 'Play']; };
  $('tapes').innerHTML = [1, 2, 3].map(id => {
    const g = GAMES[id], [at, go] = place(id);
    return `<div class="tape"><button data-tape="${id}" aria-label="Play ${g.title}: ${g.sub}">${cassette(id)}</button><div><h2>${g.title}</h2>${g.sub}</div><div class="row"><span>${at}</span><button class="btn go" data-tape="${id}">${go}</button></div></div>`;
  }).join('') + store.keys('tape-').map(k => {
    const id = esc(k.slice(5)), m = store.get(k), [at, go] = place(k.slice(5));
    return `<div class="tape"><button data-tape="${id}" aria-label="Play ${esc(m.title)}">${cassette(id, m)}</button><div><h2>${esc(m.title)}</h2>${m.mine ? 'Made here' : 'Your own copy'}</div><div class="row"><span>${at}</span><button class="btn" data-edit="${id}">Edit</button><button class="btn go" data-tape="${id}">${go}</button></div></div>`;
  }).join('') + `<div class="tape"><button data-do="pick" aria-label="Load a game file">${cassette(0, {})}</button><div><h2>Blank tape</h2>Play another Infocom or Inform game you have</div><div class="row"><span>.z3 to .z8, .dat, .zblorb or .zip</span><button class="btn go" data-do="pick">Load file</button></div></div>`;
  Author.shelf();
}
// Put a finished story from the editor on the shelf like any other tape
async function addTape(bytes, title) { const t = readTape(bytes.slice().buffer); store.put('tape-' + t.id, { title, mine: 1 }); await tapes.put(t.id, t.bytes); drawShelf(); return t.id; }
async function saveFile(name, data, type) {
  const d = window.claude?.use ? await claude.use('downloads') : null;
  if (d) { if (/\.z3$/.test(name)) { data = zipOne(name, data); name = name.replace(/z3$/, 'zip'); } try { await d.save({ filename: name, data: new Blob([data], { type }) }); return true; } catch { return false; } }
  if (window.claude?.use) return false;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
}
function editTape(id) {
  const m = store.get('tape-' + id); if (!m) return;
  dialog(`<div class="row"><h2 style="flex:1;margin:0">Edit tape</h2><button class="btn" data-do="close">Close</button></div><form class="row" id="renameform" data-id="${esc(id)}"><input id="tapename" aria-label="Title" maxlength="40" value="${esc(m.title)}"><button class="btn go">Rename</button></form>
   <h3>Remove</h3><p>This deletes the game file from the deck along with its saves and map. Your original file is not touched.</p><button class="btn" data-eject="${esc(id)}">Remove tape and saves</button>`);
}
$('file').addEventListener('change', e => picked(e.target.files[0]));
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); picked(e.dataTransfer?.files[0]); });
// A newer place arrived from another device: pick it up unless this one has already moved on.
function arrived(keys) {
  if (!$('author').hidden) return Author.arrived(keys);
  if (!$('shelf').hidden) return drawShelf();
  if (game && !played && keys.some(k => k === K('auto') || k === K('atlas'))) open(game.id).then(() => toast('Picked up from your other device')); else if (game) refresh();
}


window.Deck = { $, esc, store, dialog, dlg, toast, playDraft, addTape, saveFile, drawShelf, open, GAMES };
applyPrefs(); arm('');
window.startDeck = () => {
drawShelf();
store.connected = store.connect();
const last = LS.get('last'); if (last && store.get('g' + last + '-auto')) open(last);
store.connected.then(() => tapes.sync());
};
}
