// node test/smoke.js: plays a short scripted opening of each bundled game and checks the engine, map, undo and saves.
const fs = require('fs'), path = require('path'), assert = require('assert');
const ZMachine = require('../zmachine.js'), { Atlas, Game } = require('../atlas.js');
global.window = {};
const story = id => { eval(fs.readFileSync(path.join(__dirname, '..', `story${id}.js`), 'utf8')); return new Uint8Array(Buffer.from(window.STORY[id], 'base64')); };
const runs = {
  1: ['open mailbox;s;e;open window;enter window;w;take lamp;move rug;open trap door;turn on lamp;d', 'Cellar', 6],
  2: ['take all;turn on lamp;s;s;s;sw', 'Shallow Ford', 5],
  3: ['take lamp;turn on lamp;s;s', 'Creepy Crawl', 3],
};
for (const id in runs) {
  const [cmds, room, rooms] = runs[id], bytes = story(id);
  for (const own of [false, true]) { // as a built-in tape, then as an unknown file the map has to work out
    const g = new Game(own ? 'u' : id, bytes, new Atlas(), ZMachine, { info: { title: 'test' } });
    g.start(); for (const c of cmds.split(';')) g.send(c);
    assert.equal(g.room, room); assert.equal(g.atlas.size, rooms);
    const save = JSON.parse(JSON.stringify(g.save())), moves = g.moves;
    g.send('look'); g.undo(); assert.equal(g.moves, moves);
    g.send('wait'); g.load(g.z.unpack(save)); assert.equal(g.moves, moves); assert.equal(g.room, room);
  }
  console.log(`Zork ${id}: ok`);
}
// The editor's example: compile it, then win it.
{
  const { buildStory } = require('../library.js'), { EXAMPLE } = require('../example.js');
  const g = new Game('u', buildStory(EXAMPLE).bytes, new Atlas(), ZMachine, { info: {} }); g.start(); let out = '';
  for (const c of 'take lamp;turn on lamp;d;open box;take key;take coin;u;n;e;unlock door;e;take taper;w;light iron lamp'.split(';')) out += g.send(c);
  assert(/The town is lit/.test(out)); console.log('Editor example: ok');
}
// The later-format engine: text coding and status line, without needing a game file in the repo.
{
  const { ZMachine5, ZS } = require('../zmachine5.js'), b = new Uint8Array(2048), w = (a, v) => { b[a] = v >> 8; b[a + 1] = v & 255; };
  b[0] = 5; w(4, 1024); w(6, 1024); w(8, 900); w(10, 200); w(12, 64 + 512); w(14, 896); b[900] = 0; b[901] = 9; // empty word list
  b.set([0xe4, 0x0f, 2, 0x58, 2, 0xbc, 0, 0xba], 1024); b[600] = 40; b[700] = 0; // read a line, then quit
  const z = new ZMachine5(b); assert.equal(z.run(), 'read'); const s = z.unpack(JSON.parse(JSON.stringify(z.pack(z.snapshot()))));
  assert.equal(z.send('Café'), 'quit'); assert.equal(z.b(601), 4); assert.equal(z.zscii(z.b(605)), 'é'); assert.equal(z.restore(s), 'read'); assert.equal(z.b(601), 0);
  z.print('a'); z.style(2); assert.equal(ZS.strip(z.takeOutput()), 'a'); console.log('Later formats: ok');
}
