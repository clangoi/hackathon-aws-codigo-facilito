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

  // Where a track would be at time t if it kept its speed: the speed it was followed at after
  // its last sample if it was, otherwise the speed between its last two positions
  function predict(keys, t) {
    const n = keys.length, b = keys[n - 1];
    const seen = (b.fwd || []).filter(Boolean), p = seen[seen.length - 1];
    if (p && p.t > b.t) { const h = (t - b.t) / (p.t - b.t); return { x: b.x + (p.x - b.x) * h, y: b.y + (p.y - b.y) * h }; }
    if (n < 2) return b;
    const a = keys[n - 2], dt = b.t - a.t;
    if (dt <= 0) return b;
    const h = (t - b.t) / dt;
    return { x: b.x + (b.x - a.x) * h, y: b.y + (b.y - a.y) * h };
  }

  function add(tr, f, d, k) {
    tr.keys.push({ t: f.t, x: d.x, y: d.y, r: d.r, box: d.box, seed: d.seed, fwd: d.fwd, bwd: d.bwd });
    tr.lastK = k;
    if (f.compared) { tr.cmp++; if (d.match) tr.hits++; }
  }

  /* ---------- Following a face between samples ----------
     The detector only sees 4 frames per second. Between two of them, the browser looks at a few
     more frames (small and grey) and follows each detected face by comparing the picture around
     it (normalised cross-correlation): forward from the sample before and backward from the
     sample after. Each detection may carry:
       fwd: [{ t, x, y } | null]: where it went in the frames after it, until the next sample
       bwd: [{ t, x, y } | null]: where it came from in the frames before it, back to the sample before
     null: the face was lost in that frame. */
  // Room added around a tracked face, and how far apart the two directions may end before the
  // path is not trusted (in radii)
  const TRACK_MARGIN = 0.08, TRACK_AGREE = 0.75;

  /**
   * Follows the picture around (x0, y0) in grey frame g0 into grey frame g1, searching near
   * (px, py) up to `radius` pixels away. Frames: { w, h, d: Uint8Array } (one byte per pixel).
   * half: half the side of the square compared. Returns { x, y, score } or null when the patch is
   * flat, falls off the frame, or nothing looks like it (score below 0.6).
   */
  function follow(g0, x0, y0, half, g1, px, py, radius) {
    const TS = Math.max(6, Math.min(16, Math.round(half * 2))), st = (2 * half) / TS, N = TS * TS;
    const T = new Float32Array(N);
    let mean = 0;
    for (let v = 0, i = 0; v < TS; v++) for (let u = 0; u < TS; u++, i++) {
      const X = Math.floor(x0 - half + (u + 0.5) * st), Y = Math.floor(y0 - half + (v + 0.5) * st);
      if (X < 0 || Y < 0 || X >= g0.w || Y >= g0.h) return null;
      T[i] = g0.d[Y * g0.w + X]; mean += T[i];
    }
    mean /= N;
    let norm = 0;
    for (let i = 0; i < N; i++) { T[i] -= mean; norm += T[i] * T[i]; }
    norm = Math.sqrt(norm);
    if (norm < 2 * TS) return null; // flat patch: nothing to follow
    const S = new Float32Array(N);
    const score = (cx, cy) => {
      let m = 0;
      for (let v = 0, i = 0; v < TS; v++) for (let u = 0; u < TS; u++, i++) {
        const X = Math.floor(cx - half + (u + 0.5) * st), Y = Math.floor(cy - half + (v + 0.5) * st);
        if (X < 0 || Y < 0 || X >= g1.w || Y >= g1.h) return -1;
        S[i] = g1.d[Y * g1.w + X]; m += S[i];
      }
      m /= N;
      let dot = 0, ns = 0;
      for (let i = 0; i < N; i++) { const q = S[i] - m; dot += T[i] * q; ns += q * q; }
      return ns > 0 ? dot / (norm * Math.sqrt(ns)) : -1;
    };
    // Coarse search on a grid of about 13 x 13 places, then every pixel around the 3 best ones
    const R = Math.max(2, Math.round(radius)), gs = Math.max(2, Math.ceil(R / 6)), top = [];
    for (let dy = -R; dy <= R; dy += gs) for (let dx = -R; dx <= R; dx += gs) {
      const sc = score(px + dx, py + dy);
      if (top.length < 3 || sc > top[2].sc) { top.push({ sc, x: px + dx, y: py + dy }); top.sort((p, q) => q.sc - p.sc); top.length = Math.min(3, top.length); }
    }
    let best = -2, bx = px, by = py;
    for (const c of top) for (let dy = 1 - gs; dy < gs; dy++) for (let dx = 1 - gs; dx < gs; dx++) {
      const sc = dx || dy ? score(c.x + dx, c.y + dy) : c.sc;
      if (sc > best) { best = sc; bx = c.x + dx; by = c.y + dy; }
    }
    return best >= 0.6 ? { x: bx, y: by, score: best } : null;
  }

  // Path of the mask from key a to key b (consecutive samples) using the followed positions:
  // [{ t, x, y }] from a to b, or null when there is nothing to use or the two directions
  // disagree. Where both directions found the face, their positions are blended (more weight to
  // the nearer sample); where only one did, it is used as is. path.extra: room to add around
  // the face on this stretch, for how much the two directions disagreed (or for using only one).
  function pathBetween(a, b) {
    if (a.pathTo === b) return a.path;
    let path = null;
    const F = a.fwd, B = b.bwd;
    if (F && B && F.length && F.length === B.length) {
      const bAsc = B.slice().reverse(), R = Math.max(a.r, b.r);
      path = [{ t: a.t, x: a.x, y: a.y }];
      let extra = 0;
      for (let j = 0; j < F.length; j++) {
        const f = F[j], g = bAsc[j], p = f || g;
        if (!p) { path = null; break; }
        const t = p.t, w = (t - a.t) / (b.t - a.t);
        if (f && g) {
          const dis = Math.hypot(f.x - g.x, f.y - g.y);
          if (dis > R * TRACK_AGREE) { path = null; break; }
          path.push({ t, x: f.x * (1 - w) + g.x * w, y: f.y * (1 - w) + g.y * w });
          extra = Math.max(extra, dis * 0.5);
        } else { path.push({ t, x: p.x, y: p.y }); extra = Math.max(extra, R * 0.15); }
      }
      if (path) { path.push({ t: b.t, x: b.x, y: b.y }); path.extra = extra; }
    }
    a.pathTo = b; a.path = path;
    return path;
  }
  // Linear position along a path at time t (path sorted by t, t inside it)
  function along(path, t) {
    let i = 1;
    while (i < path.length - 1 && path[i].t < t) i++;
    const p = path[i - 1], q = path[i], f = q.t > p.t ? Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t))) : 0;
    return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
  }
  // Before the first sample or after the last one: where the face was followed to, if it was;
  // past the last followed frame the mask stays where it was last seen
  function beyond(k, side, t) {
    const pts = [{ t: k.t, x: k.x, y: k.y }, ...(k[side] || []).filter(Boolean)];
    if (pts.length < 2) return { x: k.x, y: k.y };
    pts.sort((p, q) => p.t - q.t);
    return along(pts, Math.min(Math.max(t, pts[0].t), pts[pts.length - 1].t));
  }

  /* ---------- Mask size ----------
     The size must change gradually from frame to frame, never jump. It is
       detected size, going in a straight line from one sample to the next, plus TRACK_MARGIN
       + room, also going in a straight line from one sample to the next.
     Each stretch between two samples needs some room (how unsure the path is there); at each
     sample the room is the larger of what the stretches on both sides need, so on every stretch
     the mask has at least the room that stretch needs, and both parts are continuous. */
  // Room the stretch from key a to key b needs
  function roomBetween(a, b, step) {
    if (a.roomTo === b) return a.room;
    const path = b.t - a.t <= step * 1.5 ? pathBetween(a, b) : null;
    let room;
    if (path) room = path.extra;
    else {
      // Straight line: room for the distance travelled and, if the face was missed in some
      // samples, for how it may have moved meanwhile (as large as the larger size of the two)
      const moved = Math.hypot(b.x - a.x, b.y - a.y), R = Math.max(a.r, b.r);
      const missed = Math.max(0, Math.round((b.t - a.t) / step) - 1);
      room = Math.max(0, R * (1 + 0.075 * missed) + moved * 0.25 - Math.min(a.r, b.r) * (1 + TRACK_MARGIN));
    }
    a.roomTo = b; a.room = room;
    return room;
  }
  function roomAt(keys, i, step) {
    return Math.max(i > 0 ? roomBetween(keys[i - 1], keys[i], step) : 0,
      i < keys.length - 1 ? roomBetween(keys[i], keys[i + 1], step) : 0);
  }

  /**
   * Position of a track at time t, or null when the face is not on screen.
   * step: seconds between samples. Each end of the track is held for one more step, because
   * the face may have appeared (or left) at any moment between two samples; if the face was
   * followed there, the mask follows it. Between consecutive samples the mask follows the face
   * when it could be followed; otherwise it moves in a straight line. The size goes gradually
   * from one sample to the next (see "Mask size").
   */
  function at(keys, t, step) {
    const n = keys.length;
    if (!n || t < keys[0].t - step || t > keys[n - 1].t + step) return null;
    const size = i => keys[i].r * (1 + TRACK_MARGIN) + roomAt(keys, i, step);
    if (t <= keys[0].t) return { ...beyond(keys[0], 'bwd', t), r: size(0) };
    if (t >= keys[n - 1].t) return { ...beyond(keys[n - 1], 'fwd', t), r: size(n - 1) };
    let lo = 0, hi = n - 1; // binary search: keys[lo].t <= t < keys[hi].t
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].t <= t) lo = mid; else hi = mid; }
    const a = keys[lo], b = keys[hi], f = (t - a.t) / (b.t - a.t);
    const r = size(lo) + (size(hi) - size(lo)) * f;
    const path = b.t - a.t <= step * 1.5 ? pathBetween(a, b) : null;
    if (path) return { ...along(path, t), r };
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, r };
  }

  function extend(keys, from, to, step, previous) {
    if (!keys || !keys.length || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    const old = previous && from >= previous.from ? previous : null;
    const p = old || at(keys, from, step) || keys[keys.length - 1];
    return { from, to, x: p.x, y: p.y, r: p.r };
  }

  function atExtended(keys, t, step, extension) {
    const p = at(keys, t, step);
    if (p) return p;
    return extension && t >= extension.from && t <= extension.to
      ? { x: extension.x, y: extension.y, r: extension.r }
      : null;
  }

  function iou(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.width, b.x + b.width), y2 = Math.min(a.y + a.height, b.y + b.height);
    const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const union = a.width * a.height + b.width * b.height - intersection;
    return union > 0 ? intersection / union : 0;
  }

  function mergeKeys(existing, candidates, boxAt, threshold = 0.5) {
    const merged = existing.slice();
    for (const key of candidates) {
      if (merged.some(old => Math.abs(old.t - key.t) < 0.05)) continue;
      const oldBox = boxAt(merged, key.t);
      if (oldBox && key.box && iou(key.box, oldBox) > threshold) continue;
      merged.push(key);
    }
    return merged.sort((a, b) => a.t - b.t);
  }

  // Map pointer coordinates from the responsive canvas to its original frame resolution.
  function toFramePoint(clientX, clientY, rect, width, height) {
    return {
      x: (clientX - rect.left) * width / rect.width,
      y: (clientY - rect.top) * height / rect.height,
    };
  }

  const EDIT_FRAMES = 10, EDIT_FPS = 30;
  function offsetAt(points, t) {
    if (!points || !points.length) return { x: 0, y: 0 };
    if (t <= points[0].t) return { x: points[0].x, y: points[0].y };
    const last = points[points.length - 1];
    if (t >= last.t) return { x: last.x, y: last.y };
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].t <= t) lo = mid; else hi = mid; }
    const a = points[lo], b = points[hi], f = (t - a.t) / (b.t - a.t);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }

  // Replace the correction around t, fading linearly to the previous correction within 10 frames.
  function adjustOffsets(points, t, x, y, duration) {
    const window = EDIT_FRAMES / EDIT_FPS, start = Math.max(0, t - window), end = Math.min(duration, t + window);
    const before = offsetAt(points, start), after = offsetAt(points, end);
    const next = (points || []).filter(p => p.t < start || p.t > end);
    const byTime = new Map(next.map(p => [p.t, { ...p }]));
    byTime.set(start, { t: start, ...before });
    byTime.set(end, { t: end, ...after });
    byTime.set(t, { t, x, y });
    return [...byTime.values()].sort((a, b) => a.t - b.t);
  }

  function scaleAt(points, t, fallback = 1) {
    if (!points || !points.length) return fallback;
    if (t <= points[0].t) return points[0].scale;
    const last = points[points.length - 1];
    if (t >= last.t) return last.scale;
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].t <= t) lo = mid; else hi = mid; }
    const a = points[lo], b = points[hi], f = (t - a.t) / (b.t - a.t);
    return a.scale + (b.scale - a.scale) * f;
  }

  function adjustScales(points, t, scale, duration, fallback = 1) {
    const window = EDIT_FRAMES / EDIT_FPS, start = Math.max(0, t - window), end = Math.min(duration, t + window);
    const before = scaleAt(points, start, fallback), after = scaleAt(points, end, fallback);
    const next = (points || []).filter(p => p.t < start || p.t > end);
    const byTime = new Map(next.map(p => [p.t, { ...p }]));
    byTime.set(start, { t: start, scale: before });
    byTime.set(end, { t: end, scale: after });
    byTime.set(t, { t, scale });
    return [...byTime.values()].sort((a, b) => a.t - b.t);
  }

  const api = { build, at, extend, atExtended, iou, mergeKeys, follow, toFramePoint, offsetAt, adjustOffsets, scaleAt, adjustScales, EDIT_FRAMES, EDIT_FPS, MAX_GAP, KEEP_RATIO };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ResguardoTracks = api;
})(typeof self !== 'undefined' ? self : this);
