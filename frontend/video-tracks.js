// Resguardo: face tracking for videos.
// The backend only sees some frames of a video (samples). This links the faces found in
// consecutive samples into "tracks" and gives each track's position at any time, so a mask
// follows its face between samples. Pure functions: no DOM, tested with Node.
(function (root) {
  // A face may be missing from this many samples in a row (1.5 s at 4 samples per second) and
  // still continue the same track (detectors miss faces in profile, blurred by motion, or partly covered).
  const MAX_GAP = 6;
  // A face counts as one of the "keep visible" people only if CompareFaces matched it in at
  // least half of the samples where it was compared. A single lucky match is not enough.
  const KEEP_RATIO = 0.5;

  // Two detections are linked without question when the face moved less than this many radii
  // (plus more per missed sample). Faces in a crowd sit about two radii apart, so this stays small.
  const NEAR = 1.2, NEAR_GAP = 0.3;
  // A face moving fast (someone walking) can move farther between samples. That longer link is
  // accepted only when it is unambiguous: within FAR radii, and no other face or track nearly as close.
  const FAR = 3, FAR_GAP = 0.75, CLEAR = 1.5;

  /**
   * frames: [{ t, compared, faces: [{ x, y, r, match }] }], sorted by t (seconds).
   *   x, y: center of the face; r: mask radius; compared: references were sent with this frame.
   * Returns [{ keys: [{ t, x, y, r }], cmp, hits, keep }]: cmp, hits: samples where the face was
   * compared, and matched; keep: matched in at least KEEP_RATIO of them.
   */
  function build(frames) {
    const tracks = [], open = [];
    frames.forEach((f, k) => {
      // Distance from each face to where each open track should be now: its last position, or
      // that position moved at the speed it had (whichever is closer)
      const D = f.faces.map(d => open.map(tr => {
        const last = tr.keys[tr.keys.length - 1], p = predict(tr.keys, f.t);
        return Math.min(Math.hypot(d.x - last.x, d.y - last.y), Math.hypot(d.x - p.x, d.y - p.y));
      }));
      const pairs = [];
      f.faces.forEach((d, di) => open.forEach((tr, ti) => {
        const last = tr.keys[tr.keys.length - 1], dist = D[di][ti];
        const missed = k - tr.lastK - 1, R = Math.max(d.r, last.r), ratio = d.r / last.r;
        if (!(ratio < 2 && ratio > 0.5)) return;
        if (dist <= R * (NEAR + NEAR_GAP * missed) || (dist <= R * (FAR + FAR_GAP * missed) && alone(D, di, ti, dist)))
          pairs.push({ di, ti, dist, missed });
      }));
      // Greedy, each face and each track used once: tracks seen in the previous sample first (a
      // track that lost its face must not take the face of a neighbour), then the closest pairs
      pairs.sort((a, b) => a.missed - b.missed || a.dist - b.dist);
      const usedD = new Set(), usedT = new Set();
      for (const p of pairs) {
        if (usedD.has(p.di) || usedT.has(p.ti)) continue;
        usedD.add(p.di); usedT.add(p.ti);
        add(open[p.ti], f, f.faces[p.di], k);
      }
      f.faces.forEach((d, di) => {
        if (usedD.has(di)) return;
        const tr = { keys: [], cmp: 0, hits: 0, lastK: k };
        add(tr, f, d, k);
        tracks.push(tr); open.push(tr);
      });
      for (let i = open.length - 1; i >= 0; i--) if (k - open[i].lastK > MAX_GAP) open.splice(i, 1);
    });
    return tracks.map(tr => ({ keys: tr.keys, cmp: tr.cmp, hits: tr.hits, keep: tr.cmp > 0 && tr.hits / tr.cmp >= KEEP_RATIO }));
  }

  // True when face di and track ti are each other's clear nearest: every other face is CLEAR
  // times farther from the track, and every other track CLEAR times farther from the face.
  function alone(D, di, ti, dist) {
    for (let j = 0; j < D.length; j++) if (j !== di && D[j][ti] < dist * CLEAR) return false;
    for (let j = 0; j < D[di].length; j++) if (j !== ti && D[di][j] < dist * CLEAR) return false;
    return true;
  }

  // Where a track would be at time t if it kept the speed between its last two positions
  function predict(keys, t) {
    const n = keys.length, b = keys[n - 1];
    if (n < 2) return b;
    const a = keys[n - 2], dt = b.t - a.t;
    if (dt <= 0) return b;
    const h = (t - b.t) / dt;
    return { x: b.x + (b.x - a.x) * h, y: b.y + (b.y - a.y) * h };
  }

  function add(tr, f, d, k) {
    tr.keys.push({ t: f.t, x: d.x, y: d.y, r: d.r });
    tr.lastK = k;
    if (f.compared) { tr.cmp++; if (d.match) tr.hits++; }
  }

  /**
   * Position of a track at time t, or null when the face is not on screen.
   * step: seconds between samples. Each end of the track is held for one more step, because
   * the face may have appeared (or left) at any moment between two samples. Between samples
   * the mask moves in a straight line, keeps the larger size of the two and grows with the
   * distance travelled, to cover the face even if it did not move in a straight line.
   */
  function at(keys, t, step) {
    const n = keys.length;
    if (!n || t < keys[0].t - step || t > keys[n - 1].t + step) return null;
    if (t <= keys[0].t) return { x: keys[0].x, y: keys[0].y, r: keys[0].r };
    if (t >= keys[n - 1].t) return { x: keys[n - 1].x, y: keys[n - 1].y, r: keys[n - 1].r };
    let lo = 0, hi = n - 1; // binary search: keys[lo].t <= t < keys[hi].t
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].t <= t) lo = mid; else hi = mid; }
    const a = keys[lo], b = keys[hi], f = (t - a.t) / (b.t - a.t);
    // Between samples: the larger of the two sizes, plus room for the distance travelled and, if
    // the face was missed in some samples, for how it may have moved meanwhile
    const moved = Math.hypot(b.x - a.x, b.y - a.y), R = Math.max(a.r, b.r);
    const missed = Math.max(0, Math.round((b.t - a.t) / step) - 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, r: R * (1 + 0.075 * missed) + moved * 0.25 };
  }

  const api = { build, at, MAX_GAP, KEEP_RATIO };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ResguardoTracks = api;
})(typeof self !== 'undefined' ? self : this);
