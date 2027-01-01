/* The editor: a map, things, rules and choice scenes, compiled to a .z3 file by library.js. */
{
const { $, esc, store, dialog, dlg, toast } = Deck;
const root = $('author'), DN = d => DIRS[d][0], CX = 150, CY = 92, W2 = 54, H2 = 24;
const ALLDIRS = [31, 27, 30, 25, 28, 24, 29, 26, 23, 22, 21, 20];
let P = null, tab = 'map', sel = '', past = [], lvl = 0, cam = { x: 0, y: 0, s: 1 }, saver, report = null, robot = null;
const byId = id => P.rooms.find(r => r.id === id) || P.things.find(t => t.id === id) || P.scenes.find(s => s.id === id);
const nameOf = id => ({ player: 'the player', here: 'here', nowhere: 'nowhere' })[id] || byId(id)?.name || '(missing)';
const fresh = k => { const used = new Set([...P.rooms, ...P.things, ...P.scenes].map(o => o.id)); while (used.has(k + P.next)) P.next++; return k + P.next++; };
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : s;

/* ---------- saving and undo ---------- */
function save() { clearTimeout(saver); saver = setTimeout(flush, 500); }
function flush() { clearTimeout(saver); saver = 0; if (P) store.put('proj-' + P.id, P); }
document.addEventListener('visibilitychange', () => document.hidden && saver && flush());
function mark(s = JSON.stringify(P)) { if (past[past.length - 1] !== s) past.push(s); if (past.length > 80) past.shift(); report = null; robot = null; const u = root.querySelector('[data-a=undo]'); if (u) u.disabled = false; }
function edit(fn) { mark(); fn(); save(); draw(); }

// Accept a project from a file without trusting its shape
function clean(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.rooms) || !Array.isArray(o.scenes)) throw Error('not a project');
  const id = x => typeof x === 'string' && /^[a-z]+\w*$/i.test(x) ? x : '', str = x => typeof x === 'string' ? x : '', arr = x => Array.isArray(x) ? x.filter(y => y && typeof y === 'object') : [];
  const flat = x => Object.fromEntries(Object.entries(x).filter(([k, v]) => /^\w+$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)));
  const acts = x => arr(x).map(flat);
  const q = { ...newProject(), title: str(o.title) || 'Untitled', author: str(o.author), intro: str(o.intro), start: id(o.start), next: 1000 + (+o.next || 0) };
  q.rooms = arr(o.rooms).map(r => ({ ...flat(r), id: id(r.id), name: str(r.name), desc: str(r.desc), x: +r.x | 0, y: +r.y | 0, z: +r.z | 0, exits: Object.fromEntries(Object.entries(r.exits || {}).filter(([d, e]) => DIRS[d] && e && typeof e === 'object').map(([d, e]) => [d, flat(e)])) })).filter(r => r.id);
  q.things = arr(o.things).map(t => ({ ...flat(t), id: id(t.id), name: str(t.name), kind: KINDS.includes(t.kind) ? t.kind : 'item' })).filter(t => t.id);
  q.rules = arr(o.rules).map(r => ({ ...flat(r), ifs: acts(r.ifs), then: acts(r.then) }));
  q.scenes = arr(o.scenes).map(s => ({ id: id(s.id), name: str(s.name), text: str(s.text), then: acts(s.then), choices: arr(s.choices).map(c => ({ ...flat(c), ifs: acts(c.ifs), then: acts(c.then) })) })).filter(s => s.id);
  return q;
}

/* ---------- small form pieces ---------- */
const opt = (v, t, cur) => `<option value="${esc(v)}"${v === (cur || '') ? ' selected' : ''}>${esc(t)}</option>`;
const inp = (path, v, ph = '', x = '') => `<input data-b="${path}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" ${x}>`;
const area = (path, v, ph = '') => `<textarea data-b="${path}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">${esc(v ?? '')}</textarea>`;
const tick = (path, v, t) => `<label class="tick"><input type="checkbox" data-b="${path}"${v ? ' checked' : ''}>${t}</label>`;
const pick = (path, v, opts, label) => `<select data-b="${path}" aria-label="${esc(label)}">${opts}</select>`;
const btn = (a, t, x = '') => `<button class="btn ${x}" data-a="${esc(a)}">${t}</button>`;
const lost = v => v && !['player', 'here', 'nowhere'].includes(v) && !byId(v) ? opt(v, '(deleted)', v) : '';
const roomOpts = (v, none) => opt('', none, v) + P.rooms.map(r => opt(r.id, r.name, v)).join('') + lost(v);
const thingOpts = (v, none, f = () => 1) => opt('', none, v) + P.things.filter(f).map(t => opt(t.id, t.name, v)).join('') + lost(v);
const sceneOpts = (v, none) => opt('', none, v) + P.scenes.map(s => opt(s.id, s.name, v)).join('') + opt('+scene', '+ New scene', '') + lost(v);
const placeOpts = (v, self, extra = '') => opt('', 'Nowhere yet', v) + extra + opt('player', 'Carried by the player', v) + `<optgroup label="Rooms">${P.rooms.map(r => opt(r.id, r.name, v)).join('')}</optgroup><optgroup label="In, on or held by">${P.things.filter(t => t.id !== self && ['container', 'surface', 'person'].includes(t.kind)).map(t => opt(t.id, t.name, v)).join('')}</optgroup>` + lost(v);

