// Resguardo: face tracking for videos.
// The backend only sees some frames of a video (samples). This links the faces found in
// consecutive samples into "tracks" and gives each track's position at any time, so a mask
// follows its face between samples. Pure functions: no DOM, tested with Node.
(function (root) {
  // A face may be missing from this many samples in a row and still continue the same track
  // (detectors miss faces in profile, blurred by motion, or partly covered).
  const MAX_GAP = 3;
  // A face counts as one of the "keep visible" people only if CompareFaces matched it in at
  // least half of the samples where it was compared. A single lucky match is not enough.
  const KEEP_RATIO = 0.5;

  /**
   * frames: [{ t, compared, faces: [{ x, y, r, match }] }], sorted by t (seconds).
   *   x, y: center of the face; r: mask radius; compared: references were sent with this frame.
   * Returns [{ keys: [{ t, x, y, r }], keep }].
   */
  function build(frames) {
    const tracks = [], open = [];
    frames.forEach((f, k) => {
      const pairs = [];
      f.faces.forEach((d, di) => open.forEach((tr, ti) => {
        const last = tr.keys[tr.keys.length - 1];
        const dist = Math.hypot(d.x - last.x, d.y - last.y);
        const missed = k - tr.lastK - 1;
        const limit = Math.max(d.r, last.r) * (1.2 + 0.6 * missed); // more room after a gap
        const ratio = d.r / last.r;
        if (dist <= limit && ratio < 2 && ratio > 0.5) pairs.push({ di, ti, dist });
      }));
      // Greedy: closest pairs first, each face and each track used once
      pairs.sort((a, b) => a.dist - b.dist);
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
    return tracks.map(tr => ({ keys: tr.keys, keep: tr.cmp > 0 && tr.hits / tr.cmp >= KEEP_RATIO }));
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
   * the mask moves in a straight line and grows with the distance travelled, to cover the
   * face even if it did not move in a straight line.
   */
  function at(keys, t, step) {
    const n = keys.length;
    if (!n || t < keys[0].t - step || t > keys[n - 1].t + step) return null;
    if (t <= keys[0].t) return { x: keys[0].x, y: keys[0].y, r: keys[0].r };
    if (t >= keys[n - 1].t) return { x: keys[n - 1].x, y: keys[n - 1].y, r: keys[n - 1].r };
    let lo = 0, hi = n - 1; // binary search: keys[lo].t <= t < keys[hi].t
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].t <= t) lo = mid; else hi = mid; }
    const a = keys[lo], b = keys[hi], f = (t - a.t) / (b.t - a.t);
    const moved = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, r: a.r + (b.r - a.r) * f + moved * 0.25 };
  }

  const api = { build, at, MAX_GAP, KEEP_RATIO };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ResguardoTracks = api;
})(typeof self !== 'undefined' ? self : this);
