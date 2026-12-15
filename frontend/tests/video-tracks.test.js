// Run with: node --test frontend/tests/video-tracks.test.js
const test = require('node:test');
const assert = require('node:assert');
const T = require('../video-tracks.js');

const face = (x, y, r = 20, match = false) => ({ x, y, r, match });

test('pointer coordinates map to the original frame size on a responsive canvas', () => {
  const p = T.toFramePoint(300, 162.5, { left: 100, top: 50, width: 400, height: 225 }, 1920, 1080);
  assert.deepStrictEqual(p, { x: 960, y: 540 });
});

test('a local position edit fades linearly over ten export frames on both sides', () => {
  const duration = 3, t = 1, window = T.EDIT_FRAMES / T.EDIT_FPS;
  const adjustments = T.adjustOffsets([], t, 12, -6, duration);
  assert.deepStrictEqual(T.offsetAt(adjustments, t), { x: 12, y: -6 });
  assert.deepStrictEqual(T.offsetAt(adjustments, t - window), { x: 0, y: 0 });
  for (const p of [T.offsetAt(adjustments, t - window / 2), T.offsetAt(adjustments, t + window / 2)]) {
    assert.ok(Math.abs(p.x - 6) < 1e-9 && Math.abs(p.y + 3) < 1e-9);
  }
  assert.deepStrictEqual(T.offsetAt(adjustments, t + window), { x: 0, y: 0 });
});

test('a local edit preserves existing corrections outside its transition window', () => {
  const original = [{ t: 0, x: 0, y: 0 }, { t: 1, x: 9, y: 3 }, { t: 2, x: 0, y: 0 }];
  const updated = T.adjustOffsets(original, 1, 15, 6, 3);
  const before = T.offsetAt(updated, 0.5), unchanged = T.offsetAt(original, 0.5);
  assert.ok(Math.abs(before.x - unchanged.x) < 1e-9 && Math.abs(before.y - unchanged.y) < 1e-9);
  assert.deepStrictEqual(T.offsetAt(updated, 1), { x: 15, y: 6 });
  assert.deepStrictEqual(original[1], { t: 1, x: 9, y: 3 });
});

test('a local edit near a video boundary fades only across available frames', () => {
  const updated = T.adjustOffsets([], 0.1, 9, 0, 1), window = T.EDIT_FRAMES / T.EDIT_FPS;
  assert.strictEqual(updated[0].t, 0);
  assert.strictEqual(updated[updated.length - 1].t, 0.1 + window);
  assert.deepStrictEqual(T.offsetAt(updated, 0), { x: 0, y: 0 });
  assert.deepStrictEqual(T.offsetAt(updated, 0.1), { x: 9, y: 0 });
});

test('a local size edit fades linearly over ten export frames on both sides', () => {
  const duration = 3, t = 1, window = T.EDIT_FRAMES / T.EDIT_FPS;
  const adjustments = T.adjustScales([], t, 1.5, duration);
  assert.strictEqual(T.scaleAt(adjustments, t), 1.5);
  assert.strictEqual(T.scaleAt(adjustments, t - window), 1);
  assert.ok(Math.abs(T.scaleAt(adjustments, t - window / 2) - 1.25) < 1e-9);
  assert.ok(Math.abs(T.scaleAt(adjustments, t + window / 2) - 1.25) < 1e-9);
  assert.strictEqual(T.scaleAt(adjustments, t + window), 1);
});

test('a local size edit preserves existing corrections outside its transition window', () => {
  const original = [{ t: 0, scale: 1 }, { t: 1, scale: 1.5 }, { t: 2, scale: 1 }];
  const updated = T.adjustScales(original, 1, 2, 3);
  assert.strictEqual(T.scaleAt(updated, 0.5), T.scaleAt(original, 0.5));
  assert.strictEqual(T.scaleAt(updated, 1), 2);
  assert.deepStrictEqual(original[1], { t: 1, scale: 1.5 });
});

test('a local size edit near a video boundary fades only across available frames', () => {
  const updated = T.adjustScales([], 0.1, 1.5, 1), window = T.EDIT_FRAMES / T.EDIT_FPS;
  assert.strictEqual(updated[0].t, 0);
  assert.strictEqual(updated[updated.length - 1].t, 0.1 + window);
  assert.strictEqual(T.scaleAt(updated, 0), 1);
  assert.strictEqual(T.scaleAt(updated, 0.1), 1.5);
});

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

