// Run with: node --test frontend/tests/video-tracks.test.js
const test = require('node:test');
const assert = require('node:assert');
const T = require('../video-tracks.js');

const face = (x, y, r = 20, match = false) => ({ x, y, r, match });

test('one moving face becomes one track and is interpolated', () => {
  const frames = [0, 1, 2].map(t => ({ t, compared: false, faces: [face(100 + 10 * t, 100)] }));
  const tracks = T.build(frames);
  assert.strictEqual(tracks.length, 1);
  const p = T.at(tracks[0].keys, 0.5, 1);
  assert.ok(Math.abs(p.x - 105) < 1e-9);
  assert.ok(p.r > 20); // grows with movement
});

test('two faces stay separate tracks', () => {
  const frames = [0, 1, 2].map(t => ({ t, compared: false, faces: [face(100, 100), face(400, 100)] }));
  assert.strictEqual(T.build(frames).length, 2);
});

test('a face missed in up to MAX_GAP samples continues the same track', () => {
  const last = T.MAX_GAP + 1;
  const frames = Array.from({ length: last + 1 }, (_, t) => ({ t, compared: false, faces: t === 0 || t === last ? [face(100, 100)] : [] }));
  const tracks = T.build(frames);
  assert.strictEqual(tracks.length, 1);
  assert.ok(T.at(tracks[0].keys, last / 2, 1)); // covered during the gap
});

test('a longer gap starts a new track', () => {
  const last = T.MAX_GAP + 2;
  const frames = Array.from({ length: last + 1 }, (_, t) => ({ t, compared: false, faces: t === 0 || t === last ? [face(100, 100)] : [] }));
  assert.strictEqual(T.build(frames).length, 2);
});

test('ends are held for one step, then the mask disappears', () => {
  const tracks = T.build([{ t: 5, compared: false, faces: [face(100, 100)] }]);
  assert.ok(T.at(tracks[0].keys, 4.2, 1));
  assert.ok(T.at(tracks[0].keys, 5.9, 1));
  assert.strictEqual(T.at(tracks[0].keys, 6.5, 1), null);
});

test('keep needs matches in at least half of the compared samples', () => {
  const mk = matches => matches.map((m, t) => ({ t, compared: true, faces: [face(100, 100, 20, m)] }));
  assert.strictEqual(T.build(mk([true, true, false])).at(0).keep, true);
  assert.strictEqual(T.build(mk([true, false, false])).at(0).keep, false);
  assert.strictEqual(T.build([{ t: 0, compared: false, faces: [face(1, 1, 20, true)] }])[0].keep, false);
});

test('a face that jumps far away is a different track', () => {
  const frames = [{ t: 0, compared: false, faces: [face(100, 100)] }, { t: 1, compared: false, faces: [face(900, 600)] }];
  assert.strictEqual(T.build(frames).length, 2);
});

test('a face moving fast with nobody near stays one track and is covered in between', () => {
  // 50 px per sample with r = 20: farther than the strict link, but nothing else is near
  const frames = [0, 1, 2, 3].map(t => ({ t, compared: false, faces: [face(100 + 50 * t, 100), face(900, 500)] }));
  const tracks = T.build(frames);
  assert.strictEqual(tracks.length, 2);
  const p = T.at(tracks.find(tr => tr.keys[0].x === 100).keys, 1.5, 1);
  assert.ok(Math.abs(p.x - 175) < 1e-9);
});

test('in a crowd, a track that lost its face does not take a neighbour', () => {
  // A row of faces 45 px apart (r = 20). Face 0 is missed at t=1; at t=2 it is back.
  const xs = [100, 145, 190, 235];
  const frames = [0, 1, 2].map(t => ({ t, compared: false, faces: xs.filter((x, i) => !(t === 1 && i === 0)).map(x => face(x, 100)) }));
  const tracks = T.build(frames);
  assert.strictEqual(tracks.length, 4);
  tracks.forEach(tr => assert.ok(tr.keys.every(k => k.x === tr.keys[0].x), 'each track stays on its own face'));
  const first = tracks.find(tr => tr.keys[0].x === 100);
  assert.strictEqual(first.keys.length, 2);
  assert.ok(T.at(first.keys, 1, 1)); // covered while it was missed
});

test('a long jump is not taken when another face is close to it', () => {
  // The track at x=100 could reach x=160, but a second face at x=170 makes it ambiguous
  const frames = [
    { t: 0, compared: false, faces: [face(100, 100)] },
    { t: 1, compared: false, faces: [face(160, 100), face(170, 100)] },
  ];
  assert.strictEqual(T.build(frames).length, 3);
});

test('between samples the mask keeps the larger size', () => {
  const frames = [{ t: 0, compared: false, faces: [face(100, 100, 30)] }, { t: 1, compared: false, faces: [face(100, 100, 20)] }];
  const p = T.at(T.build(frames)[0].keys, 0.9, 1);
  assert.ok(p.r >= 30);
});