/* ---------- conditions and results ---------- */
// key: [wording, fields]; fields: t thing, r room, p place, s scene, f fact, n number, x text
const IFS = { has: ['the player has', 't'], hasnt: ['the player doesn’t have', 't'], here: ['this is within reach:', 't'], nothere: ['this is not within reach:', 't'], at: ['the player is in', 'r'], notat: ['the player is not in', 'r'], in: ['this is in or on:', 'tp'], flag: ['this fact is true:', 'f'], notflag: ['this fact is not true:', 'f'], count: ['this count is at least:', 'fn'], open: ['this is open:', 't'], closed: ['this is closed:', 't'], locked: ['this is locked:', 't'], on: ['this is switched on:', 't'], off: ['this is switched off:', 't'], worn: ['this is being worn:', 't'], visited: ['the player has visited', 'r'], chance: ['percent chance of', 'n'] };
const DOS = { say: ['say', 'x'], move: ['move', 'tm'], goto: ['send the player to', 'r'], scene: ['start the scene', 's'], set: ['make this fact true:', 'f'], clear: ['make this fact false:', 'f'], add: ['add 1 to this count:', 'f'], score: ['add points:', 'n'], open: ['open', 't'], close: ['close', 't'], lock: ['lock', 't'], unlock: ['unlock', 't'], on: ['switch on', 't'], off: ['switch off', 't'], win: ['win the game, saying', 'x'], lose: ['lose the game, saying', 'x'], end: ['end the story, saying', 'x'] };
function row(path, o, key, set) {
  const spec = set[o[key]] || ['', '']; let h = `<div class="rw step">${pick(path + '.' + key, o[key], Object.keys(set).map(k => opt(k, set[k][0], o[key])).join(''), key === 'if' ? 'Condition' : 'Result')}`, t = 0;
  for (const c of spec[1]) {
    if (c === 't') h += pick(path + '.a', o.a, thingOpts(o.a, 'Choose a thing'), 'Thing');
    if (c === 'r') h += pick(path + '.a', o.a, roomOpts(o.a, 'Choose a room'), 'Room');
    if (c === 's') h += pick(path + '.a', o.a, sceneOpts(o.a, 'Choose a scene'), 'Scene');
    if (c === 'p') h += pick(path + '.b', o.b, placeOpts(o.b, o.a), 'Place');
    if (c === 'm') h += pick(path + '.to', o.to, placeOpts(o.to, o.a, opt('here', 'To where the player is', o.to) + opt('nowhere', 'Out of the game', o.to)), 'Destination');
    if (c === 'f') h += inp(path + '.flag', o.flag, 'Fact, such as: bridge lowered', 'list="facts"');
    if (c === 'n') h += inp(path + '.n', o.n, 'Number', 'type="number" inputmode="numeric"');
    if (c === 'x') h += area(path + '.text', o.text, 'What the player reads');
  }
  return h + btn('del|' + path, '✕') + '</div>';
}
const ifRows = (path, list, lead = 'Only if') => (list?.length ? `<p>${lead}</p>` : '') + (list || []).map((o, i) => row(path + '.ifs.' + i, o, 'if', IFS)).join('');
const doRows = (path, list) => (list || []).map((o, i) => row(path + '.then.' + i, o, 'do', DOS)).join('');
const phrase = (o, set, key) => { const s = set[o[key]]; if (!s) return ''; let t = s[0]; for (const c of s[1]) t += c === 'x' ? ' “' + String(o.text || '').slice(0, 50) + (String(o.text || '').length > 50 ? '…' : '') + '”' : c === 'f' ? ' ' + (o.flag || '?') : c === 'n' ? ' ' + (o.n ?? '?') : c === 'p' ? ' ' + nameOf(o.b) : c === 'm' ? ' to ' + nameOf(o.to || 'nowhere') : ' ' + nameOf(o.a); return t; };
function ruleText(r) {
  let w = '';
  if (r.on === 'action') { const v = r.verb === 'other' ? '“' + (String(r.words || '?').split(/[ ,]/)[0]) + '”' : r.verb || '…'; w = 'When the player tries to ' + v + (r.a ? ' ' + nameOf(r.a) : '') + (r.b ? ({ give: ' to ', show: ' to ', 'put in': ' in ', throw: ' at ', tie: ' to ' }[r.verb] || ' with ') + nameOf(r.b) : ''); }
  else w = r.on === 'enter' ? 'When the player enters ' + (r.a ? nameOf(r.a) : 'any room') : r.on === 'turn' ? 'Every turn' : 'When the game starts';
  return [w + (r.ifs?.length ? ', if ' + r.ifs.map(x => phrase(x, IFS, 'if')).join(' and ') : ''), (r.then || []).map(x => phrase(x, DOS, 'do')).join('; ') || 'nothing happens yet'];
}

/* ---------- tabs ---------- */
const TABS = { map: 'Map', things: 'Things', rules: 'Rules', scenes: 'Scenes', story: 'Story' };
function draw() {
  if (!P || root.hidden) return;
  const pane = $('apane'), keep = pane && pane.dataset.k === tab + sel ? pane.scrollTop : 0;
  root.innerHTML = `<header id="ahead"><button class="btn" data-a="back" aria-label="Back to the shelf">‹</button><h1>${esc(P.title || 'Untitled')}</h1>${btn('undo', 'Undo')}${btn('play', 'Play', 'go')}</header>
  <nav id="atabs" role="tablist">${Object.keys(TABS).map(t => `<button role="tab" aria-selected="${t === tab}" data-a="tab|${t}">${TABS[t]}</button>`).join('')}</nav>
  <div id="abody" class="${tab === 'map' ? 'two' : ''}">${tab === 'map' ? `<div id="amapbox"><svg id="amap" role="img" aria-label="Map of the game"></svg><div id="amtop">${btn('lv|1', '▲')}<b>${lvl ? 'Level ' + (lvl > 0 ? '+' : '−') + Math.abs(lvl) : 'Level 0'}</b>${btn('lv|-1', '▼')}</div><div id="ambot">${btn('newroom', '+ Room')}${btn('zoom|1.3', '+')}${btn('zoom|.77', '−')}</div></div>` : '<i hidden></i>'}<div id="apane" data-k="${esc(tab + sel)}">${{ map: roomPane, things: thingPane, rules: rulePane, scenes: scenePane, story: storyPane }[tab]()}</div></div>
  <datalist id="facts">${flagNames(P).map(f => `<option value="${esc(f)}">`).join('')}</datalist>`;
  root.querySelector('[data-a=undo]').disabled = !past.length; $('apane').scrollTop = keep;
  if (tab === 'map') drawMap();
}