test('a selected track can be extended with its last known position without changing its keys', () => {
  const keys = [{ t: 0, x: 10, y: 20, r: 12 }];
  const extension = T.extend(keys, 2, 3, 0.25);
  assert.deepStrictEqual(extension, { from: 2, to: 3, x: 10, y: 20, r: 12 });
  assert.deepStrictEqual(T.atExtended(keys, 2.5, 0.25, extension), { x: 10, y: 20, r: 12 });
  assert.strictEqual(T.atExtended(keys, 3.1, 0.25, extension), null);
  assert.deepStrictEqual(keys, [{ t: 0, x: 10, y: 20, r: 12 }]);
});

test('extension continues from an existing extension when they overlap', () => {
  const extension = T.extend([{ t: 0, x: 10, y: 20, r: 12 }], 2.5, 4, 0.25,
    { from: 2, to: 3, x: 40, y: 50, r: 18 });
  assert.deepStrictEqual(extension, { from: 2.5, to: 4, x: 40, y: 50, r: 18 });
});

test('IoU compares pixel bounding boxes and handles disjoint boxes', () => {
  assert.strictEqual(T.iou({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 0, width: 10, height: 10 }), 1 / 3);
  assert.strictEqual(T.iou({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 20, width: 5, height: 5 }), 0);
});

