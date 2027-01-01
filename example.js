/* A short original game that shows each feature of the editor. */
const EXAMPLE = {
  id: 'example', title: 'The Lamplighter\'s Round', author: '', start: 'r1', next: 50,
  intro: 'The town lamps went out at nine. Nobody else seems inclined to do anything about it, and the ladder is, after all, yours.',
  rooms: [
    { id: 'r1', name: 'Lamplighter\'s Yard', desc: 'A cobbled yard behind the gasworks. A workbench stands under the eaves. The square is north, and a cellar hatch leads down.', x: 0, y: 0, z: 0, exits: { 31: { to: 'r2' }, 22: { to: 'r4' } } },
    { id: 'r2', name: 'Market Square', desc: 'Empty stalls ring a dry fountain. A tall iron lamp stands dark in the middle of the square. The clock tower is east, the river is west, and your yard is south.', x: 0, y: -1, z: 0, exits: { 28: { to: 'r1' }, 30: { to: 'r3', door: 't5' }, 29: { to: 'r5' } } },
    { id: 'r3', name: 'Clock Tower', desc: 'Gears the size of cartwheels hang motionless overhead. The square is west.', x: 1, y: -1, z: 0, points: 5, exits: { 29: { to: 'r2', door: 't5' }, 23: { msg: 'The ladder up to the clock face has rusted through.' } } },
    { id: 'r4', name: 'Cellar', desc: 'A low brick cellar that smells of oil and old rope.', dark: true, x: 0, y: 0, z: -1, exits: { 23: { to: 'r1' } } },
    { id: 'r5', name: 'River Steps', desc: 'Stone steps run down into black water. The square is back to the east.', x: -1, y: -1, z: 0, exits: { 30: { to: 'r2' }, 29: { to: 'r6', flag: 'ferry paid', msg: 'The ferrywoman clears her throat. Nobody crosses for free.' } } },
    { id: 'r6', name: 'Far Bank', desc: 'From here the whole town is a dark shape against the stars. The ferry waits to the east.', x: -2, y: -1, z: 0, exits: { 30: { to: 'r5' } } },
  ],
  things: [
    { id: 't1', name: 'brass lantern', words: 'lamp light', kind: 'item', loc: 't2', light: true, switch: true, desc: 'A hand lantern with a shutter, worn smooth at the grip.' },
    { id: 't2', name: 'workbench', words: 'bench', kind: 'surface', loc: 'r1', fixed: true, quiet: true, desc: 'Scarred oak, older than you are.' },
    { id: 't3', name: 'iron key', kind: 'item', loc: 't4', desc: 'A heavy key with a clock face stamped on the bow.' },
    { id: 't4', name: 'tin box', kind: 'container', openable: true, loc: 'r4', desc: 'A dented biscuit tin.' },
    { id: 't5', name: 'tower door', words: 'oak', kind: 'door', locked: true, key: 't3', desc: 'Oak planks and a big iron lock.' },
    { id: 't6', name: 'taper', words: 'match', kind: 'item', loc: 'r3', points: 5, first: 'A long lamplighter\'s taper has been left on the stairs, still smoldering.', desc: 'A slow match on a pole. It is still alight.' },
    { id: 't7', name: 'iron lamp', words: 'street lamp post', kind: 'scenery', loc: 'r2', desc: 'Ten feet of cast iron with a cold mantle at the top.' },
    { id: 't8', name: 'ferrywoman', words: 'woman ferry boatwoman', kind: 'person', loc: 'r5', scene: 's1', first: 'A ferrywoman sits in her boat, watching you over the rim of a cup.', desc: 'She has the look of someone who has heard every excuse.' },
    { id: 't9', name: 'silver coin', words: 'money', kind: 'item', loc: 'r4', desc: 'One side is a river. The other is worn blank.' },
    { id: 't10', name: 'fountain', kind: 'scenery', loc: 'r2', desc: 'Dry since spring.' },
  ],
  rules: [
    { on: 'action', verb: 'turn on', a: 't7', ifs: [{ if: 'has', a: 't6' }], then: [{ do: 'say', text: 'You raise the taper. The mantle catches, hisses, and floods the square with gold. One by one, every lamp in town answers it.' }, { do: 'score', n: 10 }, { do: 'win', text: 'The town is lit' }] },
    { on: 'action', verb: 'turn on', a: 't7', ifs: [], then: [{ do: 'say', text: 'You have nothing to light it with.' }] },
    { on: 'action', verb: 'give', a: 't9', b: 't8', ifs: [], then: [{ do: 'move', a: 't9', to: 'nowhere' }, { do: 'set', flag: 'ferry paid' }, { do: 'say', text: 'She bites the coin, nods, and shoves a cushion toward you. "West, then."' }] },
    { on: 'enter', a: 'r6', once: true, ifs: [], then: [{ do: 'say', text: 'You count the unlit lamps from here. Forty-one. It only takes one to start the rest.' }, { do: 'score', n: 5 }] },
    { on: 'action', verb: 'other', words: 'whistle', ifs: [{ if: 'at', a: 'r3' }], then: [{ do: 'say', text: 'The gears hum a half-tone lower, as if considering it.' }] },
  ],
  scenes: [
    { id: 's1', name: 'Ferrywoman', text: '"Lamps are out," says the ferrywoman. "You\'d be the one to ask about that, I expect."', then: [], choices: [
      { text: '"What happened to them?"', to: 's2', ifs: [], then: [], once: true },
      { text: '"Can you take me across?"', to: 's3', ifs: [{ if: 'notflag', flag: 'ferry paid' }], then: [] },
      { text: 'Leave her to her tea.', to: '', ifs: [], then: [{ do: 'say', text: 'She raises the cup an inch.' }] }] },
    { id: 's2', name: 'What happened', text: '"The pilot light in the clock tower died. Everything feeds from there. Key\'s in your own cellar, if you ever tidied it."', then: [], choices: [{ text: 'Ask something else.', to: 's1', ifs: [], then: [] }, { text: 'Thank her and go.', to: '', ifs: [], then: [] }] },
    { id: 's3', name: 'The fare', text: '"One silver. I don\'t run a charity, I run a boat."', then: [], choices: [{ text: 'Ask something else.', to: 's1', ifs: [], then: [] }, { text: 'Say you\'ll be back.', to: '', ifs: [], then: [] }] },
  ],
};
if (typeof module !== 'undefined') module.exports = { EXAMPLE };