/* map */
function drawMap() {
  const svg = $('amap'); if (!svg) return; let e = '', r = '';
  const pt = (o, d) => [o.x * CX + DIRS[d][2] * W2, o.y * CY + DIRS[d][3] * H2];
  for (const a of P.rooms) {
    if (a.z !== lvl) continue;
    for (const d in a.exits) {
      const x = a.exits[d], b = byId(x.to), v = DIRS[d], p = pt(a, d); if (!b) { if (v[2] || v[3]) e += `<path class="e" d="M${p[0]} ${p[1]}l${v[2] * 12} ${v[3] * 11}"/>`; continue; }
      if (b.z !== lvl || !(v[2] || v[3])) { const up = b.z > lvl || (b.z === lvl && +d === 23); r += `<text class="tag" x="${a.x * CX + W2 + 1}" y="${a.y * CY + (+d === 23 || (+d !== 22 && up) ? -6 : 17)}">${+d === 23 ? '▲' : +d === 22 ? '▼' : DIRS[d][1].toLowerCase()}</text>`; if (b.z === lvl) e += `<path class="e dash" d="M${a.x * CX} ${a.y * CY}L${b.x * CX} ${b.y * CY}"/>`; continue; }
      const back = b.exits[OPPOSITE[d]]?.to === a.id; if (back && a.id > b.id) continue;
      const q = pt(b, OPPOSITE[d]), m = Math.min(34, Math.hypot(p[0] - q[0], p[1] - q[1]) / 3);
      e += `<path class="e${x.door || x.flag ? ' dash' : ''}"${back ? '' : ' marker-end="url(#aarr)"'} d="M${p[0]} ${p[1]}C${p[0] + v[2] * m} ${p[1] + v[3] * m} ${q[0] - v[2] * m} ${q[1] - v[3] * m} ${q[0]} ${q[1]}"/>`;
    }
    const L = ['']; for (const w of (a.name || '?').split(' ')) { const l = L[L.length - 1]; if (l && (l + ' ' + w).length > 16) L.push(w); else L[L.length - 1] = l ? l + ' ' + w : w; }
    const n = L.slice(0, 3);
    r += `<g class="r${a.id === sel ? ' here' : ''}" data-r="${esc(a.id)}"><rect x="${a.x * CX - W2}" y="${a.y * CY - H2}" width="${W2 * 2}" height="${H2 * 2}" rx="6"/>${n.map((t, i) => `<text x="${a.x * CX}" y="${a.y * CY + 5 + (i - (n.length - 1) / 2) * 15}">${esc(t)}</text>`).join('')}${P.start === a.id ? `<circle class="item" cx="${a.x * CX - W2 + 3}" cy="${a.y * CY - H2 + 3}" r="6" stroke-width="2"/>` : ''}</g>`;
  }
  const s = P.rooms.find(a => a.id === sel && a.z === lvl);
  if (s) for (const d of ALLDIRS.slice(0, 8)) { const p = pt(s, d); r += `<circle class="hnd" data-h="${d}" cx="${p[0]}" cy="${p[1]}" r="8"/>`; }
  svg.innerHTML = `<defs><marker id="aarr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8z" fill="var(--muted)"/></marker></defs><g id="acam">${e}${r}</g>`; aim();
}
function aim() { const b = $('amapbox'); $('acam')?.setAttribute('transform', `translate(${b.clientWidth / 2} ${b.clientHeight / 2}) scale(${cam.s}) translate(${-cam.x} ${-cam.y})`); }
function look(id) { const r = byId(id); if (r && 'z' in r) { lvl = r.z; cam.x = r.x * CX; cam.y = r.y * CY; } }
const cellFree = (x, y, z, not) => !P.rooms.some(r => r.id !== not && r.x === x && r.y === y && r.z === z);
function addRoom(x, y, z) { let n = 0; while (!cellFree(x, y, z)) { n++; x += n % 2 ? n : -n; } const r = { id: fresh('r'), name: 'New room', desc: '', exits: {}, x, y, z }; P.rooms.push(r); return r; }
function connect(a, d, b) { a.exits[d] = { to: b.id }; const o = OPPOSITE[d]; if (!b.exits[o]?.to) b.exits[o] = { to: a.id }; }
function grow(a, d, x, y) { const v = DIRS[d], b = addRoom(x ?? a.x + v[2], y ?? a.y + v[3], a.z + v[4]); if (!v[2] && !v[3] && !v[4] && x === undefined) b.x = a.x; connect(a, d, b); return b; }
{
  const pts = new Map(); let hold = null, moved = 0, pinch = 0;
  const world = e => { const b = $('amapbox').getBoundingClientRect(); return [(e.clientX - b.left - b.width / 2) / cam.s + cam.x, (e.clientY - b.top - b.height / 2) / cam.s + cam.y]; };
  root.addEventListener('pointerdown', e => {
    const box = e.target.closest('#amapbox'); if (!box || e.target.closest('button')) return; try { box.setPointerCapture(e.pointerId); } catch {}
    pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; hold = e.target.dataset.h ? { h: +e.target.dataset.h } : { r: e.target.closest('[data-r]')?.dataset.r };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); hold = {}; }
  });
  root.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !$('amapbox')) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); cam.s = Math.min(2, Math.max(.3, cam.s * d / (pinch || d))); pinch = d; return aim(); }
    if (hold?.h) { const a = byId(sel), q = world(e), v = DIRS[hold.h]; let l = $('rub'); if (!l) { $('acam').insertAdjacentHTML('beforeend', '<path id="rub" class="rub"/>'); l = $('rub'); } l.setAttribute('d', `M${a.x * CX + v[2] * W2} ${a.y * CY + v[3] * H2}L${q[0]} ${q[1]}`); return; }
    if (hold?.r && moved > 8) { const g = $('amap').querySelector(`[data-r="${CSS.escape(hold.r)}"]`); hold.d = [(hold.d?.[0] || 0) + dx / cam.s, (hold.d?.[1] || 0) + dy / cam.s]; g?.setAttribute('transform', `translate(${hold.d})`); return; }
    if (!hold?.r) { cam.x -= dx / cam.s; cam.y -= dy / cam.s; aim(); }
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return; const h = hold; hold = null; if (!h || e.type !== 'pointerup') return drawMap();
    if (h.h) {
      const a = byId(sel); if (moved < 10) return a.exits[h.h] ? drawMap() : edit(() => { const b = grow(a, h.h); sel = b.id; look(b.id); });
      const q = world(e), x = Math.round(q[0] / CX), y = Math.round(q[1] / CY), b = P.rooms.find(r => r.z === lvl && Math.abs(r.x * CX - q[0]) < W2 + 8 && Math.abs(r.y * CY - q[1]) < H2 + 10);
      if (b === a) return drawMap(); return edit(() => { if (b) connect(a, h.h, b); else sel = grow(a, h.h, x, y).id; });
    }
    if (h.r && h.d) { const a = byId(h.r), x = a.x + Math.round(h.d[0] / CX), y = a.y + Math.round(h.d[1] / CY), o = P.rooms.find(r => r.z === a.z && r.x === x && r.y === y && r !== a); return edit(() => { if (o) { o.x = a.x; o.y = a.y; } a.x = x; a.y = y; }); }
    if (h.r) { sel = h.r; return draw(); }
  };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
  root.addEventListener('wheel', e => { if (!e.target.closest('#amapbox')) return; e.preventDefault(); cam.s = Math.min(2, Math.max(.3, cam.s * Math.exp(-e.deltaY / 500))); aim(); }, { passive: false });
}
const COMMON = new Set('the a an of and or but is are was were be been to in into on onto at by for from with without that this these those it its as if so not no nor you your yours his her hers their them they he she i me my we our there here where when while which who whom what how up down out over under above below behind between through across along around near off than then too very just only even still one two three some any all each every more most much many few little own other another back like can could would will might may must do does did has have had seems seem looks look lead leads leading stands stand runs run lies lie sits sit hangs hang north south east west northeast northwest southeast southwest'.split(' '));
function roomPane() {
  const i = P.rooms.findIndex(r => r.id === sel), r = P.rooms[i];
  if (!r) return `<h2>${P.rooms.length ? 'Tap a room to edit it' : 'No rooms yet'}</h2><p>${P.rooms.length ? 'Then drag one of its dots to another room to connect them, or to an empty space to add a new room. Drag a room to move it.' : 'Add a room to give this story a place to explore. A choice-based story can do without any.'}</p>${btn('newroom', 'Add a room', 'go')}`;
  const b = 'rooms.' + i, known = new Set(P.things.flatMap(nameWords)), rest = P.things.filter(t => t.loc === r.id || (t.kind === 'door' && Object.values(r.exits).some(e => e.door === t.id)));
  const words = (r.desc || '').split(/([A-Za-z][A-Za-z'’-]*)/).map((w, k) => { const l = w.toLowerCase(); return !(k % 2) ? esc(w) : known.has(l) ? `<i>${esc(w)}</i>` : l.length < 3 || COMMON.has(l) ? esc(w) : `<button data-a="scenery|${esc(l)}">${esc(w)}</button>`; }).join('');
  return `<label>Room name${inp(b + '.name', r.name, 'Room name')}</label><label>Description${area(b + '.desc', r.desc, 'What does the player see here?')}</label>
  ${r.desc ? `<p id="words">${words}</p><p>Green words are things players can examine. Tap any other word to make it one.</p>` : ''}
  ${tick(b + '.dark', r.dark, 'Dark without a light')}<label class="tick">Points for finding it ${inp(b + '.points', r.points, 'Points', 'type="number" inputmode="numeric" style="width:80px"')}</label>
  <h3>Exits</h3><div class="dp">${ALLDIRS.map(d => `<button data-a="exit|${d}" class="${r.exits[d] ? 'set' : ''}" aria-label="${DN(d)}">${DIRS[d][1]}</button>`).join('')}</div>
  ${ALLDIRS.filter(d => r.exits[d]).map(d => { const e = r.exits[d], q = b + '.exits.' + d; return `<div class="crd"><div class="rw"><b style="min-width:84px">${cap1(DN(d))}</b>${pick(q + '.to', e.to, roomOpts(e.to, 'Blocked, with a message') + opt('+room', '+ New room', ''), 'Leads to')}${btn('del|' + q, '✕')}</div>${e.to ? `<div class="rw">${pick(q + '.door', e.door, thingOpts(e.door, 'No door', t => t.kind === 'door') + opt('+door', '+ New door', ''), 'Door')}${e.door ? '' : inp(q + '.flag', e.flag, 'Only if this fact is true', 'list="facts"')}</div>` : ''}${!e.to || (e.flag && !e.door) ? area(q + '.msg', e.msg, 'Message when the way is blocked') : ''}</div>`; }).join('')}
  <h3>Things here</h3>${rest.map(t => `<button class="li" data-a="go|${t.id}"><b>${esc(t.name)}</b><span>${t.kind}</span></button>`).join('')}<div class="rw">${btn('thing|item', '+ Item')}${btn('thing|person', '+ Person')}${btn('thing|container', '+ Container')}${btn('thing|scenery', '+ Scenery')}</div>
  <h3>This room</h3><div class="rw">${btn('playhere', 'Play from here')}${P.start === r.id ? '' : btn('start', 'Start the game here')}${btn('kill', 'Delete room')}</div>`;
}

/* things */
function thingPane() {
  const i = P.things.findIndex(t => t.id === sel), t = P.things[i];
  if (!t) {
    const groups = new Map(); for (const x of P.things) { const k = x.kind === 'door' ? 'Doors' : x.loc ? cap1(nameOf(x.loc)) : 'Not in the game yet'; groups.set(k, [...(groups.get(k) || []), x]); }
    return `<div class="rw">${KINDS.map(k => btn('thing|' + k, '+ ' + cap1(k))).join('')}</div>` + ([...groups].map(([k, l]) => `<h3>${esc(k)}</h3>` + l.map(x => `<button class="li" data-a="go|${x.id}"><b>${esc(x.name)}</b><span>${x.kind}</span></button>`).join('')).join('') || '<p>Nothing here yet. Things are anything the player can look at, pick up, open or talk to.</p>');
  }
  const b = 'things.' + i, k = t.kind, near = P.rules.map((r, n) => [r, n]).filter(([r]) => r.a === t.id || r.b === t.id);
  return `<div class="rw">${btn('list', '‹ All things')}</div><label>Name${inp(b + '.name', t.name, 'Such as: brass lantern')}</label><label>Other words for it${inp(b + '.words', t.words, 'Such as: lamp light')}</label>
  <label>Kind${pick(b + '.kind', k, KINDS.map(x => opt(x, { item: 'Item', scenery: 'Scenery (part of the room)', container: 'Container', surface: 'Surface', door: 'Door', person: 'Person or creature' }[x], k)).join(''), 'Kind')}</label>
  ${k === 'door' ? '<p>Choose this door on a room’s exit to place it.</p>' : `<label>Where it starts${pick(b + '.loc', t.loc, placeOpts(t.loc, t.id), 'Where it starts')}</label>`}
  <label>Description when examined${area(b + '.desc', t.desc, 'What does the player notice?')}</label>
  ${k === 'scenery' || k === 'door' ? '' : `<label>First sighting (optional)${area(b + '.first', t.first, 'A sentence used in the room until the player picks it up')}</label>`}
  ${k === 'door' || k === 'person' ? '' : `<label>Writing on it (optional)${area(b + '.read', t.read, 'Shown when the player reads it')}</label>`}
  <div>${k === 'container' ? tick(b + '.openable', t.openable, 'Opens and closes') + (t.openable ? tick(b + '.open', t.open, 'Starts open') : '') + tick(b + '.clear', t.clear, 'See-through') : ''}${k === 'door' ? tick(b + '.open', t.open, 'Starts open') : ''}${k === 'door' || t.openable ? tick(b + '.locked', t.locked, 'Starts locked') : ''}
  ${['item', 'scenery'].includes(k) ? tick(b + '.light', t.light, 'Gives light') + tick(b + '.switch', t.switch, 'Can be switched on and off') + (t.switch ? tick(b + '.on', t.on, 'Starts on') : '') : ''}${k === 'item' ? tick(b + '.wear', t.wear, 'Wearable') + tick(b + '.edible', t.edible, 'Edible') : ''}${['item', 'scenery'].includes(k) ? tick(b + '.drink', t.drink, 'Drinkable') : ''}
  ${['item', 'container', 'surface'].includes(k) ? tick(b + '.fixed', t.fixed, 'Can’t be taken') : ''}${['container', 'surface', 'person', 'item'].includes(k) ? tick(b + '.quiet', t.quiet, 'Already mentioned in the room text') : ''}${tick(b + '.plural', t.plural, 'Plural, like “some stairs”')}</div>
  ${k === 'door' || t.openable ? `<label>Key${pick(b + '.key', t.key, thingOpts(t.key, 'No key', x => x.kind === 'item'), 'Key')}</label>` : ''}
  ${k === 'person' ? `<label>Conversation${pick(b + '.scene', t.scene, sceneOpts(t.scene, 'Has nothing to say'), 'Conversation')}</label><p>A conversation is a choice scene that starts when the player talks to them.</p>` : ''}
  ${k === 'item' ? `<label>Points for taking it${inp(b + '.points', t.points, 'Points', 'type="number" inputmode="numeric"')}</label>` : ''}
  <h3>Rules about it</h3>${near.map(([r, n]) => `<button class="li stack" data-a="rule|${n}">${esc(ruleText(r)[0])}</button>`).join('')}<div class="rw">${btn('rulefor', '+ Rule')}</div>
  <h3>This thing</h3><div class="rw">${btn('copy', 'Duplicate')}${btn('kill', 'Delete')}</div>`;
}

/* rules */
const PAIR = new Set(['put in', 'give', 'show', 'unlock', 'lock', 'attack', 'tie', 'cut', 'burn', 'use', 'throw', 'open', 'other', 'dig', 'break']);
function rulePane() {
  const i = sel.startsWith('#') ? +sel.slice(1) : -1, r = P.rules[i];
  if (!r) return `<div class="rw">${btn('newrule', '+ Rule', 'go')}</div><p>Rules make your game different from any other: what happens when the player tries something. When two rules match the same action, the one higher on the list goes first.</p>` + P.rules.map((x, n) => { const [a, c] = ruleText(x); return `<button class="li stack" data-a="rule|${n}"><b>${esc(a)}</b><br><span>${esc(c)}</span></button>`; }).join('');
  const b = 'rules.' + i, verbs = Object.keys(VERBS).filter(v => !META.has(v) && v !== 'put on').sort();
  return `<div class="rw">${btn('list', '‹ All rules')}${i ? btn('ruleup', 'Move up') : ''}${btn('copy', 'Duplicate')}${btn('kill', 'Delete')}</div>
  <div class="crd"><h3 style="margin-top:0">When</h3><div class="rw">${pick(b + '.on', r.on, opt('action', 'the player tries to', r.on) + opt('enter', 'the player enters', r.on) + opt('turn', 'every turn passes', r.on) + opt('start', 'the game starts', r.on), 'When')}
  ${r.on === 'action' ? pick(b + '.verb', r.verb, opt('', 'Choose an action', r.verb) + opt('other', 'use my own word', r.verb) + verbs.map(v => opt(v, v === 'put in' ? 'put in or on' : v, r.verb)).join(''), 'Action') : ''}${r.on === 'enter' ? pick(b + '.a', r.a, roomOpts(r.a, 'any room'), 'Room') : ''}</div>
  ${r.on === 'action' ? `${r.verb === 'other' ? `<div class="rw">${inp(b + '.words', r.words, 'The word, then any synonyms: whistle toot')}</div>` : ''}<div class="rw">${pick(b + '.a', r.a, thingOpts(r.a, 'anything'), 'Thing')}${PAIR.has(r.verb) ? pick(b + '.b', r.b, thingOpts(r.b, r.verb === 'put in' ? 'in or on anything' : 'with or to anything'), 'Second thing') : ''}</div>` : ''}
  ${ifRows(b, r.ifs)}<div class="rw">${btn('add|' + b + '.ifs', '+ Condition')}</div></div>
  <div class="crd"><h3 style="margin-top:0">Then</h3>${doRows(b, r.then)}<div class="rw">${btn('add|' + b + '.then', '+ Result')}</div></div>
  ${tick(b + '.once', r.once, 'Only the first time')}${r.on === 'action' ? tick(b + '.also', r.also, 'Happens after the usual result, instead of replacing it') : ''}`;
}

/* scenes */
function scenePane() {
  const i = P.scenes.findIndex(s => s.id === sel), s = P.scenes[i];
  if (!s) return `<div class="rw">${btn('newscene', '+ Scene', 'go')}</div><p>A scene is some text and a list of choices. Link scenes together to make a whole story, or use one as a conversation in a typed game.</p>` + P.scenes.map(x => `<button class="li stack" data-a="go|${x.id}"><b>${esc(x.name)}</b>${P.start === x.id ? ' (start)' : ''}<br><span>${esc((x.text || '').slice(0, 90))}</span></button>`).join('');
  const b = 'scenes.' + i, from = [...P.scenes.filter(x => x.choices.some(c => c.to === s.id)).map(x => x.name), ...P.things.filter(t => t.scene === s.id).map(t => 'talking to ' + t.name), ...(P.start === s.id ? ['the start of the game'] : []), ...(JSON.stringify(P.rules).includes(`"do":"scene","a":"${s.id}"`) ? ['a rule'] : [])];
  return `<div class="rw">${btn('list', '‹ All scenes')}</div><label>Scene name (only you see this)${inp(b + '.name', s.name, 'Scene name')}</label><label>Text${area(b + '.text', s.text, 'What happens?')}</label><p>Reached from: ${esc(from.join(', ') || 'nowhere yet')}</p>
  ${doRows(b, s.then)}<div class="rw">${btn('add|' + b + '.then', '+ Something happens')}</div>
  <h3>Choices</h3>${s.choices.map((c, k) => { const q = b + '.choices.' + k; return `<div class="crd">${area(q + '.text', c.text, 'What the player can choose')}<div class="rw" style="margin-top:8px">${pick(q + '.to', c.to, sceneOpts(c.to, P.rooms.length ? 'Ends the scene' : 'Ends the story'), 'Leads to')}${c.to && byId(c.to) ? btn('go|' + c.to, 'Open') : ''}${k ? btn('choiceup|' + k, '↑') : ''}${btn('del|' + q, '✕')}</div>${ifRows(q, c.ifs, 'Offered only if')}${doRows(q, c.then)}<div class="rw">${btn('add|' + q + '.ifs', '+ Condition')}${btn('add|' + q + '.then', '+ Result')}${tick(q + '.once', c.once, 'Only once')}</div></div>`; }).join('')}
  <div class="rw">${btn('newchoice', '+ Choice', 'go')}</div>${s.choices.length ? '' : '<p>With no choices, the scene ends after its text.</p>'}
  <h3>This scene</h3><div class="rw">${btn('playhere', 'Play from here')}${P.start === s.id ? '' : btn('start', 'Start the game here')}${btn('kill', 'Delete scene')}</div>`;
}

/* ---------- checks ---------- */
function check() {
  const out = [], bad = (t, go) => out.push({ t, go, bad: 1 }), warn = (t, go) => out.push({ t, go }); let built = null;
  try { built = buildStory(P); } catch (e) { bad(e.message + '.'); }
  const js = JSON.stringify([P.rules, P.scenes]), jump = (k, id) => js.includes(`"do":"${k}","a":"${id}"`);
  const seen = new Set(), q = []; const see = id => { if (id && !seen.has(id)) { seen.add(id); q.push(id); } };
  see(P.start); if (!P.rooms.some(r => r.id === P.start)) see(P.rooms[0]?.id); P.rooms.forEach(r => jump('goto', r.id) && see(r.id));
  while (q.length) { const id = q.pop(), r = P.rooms.find(x => x.id === id); if (r) Object.values(r.exits).forEach(e => see(e.to)); }
  for (const r of P.rooms) { if (!seen.has(r.id)) bad('There is no way to reach ' + r.name + '.', r.id); if (!(r.desc || '').trim()) warn(r.name + ' has no description.', r.id); if (r.name === 'New room') warn('A room is still called “New room”.', r.id); if (seen.has(r.id) && P.rooms.length > 1 && !Object.values(r.exits).some(e => e.to)) warn('There is no way out of ' + r.name + '.', r.id); }
  const sc = new Set(), sq = []; const ss = id => { if (id && !sc.has(id)) { sc.add(id); sq.push(id); } }; ss(P.start); P.things.forEach(t => ss(t.scene)); P.scenes.forEach(s => (JSON.stringify(P.rules).includes(`"do":"scene","a":"${s.id}"`)) && ss(s.id));
  while (sq.length) { const id = sq.pop(), s = P.scenes.find(x => x.id === id); if (s) { s.choices.forEach(c => ss(c.to)); for (const a of [...(s.then || []), ...s.choices.flatMap(c => c.then || [])]) if (a.do === 'scene') ss(a.a); } }
  for (const s of P.scenes) { if (!sc.has(s.id)) bad('Nothing leads to the scene ' + s.name + '.', s.id); if (s.choices.some(c => !(c.text || '').trim())) warn('A choice in ' + s.name + ' has no text.', s.id); }
  for (const t of P.things) {
    if (!nameWords(t).length) bad('A thing has no usable name, so players can’t refer to it.', t.id);
    if (t.kind === 'door') { if (!P.rooms.some(r => Object.values(r.exits).some(e => e.door === t.id))) warn('The door ' + t.name + ' isn’t on any exit.', t.id); } else if (!t.loc && !js.includes(`"do":"move","a":"${t.id}"`)) warn(cap1(t.name) + ' isn’t placed anywhere.', t.id);
    if (t.locked && !t.key && !js.includes(`"do":"unlock","a":"${t.id}"`) && !js.includes(`"do":"open","a":"${t.id}"`)) warn(cap1(t.name) + ' is locked, but nothing unlocks it.', t.id);
    if (!(t.desc || '').trim() && t.kind !== 'door') warn(cap1(t.name) + ' has no description.', t.id);
  }
  const facts = {}; for (const m of (js + JSON.stringify(P.rooms)).matchAll(/\{[^{}]*"flag":"((?:[^"\\]|\\.)*)"[^{}]*\}/g)) { const f = m[1].trim().toLowerCase(); if (f) (facts[f] ||= {})[/"do":"(set|add)"/.test(m[0]) ? 'on' : /"do":/.test(m[0]) ? 'off' : 'use'] = 1; }
  for (const f in facts) { if (facts[f].use && !facts[f].on) bad('Something depends on “' + f + '”, but nothing ever makes it true.'); else if (facts[f].on && !facts[f].use) warn('“' + f + '” is made true, but nothing uses it.'); }
  if (P.rooms.length && !/"do":"(win|lose|end)"/.test(js)) warn('Nothing ends the game yet. Add a rule whose result is “win the game”.');
  return { list: out.sort((a, b) => (b.bad || 0) - (a.bad || 0)), stats: built?.stats };
}
// Plays thousands of random moves, weighted toward things this game understands
async function runRobot() {
  let bytes; try { bytes = buildStory(P).bytes; } catch (e) { return toast(e.message); }
  const visited = new Set(), ends = {}, crash = []; let n = 0, games = 0; const any = a => a[Math.floor(Math.random() * a.length)], total = 12000;
  const names = P.things.map(t => t.name.toLowerCase()), special = P.rules.filter(r => r.on === 'action').map(r => { const v = r.verb === 'other' ? String(r.words || '').split(/[ ,]+/)[0] : r.verb, a = r.a && nameOf(r.a), b = r.b && nameOf(r.b); return ({ 'put in': `put ${a} in ${b}`, give: `give ${a} to ${b}`, show: `show ${a} to ${b}` }[v] && a && b ? { 'put in': `put ${a} in ${b}`, give: `give ${a} to ${b}`, show: `show ${a} to ${b}` }[v] : v + (a ? ' ' + a : '') + (b ? ' with ' + b : '')).toLowerCase(); });
  const dirs = ALLDIRS.map(DN), verbs = ['take', 'open', 'turn on', 'examine', 'talk to', 'unlock', 'drop', 'push', 'enter', 'wear'];
  while (n < total) {
    const g = new Game('robot', bytes, new Atlas(), ZMachine, { info: {} }); let out = g.start(), turns = 0; games++; const roomNo = id => 3 + P.rooms.findIndex(r => r.id === id);
    while (turns++ < 500 && n < total) {
      for (const r of P.rooms) if (g.z.global(0) === roomNo(r.id) && g.study.infocom) visited.add(r.id);
      const end = /\*\*\* (.+?) \*\*\*/.exec(out); if (end) { ends[end[1]] = (ends[end[1]] || 0) + 1; break; } if (g.ended) break;
      const c = [...out.matchAll(/^(\d+)\. /gm)].length, p = Math.random();
      const line = c ? String(1 + Math.floor(Math.random() * c)) : p < .45 || !names.length ? any(dirs) : p < .62 && special.length ? any(special) : p < .7 ? 'take all' : any(verbs) + ' ' + any(names);
      out = g.send(line); n++; g.undos.length = 0; if (out === null) { crash.push(line); break; }
    }
    if (games % 4 === 0) { const b = $('robotbar'); if (b) b.textContent = 'Playing… ' + Math.round(n / total * 100) + '%'; await new Promise(r => setTimeout(r)); }
  }
  robot = { n, games, missed: P.rooms.filter(r => !visited.has(r.id)), ends, crash }; draw();
}
function storyPane() {
  report ||= check(); const s = report.stats, items = P.things.filter(t => t.kind === 'item');
  return `<label>Title${inp('title', P.title, 'Title')}</label><label>Author${inp('author', P.author, 'Your name')}</label><label>Opening text${area('intro', P.intro, 'Shown before the title')}</label>
  <label>Starts in${pick('start', P.start, `<optgroup label="Rooms">${P.rooms.map(r => opt(r.id, r.name, P.start)).join('')}</optgroup><optgroup label="Scenes">${P.scenes.map(x => opt(x.id, x.name, P.start)).join('')}</optgroup>`, 'Starts in')}</label>
  <h3>Check</h3>${report.list.length ? report.list.slice(0, 40).map(x => `<${x.go ? 'button' : 'div'} class="li ${x.bad ? 'prob' : 'warn'}"${x.go ? ` data-a="go|${esc(x.go)}"` : ''}>${esc(x.t)}</${x.go ? 'button' : 'div'}>`).join('') : '<p>No problems found.</p>'}
  ${s ? `<p>${s.objects - 2} of 253 rooms and things, ${Math.ceil(s.size / 1024)} of 128 KB. Top score ${maxScore(P)}.</p>` : ''}
  <h3>Robot playtest</h3><p>Plays 12,000 random moves to look for places nobody can reach and commands that break.</p><div class="rw">${btn('robot', 'Run the robot')}<span id="robotbar"></span></div>
  ${robot ? `<div class="crd">Played ${robot.games} games, ${robot.n.toLocaleString()} moves.<br>${P.rooms.length ? `Reached ${P.rooms.length - robot.missed.length} of ${P.rooms.length} rooms.${robot.missed.length ? ' Never reached: ' + esc(robot.missed.map(r => r.name).join(', ')) + '. That can just mean a puzzle guards them.' : ''}<br>` : ''}Endings found: ${esc(Object.entries(robot.ends).map(([k, v]) => k + ' (' + v + ')').join(', ') || 'none')}.<br>${robot.crash.length ? 'These commands broke the game: ' + esc([...new Set(robot.crash)].join(', ')) : 'Nothing broke.'}</div>` : ''}
  ${items.length ? `<h3>Test with items in hand</h3><p>Used by “Play from here”, never in the finished game.</p><div>${items.map(t => `<label class="tick"><input type="checkbox" data-hold="${esc(t.id)}"${(P.hold || []).includes(t.id) ? ' checked' : ''}>${esc(t.name)}</label>`).join('')}</div>` : ''}
  <h3>Finish</h3><div class="rw">${btn('shelve', 'Put on my shelf', 'go')}${btn('z3', window.claude?.use ? 'Save .z3 file (zipped)' : 'Save .z3 file')}${btn('json', 'Save project file')}</div><p>The .z3 file plays in this deck, in Frotz and in other Z-machine players. The project file is a backup you can open here again.</p>
  <div class="rw">${btn('killproj', 'Delete this project')}</div>`;
}

/* ---------- actions ---------- */
const where = path => { const k = path.split('.'), last = k.pop(); let o = P; for (const x of k) o = o[x]; return [o, last]; };
function build(o) { try { return buildStory(P, o); } catch (e) { tab = 'story'; report = null; sel = ''; draw(); toast(e.message); return null; } }
function play(o) { flush(); const b = build(o); if (!b) return; root.hidden = true; $('shelf').hidden = true; Deck.playDraft(b.bytes, P.title); }
const slug = () => (P.title || 'story').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'story';
const go = id => { const o = byId(id); if (!o) return; sel = id; tab = 'z' in o ? 'map' : 'kind' in o ? 'things' : 'scenes'; if (tab === 'map') look(id); draw(); $('apane').scrollTop = 0; };
const DO = {
  back() { flush(); root.hidden = true; $('shelf').hidden = false; Deck.drawShelf(); },
  undo() { const s = past.pop(); if (!s) return; P = JSON.parse(s); report = null; if (sel.startsWith('#') ? !P.rules[+sel.slice(1)] : sel && !byId(sel)) sel = tab === 'map' ? P.start : ''; save(); draw(); },
  tab(t) { tab = t; sel = t === 'map' ? (byId(P.start) && 'z' in byId(P.start) ? P.start : P.rooms[0]?.id || '') : ''; if (t === 'map') look(sel); if (t === 'story') report = null; draw(); },
  play() { play(); }, playhere() { play({ start: sel, hold: P.hold || [] }); },
  list() { sel = ''; draw(); }, go,
  lv(d) { lvl += +d; sel = ''; draw(); }, zoom(f) { cam.s = Math.min(2, Math.max(.3, cam.s * f)); aim(); },
  newroom() { edit(() => { const a = byId(sel), r = a && 'z' in a ? addRoom(a.x + 1, a.y, a.z) : addRoom(0, 0, lvl); if (!P.start) P.start = r.id; sel = r.id; look(r.id); }); },
  exit(d) { const r = byId(sel); if (!r.exits[d]) edit(() => { const v = DIRS[d], b = P.rooms.find(x => x !== r && x.z === r.z + v[4] && x.x === r.x + v[2] && x.y === r.y + v[3]); r.exits[d] = { to: '' }; if (b && (v[2] || v[3] || v[4])) connect(r, +d, b); }); },
  start() { edit(() => P.start = sel); },
  scenery(w) { edit(() => P.things.push({ id: fresh('t'), name: w, kind: 'scenery', loc: sel, desc: '' })); toast(cap1(w) + ' can now be examined. Describe it under Things.'); },
  thing(k) { const at = tab === 'map' ? sel : P.rooms[0]?.id || ''; edit(() => { const t = { id: fresh('t'), name: 'new ' + k, kind: k, loc: k === 'door' ? '' : at, desc: '' }; if (k === 'container') t.openable = true; P.things.push(t); tab = 'things'; sel = t.id; }); const f = root.querySelector('[data-b$=".name"]'); f?.focus(); f?.select(); },
  rule(n) { tab = 'rules'; sel = '#' + n; draw(); $('apane').scrollTop = 0; },
  newrule() { edit(() => { P.rules.push({ on: 'action', verb: '', a: '', ifs: [], then: [{ do: 'say', text: '' }] }); sel = '#' + (P.rules.length - 1); }); },
  rulefor() { const a = sel; edit(() => { P.rules.push({ on: 'action', verb: '', a, ifs: [], then: [{ do: 'say', text: '' }] }); tab = 'rules'; sel = '#' + (P.rules.length - 1); }); },
  ruleup() { const i = +sel.slice(1); edit(() => { P.rules.splice(i - 1, 0, ...P.rules.splice(i, 1)); sel = '#' + (i - 1); }); },
  newscene() { edit(() => { const s = { id: fresh('s'), name: 'New scene', text: '', then: [], choices: [] }; P.scenes.push(s); if (!P.start) P.start = s.id; sel = s.id; }); },
  newchoice() { edit(() => byId(sel).choices.push({ text: '', to: '', ifs: [], then: [] })); },
  choiceup(k) { edit(() => { const c = byId(sel).choices; c.splice(k - 1, 0, ...c.splice(k, 1)); }); },
  add(path) { edit(() => { const [o, k] = where(path); (o[k] ||= []).push(k === 'ifs' ? { if: P.things.length ? 'has' : 'flag' } : { do: 'say', text: '' }); }); },
  del(path) { edit(() => { const [o, k] = where(path); if (Array.isArray(o)) o.splice(+k, 1); else { const to = byId(o[k].to), back = to?.exits?.[OPPOSITE[k]]; delete o[k]; if (back && back.to === sel) delete to.exits[OPPOSITE[k]]; } }); },
  copy() { edit(() => { if (sel.startsWith('#')) { const i = +sel.slice(1); P.rules.splice(i + 1, 0, JSON.parse(JSON.stringify(P.rules[i]))); sel = '#' + (i + 1); } else { const t = { ...JSON.parse(JSON.stringify(byId(sel))), id: fresh('t') }; t.name += ' copy'; P.things.push(t); sel = t.id; } }); },
  kill() {
    edit(() => {
      if (sel.startsWith('#')) P.rules.splice(+sel.slice(1), 1);
      else { for (const k of ['rooms', 'things', 'scenes']) P[k] = P[k].filter(o => o.id !== sel); for (const r of P.rooms) for (const d in r.exits) { if (r.exits[d].to === sel) delete r.exits[d]; else if (r.exits[d].door === sel) delete r.exits[d].door; } for (const t of P.things) { if (t.loc === sel) t.loc = ''; if (t.key === sel) t.key = ''; if (t.scene === sel) t.scene = ''; } for (const s of P.scenes) for (const c of s.choices) if (c.to === sel) c.to = ''; if (P.start === sel) P.start = P.rooms[0]?.id || P.scenes[0]?.id || ''; }
      sel = '';
    }); toast('Deleted. Undo brings it back.');
  },
  robot() { $('robotbar').textContent = 'Playing…'; runRobot(); },
  async shelve() { const b = build(); if (b) { await Deck.addTape(b.bytes, P.title || 'Untitled'); toast('On your shelf: ' + P.title); } },
  async z3() { const b = build(); if (b && !await Deck.saveFile(slug() + '.z3', b.bytes, 'application/octet-stream')) toast('The file wasn’t saved'); },
  async json() { if (!await Deck.saveFile(slug() + '.json', JSON.stringify(P, null, 1), 'application/json')) toast('The file wasn’t saved'); },
  killproj() { dialog(`<h2>Delete ${esc(P.title)}?</h2><p>This can’t be undone. Save a project file first if you might want it again. Tapes already on your shelf stay there.</p><div class="row"><button class="btn go" data-a="reallykill">Delete project</button><button class="btn" data-do="close">Cancel</button></div>`); },
  reallykill() { clearTimeout(saver); store.del('proj-' + P.id); P = null; dlg.close(); root.hidden = true; $('shelf').hidden = false; Deck.drawShelf(); },
  // shelf buttons
  make(k) { openProject(newProject(k === 'choice')); }, example() { openProject({ ...clean(EXAMPLE), id: 'p' + Date.now().toString(36) }); },
  edit(id) { const p = store.get('proj-' + id); if (p) openProject(p); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; const [f, ...a] = b.dataset.a.split('|'); DO[f](a.join('|')); });
let before = null;
root.addEventListener('focusin', e => { before = e.target.dataset.b ? JSON.stringify(P) : null; });
root.addEventListener('input', e => {
  const t = e.target; if (!t.dataset.b || t.type === 'checkbox' || t.tagName === 'SELECT') return;
  if (before) { mark(before); before = null; } const [o, k] = where(t.dataset.b); o[k] = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; save();
  if (t.dataset.b === 'title') root.querySelector('#ahead h1').textContent = t.value || 'Untitled'; if (tab === 'map' && k === 'name') drawMap();
});
root.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.hold) return edit(() => P.hold = [...root.querySelectorAll('[data-hold]:checked')].map(x => x.dataset.hold));
  if (!t.dataset.b) return; if (t.type !== 'checkbox' && t.tagName !== 'SELECT') { if (tab === 'map' && /desc$/.test(t.dataset.b)) setTimeout(() => !root.contains(document.activeElement) || !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) ? draw() : 0, 120); return; }
  before = null;
  edit(() => {
    const path = t.dataset.b, [o, k] = where(path); let v = t.type === 'checkbox' ? t.checked : t.value;
    if (v === '+scene') { const s = { id: fresh('s'), name: 'New scene', text: '', then: [], choices: [] }; P.scenes.push(s); v = s.id; }
    if (v === '+door') { const d = { id: fresh('t'), name: 'door', kind: 'door', desc: '' }; P.things.push(d); v = d.id; }
    const m = /^rooms\.(\d+)\.exits\.(\d+)\.(to|door)$/.exec(path);
    if (m) { const a = P.rooms[m[1]], d = +m[2]; if (m[3] === 'to') { if (v === '+room') { delete a.exits[d]; grow(a, d); } else if (v) { const keep = a.exits[d]; connect(a, d, byId(v)); a.exits[d] = { ...keep, to: v }; } else o[k] = ''; } else { o.door = v; if (v) delete o.flag; const b = byId(o.to)?.exits[OPPOSITE[d]]; if (b && b.to === a.id) b.door = v; } return; }
    o[k] = v; if (k === 'if' || k === 'do') for (const x of Object.keys(o)) if (x !== k && x !== 'text') delete o[x]; if (k === 'on') o.a = o.b = '';
  });
});
root.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); flush(); toast('Saved'); } });
function openProject(p) { P = p; cam.s = innerWidth < 600 ? .8 : 1; past = []; report = robot = null; flush(); show(); DO.tab(P.scenes.some(s => s.id === P.start) ? 'scenes' : 'map'); if (tab === 'scenes') go(P.start); }
function show() { root.hidden = false; $('shelf').hidden = true; document.body.classList.remove('draft', 'mapopen'); if (P) draw(); }
window.Author = {
  show() { if (P) show(); else { $('shelf').hidden = false; Deck.drawShelf(); } }, open: openProject, clean,
  arrived(keys) { if (P && !past.length && keys.includes('proj-' + P.id)) { P = store.get('proj-' + P.id) || P; draw(); } },
  shelf() {
    const list = store.keys('proj-').map(k => store.get(k)).filter(Boolean);
    $('bench').innerHTML = `<h2>Make your own</h2><div class="row"><button class="btn go" data-a="make|typed">New adventure</button><button class="btn go" data-a="make|choice">New choice story</button><button class="btn" data-a="example">Open the example</button><button class="btn" data-do="pick">Open a project file</button></div>` +
      list.map(p => `<div class="proj"><div><b>${esc(p.title || 'Untitled')}</b><span>${p.rooms.length} ${p.rooms.length === 1 ? 'room' : 'rooms'}, ${p.things.length} ${p.things.length === 1 ? 'thing' : 'things'}, ${p.scenes.length} ${p.scenes.length === 1 ? 'scene' : 'scenes'}</span></div><button class="btn" data-a="edit|${esc(p.id)}">Edit</button></div>`).join('');
  },
};
startDeck();
}