test('window fusion keeps existing boxes above the IoU threshold and adds missing times', () => {
  const box = { x: 10, y: 10, width: 20, height: 20 };
  const existing = [{ t: 1, x: 20, y: 20, r: 12, box }];
  const candidates = [
    { t: 1.02, x: 21, y: 20, r: 12, box },
    { t: 2, x: 21, y: 20, r: 12, box },
    { t: 3, x: 80, y: 80, r: 12, box: { x: 70, y: 70, width: 20, height: 20 } },
  ];
  const merged = T.mergeKeys(existing, candidates, (keys, t) => t === 2 ? box : null);
  assert.deepStrictEqual(merged.map(k => k.t), [1, 3]);
  assert.strictEqual(merged[0], existing[0]);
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

// Grey frame with a textured square (a stand-in for a face) centred at (cx, cy)
function frameWith(cx, cy, w = 160, h = 120, side = 24) {
  const d = new Uint8Array(w * h).fill(90);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  // Blocks of 3x3 pixels: smoother than noise, like a small picture of a face
  const cells = Math.ceil(side / 3), tex = Array.from({ length: cells * cells }, () => 40 + Math.floor(rnd() * 180));
  for (let v = 0; v < side; v++) for (let u = 0; u < side; u++) {
    const X = Math.round(cx - side / 2) + u, Y = Math.round(cy - side / 2) + v;
    if (X >= 0 && Y >= 0 && X < w && Y < h) d[Y * w + X] = tex[Math.floor(v / 3) * cells + Math.floor(u / 3)];
  }
  return { w, h, d };
}

test('follow finds where the patch moved', () => {
  const g0 = frameWith(60, 60), g1 = frameWith(67, 56);
  const r = T.follow(g0, 60, 60, 9, g1, 60, 60, 12);
  assert.ok(r, 'found');
  assert.ok(Math.abs(r.x - 67) <= 1 && Math.abs(r.y - 56) <= 1, `at ${r.x},${r.y}`);
});

test('follow gives up on a flat area', () => {
  const flat = { w: 80, h: 80, d: new Uint8Array(6400).fill(100) };
  assert.strictEqual(T.follow(flat, 40, 40, 8, flat, 40, 40, 6), null);
});

test('between samples the mask follows the tracked path, sized from one detection to the other', () => {
  // The face goes right and comes back between t=0 and t=1 (not a straight line)
  const d0 = { x: 100, y: 100, r: 20, fwd: [{ t: 1 / 3, x: 130, y: 100 }, { t: 2 / 3, x: 130, y: 100 }] };
  const d1 = { x: 100, y: 100, r: 30, bwd: [{ t: 2 / 3, x: 132, y: 100 }, { t: 1 / 3, x: 128, y: 100 }] };
  const tracks = T.build([{ t: 0, compared: false, faces: [d0] }, { t: 1, compared: false, faces: [d1] }]);
  assert.strictEqual(tracks.length, 1);
  const p = T.at(tracks[0].keys, 0.5, 1);
  assert.ok(p.x > 125, `follows the detour (x=${p.x})`);
  assert.ok(p.r > 24 && p.r < 30, `size between both detections (r=${p.r})`);
});

test('when the two directions disagree, the straight line with extra room is used', () => {
  const d0 = { x: 100, y: 100, r: 20, fwd: [{ t: 0.5, x: 160, y: 100 }] };
  const d1 = { x: 100, y: 100, r: 20, bwd: [{ t: 0.5, x: 40, y: 100 }] };
  const tracks = T.build([{ t: 0, compared: false, faces: [d0] }, { t: 1, compared: false, faces: [d1] }]);
  const p = T.at(tracks[0].keys, 0.5, 1);
  assert.strictEqual(p.x, 100);
  assert.ok(p.r >= 20);
});

test('after the last sample the mask follows the face where it was followed', () => {
  const d = { x: 100, y: 100, r: 20, fwd: [{ t: 5.3, x: 110, y: 100 }, { t: 5.6, x: 120, y: 100 }] };
  const tracks = T.build([{ t: 5, compared: false, faces: [d] }]);
  assert.ok(Math.abs(T.at(tracks[0].keys, 5.6, 1).x - 120) < 1e-9);
  assert.ok(Math.abs(T.at(tracks[0].keys, 5.9, 1).x - 120) < 1e-9); // held where last seen
  assert.strictEqual(T.at(tracks[0].keys, 6.5, 1), null);
});

test('a fast face is linked using where it was followed after the sample', () => {
  // 90 px per sample with r = 20 is too far for a plain link, but the face was followed going there
  const frames = [0, 1, 2].map(t => ({ t, compared: false, faces: [{ x: 100 + 90 * t, y: 100, r: 20, fwd: [{ t: t + 0.5, x: 145 + 90 * t, y: 100 }] }, face(100 + 90 * t, 300)] }));
  frames[1].faces[1] = face(100, 300); frames[2].faces[1] = face(100, 300); frames[0].faces[1] = face(100, 300);
  const tracks = T.build(frames);
  assert.strictEqual(tracks.filter(tr => tr.keys.length === 3).length, 2);
});

test('the size of a mask changes gradually from frame to frame, never jumps', () => {
  // Detector noise in the size (about ±4 %), intervals followed (with more or less disagreement) and not followed
  const step = 0.25, sizes = [20, 21.6, 20.3, 21.8, 20, 21.5, 20.6, 21.7, 20];
  const frames = sizes.map((r, i) => {
    const t = i * step, x = 100 + 40 * i, d = { x, y: 100, r };
    if (i % 4 !== 1) {
      const err = i % 2 ? 2 : 12; // how far apart the two directions end
      d.fwd = [{ t: t + step / 3, x: x + 13 + err, y: 100 }, { t: t + 2 * step / 3, x: x + 27 + err, y: 100 }];
      d.bwd = [{ t: t - step / 3, x: x - 13, y: 100 }, { t: t - 2 * step / 3, x: x - 27, y: 100 }];
    }
    return { t, compared: false, faces: [d] };
  });
  const tracks = T.build(frames);
  assert.strictEqual(tracks.length, 1);
  const keys = tracks[0].keys;
  let worst = 0;
  for (let t = 0; t < 2; t += 1 / 30) {
    const p = T.at(keys, t, step), q = T.at(keys, t + 1 / 30, step);
    worst = Math.max(worst, Math.abs(q.r - p.r) / p.r);
  }
  assert.ok(worst < 0.04, `largest change in one frame at 30 fps: ${(worst * 100).toFixed(1)}%`);
  // Continuous at every sample, and never smaller than the detected face
  for (const k of keys) {
    const before = T.at(keys, k.t - 1e-6, step), after = T.at(keys, k.t + 1e-6, step);
    assert.ok(Math.abs(before.r - after.r) < 1e-3, `no jump at t=${k.t}`);
    assert.ok(after.r >= k.r, `covers the detected face at t=${k.t}`);
  }
});
