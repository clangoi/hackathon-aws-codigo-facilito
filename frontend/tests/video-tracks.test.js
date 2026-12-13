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
  const frames = [0, 1, 2, 3, 4].map(t => ({ t, compared: false, faces: t === 0 || t === 4 ? [face(100, 100)] : [] }));
  const tracks = T.build(frames);
  assert.strictEqual(tracks.length, 1);
  assert.ok(T.at(tracks[0].keys, 2, 1)); // covered during the gap
});

test('a longer gap starts a new track', () => {
  const frames = [0, 1, 2, 3, 4, 5].map(t => ({ t, compared: false, faces: t === 0 || t === 5 ? [face(100, 100)] : [] }));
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
