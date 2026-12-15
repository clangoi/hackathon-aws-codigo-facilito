// Resguardo: herramienta para cubrir rostros. Cargado desde index.html.
(() => {
  /* ---------- Stickers: emojis like the ones in WhatsApp / Instagram (:shortcode:) ----------
     Each one is drawn over an opaque circle of a matching color, so no part of the face shows
     through the transparent corners of the emoji. */
  const FACE = '#FCC21B';
  const EMOJIS = [
    ['😄','smile','sonrisa feliz',FACE], ['😊','blush','sonrojado',FACE], ['😁','grin','sonrisa dientes',FACE],
    ['😂','joy','risa lagrimas',FACE], ['😍','heart_eyes','enamorado ojos corazon',FACE], ['😎','sunglasses','lentes de sol',FACE],
    ['😉','wink','guino',FACE], ['🤩','star_struck','estrellas ojos',FACE], ['🤗','hugging_face','abrazo',FACE],
    ['😇','innocent','angel inocente',FACE], ['🥳','partying_face','fiesta cumpleanos',FACE], ['🤓','nerd_face','nerd lentes',FACE],
    ['🙃','upside_down_face','al reves',FACE], ['😋','yum','rico delicioso',FACE], ['🤪','zany_face','loco chistoso',FACE],
    ['🌞','sun_with_face','sol cara',FACE], ['🙈','see_no_evil','mono no ver',  '#B0E0E6'], ['🐶','dog','perro perrito','#87CEEB'],
    ['🐱','cat','gato gatito','#FFDAB9'], ['🐻','bear','oso','#FFDAB9'], ['🐼','panda_face','panda','#98FF98'],
    ['🦄','unicorn','unicornio','#D8BFD8'], ['🐸','frog','rana sapo','#B0E0E6'], ['🐥','hatching_chick','pollito','#87CEEB'],
    ['🐰','rabbit','conejo','#FFB7C5'], ['🦁','lion','leon','#98FF98'], ['⭐','star','estrella','#9370DB'],
    ['❤️','heart','corazon','#FFB7C5'], ['🌻','sunflower','girasol flor','#87CEEB'], ['🌈','rainbow','arcoiris','#B0E0E6'],
    ['🎈','balloon','globo','#FFF1A6'], ['✨','sparkles','brillos','#000080'],
  ].map(([char, code, es, bg]) => ({ char, code, es, bg }));
  const norm = t => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/:/g, '').trim();
  const emojiFont = px => `${px}px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif`;
  const ensureEmoji = ch => (document.fonts ? document.fonts.load(emojiFont(64), ch).catch(() => {}) : Promise.resolve());

  /* ---------- State ----------
     Mask style (mode, intensity, sticker) is shared by every file; masks are per file. */
  const MAX_FILES = 50, DETECT_CONCURRENCY = 3, MAX_SIDE = 2400;
  // Videos: the browser samples frames, the backend finds faces in them, video-tracks.js follows
  // each face between samples. The video file itself is never uploaded.
  const MAX_VIDEO_SECONDS = 60, MAX_SAMPLES = 240, MIN_STEP = 0.25, VIDEO_SIDE = 1280;
  const REANALYZE_SIDE = 640, MAX_REANALYZE_FRAME_BYTES = 450 * 1024;
  // Measured with the deployed backend (Dec 2026): each frame takes about 1 s to analyse and 3
  // go at the same time, so 4 frames per second of video take about 1.5 s. Used for the first
  // estimate; once some frames are back, the time left comes from the real pace.
  const SECONDS_PER_VIDEO_SECOND = 1.5;
  const secs = s => { s = Math.max(1, Math.round(s)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ' ' + (s % 60) + ' s' : ''}`; };
  const PACE_TEXT = () => T('Nuestro procesamiento tarda aprox. 1,5 segundos por cada segundo de video');
  // Seconds left in a video's analysis, or null when it is not running
  function timeLeft(it) {
    if (it.status !== 'detecting' || !it.total) return null;
    const elapsed = (performance.now() - it.started) / 1000, done = it.done || 0;
    return done >= 3 ? elapsed / done * (it.total - done) : Math.max(1, it.total * MIN_STEP * SECONDS_PER_VIDEO_SECOND - elapsed);
  }
  const Tracks = window.ResguardoTracks;
  // Texts in the page's language (i18n.js). P: one form for 1, another for the rest ({n} is the number)
  const T = (s, v) => window.I18N.t(s, v);
  // Phones and tablets: texts say "toca" instead of "clic"
  const TOUCH = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const TT = (mouse, touch) => TOUCH ? touch : mouse;
  const P = (n, one, many, v) => T(n === 1 ? one : many, Object.assign({ n }, v));
  const decimal = x => (window.I18N.lang() === 'es' ? String(x).replace('.', ',') : String(x));
  // Spoken updates for screen readers. The same text twice in a row is still read: the region
  // is emptied first.
  function announce(msg, urgent) {
    const el = $(urgent ? 'srAlert' : 'srLive'); if (!msg) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = msg; }, 60);
  }
  // sel: the selected mask (photo) or track (video), or null
  // def: the mask style shown while there are no files, and the one new files start with (the
  // last one chosen). Each file keeps its own copy in item.style.
  const state = { def: { mode: 'blur', intensity: 80, sticker: EMOJIS[1], customSticker: null }, items: [], current: null, sel: null, group: [], chosen: new Set() };
  const $ = id => document.getElementById(id);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const supportsFilter = 'filter' in ctx;
  const cur = () => state.items.find(it => it.id === state.current) || null;
  let uid = 0;

  /* ---------- Mask style of the file on screen ---------- */
  const S = () => { const it = cur(); return (it && it.style) || state.def; };
  // Changes the style of the file on screen (and of the files added later)
  function setStyle(fn) {
    const it = cur();
    fn(state.def);
    if (it) { fn(it.style); it.reviewed = false; }
    syncStyle(); draw();
  }
  // The panel shows the style of the file on screen
  function syncStyle() {
    const st = S(), it = cur();
    document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.mode === st.mode)));
    $('blurField').hidden = st.mode === 'sticker';
    $('bpFace').hidden = st.mode !== 'blur'; $('bpPixel').hidden = st.mode !== 'pixel';
    $('stickerField').hidden = st.mode !== 'sticker';
    $('intensity').value = st.intensity; $('intensityOut').textContent = st.intensity + '%'; $('intensity').setAttribute('aria-valuetext', st.intensity + '%');
    $('styleNote').hidden = !!it;
    updateBlurPreview(); renderStickerButtons();
  }

  /* ---------- Sticker picker with :shortcode: search ---------- */
  const stickersEl = $('stickers'), searchEl = $('emojiSearch');
  function selectSticker(st) { setStyle(s => { s.sticker = st; }); ensureEmoji(st.char || '').then(draw); }
  function renderStickerButtons() {
    const q = norm(searchEl.value);
    let list = q ? EMOJIS.filter(e => e.code.includes(q) || norm(e.es).includes(q)) : EMOJIS;
    // Allow pasting any emoji directly
    const typed = searchEl.value.match(/\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic})*/gu) || [];
    typed.forEach(ch => { if (!list.some(e => e.char === ch)) list = [{ char: ch, code: 'emoji', es: '', bg: '#FFFFFF' }, ...list]; });
    stickersEl.innerHTML = '';
    for (const e of list) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = e.char; b.title = ':' + e.code + ':';
      b.setAttribute('aria-label', window.I18N.lang() === 'es' && e.es ? e.es : e.code.replace(/_/g, ' '));
      b.setAttribute('aria-pressed', String(S().sticker !== 'custom' && S().sticker.char === e.char));
      b.onclick = () => selectSticker(e);
      stickersEl.appendChild(b);
    }
    if (!list.length) { const d = document.createElement('div'); d.className = 'empty'; d.textContent = T('No encontramos ese emoji. Prueba otra palabra o pega el emoji directamente.'); stickersEl.appendChild(d); }
    const up = document.createElement('button');
    const st = S();
    up.type = 'button'; up.setAttribute('aria-pressed', String(st.sticker === 'custom'));
    up.setAttribute('aria-label', T('Subir mi propia imagen')); up.title = T('Subir mi propia imagen');
    up.style.cssText = 'border:2px dashed var(--rule);font:700 22px/1 var(--display);color:var(--blue)';
    up.innerHTML = st.customSticker ? `<img alt="" src="${st.customSticker.src}" style="border-radius:50%;object-fit:cover">` : '+';
    up.onclick = () => $('stickerFile').click();
    stickersEl.appendChild(up);
    $('stickerName').textContent = st.sticker === 'custom' ? T('tu imagen') : ':' + st.sticker.code + ':';
  }
  searchEl.addEventListener('input', renderStickerButtons);
  searchEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const first = stickersEl.querySelector('button'); if (first) first.click(); } });
  renderStickerButtons();
  ensureEmoji(EMOJIS.map(e => e.char).join('')).then(() => { renderStickerButtons(); draw(); });
  $('stickerFile').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { im.rev = ++uid; setStyle(s => { s.customSticker = im; s.sticker = 'custom'; }); }; im.src = r.result; };
    r.readAsDataURL(f); e.target.value = '';
  };

  /* ---------- Mode + intensity ---------- */
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setStyle(s => { s.mode = b.dataset.mode; }));
  // Same formula as the canvas blur (radius * intensity * 0.55), for a 32px-radius sample face
  // Pixelado: blocks across the face, fewer (bigger) the higher the intensity
  const pixelCells = intensity => Math.round(8 - (intensity - 50) / 50 * 4);
  function updateBlurPreview() {
    const intensity = S().intensity;
    $('bpFace').style.setProperty('--blur', Math.max(6, 32 * (intensity / 100) * 0.55) + 'px');
    // Pixel preview: a simple face drawn full size, shrunk to a few cells, shown with sharp pixels
    const full = document.createElement('canvas'); full.width = 64; full.height = 76;
    const f = full.getContext('2d');
    f.fillStyle = '#FFDAB9'; f.beginPath(); f.ellipse(32, 38, 30, 36, 0, 0, Math.PI * 2); f.fill();
    f.fillStyle = '#A0522D'; f.beginPath(); f.ellipse(32, 14, 30, 14, 0, Math.PI, 0); f.fill();
    f.fillStyle = '#0B0B5C'; [22, 42].forEach(x => { f.beginPath(); f.ellipse(x, 36, 4, 5, 0, 0, Math.PI * 2); f.fill(); });
    f.strokeStyle = '#FF6347'; f.lineWidth = 3; f.beginPath(); f.arc(32, 50, 9, 0.15 * Math.PI, 0.85 * Math.PI); f.stroke();
    const n = pixelCells(intensity), pc = $('bpPixel'), p = pc.getContext('2d');
    pc.width = n; pc.height = Math.round(n * 1.2);
    p.drawImage(full, 0, 0, pc.width, pc.height);
  }
  $('intensity').oninput = e => setStyle(s => { s.intensity = +e.target.value; });
  updateBlurPreview();

  /* ---------- Which faces to cover: a list for each file ----------
     Every face found in a file (in a video, each face followed through it) is listed with a
     small picture cut from the file. Pressed: covered. New faces start covered; the choice
     belongs to that file only. The pictures are kept in this tab's memory only. */
  const loaded = it => !!(it && (it.img || (it.kind === 'video' && it.w)));
  const THUMB = 96;
  // Square picture of a face from src (an image, video or canvas of size w x h)
  function cutThumb(src, w, h, x, y, r) {
    const side = Math.max(8, Math.min(Math.round(r * 2.6), w, h));
    const sx = Math.max(0, Math.min(w - side, Math.round(x - side / 2))), sy = Math.max(0, Math.min(h - side, Math.round(y - side * 0.55)));
    const c = document.createElement('canvas'); c.width = c.height = THUMB;
    c.getContext('2d').drawImage(src, sx, sy, side, side, 0, 0, THUMB, THUMB);
    return c.toDataURL('image/jpeg', 0.8);
  }
  // Where a face of the list is drawn: photos at their mask; videos at the moment its picture was taken
  function thumbOf(it, h) {
    if (it.kind !== 'video') {
      const key = `${Math.round(h.x)},${Math.round(h.y)},${Math.round(h.r)}`;
      if (h.thumbKey !== key) { h.thumbUrl = cutThumb(it.img, it.w, it.h, h.x, h.y, h.r); h.thumbKey = key; }
    } else if (!h.thumbUrl && ev.dataset.id === String(it.id) && ev.readyState >= 2) {
      const c = document.createElement('canvas'); c.width = it.w; c.height = it.h;
      c.getContext('2d').drawImage(ev, 0, 0, it.w, it.h);
      const t = ev.currentTime, k = h.static ? h.keys[0] : Tracks.atExtended(h.keys, t, it.step || MIN_STEP, h.extension);
      if (k) {
        const adjustment = Tracks.offsetAt(h.adjustments, t);
        h.thumbUrl = cutThumb(c, it.w, it.h, k.x + h.dx + adjustment.x, k.y + h.dy + adjustment.y, k.r * h.scale);
        h.thumbT = t;
      }
    }
    return h.thumbUrl || '';
  }
  // After a video is analysed: one picture of each face, where it looks largest
  async function videoThumbs(item, stale) {
    const v = item.av, c = document.createElement('canvas'); c.width = item.w; c.height = item.h;
    const cx = c.getContext('2d');
    const todo = item.tracks.filter(h => h.auto && !h.thumbUrl).map(h => ({ h, k: h.keys.reduce((a, b) => (b.r > a.r ? b : a)) }))
      .sort((p, q) => p.k.t - q.k.t);
    for (const { h, k } of todo) {
      if (stale()) return;
      await seekTo(v, k.t);
      cx.drawImage(v, 0, 0, item.w, item.h);
      h.thumbUrl = cutThumb(c, item.w, item.h, k.x, k.y, k.r / 1.25); h.thumbT = k.t;
    }
  }
  // A choice made on a face: from the list, the button of the selected face, or "Cubrir todas"
  function setKeep(it, h, keep) { h.keep = keep; h.manual = true; it.reviewed = false; draw(); }
  // Several faces selected at once (with a square drawn over the image or the list)
  const isSel = h => h === state.sel || state.group.includes(h);
  function selectGroup(hs) {
    if (hs.length === 1) { state.sel = hs[0]; state.group = []; } else { state.sel = null; state.group = hs; }
    draw();
  }
  function setGroupKeep(keep) {
    const it = cur(); if (!it) return;
    state.group.forEach(h => { h.keep = keep; h.manual = true; });
    it.reviewed = false; draw();
    announce(T(keep ? '{n} caras visibles.' : '{n} caras cubiertas.', { n: state.group.length }));
  }
  // Where a face is, in words: which ninth of the image (for screen readers, who can't see it)
  const PLACES = [['arriba a la izquierda', 'arriba al centro', 'arriba a la derecha'], ['al medio a la izquierda', 'en el centro', 'al medio a la derecha'], ['abajo a la izquierda', 'abajo al centro', 'abajo a la derecha']];
  function placeOf(it, h) {
    let x, y;
    if (it.kind !== 'video') { x = h.x; y = h.y; }
    else {
      const k = h.static ? h.keys[0] : h.keys.reduce((a, b) => (b.r > a.r ? b : a));
      const adjustment = Tracks.offsetAt(h.adjustments, h.static ? (h.thumbT == null ? nowOf(it) : h.thumbT) : k.t);
      x = k.x + h.dx + adjustment.x; y = k.y + h.dy + adjustment.y;
    }
    const col = Math.min(2, Math.max(0, Math.floor(x / it.w * 3))), row = Math.min(2, Math.max(0, Math.floor(y / it.h * 3)));
    return T(PLACES[row][col]);
  }
  const faceNo = (it, h) => handlesOf(it).indexOf(h) + 1;
  const faceSay = (it, h) => T(h.keep ? 'Cara {i}, {pos}: visible.' : 'Cara {i}, {pos}: cubierta.', { i: faceNo(it, h), pos: placeOf(it, h) });
  $('groupCover').onclick = () => setGroupKeep(false);
  $('groupShow').onclick = () => setGroupKeep(true);
  $('groupClear').onclick = () => { state.group = []; draw(); };
  let facesShown = '';
  function renderFaces() {
    const it = cur(), ok = loaded(it), hs = ok ? handlesOf(it) : [], busy = !!(it && PENDING.includes(it.status));
    const covered = hs.filter(h => !h.keep).length;
    $('faceAllRow').hidden = hs.length < 2;
    $('faceAll').checked = hs.length > 0 && covered === hs.length;
    $('faceAll').indeterminate = covered > 0 && covered < hs.length;
    $('faceCount').textContent = hs.length ? T('{c} de {n} cubiertas', { c: covered, n: hs.length }) : '';
    const g = state.group.length;
    $('groupTools').hidden = g < 2;
    $('groupCount').textContent = T('{n} caras seleccionadas', { n: g });
    $('faceListNote').textContent = !it ? T('Sube un archivo para ver sus caras.')
      : busy ? T(it.kind === 'video' ? 'Buscando las caras del video…' : 'Buscando caras…')
      : !hs.length ? T('No encontramos caras. Si hay alguna, tócala en la imagen para cubrirla.')
      : T(TT('Un clic muestra la cara en la imagen; doble clic la cubre o la deja visible. Para elegir varias, mantén el clic y arrastra un cuadrado.', 'Toca una cara para verla en la imagen; tócala dos veces para cubrirla o dejarla visible. Para elegir varias, arrastra un cuadrado con el dedo.'));
    const box = $('faceList');
    const key = JSON.stringify([window.I18N.lang(), it && it.id, hs.map(h => [h.fid = h.fid || ++uid, h.keep, isSel(h), thumbOf(it, h).length])]);
    if (key === facesShown) return;
    // Drawing the list again must not lose the keyboard focus of the face being changed
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.fid : null;
    facesShown = key; box.innerHTML = '';
    hs.forEach((h, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'face-item'; b.dataset.fid = h.fid;
      // A toggle button: pressed = covered. Its name says which face and where it is.
      b.setAttribute('aria-pressed', String(!h.keep));
      if (isSel(h)) b.classList.add('sel');
      const pos = placeOf(it, h), at = it.kind === 'video' && h.thumbT != null && !h.static ? fmt(h.thumbT) : null;
      b.setAttribute('aria-label', T(at ? 'Cubrir cara {i}, {pos}, en {t}' : 'Cubrir cara {i}, {pos}', { i: i + 1, pos, t: at }));
      b.title = T('Cara {i}: {state}', { i: i + 1, state: T(h.keep ? 'visible' : 'cubierta') });
      const url = thumbOf(it, h);
      b.innerHTML = `<span class="fi-pic">${url ? `<img alt="" draggable="false" src="${url}">` : ''}<span class="fi-mk" aria-hidden="true">${h.keep ? '' : '✓'}</span></span><span class="fi-txt" aria-hidden="true">${T(h.keep ? 'Visible' : 'Cubierta')}</span>`;
      // One click: show that face (selected in the image; in a video, at the moment of its picture).
      // Two clicks in a row on the same face: cover it or leave it visible. Timed by hand, so a
      // double tap on a phone works too (the list is drawn again after the first click).
      // In a group of selected faces, a double click changes the whole group
      // With the keyboard or a screen reader (a click with no mouse: detail 0), activating the face
      // covers it or leaves it visible, as its pressed state says
      b.onclick = e => {
        if (listDrag.done) { listDrag.done = false; return; }
        if (e.detail === 0) {
          state.sel = h; state.group = [];
          if (it.kind === 'video') { ev.pause(); if (h.thumbT != null && !h.static) ev.currentTime = h.thumbT; }
          setKeep(it, h, !h.keep); announce(faceSay(it, h)); return;
        }
        const now = performance.now(), twice = lastPick.h === h && now - lastPick.t < 400;
        const group = lastPick.group || [];
        lastPick = { h: twice ? null : h, t: now, group: state.group.slice() };
        if (twice && group.length > 1 && group.includes(h)) { state.group = group; return setGroupKeep(!h.keep); }
        if (twice) { setKeep(it, h, !h.keep); announce(faceSay(it, h)); return; }
        state.sel = h; state.group = [];
        if (it.kind === 'video') { ev.pause(); if (h.thumbT != null && !h.static) ev.currentTime = h.thumbT; }
        draw();
      };
      box.appendChild(b);
    });
    if (focused) { const f = box.querySelector(`[data-fid="${focused}"]`); if (f) f.focus(); }
    // Keep the selected face in view inside the list
    const sel = box.querySelector('.sel');
    if (sel && (sel.offsetTop < box.scrollTop || sel.offsetTop + sel.offsetHeight > box.scrollTop + box.clientHeight)) box.scrollTop = sel.offsetTop - 8;
  }
  let lastPick = { h: null, t: 0, group: [] };
  // Square drawn over the list with the mouse (on a phone, dragging scrolls the list instead)
  const listDrag = { done: false };
  (() => {
    const box = $('faceList'); let m = null;
    box.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      const r = box.getBoundingClientRect();
      m = { id: e.pointerId, cx: e.clientX, cy: e.clientY, x: e.clientX - r.left + box.scrollLeft, y: e.clientY - r.top + box.scrollTop, on: false };
    });
    box.addEventListener('pointermove', e => {
      if (!m) return;
      if (!m.on && Math.hypot(e.clientX - m.cx, e.clientY - m.cy) > 6) {
        m.on = true; box.setPointerCapture(m.id);
        m.el = document.createElement('div'); m.el.className = 'marquee'; box.appendChild(m.el);
      }
      if (!m.on) return;
      e.preventDefault();
      const r = box.getBoundingClientRect(), x = e.clientX - r.left + box.scrollLeft, y = e.clientY - r.top + box.scrollTop;
      Object.assign(m.el.style, { left: Math.min(x, m.x) + 'px', top: Math.min(y, m.y) + 'px', width: Math.abs(x - m.x) + 'px', height: Math.abs(y - m.y) + 'px' });
    });
    const end = () => {
      if (!m) return;
      const d = m; m = null;
      if (!d.on) return;
      const q = d.el.getBoundingClientRect(); d.el.remove();
      const it = cur(), hs = it ? handlesOf(it) : [];
      const inside = [...box.querySelectorAll('.face-item')].map((b, i) => [b.getBoundingClientRect(), hs[i]])
        .filter(([b, h]) => h && b.right > q.left && b.left < q.right && b.bottom > q.top && b.top < q.bottom).map(([, h]) => h);
      listDrag.done = true; setTimeout(() => { listDrag.done = false; }, 0);
      selectGroup(inside);
      announce(inside.length ? P(inside.length, 'Se seleccionó una cara.', 'Se seleccionaron {n} caras.') : T('Ninguna cara en el cuadrado.'));
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', () => { if (m && m.el) m.el.remove(); m = null; });
  })();
  $('faceAll').onchange = e => {
    const it = cur(); if (!loaded(it)) return;
    handlesOf(it).forEach(h => { h.keep = !e.target.checked; h.manual = true; });
    it.reviewed = false; draw();
    announce(T(e.target.checked ? 'Todas las caras cubiertas.' : 'Todas las caras visibles.'));
  };


  /* ---------- Loading many files ---------- */
  const drop = $('drop'), stage = $('stage');
  ['dragenter','dragover'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); const add = $('thumbs').querySelector('.add'); if (add) add.classList.add('over'); }));
  ['dragleave','drop'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); const add = $('thumbs').querySelector('.add'); if (add) add.classList.remove('over'); }));
  stage.addEventListener('drop', e => addFiles(e.dataTransfer.files));
  $('file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  // Camera (phones): the photo or video arrives here directly and is never written to the gallery
  ['camPhoto', 'camVideo'].forEach(id => { $(id).onchange = e => { addFiles(e.target.files); e.target.value = ''; }; });
  // Clicking anywhere on the empty drop area opens the file picker (its buttons do their own thing)
  drop.addEventListener('click', e => { if (!e.target.closest('label,input,button')) $('file').click(); });

  // Hidden <video> elements must be in the page: some browsers don't decode frames otherwise
  function hiddenVideo(src) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:-20px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    v.src = src; document.body.appendChild(v);
    return v;
  }
  function dropVideo(v) { if (!v) return; v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }
  const once = (el, ev, ms = 8000) => new Promise((res, rej) => {
    const t = setTimeout(() => { el.removeEventListener(ev, ok); rej(new Error('timeout ' + ev)); }, ms);
    function ok() { clearTimeout(t); res(); }
    el.addEventListener(ev, ok, { once: true });
  });

  let flash = '';
  function addFiles(fileList) {
    const all = [...fileList], media = all.filter(f => /^(image|video)\//.test(f.type));
    const room = MAX_FILES - state.items.length, accepted = media.slice(0, Math.max(0, room));
    const skipped = all.length - accepted.length;
    flash = skipped ? () => P(skipped, '{n} archivo no se agregó: solo fotos y videos, hasta {max} en total.', '{n} archivos no se agregaron: solo fotos y videos, hasta {max} en total.', { max: MAX_FILES }) : '';
    if (flash) announce(flash(), true);
    if (accepted.length) announce(P(accepted.length, 'Se agregó 1 archivo. Buscando rostros…', 'Se agregaron {n} archivos. Buscando rostros…'));
    accepted.forEach(file => {
      const item = { id: ++uid, name: file.name, kind: file.type.startsWith('video/') ? 'video' : 'image', url: URL.createObjectURL(file), masks: [], status: 'loading', note: '', warn: false, token: 0, style: { ...state.def } };
      state.items.push(item);
      if (item.kind === 'video') return loadVideo(item);
      const img = new Image();
      img.onload = () => {
        if (item.removed) return;
        const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        Object.assign(item, { img, w: Math.round(img.naturalWidth * k), h: Math.round(img.naturalHeight * k) });
        enqueueDetect(item);
        if (state.current === item.id) showItem();
      };
      img.onerror = () => { item.status = 'broken'; refresh(); };
      img.src = item.url;
    });
    if (state.current === null && accepted.length) state.current = state.items[state.items.length - accepted.length].id;
    showItem();
  }

  function loadVideo(item) {
    const v = item.av = hiddenVideo(item.url);
    item.tracks = [];
    v.onloadedmetadata = () => {
      if (item.removed) return;
      if (!v.videoWidth || !isFinite(v.duration)) { item.status = 'broken'; refresh(); showItemIfCurrent(item); return; }
      if (v.duration > MAX_VIDEO_SECONDS) { item.status = 'toolong'; refresh(); showItemIfCurrent(item); return; }
      // Even sizes: video encoders need them
      const k = Math.min(1, VIDEO_SIDE / Math.max(v.videoWidth, v.videoHeight));
      Object.assign(item, { w: Math.round(v.videoWidth * k / 2) * 2, h: Math.round(v.videoHeight * k / 2) * 2, duration: v.duration });
      enqueueDetect(item);
      showItemIfCurrent(item);
    };
    v.onerror = () => { if (!item.removed) { item.status = 'broken'; refresh(); showItemIfCurrent(item); } };
  }
  const showItemIfCurrent = item => { if (state.current === item.id) showItem(); };

  function removeItem(id) {
    const i = state.items.findIndex(it => it.id === id); if (i < 0) return;
    const [it] = state.items.splice(i, 1);
    it.removed = true; dropOut(it); state.chosen.delete(it.id); URL.revokeObjectURL(it.url); dropVideo(it.av);
    if (state.current === id) { const next = state.items[i] || state.items[i - 1]; state.current = next ? next.id : null; state.sel = null; }
    showItem();
  }

  /* ---------- Detection: done by the backend, several files at the same time ----------
     Sends a clean copy of each image or video frame (no masks, no EXIF/GPS: re-encoded from a
     canvas) to POST {API_URL}/detect-faces and expects { faces: [{ x, y, width, height }] } in
     the pixel coordinates of the image that was sent. The backend must not store the file. */
  // Local backend while developing on this computer; the AWS Lambda backend everywhere else.
  // window.RESGUARDO_API_URL overrides both.
  const LOCAL = location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  const API_URL = (window.RESGUARDO_API_URL
    || (LOCAL ? 'http://localhost:8000' : 'https://dmlku07ej7llv.cloudfront.net')).replace(/\/$/, '');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function postDetect(blob) {
    const form = new FormData(); form.append('file', blob, 'imagen.jpg');
    for (let attempt = 0; ; attempt++) {
      const resp = await fetch(API_URL + '/detect-faces', { method: 'POST', body: form });
      // 429: too many requests at once (Lambda's limit). Wait and try again.
      if (resp.status === 429) {
        const body = await resp.clone().json().catch(() => null);
        if (body && body.detail && body.detail.limit === 'daily') { const e = new Error('daily limit'); e.daily = true; throw e; }
        if (attempt < 4) { await sleep(700 * 2 ** attempt); continue; }
      }
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      return resp.json();
    }
  }
  async function postReanalyzeWindow(blobs, times, seedIndex, bbox) {
    const form = new FormData();
    blobs.forEach((blob, i) => form.append('frames', blob, `cuadro-${i}.jpg`));
    form.append('frame_times', JSON.stringify(times));
    form.append('seed_bbox', JSON.stringify(bbox));
    form.append('seed_index', String(seedIndex));
    const response = await fetch(API_URL + '/reanalyze-window', { method: 'POST', body: form });
    if (response.status === 429) {
      const body = await response.clone().json().catch(() => null);
      if (body && body.detail && body.detail.limit === 'daily') { const e = new Error('daily limit'); e.daily = true; throw e; }
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }
  const toBox = (b, pad) => ({
    x: b.x + b.width / 2, y: b.y + b.height / 2,
    r: Math.max(b.width / 2, b.height / 2.4) * pad,
    conf: b.confidence, box: { x: b.x, y: b.y, width: b.width, height: b.height },
  });

  const queue = []; let active = 0;
  function enqueueDetect(item) {
    item.reviewed = false; item.status = 'queued'; item.token++;
    if (!queue.includes(item)) queue.push(item);
    pump(); refresh();
  }
  function pump() {
    while (active < DETECT_CONCURRENCY && queue.length) {
      const it = queue.shift(); if (it.removed) continue;
      active++;
      (it.kind !== 'video' ? detectItem(it) : analyzeVideo(it)).finally(() => { active--; pump(); refresh(); });
    }
  }
  function photoNote(item, n) {
    item.warn = false;
    return n ? P(n, TT('Encontramos {n} rostro. Revisa que no falte ninguno: puedes agregar más con un clic.', 'Encontramos {n} rostro. Revisa que no falte ninguno: puedes agregar más tocando la imagen.'), TT('Encontramos {n} rostros. Revisa que no falte ninguno: puedes agregar más con un clic.', 'Encontramos {n} rostros. Revisa que no falte ninguno: puedes agregar más tocando la imagen.'))
      : T(TT('No encontramos rostros. Puedes marcarlos a mano con un clic.', 'No encontramos rostros. Puedes marcarlos a mano tocando cada uno.'));
  }
  function videoNote(item) {
    const auto = item.tracks.filter(t => t.auto), n = item.n || 0, failed = item.failed || 0;
    item.warn = failed > 0;
    return (!auto.length ? T(TT('No encontramos rostros en el video. Puedes agregar una máscara fija con un clic.', 'No encontramos rostros en el video. Puedes agregar una máscara fija tocando la imagen.'))
      : P(auto.length, 'Encontramos {n} rostro en el video. Reproduce el video, o avanza de a poco con ‹ ›, para revisar que las máscaras sigan cada cara.', 'Encontramos {n} rostros en el video. Reproduce el video, o avanza de a poco con ‹ ›, para revisar que las máscaras sigan cada cara.'))
      + ' ' + T('Arrastra una máscara para corregir su posición en ese momento; el cambio se suaviza en los {n} cuadros anteriores y posteriores (30 fps).', { n: Tracks.EDIT_FRAMES })
      + (failed ? T(' No pudimos analizar {f} de {n} momentos del video: revísalo con atención antes de descargar.', { f: failed, n }) : '');
  }
  const errorNote = (e, video) => e && e.daily
    ? T(video ? TT('Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes agregar máscaras fijas con un clic sobre cada rostro, o volver mañana.', 'Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes agregar máscaras fijas tocando cada rostro, o volver mañana.') : TT('Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes cubrir los rostros a mano haciendo clic sobre cada uno, o volver mañana.', 'Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes cubrir los rostros a mano tocando cada uno, o volver mañana.'))
    : T(video ? TT('No pudimos analizar el video. Puedes agregar máscaras fijas con un clic sobre cada rostro.', 'No pudimos analizar el video. Puedes agregar máscaras fijas tocando cada rostro.') : TT('No pudimos conectar con el servidor de detección. Puedes cubrir los rostros a mano haciendo clic sobre cada uno.', 'No pudimos conectar con el servidor de detección. Puedes cubrir los rostros a mano tocando cada uno.'));
  // When the file on screen is ready, its note is read aloud
  const sayNote = item => { if (cur() === item && item.note) announce(T('{name}: {note}', { name: item.name, note: item.note() }), item.warn); };

  async function detectItem(item) {
    const token = item.token;
    item.status = 'detecting'; item.note = () => T('Buscando rostros en la foto…'); item.warn = false; refresh();
    try {
      const clean = document.createElement('canvas'); clean.width = item.w; clean.height = item.h;
      clean.getContext('2d').drawImage(item.img, 0, 0, item.w, item.h);
      const blob = await new Promise(res => clean.toBlob(res, 'image/jpeg', 0.92));
      const { faces = [] } = await postDetect(blob);
      if (item.removed || token !== item.token) return;
      // Detecting again replaces the automatic masks, but a face the user decided by hand keeps that choice
      const manual = item.masks.filter(m => m.auto && m.manual);
      item.masks = item.masks.filter(m => !m.auto);
      faces.forEach(b => {
        const f = toBox(b, 1.15), m = { auto: true, x: f.x, y: f.y, r: f.r, conf: f.conf, keep: false };
        const old = manual.find(o => Math.hypot(o.x - m.x, o.y - m.y) < o.r);
        if (old) { Object.assign(m, { manual: true, keep: old.keep, fid: old.fid, x: old.x, y: old.y, r: old.r }); if (state.sel === old) state.sel = m; }
        item.masks.push(m);
      });
      const nf = faces.length; item.status = 'ready'; item.note = () => photoNote(item, nf); item.note();
    } catch (e) {
      if (item.removed || token !== item.token) return;
      item.status = 'error'; item.warn = true; item.note = () => errorNote(e, false);
    }
    sayNote(item);
    if (cur() === item) draw();
  }

  /* ---------- Videos: sample frames, detect faces in them, follow each face ---------- */
  function seekTo(v, t) {
    return new Promise(res => {
      let done = false, seeked = false, framed = false, meta = null;
      // Resolves with the time of the frame really shown, when the browser tells it
      const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', onSeek); res(meta ? meta.mediaTime : v.currentTime); };
      const check = () => { if (seeked && framed) fin(); };
      // The new frame can be shown before "seeked" arrives: the frame callback is asked for before
      // seeking, so it is not missed. If the frame does not change, "seeked" plus a moment is enough.
      const onSeek = () => { seeked = true; check(); if (!done) setTimeout(fin, 120); };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback((_, m) => { framed = true; meta = m; check(); });
      else framed = true;
      v.addEventListener('seeked', onSeek);
      setTimeout(fin, 5000);
      if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) fin(); else v.currentTime = t;
    });
  }

  // One job at a time per video: they share the same hidden <video> to seek in
  async function oneAtATime(item, fn) {
    const prev = item.running; let release;
    item.running = new Promise(r => { release = r; });
    try { await prev; return await fn(item); } finally { release(); }
  }
  const analyzeVideo = item => oneAtATime(item, analyzeVideoNow);
  /* Following faces between samples (Tracks.follow in video-tracks.js): small grey copies of each
     sample and of SUB frames between each two samples. They never leave the browser and are
     dropped as soon as the faces of both samples around them are back and have been followed. */
  const TRACK_W = 320, SUB = 2;
  function makeFollower(item) {
    const gw = Math.min(TRACK_W, item.w), k = gw / item.w, gh = Math.max(1, Math.round(item.h * k));
    const c = document.createElement('canvas'); c.width = gw; c.height = gh;
    const cx = c.getContext('2d', { willReadFrequently: true });
    const G = new Map(), F = new Map(), done = new Set();
    const grab = v => {
      cx.drawImage(v, 0, 0, gw, gh);
      const px = cx.getImageData(0, 0, gw, gh).data, d = new Uint8Array(gw * gh);
      for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
      return { w: gw, h: gh, d };
    };
    // Where face d (full-size coordinates) goes in the frames `subs`, compared with frame g0.
    // The square compared is the inner part of the face; tiny faces are not followed.
    function path(g0, d, subs) {
      const half = (d.r / 1.25) * 0.75 * k;
      if (half < 3) return null;
      const out = []; let px = d.x * k, py = d.y * k, lost = false;
      for (const s of subs) {
        const res = lost ? null : Tracks.follow(g0, d.x * k, d.y * k, half, s.g, px, py, Math.max(4, half * 2.5));
        if (!res) { lost = true; out.push(null); continue; }
        px = res.x; py = res.y; out.push({ t: s.t, x: px / k, y: py / k });
      }
      return out;
    }
    // Interval i (from sample i to sample i + 1): follow the faces of both ends through it
    function settle(i) {
      const a = G.get(i), b = G.get(i + 1), fa = F.get(i), fb = F.get(i + 1);
      if (done.has(i) || !a || !b || !a.subs || !fa || !fb) return;
      fa.faces.forEach(d => { d.fwd = path(a.main, d, a.subs); });
      fb.faces.forEach(d => { d.bwd = path(b.main, d, a.subs.slice().reverse()); });
      done.add(i); a.subs = [];
      if (i === 0 || done.has(i - 1)) G.delete(i);
      if (done.has(i + 1)) G.delete(i + 1);
    }
    return {
      // After sending sample i (time t): keep its grey copy and the frames up to the next sample
      async capture(v, i, t, step, end) {
        const rec = { main: grab(v), subs: null };
        G.set(i, rec);
        const subs = [];
        for (let j = 1; j <= SUB; j++) {
          const target = t + j * step / (SUB + 1);
          if (target >= end) break;
          const shown = await seekTo(v, target);
          subs.push({ t: Number.isFinite(shown) && shown > t + 1e-3 && shown < t + step ? shown : target, g: grab(v) });
        }
        rec.subs = subs;
        settle(i - 1); settle(i);
      },
      // The faces of sample i are back
      result(i, frame) { F.set(i, frame); settle(i - 1); settle(i); },
      clear() { G.clear(); F.clear(); },
    };
  }

  // Sends the frames at the samples `indices`.
  // follow: also follow the faces between samples.
  // Returns { frames: [{ i, t, compared, faces }] (faces [] when it failed), failed, daily }.
  async function sendSamples(item, indices, stale, follow = false) {
    const v = item.av, step = item.step, fol = follow ? makeFollower(item) : null, end = Math.max(0, item.duration - 0.05);
    if (v.readyState < 2) await once(v, 'loadeddata');
    const c = document.createElement('canvas'); c.width = item.w; c.height = item.h;
    const cx = c.getContext('2d');
    const frames = [], inflight = new Set();
    let done = 0, failed = 0, daily = false;
    Object.assign(item, { started: performance.now(), total: indices.length, done: 0 });
    for (const i of indices) {
      if (stale()) return null;
      const target = Math.min(i * step, Math.max(0, item.duration - 0.05));
      const shown = await seekTo(v, target);
      // The faces belong to the frame on screen, which can start a little before the target
      const t = Number.isFinite(shown) && Math.abs(shown - target) < step / 2 ? shown : target;
      cx.drawImage(v, 0, 0, item.w, item.h);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      const p = postDetect(blob)
        .then(({ faces = [] }) => {
          const f = { i, t, compared: false, faces: faces.map(b => toBox(b, 1.25)) };
          frames.push(f); if (fol) fol.result(i, f);
        })
        .catch(e => { failed++; if (e && e.daily) daily = true; const f = { i, t, compared: false, faces: [] }; frames.push(f); if (fol) fol.result(i, f); })
        .finally(() => { inflight.delete(p); done++; if (!stale()) { item.done = done; item.progress = done / indices.length; refresh(); } });
      inflight.add(p);
      // While the detector works, the browser follows: it looks at the frames up to the next sample
      if (fol) await fol.capture(v, i, t, step, end);
      if (inflight.size >= DETECT_CONCURRENCY) await Promise.race(inflight);
    }
    await Promise.all(inflight);
    if (fol) fol.clear();
    if (stale()) return null;
    if (failed === indices.length) { const e = new Error('no frame analyzed'); e.daily = daily; throw e; }
    frames.sort((a, b) => a.i - b.i);
    return { frames, failed };
  }
  async function analyzeVideoNow(item) {
    const token = item.token, stale = () => item.removed || token !== item.token;
    if (stale()) return;
    item.status = 'detecting'; item.progress = 0; item.warn = false; refresh();
    try {
      // Samples at 0, step, 2·step… : 4 per second (up to MAX_SAMPLES), so masks follow faces closely
      const n = Math.max(1, Math.min(MAX_SAMPLES, Math.ceil(item.duration / MIN_STEP)));
      item.n = n; item.step = item.duration / n;
      const res = await sendSamples(item, [...Array(n).keys()], stale, true);
      if (!res) return;
      item.failed = res.failed;
      // Analysing again rebuilds the tracks; a face the user decided by hand keeps that choice
      const manual = item.tracks.filter(t => t.auto && t.manual), step = item.step;
      item.tracks = item.tracks.filter(t => !t.auto).concat(Tracks.build(res.frames).map(tr => {
        const h = { auto: true, keys: tr.keys, keep: false, dx: 0, dy: 0, scale: 1 };
        const old = manual.find(o => tr.keys.filter(k => { const p = Tracks.at(o.keys, k.t, step); return p && Math.hypot(p.x - k.x, p.y - k.y) < p.r; }).length * 2 > tr.keys.length);
        if (old) { Object.assign(h, { manual: true, keep: old.keep, fid: old.fid, dx: old.dx, dy: old.dy, scale: old.scale, adjustments: old.adjustments, scaleAdjustments: old.scaleAdjustments }); if (state.sel === old) state.sel = h; }
        return h;
      }));
      await videoThumbs(item, stale);
      if (stale()) return;
      item.analyzed = true; item.status = 'ready'; item.note = () => videoNote(item); item.note();
    } catch (e) {
      if (stale()) return;
      item.status = 'error'; item.warn = true; item.note = () => errorNote(e, true);
    }
    sayNote(item);
    if (cur() === item) draw();
  }
  $('detect').onclick = () => { const it = cur(); if (loaded(it)) enqueueDetect(it); };

  function windowTimes(center, radius, duration) {
    const start = Math.max(0, center - radius), end = Math.min(Math.max(0, duration - 0.05), center + radius);
    const times = [start, end, center];
    for (let t = start + MIN_STEP; t < end; t += MIN_STEP) times.push(t);
    return [...new Set(times.map(t => Math.round(t * 1000) / 1000))].sort((a, b) => a - b);
  }

  function trackBoxAt(item, track, t) {
    const p = track.static ? track.keys[0] : Tracks.atExtended(track.keys, t, item.step || MIN_STEP, track.extension);
    if (!p) return null;
    const adjustment = Tracks.offsetAt(track.adjustments, t), r = p.r * Tracks.scaleAt(track.scaleAdjustments, t, track.scale || 1);
    const x = p.x + (track.dx || 0) + adjustment.x, y = p.y + (track.dy || 0) + adjustment.y;
    return { x: x - r, y: y - 1.2 * r, width: 2 * r, height: 2.4 * r };
  }

  function mergeWindowTrack(item, candidate, start, end) {
    const keys = candidate.keys.map(k => ({ ...k })).sort((a, b) => a.t - b.t);
    const first = keys[0], last = keys[keys.length - 1];
    if (first.t > start + 0.001) keys.unshift({ ...first, t: start, seed: false });
    if (last.t < end - 0.001) keys.push({ ...last, t: end, seed: false });
    const overlaps = item.tracks.map(track => {
      const count = keys.reduce((n, key) => {
        const old = trackBoxAt(item, track, key.t);
        return n + (old && key.box && Tracks.iou(key.box, old) > 0.5 ? 1 : 0);
      }, 0);
      return { track, count };
    }).filter(x => x.count > 0).sort((a, b) => b.count - a.count);
    const target = overlaps.length ? overlaps[0].track : null;
    if (!target) {
      const track = { keys, keep: false, dx: 0, dy: 0, scale: 1, manual: true };
      item.tracks.push(track);
      return { track, added: true };
    }
    if (target.static) return { track: target, added: false };
    target.keys = Tracks.mergeKeys(target.keys, keys, (merged, t) => trackBoxAt(item, { ...target, keys: merged }, t));
    target.manual = true;
    target.thumbUrl = null;
    return { track: target, added: false };
  }

  async function reanalyzeWindow(item, bbox, radius) {
    if (item.reanalysis || item.removed) return;
    const center = Math.max(0, Math.min(item.duration - 0.05, nowOf(item)));
    const times = windowTimes(center, radius, item.duration);
    const seedIndex = times.findIndex(t => Math.abs(t - center) < 0.001);
    if (times.length > 17 || seedIndex < 0) throw new Error('Invalid reanalysis window');
    const start = times[0], end = times[times.length - 1];
    const requestId = item.windowRequest = (item.windowRequest || 0) + 1;
    const stale = () => item.removed || item.windowRequest !== requestId;
    item.reanalysis = { start, end };
    refresh();
    try {
      const response = await oneAtATime(item, async () => {
        const video = item.av, frame = document.createElement('canvas');
        const cx = frame.getContext('2d'), blobs = [];
        const scales = [], initialScale = Math.min(1, REANALYZE_SIDE / Math.max(item.w, item.h));
        if (video.readyState < 2) await once(video, 'loadeddata');
        for (const t of times) {
          if (stale()) return null;
          await seekTo(video, t);
          let scale = initialScale, blob = null;
          for (let attempt = 0; attempt < 6; attempt++) {
            frame.width = Math.max(1, Math.round(item.w * scale));
            frame.height = Math.max(1, Math.round(item.h * scale));
            cx.drawImage(video, 0, 0, frame.width, frame.height);
            blob = await new Promise(resolve => frame.toBlob(resolve, 'image/jpeg', 0.8));
            if (!blob || blob.size <= MAX_REANALYZE_FRAME_BYTES) break;
            scale *= 0.75;
          }
          if (!blob || blob.size > MAX_REANALYZE_FRAME_BYTES) throw new Error('Could not encode a bounded video frame');
          scales.push({ x: frame.width / item.w, y: frame.height / item.h });
          blobs.push(blob);
        }
        const seedScale = scales[seedIndex];
        const scaledSeed = {
          x: bbox.x * seedScale.x, y: bbox.y * seedScale.y,
          width: bbox.width * seedScale.x, height: bbox.height * seedScale.y,
        };
        return { result: await postReanalyzeWindow(blobs, times, seedIndex, scaledSeed), scales };
      });
      if (!response || stale()) return;
      const { result: analysis, scales } = response;
      const seedFrame = analysis.frames[seedIndex];
      if (!seedFrame) throw new Error('Missing seed frame in response');
      const upscaleFace = (face, i) => ({
        ...face, x: face.x / scales[i].x, y: face.y / scales[i].y,
        width: face.width / scales[i].x, height: face.height / scales[i].y,
      });
      const seed = toBox(bbox, 1.15);
      seed.seed = true;
      const seedMatches = seedFrame.faces.map(face => toBox(upscaleFace(face, seedIndex), 1.25))
        .sort((a, b) => Tracks.iou(bbox, b.box) - Tracks.iou(bbox, a.box));
      const selectedSeed = seedMatches.length && Tracks.iou(bbox, seedMatches[0].box) > 0.5
        ? Object.assign(seedMatches[0], { seed: true }) : seed;
      const frames = analysis.frames.map((frame, i) => ({
        t: frame.t,
        compared: false,
        faces: i === seedIndex ? [selectedSeed] : frame.faces.map(face => toBox(upscaleFace(face, i), 1.25)),
      }));
      const candidate = Tracks.build(frames).find(track => track.keys.some(key => key.seed));
      if (!candidate) throw new Error('Seeded face track was not created');
      const result = mergeWindowTrack(item, candidate, start, end);
      result.track.thumbUrl = null;
      item.reviewed = false;
      if (cur() === item) {
        state.sel = result.track; state.group = [];
        draw();
      }
      const detected = analysis.frames.some(frame => frame.faces.length);
      announce(T(!detected
        ? 'No se detectaron caras en la ventana; la caja manual cubre ese rango.'
        : result.added
          ? 'Se agregó el rostro y se actualizaron las máscaras de la ventana.'
          : 'El rostro ya estaba en una pista; se completó su seguimiento sin duplicarlo.'));
    } catch (e) {
      if (!stale()) {
        flash = () => T(e && e.daily
          ? 'Hoy se alcanzó el límite diario de detecciones. Vuelve mañana.'
          : 'No pudimos reanalizar la ventana. Inténtalo de nuevo.');
        announce(flash(), true);
      }
    } finally {
      if (!stale()) { item.reanalysis = null; refresh(); }
    }
  }

  /* ---------- Masks of a file at a moment ----------
     Photos: their masks. Videos: where each track is at time t, plus its manual adjustments. */
  function masksOf(it, t) {
    if (it.kind !== 'video') return it.masks.map(m => ({ x: m.x, y: m.y, r: m.r, keep: m.keep, h: m }));
    const out = [];
    for (const tr of it.tracks || []) {
      const p = tr.static ? tr.keys[0] : Tracks.atExtended(tr.keys, t, it.step || MIN_STEP, tr.extension);
      if (p) {
        const adjustment = Tracks.offsetAt(tr.adjustments, t);
        const scale = Tracks.scaleAt(tr.scaleAdjustments, t, tr.scale || 1);
        out.push({ x: p.x + tr.dx + adjustment.x, y: p.y + tr.dy + adjustment.y, r: p.r * scale, keep: tr.keep, h: tr });
      }
    }
    return out;
  }
  const handlesOf = it => (it.kind === 'video' ? it.tracks || [] : it.masks);

  /* ---------- Drawing ---------- */
  const baseR = it => Math.min(it.w, it.h) * 0.08;
  function ellipse(c, m) { c.beginPath(); c.ellipse(m.x, m.y, m.r, m.r * 1.2, 0, 0, Math.PI * 2); }

  function drawBlur(c, it, m, src) {
    const rx = m.r, ry = m.r * 1.2;
    c.save(); ellipse(c, m); c.clip();
    if (supportsFilter) {
      c.filter = `blur(${Math.max(6, m.r * (it.style.intensity / 100) * 0.55)}px)`;
      // Draw twice so the edges don't leak the original
      c.drawImage(src, 0, 0, it.w, it.h);
      c.drawImage(src, 0, 0, it.w, it.h);
      c.filter = 'none';
      c.restore();
    } else { c.restore(); drawPixel(c, m, it.style.intensity); } // browsers without canvas filters
  }

  // Pixelado: shrink the face area to a few cells and enlarge it again without smoothing.
  // Taken from the frame already drawn on this canvas, so it works for photos and videos.
  function drawPixel(c, m, intensity) {
    const rx = m.r, ry = m.r * 1.2, cells = pixelCells(intensity);
    const off = document.createElement('canvas'); off.width = cells; off.height = Math.round(cells * 1.2);
    off.getContext('2d').drawImage(c.canvas, m.x - rx, m.y - ry, rx * 2, ry * 2, 0, 0, off.width, off.height);
    c.save(); ellipse(c, m); c.clip();
    c.imageSmoothingEnabled = false;
    c.drawImage(off, m.x - rx, m.y - ry, rx * 2, ry * 2);
    c.restore();
  }

  function drawSticker(c, m, st) {
    const s = m.r * 1.2 * 2.15; // badge diameter covering the whole ellipse
    c.save();
    c.beginPath(); c.arc(m.x, m.y, s / 2, 0, Math.PI * 2);
    if (st.sticker === 'custom' && st.customSticker) {
      c.fillStyle = '#FFFFFF'; c.fill(); c.clip();
      const im = st.customSticker, k = Math.max(s / im.width, s / im.height);
      c.drawImage(im, m.x - im.width * k / 2, m.y - im.height * k / 2, im.width * k, im.height * k);
    } else {
      const e = st.sticker === 'custom' ? EMOJIS[1] : st.sticker;
      c.fillStyle = e.bg; c.fill(); c.clip();
      c.font = emojiFont(s * 0.98); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      const mt = c.measureText(e.char);
      c.fillText(e.char, m.x, m.y + (mt.actualBoundingBoxAscent - mt.actualBoundingBoxDescent) / 2);
    }
    c.restore();
  }

  // src: the image, or a <video> showing the frame at time t
  function render(c, it, withUI, src, t) {
    const st = it.style;
    c.clearRect(0, 0, it.w, it.h);
    c.drawImage(src, 0, 0, it.w, it.h);
    masksOf(it, t).forEach(m => {
      if (m.keep) {
        if (withUI) { c.save(); c.lineWidth = Math.max(3, it.w / 300); c.strokeStyle = '#20B2AA'; ellipse(c, m); c.stroke(); c.restore(); }
      } else if (st.mode === 'blur') drawBlur(c, it, m, src);
      else if (st.mode === 'pixel') drawPixel(c, m, st.intensity);
      else drawSticker(c, m, st);
      if (withUI && isSel(m.h)) {
        const lw = Math.max(3, it.w / 260), sm = { ...m, r: m.r * (st.mode === 'sticker' ? 1.08 : 1) + lw };
        c.save(); c.lineWidth = lw * 2.2; c.strokeStyle = 'rgba(0,0,128,.55)'; ellipse(c, sm); c.stroke();
        c.lineWidth = lw; c.setLineDash([lw * 4, lw * 3]); c.strokeStyle = '#FFD700'; ellipse(c, sm); c.stroke();
        c.restore();
      }
    });
  }

  /* ---------- Editor video (preview with play, pause and seek) ---------- */
  const ev = $('video');
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function updateBar() {
    const it = cur(); if (!it || it.kind !== 'video' || !it.duration) return;
    $('vplay').textContent = ev.paused ? '▶' : '❚❚';
    $('vplay').setAttribute('aria-label', T(ev.paused ? 'Reproducir' : 'Pausar'));
    $('vseek').setAttribute('aria-valuetext', T('{a} de {b}', { a: fmt(ev.currentTime), b: fmt(it.duration) }));
    $('vspeed').textContent = decimal(ev.playbackRate) + '×';
    $('vspeed').setAttribute('aria-label', T('Velocidad: {s}×', { s: decimal(ev.playbackRate) }));
    if (!seeking) $('vseek').value = Math.round(ev.currentTime / it.duration * 1000);
    $('vtime').textContent = `${fmt(ev.currentTime)} / ${fmt(it.duration)}`;
  }
  let seeking = false;
  $('vplay').onclick = () => { if (ev.paused) { if (ev.ended) ev.currentTime = 0; ev.play().catch(() => {}); } else ev.pause(); };
  $('vseek').oninput = e => { const it = cur(); if (!it || !it.duration) return; seeking = true; ev.currentTime = it.duration * (+e.target.value) / 1000; };
  $('vseek').onchange = () => { seeking = false; };
  // Going through the video little by little: one analysed moment back or forward, or slower playback
  function stepVideo(dir) {
    const it = cur(); if (!it || it.kind !== 'video' || !it.duration) return;
    ev.pause();
    ev.currentTime = Math.max(0, Math.min(it.duration, ev.currentTime + dir * (it.step || MIN_STEP)));
  }
  $('vprev').onclick = () => stepVideo(-1);
  $('vnext').onclick = () => stepVideo(1);
  const SPEEDS = [1, 0.5, 0.25];
  $('vspeed').onclick = () => {
    const next = SPEEDS[(SPEEDS.indexOf(ev.playbackRate) + 1) % SPEEDS.length] || 1;
    ev.playbackRate = next; updateBar();
  };
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || !/^Arrow(Left|Right)$/.test(e.key) || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || (dlg && dlg.open)) return;
    const it = cur(); if (!it || it.kind !== 'video' || !loaded(it)) return;
    e.preventDefault(); stepVideo(e.key === 'ArrowLeft' ? -1 : 1);
  });
  // With requestVideoFrameCallback, masks use the time of the frame on screen (mediaTime):
  // currentTime can be ahead of it, and the masks would then run ahead of the faces.
  function playLoop(_, meta) {
    if (ev.paused || ev.ended) return;
    paint(meta && meta.mediaTime); updateBar();
    ev.requestVideoFrameCallback ? ev.requestVideoFrameCallback(playLoop) : requestAnimationFrame(playLoop);
  }
  ev.addEventListener('play', () => { updateBar(); playLoop(); });
  ['pause', 'ended', 'seeked', 'loadeddata'].forEach(e => ev.addEventListener(e, () => { paint(); updateBar(); }));

  // Only the picture: cheap enough to run on every video frame
  function paint(t) {
    const it = cur(); if (!loaded(it)) return;
    if (it.kind === 'video') { if (ev.dataset.id === String(it.id) && ev.readyState >= 2) render(ctx, it, true, ev, t == null ? ev.currentTime : t); }
    else render(ctx, it, true, it.img, 0);
    placePop(it, it.kind === 'video' ? (t == null ? ev.currentTime : t) : 0);
  }
  // The size control of the selected covered face sits right under its mask (above it when
  // there is no room below), so it follows the face while the video moves
  function placePop(it, t) {
    const pop = $('maskPop'), h = state.sel;
    const m = h && !h.keep ? masksOf(it, t).find(x => x.h === h) : null;
    if (!m || !canvas.clientWidth) { pop.hidden = true; return; }
    pop.hidden = false;
    $('remove').hidden = !!h.auto; // detected faces are left visible from the list, not removed
    const k = canvas.clientWidth / canvas.width, ry = m.r * 1.2 * (it.style.mode === 'sticker' ? 1.08 : 1);
    const wrap = $('canvasWrap'), pw = pop.offsetWidth, ph = pop.offsetHeight;
    const left = Math.min(Math.max(canvas.offsetLeft + m.x * k, pw / 2 + 4), wrap.clientWidth - pw / 2 - 4);
    let top = canvas.offsetTop + (m.y + ry) * k + 10;
    if (top + ph > canvas.offsetTop + canvas.clientHeight) top = Math.max(canvas.offsetTop + 4, canvas.offsetTop + (m.y - ry) * k - 10 - ph);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  window.addEventListener('resize', () => { const it = cur(); if (loaded(it)) paint(); });
  function draw() {
    const it = cur();
    if (loaded(it)) {
      paint();
      const sel = handlesOf(it).includes(state.sel) ? state.sel : null;
      if (!sel) state.sel = null;
      state.group = state.group.filter(h => handlesOf(it).includes(h));
      if (sel) {
        $('size').value = Math.round(it.kind === 'video' ? Tracks.scaleAt(sel.scaleAdjustments, nowOf(it), sel.scale || 1) * 100 : sel.r / baseR(it) * 100);
        $('sizeOut').textContent = $('size').value + '%';
        $('size').setAttribute('aria-valuetext', $('size').value + '%');
      }
      placePop(it, nowOf(it));
      $('hint').hidden = handlesOf(it).length > 0 || it.status === 'detecting' || it.status === 'queued';
    }
    refresh();
  }

  /* ---------- Show the current file in the editor ---------- */
  function showItem() {
    const it = cur(), isVid = !!(it && it.kind === 'video');
    drop.hidden = state.items.length > 0;
    $('canvasWrap').classList.toggle('on', loaded(it));
    $('vbar').hidden = !(isVid && loaded(it));
    $('loadingMsg').hidden = !it || loaded(it);
    $('loadingMsg').textContent = !it ? '' : it.status === 'broken' ? T('No pudimos abrir este archivo.')
      : it.status === 'toolong' ? T('Este video dura más de 1 minuto. Recórtalo y súbelo de nuevo.') : T('Cargando archivo…');
    $('hint').hidden = true;
    $('hint').firstElementChild.textContent = T(isVid ? 'Pausa y toca un rostro para cubrirlo en todo el video' : 'Toca un rostro para cubrirlo');
    if (isVid && loaded(it)) { if (ev.dataset.id !== String(it.id)) { ev.pause(); ev.src = it.url; ev.dataset.id = it.id; } }
    else if (ev.dataset.id) { ev.pause(); ev.removeAttribute('src'); ev.dataset.id = ''; ev.load(); }
    if (loaded(it)) { canvas.width = it.w; canvas.height = it.h; }
    syncStyle(); draw(); updateBar();
  }

  /* ---------- Tray + panels ---------- */
  const BADGE = {
    loading: ['Cargando', ''], queued: ['En cola', ''], detecting: ['Detectando…', ''],
    error: ['Sin conexión', 'err'], broken: ['No se pudo abrir', 'err'], toolong: ['Muy largo', 'err'],
  };
  const PENDING = ['loading', 'queued', 'detecting'];
  function badgeFor(it) {
    if (it.reanalysis) return [T('Reanalizando…'), ''];
    if (it.kind === 'video' && it.status === 'detecting') { const left = timeLeft(it); return [T('Analizando {p}%', { p: Math.round((it.progress || 0) * 100) }) + (left ? ` · ${secs(left)}` : ''), '']; }
    const hs = handlesOf(it);
    if (it.status === 'ready' || (it.status === 'error' && hs.length)) {
      const cov = hs.filter(m => !m.keep).length, vis = hs.length - cov;
      // Short, so it fits on the thumbnail: the same ✓ as the face list, covered out of all
      const say = P(cov, '{n} cubierto', '{n} cubiertos') + (vis ? P(vis, ' · {n} visible', ' · {n} visibles') : '');
      return [hs.length ? `✓ ${cov}/${hs.length}` : say, 'ok', say];
    }
    const b = BADGE[it.status];
    return b ? [T(b[0]), b[1]] : ['', ''];
  }
  const exportable = it => loaded(it) && !PENDING.includes(it.status) && !it.reanalysis && (it.kind !== 'video' || !!videoType);
  function syncVideoTools(it) {
    const isVideo = !!(it && it.kind === 'video' && loaded(it));
    $('videoTools').hidden = !isVideo;
    $('manualFaceMode').disabled = !isVideo || !!(it && (PENDING.includes(it.status) || it.reanalysis));
    $('manualFaceMode').setAttribute('aria-pressed', String(!!(it && it.manualMode)));
    $('manualFaceMode').textContent = T(it && it.manualMode ? 'Cancelar dibujo' : 'Agregar rostro manual');
    const selected = isVideo && it.tracks.includes(state.sel) && !state.sel.static;
    $('extendTools').hidden = !selected || !!it.reanalysis;
    $('extendTrack').disabled = !selected || !!it.reanalysis;
    const status = $('windowStatus'), range = $('windowRange');
    const job = isVideo && it.reanalysis;
    status.hidden = !job;
    if (job) {
      $('windowStatusText').textContent = T('Reanalizando {a}–{b}…', { a: fmt(job.start), b: fmt(job.end) });
      range.style.left = (job.start / it.duration * 100) + '%';
      range.style.width = (Math.max(0, job.end - job.start) / it.duration * 100) + '%';
    }
  }
  const thumbsEl = $('thumbs');
  let wasPending = false;
  function renderTray() {
    $('tray').hidden = state.items.length === 0;
    const imgs = state.items.filter(i => i.kind === 'image'), vids = state.items.length - imgs.length;
    const usable = state.items.filter(i => !['broken', 'toolong'].includes(i.status));
    const pending = usable.filter(i => PENDING.includes(i.status)).length;
    $('trayTitle').textContent = T('Tus archivos ({n})', { n: state.items.length });
    $('trayStatus').textContent = pending
      ? T('Detectando rostros: {a} de {b} archivos listos', { a: usable.length - pending, b: usable.length })
      : [imgs.length && P(imgs.length, '{n} foto', '{n} fotos'), vids && P(vids, '{n} video', '{n} videos')].filter(Boolean).join(' · ');
    // All files done: said once
    if (wasPending && !pending && usable.length > 1) announce(T('Terminamos de buscar rostros en {n} archivos.', { n: usable.length }));
    wasPending = pending > 0;
    // Rebuild only what changed: keep elements keyed by id so thumbnails don't flicker
    const seen = new Set();
    state.items.forEach((it, idx) => {
      seen.add(String(it.id));
      let el = thumbsEl.querySelector(`.thumb[data-id="${it.id}"]`);
      if (!el) {
        el = document.createElement('div'); el.className = 'thumb'; el.dataset.id = it.id;
        const media = it.kind === 'video' ? `<video src="${it.url}#t=0.1" muted preload="metadata"></video>` : `<img alt="" src="${it.url}">`;
        el.innerHTML = `<button type="button" class="pick">${media}</button><span class="badge"></span><button type="button" class="x">×</button>`;
        el.querySelector('.pick').onclick = () => { state.current = it.id; state.sel = null; showItem(); };
        el.querySelector('.x').onclick = () => removeItem(it.id);
      }
      const [txt, cls, say] = badgeFor(it), b = el.querySelector('.badge');
      b.textContent = txt; b.className = 'badge ' + cls; b.setAttribute('aria-hidden', 'true');
      el.querySelector('.pick').setAttribute('aria-label', txt ? T('Abrir {name}: {state}', { name: it.name, state: say || txt }) : T('Abrir {name}', { name: it.name }));
      el.querySelector('.x').setAttribute('aria-label', T('Quitar {name}', { name: it.name }));
      el.setAttribute('aria-current', String(it.id === state.current));
      if (thumbsEl.children[idx] !== el) thumbsEl.insertBefore(el, thumbsEl.children[idx] || null);
    });
    [...thumbsEl.querySelectorAll('.thumb[data-id]')].forEach(el => { if (!seen.has(el.dataset.id)) el.remove(); });
    let add = thumbsEl.querySelector('.add');
    if (state.items.length < MAX_FILES) {
      if (!add) { add = document.createElement('label'); add.className = 'thumb add'; add.htmlFor = 'file'; add.setAttribute('role', 'button'); add.tabIndex = 0; }
      add.innerHTML = `<span aria-hidden="true">+<small>${T('Agregar')}</small></span>`; add.setAttribute('aria-label', T('Agregar más archivos'));
      thumbsEl.appendChild(add);
    } else if (add) add.remove();
    return { pending, usable };
  }

  function refresh() {
    const { pending, usable } = renderTray(), it = cur();
    renderFaces();
    // Paso 3: faces of the current file
    $('facesStep').classList.toggle('locked', !it);
    $('panelFile').textContent = it ? it.name : T('Sube un archivo para empezar');
    $('panelFile').title = it ? it.name : '';
    const ok = loaded(it), busy = !!(it && (PENDING.includes(it.status) || it.reanalysis)), isVid = !!(it && it.kind === 'video');
    syncVideoTools(it);
    $('detect').disabled = !ok || busy;
    $('detect').textContent = T(it && it.reanalysis ? 'Reanalizando…' : busy ? (isVid ? 'Analizando…' : 'Detectando…') : (isVid ? 'Analizar de nuevo' : 'Detectar de nuevo'));
    // The image, for screen readers: which file, and how many faces are covered and visible
    const hsAll = ok ? handlesOf(it) : [], covN = hsAll.filter(h => !h.keep).length;
    canvas.setAttribute('aria-label', !ok ? T('Sube un archivo para empezar') : hsAll.length
      ? T('Vista previa de {name}: {c} cubiertas y {v} visibles. Para elegir qué caras cubrir, usa la lista de caras.', { name: it.name, c: covN, v: hsAll.length - covN })
      : T('Vista previa de {name}: no hay caras marcadas. Enter agrega una máscara.', { name: it.name }));
    $('clear').disabled = !ok || busy;
    $('count').textContent = ok ? handlesOf(it).filter(m => !m.keep).length : '–';
    $('legend').hidden = !(ok && handlesOf(it).some(m => m.keep));
    if (!ok) $('maskPop').hidden = true;
    const note = $('facesNote');
    if (flash) { note.className = 'note warn'; note.textContent = flash(); }
    else if (isVid && it.status === 'detecting') {
      note.className = 'note';
      const left = timeLeft(it);
      note.textContent = T('Analizando el video: {p}%', { p: Math.round((it.progress || 0) * 100) }) + (left ? T(', quedan aprox. {t}', { t: secs(left) }) : '') + `. ${PACE_TEXT()}`
        + T(' (este video: unos {d})', { d: secs(it.duration * SECONDS_PER_VIDEO_SECOND) })
        + T('. Enviamos solo algunos cuadros para buscar rostros; el video no sale de tu dispositivo y los cuadros no se guardan.');
    } else if (isVid && it.status === 'queued' && it.duration) {
      note.className = 'note';
      note.textContent = `${T('Este video está en cola para buscar rostros.')} ${PACE_TEXT()}` + T(': este tardará unos {d}.', { d: secs(it.duration * SECONDS_PER_VIDEO_SECOND) });
    } else { note.className = 'note' + (it && it.warn ? ' warn' : ''); note.textContent = (it && it.note && it.note()) || T(TT('Haz clic sobre cada rostro. Arrastra una máscara para moverla.', 'Toca cada rostro. Arrastra una máscara para moverla.')); }
    // Paso 4: review. Files with something to check must be confirmed before processing.
    const ready = state.items.filter(exportable), toReview = ready.filter(needsReview).length;
    $('finish').hidden = state.items.length === 0;
    $('reviewStep').classList.toggle('locked', ready.length === 0);
    $('openReview').disabled = pending > 0 || ready.length === 0 || exporting;
    mbarState(pending, ready.length, toReview);
    $('reviewNote').className = 'note' + (toReview ? ' warn' : '');
    $('reviewNote').textContent = pending > 0 ? T('Cuando termine la detección podrás ver cómo quedará cada archivo.')
      : toReview ? P(toReview, '{n} archivo necesita tu revisión antes de procesarlo: caras dudosas, caras visibles o videos que hay que mirar completos.', '{n} archivos necesitan tu revisión antes de procesarlos: caras dudosas, caras visibles o videos que hay que mirar completos.')
      : T(ready.length ? 'Todo revisado. Igual puedes ver la vista previa de cómo quedará cada archivo.' : 'Antes de procesar, mira cómo quedará cada archivo.');
    // Paso 5: process once, then download or share what was processed
    $('downloadStep').classList.toggle('locked', state.items.length === 0);
    const todo = toProcess(), fresh = processed();
    if (!exporting) {
      const pbtn = $('process');
      pbtn.disabled = pending > 0 || !todo.length;
      pbtn.textContent = pending > 0 ? T('Detectando rostros ({a}/{b})…', { a: usable.length - pending, b: usable.length })
        : todo.length ? (state.items.some(i => i.out) ? P(todo.length, 'Procesar {n} archivo más', 'Procesar {n} archivos más') : P(todo.length, 'Procesar {n} archivo', 'Procesar {n} archivos'))
        : T(fresh.length ? 'Todo procesado' : 'Procesar archivos');
      const vids = todo.filter(i => i.kind === 'video'), secsVid = vids.reduce((a, i) => a + i.duration, 0);
      $('processNote').className = 'note' + (toReview ? ' warn' : '');
      $('processNote').textContent = (toReview ? P(toReview, 'Revisa {n} archivo para poder procesarlo. ', 'Revisa {n} archivos para poder procesarlos. ') : '')
        + (vids.length ? T('Los videos tardarán unos {t}.', { t: secs(secsVid) }) : '');
      const chosen = fresh.filter(i => state.chosen.has(i.id));
      $('downloadAll').disabled = !fresh.length;
      $('downloadAll').textContent = fresh.length > 1 ? T('Descargar todo ({n}, .zip)', { n: fresh.length }) : T('Descargar todo');
      $('downloadSel').disabled = !chosen.length;
      $('downloadSel').textContent = chosen.length ? T('Descargar seleccionados ({n})', { n: chosen.length }) : T('Descargar seleccionados');
      $('share').disabled = !fresh.length;
      $('share').textContent = chosen.length ? T('Compartir seleccionados ({n})', { n: chosen.length }) : T('Compartir todo (WhatsApp, Instagram…)');
    }
    renderOuts();
    const vids = state.items.some(i => i.kind === 'video');
    $('downloadNote').hidden = !(vids && !videoType);
    $('downloadNote').textContent = T('Este navegador no puede crear videos; prueba con Chrome, Edge, Firefox o Safari actualizados.');
  }

  /* ---------- Interaction: add, select, drag masks ----------
     Videos: clicking a face selects its track (the mask that follows it). Clicking where
     there is no mask adds a fixed mask for the whole video. A manual position change is local
     to the current moment and fades into the neighboring frames. */
  const toCanvas = e => Tracks.toFramePoint(e.clientX, e.clientY, canvas.getBoundingClientRect(), canvas.width, canvas.height);
  const nowOf = it => (it.kind === 'video' ? ev.currentTime : 0);
  $('manualFaceMode').onclick = () => {
    const it = cur();
    if (!it || it.kind !== 'video' || it.reanalysis) return;
    it.manualMode = !it.manualMode;
    if (it.manualMode) { ev.pause(); state.sel = null; state.group = []; }
    draw();
    if (it.manualMode) { canvas.focus(); announce(T('Dibuja un rectángulo alrededor del rostro, o pulsa Enter para usar una caja centrada.')); }
  };
  $('extendTrack').onclick = () => {
    const it = cur(), track = state.sel;
    if (!it || it.kind !== 'video' || !track || track.static || it.reanalysis) return;
    const from = nowOf(it), selected = $('extendDuration').value;
    const to = selected === 'end' ? it.duration : Math.min(it.duration, from + Number(selected));
    const extension = Tracks.extend(track.keys, from, to, it.step || MIN_STEP, track.extension);
    if (!extension) return;
    track.extension = extension;
    it.reviewed = false;
    draw();
    announce(T('La máscara se extenderá durante {n}.', { n: selected === 'end' ? T('hasta el final') : secs(to - from) }));
  };
  const hit = (masks, p) => { for (let i = masks.length - 1; i >= 0; i--) { const m = masks[i]; const k = S().mode === 'sticker' ? 1.08 : 1; if (((p.x - m.x) / (m.r * k)) ** 2 + ((p.y - m.y) / (m.r * 1.2 * k)) ** 2 <= 1) return m.h; } return null; };
  // Pressing where there is no mask: a click adds a mask there; holding and dragging draws a
  // square, and the faces inside it are selected together
  let drag = null, square = null, manualDraw = null;
  function drawManualBox(box) {
    const it = cur(), lw = Math.max(2, it.w / 400);
    ctx.save(); ctx.fillStyle = 'rgba(255,110,180,.2)'; ctx.fillRect(box.x, box.y, box.width, box.height);
    ctx.lineWidth = lw; ctx.setLineDash([lw * 4, lw * 3]); ctx.strokeStyle = '#FF6EB4'; ctx.strokeRect(box.x, box.y, box.width, box.height);
    ctx.restore();
  }
  canvas.addEventListener('pointerdown', e => {
    const it = cur(); if (!loaded(it)) return;
    flash = '';
    if (it.kind === 'video') ev.pause();
    if (it.kind === 'video' && it.manualMode && !it.reanalysis) {
      const p = toCanvas(e);
      manualDraw = { item: it, p, q: p };
      canvas.setPointerCapture(e.pointerId);
      paint(); drawManualBox({ x: p.x, y: p.y, width: 0, height: 0 });
      return;
    }
    const p = toCanvas(e), h = hit(masksOf(it, nowOf(it)), p);
    canvas.setPointerCapture(e.pointerId);
    if (!h) { square = { p, q: p, cx: e.clientX, cy: e.clientY, on: false }; return; }
    state.sel = h; state.group = [];
    if (it.kind === 'video') {
      const t = nowOf(it), adjustment = Tracks.offsetAt(h.adjustments, t);
      drag = { p, t, ox: h.dx + adjustment.x, oy: h.dy + adjustment.y, adjustments: (h.adjustments || []).map(k => ({ ...k })) };
    } else drag = { p, ox: h.x, oy: h.y };
    draw();
  });
  function drawSquare(sq) {
    const it = cur(), lw = Math.max(2, it.w / 400);
    const x = Math.min(sq.p.x, sq.q.x), y = Math.min(sq.p.y, sq.q.y), w = Math.abs(sq.q.x - sq.p.x), h = Math.abs(sq.q.y - sq.p.y);
    ctx.save(); ctx.fillStyle = 'rgba(255,215,0,.18)'; ctx.fillRect(x, y, w, h);
    ctx.lineWidth = lw; ctx.setLineDash([lw * 4, lw * 3]); ctx.strokeStyle = '#FFD700'; ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }
  canvas.addEventListener('pointermove', e => {
    const it = cur(); if (!loaded(it)) return;
    const p = toCanvas(e);
    if (manualDraw && manualDraw.item === it) {
      manualDraw.q = p;
      const x = Math.min(manualDraw.p.x, p.x), y = Math.min(manualDraw.p.y, p.y);
      paint(); drawManualBox({ x, y, width: Math.abs(p.x - manualDraw.p.x), height: Math.abs(p.y - manualDraw.p.y) });
      return;
    }
    if (square) {
      square.q = p;
      if (!square.on && Math.hypot(e.clientX - square.cx, e.clientY - square.cy) > 6) square.on = true;
      if (square.on) { paint(); drawSquare(square); }
      return;
    }
    if (drag && state.sel) {
      const nx = drag.ox + p.x - drag.p.x, ny = drag.oy + p.y - drag.p.y;
      if (it.kind === 'video') {
        state.sel.adjustments = Tracks.adjustOffsets(drag.adjustments, drag.t, nx - state.sel.dx, ny - state.sel.dy, it.duration);
        if (state.sel.auto) state.sel.manual = true;
      } else { state.sel.x = nx; state.sel.y = ny; }
      it.reviewed = false; paint();
    } else canvas.style.cursor = hit(masksOf(it, nowOf(it)), p) ? 'move' : 'crosshair';
  });
  // A fixed video mask that was moved gets a new picture in the list
  canvas.addEventListener('pointerup', () => {
    const it = cur();
    if (manualDraw) {
      const d = manualDraw; manualDraw = null;
      if (d.item !== it || !loaded(it)) { paint(); return; }
      const x = Math.max(0, Math.min(it.w, Math.min(d.p.x, d.q.x)));
      const y = Math.max(0, Math.min(it.h, Math.min(d.p.y, d.q.y)));
      const right = Math.max(0, Math.min(it.w, Math.max(d.p.x, d.q.x)));
      const bottom = Math.max(0, Math.min(it.h, Math.max(d.p.y, d.q.y)));
      const bbox = { x, y, width: right - x, height: bottom - y };
      paint();
      if (bbox.width < 8 || bbox.height < 8) { announce(T('Dibuja un rectángulo alrededor del rostro.')); return; }
      reanalyzeWindow(it, bbox, Number($('reanalyzeWindow').value));
      return;
    }
    if (square && loaded(it)) {
      const sq = square; square = null;
      if (sq.on) {
        const x0 = Math.min(sq.p.x, sq.q.x), x1 = Math.max(sq.p.x, sq.q.x), y0 = Math.min(sq.p.y, sq.q.y), y1 = Math.max(sq.p.y, sq.q.y);
        return selectGroup(masksOf(it, nowOf(it)).filter(m => m.x >= x0 && m.x <= x1 && m.y >= y0 && m.y <= y1).map(m => m.h));
      }
      // A click: a new mask there
      const p = sq.p; let h;
      if (it.kind === 'video') { h = { static: true, keys: [{ t: 0, x: p.x, y: p.y, r: baseR(it) }], keep: false, dx: 0, dy: 0, scale: 1 }; it.tracks.push(h); }
      else { h = { x: p.x, y: p.y, r: baseR(it), keep: false }; it.masks.push(h); }
      it.reviewed = false; state.sel = h; state.group = []; draw();
      return;
    }
    if (drag && state.sel && it && it.kind === 'video') state.sel.thumbUrl = null;
    drag = null; refresh();
  });
  canvas.addEventListener('pointercancel', () => { manualDraw = null; square = null; drag = null; paint(); });

  $('size').oninput = e => {
    const it = cur(), m = state.sel; if (!it || !m) return;
    if (it.kind === 'video') {
      ev.pause();
      const t = nowOf(it);
      m.scaleAdjustments = Tracks.adjustScales(m.scaleAdjustments, t, (+e.target.value) / 100, it.duration, m.scale || 1);
      if (m.static) m.thumbUrl = null;
    } else m.r = baseR(it) * (+e.target.value) / 100;
    it.reviewed = false; draw();
  };
  $('remove').onclick = () => {
    const it = cur(); if (!it || !state.sel) return;
    const fromPop = $('maskPop').contains(document.activeElement);
    if (it.kind === 'video') it.tracks = it.tracks.filter(t => t !== state.sel); else it.masks = it.masks.filter(m => m !== state.sel);
    it.reviewed = false; state.sel = null; draw();
    announce(T('Máscara quitada.'));
    if (fromPop) canvas.focus(); // the control disappears: keep the keyboard on the image
  };
  /* Keyboard on the image (it can take the focus): Enter adds a mask in the middle, the arrows
     move the selected mask, + and − resize it. Left and right with nothing selected step the
     video (handled below, on the document). */
  canvas.addEventListener('keydown', e => {
    const it = cur(); if (!loaded(it)) return;
    const h = state.sel, k = e.shiftKey ? 0.05 : 0.01, d = Math.max(2, Math.round(Math.min(it.w, it.h) * k));
    if (e.key === 'Enter') {
      e.preventDefault(); if (it.kind === 'video') ev.pause();
      if (it.kind === 'video' && it.manualMode && !it.reanalysis) {
        const w = baseR(it) * 2, hh = w * 1.2;
        reanalyzeWindow(it, { x: (it.w - w) / 2, y: (it.h - hh) / 2, width: w, height: hh }, Number($('reanalyzeWindow').value));
        return;
      }
      let m;
      if (it.kind === 'video') { m = { static: true, keys: [{ t: 0, x: it.w / 2, y: it.h / 2, r: baseR(it) }], keep: false, dx: 0, dy: 0, scale: 1 }; it.tracks.push(m); }
      else { m = { x: it.w / 2, y: it.h / 2, r: baseR(it), keep: false }; it.masks.push(m); }
      it.reviewed = false; state.sel = m; state.group = []; draw();
      announce(T('Máscara agregada en el centro. Muévela con las flechas; + y − cambian su tamaño.'));
    } else if (h && /^Arrow(Up|Down|Left|Right)$/.test(e.key)) {
      e.preventDefault();
      const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
      if (it.kind === 'video') {
        const t = nowOf(it), adjustment = Tracks.offsetAt(h.adjustments, t);
        h.adjustments = Tracks.adjustOffsets(h.adjustments, t, adjustment.x + dx, adjustment.y + dy, it.duration);
        if (h.auto) h.manual = true;
        h.thumbUrl = null;
      } else { h.x += dx; h.y += dy; }
      it.reviewed = false; draw();
    } else if (h && !h.keep && ['+', '=', '-', '−', '_'].includes(e.key)) {
      e.preventDefault();
      const f = ['+', '='].includes(e.key) ? 1.1 : 1 / 1.1;
      if (it.kind === 'video') {
        ev.pause();
        const t = nowOf(it), current = Tracks.scaleAt(h.scaleAdjustments, t, h.scale || 1);
        h.scaleAdjustments = Tracks.adjustScales(h.scaleAdjustments, t, Math.min(4, Math.max(0.2, current * f)), it.duration, h.scale || 1);
        if (h.static) h.thumbUrl = null;
      }
      else h.r = Math.min(baseR(it) * 4, Math.max(baseR(it) * 0.2, h.r * f));
      it.reviewed = false; draw();
      announce(T('Tamaño {n}%.', { n: $('size').value }));
    }
  });
  // Labels that open a file picker work like buttons with the keyboard too
  document.addEventListener('keydown', e => {
    const l = e.target.closest && e.target.closest('label[role="button"]');
    if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); l.click(); }
  });
  $('clear').onclick = () => { const it = cur(); if (!it) return; if (it.kind === 'video') it.tracks = []; else it.masks = []; it.reviewed = false; state.sel = null; draw(); };
  document.addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || (dlg && dlg.open)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel && !state.sel.auto) $('remove').click();
    if (e.key === 'Escape' && (state.group.length || state.sel)) { state.group = []; state.sel = null; draw(); announce(T('Selección quitada.')); }
  });

  /* ---------- Export ---------- */
  function renderToBlob(it) {
    const c = document.createElement('canvas'); c.width = it.w; c.height = it.h;
    render(c.getContext('2d'), it, false, it.img, 0);
    return new Promise(res => c.toBlob(res, 'image/png'));
  }

  // Videos are re-recorded in the browser: the video plays hidden, each frame is drawn with its
  // masks on a canvas, and MediaRecorder records that canvas plus the original sound.
  const VIDEO_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const videoType = window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? VIDEO_TYPES.find(t => MediaRecorder.isTypeSupported(t)) || null : null;
  let audioCtx = null;
  async function renderVideo(it, onProgress) {
    const v = hiddenVideo(it.url);
    v.muted = false; v.volume = 1;
    const c = document.createElement('canvas'); c.width = it.w; c.height = it.h;
    const cx = c.getContext('2d'), stream = c.captureStream(30);
    let silent = false;
    try {
      // The sound goes to the recording only, not to the speakers
      audioCtx = audioCtx || new AudioContext();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      const dest = audioCtx.createMediaStreamDestination();
      audioCtx.createMediaElementSource(v).connect(dest);
      dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    } catch (_) { v.muted = true; silent = true; }
    try {
      if (v.readyState < 2) await once(v, 'loadeddata');
      const rec = new MediaRecorder(stream, { mimeType: videoType, videoBitsPerSecond: Math.max(1_500_000, Math.round(it.w * it.h * 4)) });
      const chunks = [], stopped = new Promise(r => { rec.onstop = r; });
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      render(cx, it, false, v, 0);
      const frame = (_, meta) => {
        render(cx, it, false, v, meta ? meta.mediaTime : v.currentTime);
        onProgress(Math.min(1, v.currentTime / it.duration));
        if (!v.ended) schedule();
      };
      const schedule = () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(frame) : requestAnimationFrame(() => frame()));
      rec.start(1000);
      try { await v.play(); } catch (_) { v.muted = true; silent = true; await v.play(); }
      schedule();
      await once(v, 'ended', (it.duration + 30) * 1000);
      render(cx, it, false, v, it.duration);
      rec.stop(); await stopped;
      return { blob: new Blob(chunks, { type: videoType.split(';')[0] }), ext: videoType.startsWith('video/mp4') ? 'mp4' : 'webm', silent };
    } finally { stream.getTracks().forEach(t => t.stop()); dropVideo(v); }
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function baseNames(items) {
    const used = new Map();
    return items.map(it => {
      const base = (it.name.replace(/\.[^.]+$/, '') || T('archivo')).replace(/[\\/:*?"<>|]+/g, '-') + T('-protegida');
      const n = (used.get(base) || 0) + 1; used.set(base, n);
      return base + (n > 1 ? `-${n}` : '');
    });
  }
  // Each file is prepared once. The result stays in this tab's memory (never on a server or on
  // disk) with a signature of what was drawn: the mask style and the file's masks. Downloading
  // everything, sharing or downloading one file reuse it while that signature does not change.
  // A track's keys never change once made (analysing again makes new ones): an id stands for them
  const keysIds = new WeakMap();
  const keysId = keys => { if (!keysIds.has(keys)) keysIds.set(keys, ++uid); return keysIds.get(keys); };
  function signature(it) {
    const s = it.style, st = s.sticker === 'custom' ? 'custom:' + (s.customSticker && s.customSticker.rev) : s.sticker.char;
    const hs = it.kind === 'video'
      ? it.tracks.map(t => [t.keep, t.dx, t.dy, t.adjustments || [], t.scale, t.scaleAdjustments || [], t.extension || null, t.static ? t.keys.map(k => [k.t, k.x, k.y, k.r]) : keysId(t.keys)])
      : it.masks.map(m => [m.keep, m.x, m.y, m.r]);
    return JSON.stringify([s.mode, s.intensity, st, hs]);
  }
  const prepared = it => !it.reanalysis && !!(it.out && it.out.sig === signature(it));
  async function prepareOne(it, label) {
    const sig = signature(it);
    if (it.out && it.out.sig === sig) return;
    let out;
    if (it.kind !== 'video') out = { sig, ext: 'png', blob: await renderToBlob(it), silent: false };
    else {
      ev.pause();
      const r = await renderVideo(it, f => label(`${Math.round(f * 100)}%`));
      out = { sig, ext: r.ext, blob: r.blob, silent: r.silent };
    }
    if (it.removed) return;
    dropOut(it);
    out.url = URL.createObjectURL(out.blob);
    it.out = out;
  }
  const dropOut = it => { if (it.out && it.out.url) URL.revokeObjectURL(it.out.url); it.out = null; };

  // Minimal ZIP writer (stored, no compression: PNGs and videos are already compressed)
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function makeZip(files) {
    const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 33, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true);
      lh.setUint32(22, size, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(lh, name, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 33, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(ch, name);
      offset += 30 + name.length + size;
    }
    const cdSize = central.reduce((a, p) => a + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  let exporting = false;
  // Files that can be processed now (reviewed, and not processed since their last change), and
  // the ones already processed and still up to date
  const toProcess = () => state.items.filter(it => exportable(it) && !needsReview(it) && !prepared(it));
  const processed = () => state.items.filter(it => it.out && prepared(it));
  async function processAll() {
    const items = toProcess();
    if (!items.length || exporting) return;
    exporting = true; flash = '';
    ['process', 'downloadAll', 'downloadSel', 'share'].forEach(id => { $(id).disabled = true; });
    const btn = $('process');
    try {
      for (let i = 0; i < items.length; i++) {
        const prefix = items.length > 1 ? T('Procesando {i} de {n}', { i: i + 1, n: items.length }) : T('Procesando');
        const label = extra => { btn.textContent = `${prefix}${items[i].kind === 'video' ? ' (video)' : ''}… ${extra || ''}`.trim(); };
        label();
        await prepareOne(items[i], label);
        renderOuts();
      }
      if (items.some(i => i.out && i.out.silent)) flash = () => T('El navegador no permitió copiar el sonido: algún video quedó sin audio.');
      announce(P(items.length, 'Listo: 1 archivo procesado. Ya puedes descargarlo o compartirlo.', 'Listo: {n} archivos procesados. Ya puedes descargarlos o compartirlos.'));
      if (flash) announce(flash(), true);
    } catch (_) {
      flash = () => T('No pudimos procesar los archivos. Inténtalo de nuevo sin cambiar de pestaña.');
      announce(flash(), true);
    } finally { exporting = false; refresh(); }
  }

  /* Processed files: a preview of each one, to choose what to download or share */
  function renderOuts() {
    const box = $('outs'), withOut = state.items.filter(it => it.out);
    $('outsBar').hidden = !withOut.length;
    const seen = new Set();
    withOut.forEach((it, idx) => {
      seen.add(String(it.id));
      let el = box.querySelector(`.out[data-id="${it.id}"]`);
      if (!el || el.dataset.url !== it.out.url) {
        const old = el;
        el = document.createElement('div'); el.className = 'out'; el.dataset.id = it.id; el.dataset.url = it.out.url;
        el.setAttribute('role', 'checkbox'); el.tabIndex = 0;
        const media = it.kind === 'video' ? `<video src="${it.out.url}#t=0.1" muted playsinline preload="metadata"></video>` : `<img alt="" src="${it.out.url}">`;
        el.innerHTML = `<div class="pv">${media}<span class="ck" aria-hidden="true">✓</span>${it.kind === 'video' ? '<span class="kind">VIDEO</span>' : ''}</div><div class="nm"></div>`;
        el.querySelector('.nm').textContent = it.name;
        const toggle = () => { if (!prepared(it)) return; if (state.chosen.has(it.id)) state.chosen.delete(it.id); else state.chosen.add(it.id); refresh(); };
        el.onclick = toggle;
        el.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } };
        if (old) old.replaceWith(el);
      }
      const fresh = prepared(it);
      if (!fresh) state.chosen.delete(it.id);
      el.classList.toggle('stale', !fresh);
      el.setAttribute('aria-checked', String(fresh && state.chosen.has(it.id)));
      el.setAttribute('aria-label', fresh ? it.name : T('{name}: cambió, procésalo de nuevo', { name: it.name }));
      if (box.children[idx] !== el) box.insertBefore(el, box.children[idx] || null);
    });
    [...box.children].forEach(el => { if (!seen.has(el.dataset.id)) el.remove(); });
    const fresh = processed(), n = fresh.filter(i => state.chosen.has(i.id)).length;
    $('selectAll').checked = !!fresh.length && n === fresh.length;
    $('selectAll').indeterminate = n > 0 && n < fresh.length;
    $('selectAll').disabled = !fresh.length;
    $('selCount').textContent = fresh.length ? T('{n} de {m} seleccionados', { n, m: fresh.length }) : '';
  }
  $('selectAll').onchange = e => {
    processed().forEach(it => { if (e.target.checked) state.chosen.add(it.id); else state.chosen.delete(it.id); });
    refresh();
  };

  /* Share (phones): the system share menu, with WhatsApp, Instagram and others. The files are
     already processed, so the menu opens right after the tap. */
  const canShareFiles = (() => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.png', { type: 'image/png' })] })); } catch (_) { return false; }
  })();
  // Downloads or shares files already processed: nothing is processed again here
  async function deliver(items, how) {
    if (!items.length || exporting) return;
    const names = baseNames(items);
    const files = items.map((it, i) => ({ name: `${names[i]}.${it.out.ext}`, blob: it.out.blob }));
    try {
      if (how === 'share') {
        const list = files.map(f => new File([f.blob], f.name, { type: f.blob.type }));
        if (!navigator.canShare({ files: list })) { flash = () => T('Tu teléfono no permite compartir estos archivos juntos. Descárgalos y compártelos desde la galería.'); announce(flash(), true); return; }
        try { await navigator.share({ files: list, title: T('Archivos protegidos con Resguardo') }); flash = ''; }
        catch (e) { if (e.name !== 'AbortError') { flash = () => T('No pudimos abrir el menú para compartir.'); announce(flash(), true); } }
      } else if (files.length === 1) save(files[0].blob, files[0].name);
      else {
        const data = [];
        for (const f of files) data.push({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) });
        save(makeZip(data), T('archivos-protegidos.zip'));
      }
    } finally { refresh(); }
  }
  const chosenItems = () => processed().filter(it => state.chosen.has(it.id));
  $('process').onclick = processAll;
  $('downloadAll').onclick = () => deliver(processed(), 'download');
  $('downloadSel').onclick = () => deliver(chosenItems(), 'download');
  $('share').hidden = !canShareFiles;
  $('share').onclick = () => { const c = chosenItems(); deliver(c.length ? c : processed(), 'share'); };

  /* ---------- Review before downloading ----------
     Shows each file exactly as it will be downloaded (no editor marks) and lists what to
     check. Files with something to check must be confirmed; any later edit undoes that. */
  const LOW_CONF = 90, SMALL_FACE = 0.04;
  function reviewIssues(it) {
    const out = [], hs = handlesOf(it), covered = hs.filter(h => !h.keep).length, vis = hs.length - covered;
    if (it.status === 'error') out.push(T('La detección automática no funcionó en este archivo: confirma que todas las caras estén cubiertas.'));
    if (!hs.length) out.push(T('No hay ninguna cara cubierta. Confirma que en este archivo no aparece nadie.'));
    else if (!covered) out.push(T('Todas las caras quedan visibles. Confirma que nadie más necesita protección.'));
    else if (vis) out.push(P(vis, 'Una cara quedará visible: confirma que es la persona correcta.', '{n} caras quedarán visibles: confirma que son las personas correctas.'));
    if (it.kind === 'video') {
      out.push(T('Mira el video completo para confirmar que cada máscara sigue su cara todo el tiempo.'));
      if (it.failed) out.push(P(it.failed, 'No pudimos analizar {n} momento del video: revísalo con atención.', 'No pudimos analizar {n} momentos del video: revísalo con atención.'));
    } else {
      const auto = hs.filter(m => m.auto && !m.keep);
      const low = auto.filter(m => m.conf != null && m.conf < LOW_CONF).length;
      if (low) out.push(P(low, 'Una cara se detectó con poca seguridad: revisa que esté bien cubierta.', '{n} caras se detectaron con poca seguridad: revisa que estén bien cubiertas.'));
      if (auto.some(m => (m.r * 2) / 1.15 < SMALL_FACE * Math.min(it.w, it.h))) out.push(T('Hay caras muy pequeñas: revisa que no falte ninguna cerca de ellas.'));
    }
    return out;
  }
  function needsReview(it) { return !!it && !it.reviewed && reviewIssues(it).length > 0; }

  const dlg = $('review'), rvCanvas = $('rvCanvas'), rvCtx = rvCanvas.getContext('2d');
  let rvItems = [], rvIdx = 0, rv = null, rvSeeking = false; // rv: hidden <video> of the file shown
  function openReview() {
    rvItems = state.items.filter(exportable);
    if (!rvItems.length) return;
    ev.pause();
    rvIdx = Math.max(0, rvItems.findIndex(needsReview));
    buildStrip(); showReview();
    dlg.showModal();
  }
  dlg.addEventListener('close', () => { if (rv) { dropVideo(rv); rv = null; } refresh(); });
  function buildStrip() {
    const strip = $('rvStrip'); strip.innerHTML = '';
    rvItems.forEach((it, i) => {
      const b = document.createElement('button'); b.type = 'button';

      if (it.kind === 'image') {
        const c = document.createElement('canvas'), k = 152 / Math.max(it.w, it.h);
        c.width = Math.max(1, Math.round(it.w * k)); c.height = Math.max(1, Math.round(it.h * k));
        const cx = c.getContext('2d'); cx.scale(k, k); render(cx, it, false, it.img, 0);
        b.appendChild(c);
      } else { const s = document.createElement('span'); s.className = 'vid'; s.textContent = '▶ Video'; b.appendChild(s); }
      const mk = document.createElement('span'); b.appendChild(mk);
      b.onclick = () => { rvIdx = i; showReview(); };
      strip.appendChild(b);
    });
  }
  function updateStrip() {
    [...$('rvStrip').children].forEach((b, i) => {
      const todo = needsReview(rvItems[i]), mk = b.lastChild;
      b.setAttribute('aria-current', String(i === rvIdx));
      mk.className = 'mk ' + (todo ? 'todo' : 'ok'); mk.textContent = todo ? '!' : '✓'; mk.setAttribute('aria-hidden', 'true');
      b.setAttribute('aria-label', T('Revisar {name}: {state}', { name: rvItems[i].name, state: T(todo ? 'Por revisar' : 'Revisado') }));
    });
    const left = rvItems.filter(needsReview).length;
    $('rvCount').textContent = left ? P(left, '{n} archivo por revisar', '{n} archivos por revisar') : T('Todo revisado');
    $('rvFoot').textContent = T(left ? 'Confirma los archivos marcados con "!" para poder procesarlos.'
      : 'Todo listo. Los archivos se crean en tu dispositivo y no se guardan en ningún servidor.');
    $('rvDownload').disabled = left > 0 || exporting;
    $('rvDownload').textContent = T('Procesar archivos');
  }
  function rvBar(it, v) {
    $('rvPlay').textContent = v.paused ? '▶' : '❚❚';
    $('rvPlay').setAttribute('aria-label', T(v.paused ? 'Reproducir' : 'Pausar'));
    $('rvSeek').setAttribute('aria-valuetext', T('{a} de {b}', { a: fmt(v.currentTime), b: fmt(it.duration) }));
    if (!rvSeeking) $('rvSeek').value = Math.round(v.currentTime / it.duration * 1000);
    $('rvTime').textContent = `${fmt(v.currentTime)} / ${fmt(it.duration)}`;
  }
  function showReview() {
    const it = rvItems[rvIdx]; if (!it) return;
    if (rv) { dropVideo(rv); rv = null; }
    rvCanvas.width = it.w; rvCanvas.height = it.h;
    $('rvName').textContent = it.name;
    const issues = reviewIssues(it), todo = needsReview(it);
    $('rvState').className = 'rv-state ' + (todo ? 'todo' : 'ok');
    $('rvState').textContent = T(todo ? 'Por revisar' : issues.length ? 'Revisado' : 'Sin observaciones');
    const ul = $('rvIssues'); ul.innerHTML = '';
    (issues.length ? issues : [T('No encontramos nada que revisar. Igual puedes mirarlo antes de descargar.')])
      .forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
    $('rvOk').hidden = !todo;
    $('rvPrev').parentElement.hidden = rvItems.length < 2;
    $('rvPrev').disabled = rvIdx === 0;
    $('rvNext').disabled = rvIdx === rvItems.length - 1;
    $('rvBar').hidden = it.kind !== 'video';
    if (it.kind === 'video') {
      const v = rv = hiddenVideo(it.url);
      const paintRv = () => { if (rv === v && v.readyState >= 2) { render(rvCtx, it, false, v, v.currentTime); rvBar(it, v); } };
      const loop = () => { if (rv !== v || v.paused || v.ended) return; paintRv(); v.requestVideoFrameCallback ? v.requestVideoFrameCallback(loop) : requestAnimationFrame(loop); };
      ['loadeddata', 'seeked', 'pause', 'ended'].forEach(e => v.addEventListener(e, paintRv));
      v.addEventListener('play', () => { rvBar(it, v); loop(); });
    } else render(rvCtx, it, false, it.img, 0);
    updateStrip();
  }
  $('rvPlay').onclick = () => { if (!rv) return; if (rv.paused) { if (rv.ended) rv.currentTime = 0; rv.play().catch(() => {}); } else rv.pause(); };
  $('rvSeek').oninput = e => { const it = rvItems[rvIdx]; if (!rv || !it) return; rvSeeking = true; rv.currentTime = it.duration * (+e.target.value) / 1000; };
  $('rvSeek').onchange = () => { rvSeeking = false; };
  $('rvOk').onclick = () => {
    rvItems[rvIdx].reviewed = true;
    const after = rvItems.findIndex((x, i) => i > rvIdx && needsReview(x)), any = rvItems.findIndex(needsReview);
    if (after >= 0 || any >= 0) rvIdx = after >= 0 ? after : any;
    showReview();
  };
  $('rvPrev').onclick = () => { if (rvIdx > 0) { rvIdx--; showReview(); } };
  $('rvNext').onclick = () => { if (rvIdx < rvItems.length - 1) { rvIdx++; showReview(); } };
  $('rvEdit').onclick = () => {
    const it = rvItems[rvIdx]; dlg.close();
    state.current = it.id; state.sel = null; showItem();
    $('herramienta').scrollIntoView({ behavior: 'smooth' });
  };
  $('rvClose').onclick = () => dlg.close();
  $('rvDownload').onclick = () => { dlg.close(); $('finish').scrollIntoView({ behavior: 'smooth', block: 'start' }); processAll(); };
  $('openReview').onclick = openReview;

  /* ---------- Sticky action on phones ---------- */
  // While the review step is out of view, a bar at the bottom keeps the next step one tap away
  var finishSeen = false, toolSeen = false;
  function mbarState(pending, ready, toReview) {
    const bar = $('mbar'), go = $('mbarGo');
    const show = state.items.length > 0 && toolSeen && !finishSeen;
    bar.hidden = !show; document.body.classList.toggle('has-mbar', show);
    go.disabled = pending > 0 || ready === 0 || exporting;
    go.textContent = pending > 0 ? T('Buscando caras…') : T('Revisar y descargar');
    $('mbarTxt').textContent = pending > 0 || !ready ? ''
      : toReview ? T('{n} por revisar', { n: toReview }) : P(ready, '{n} archivo listo', '{n} archivos listos');
  }
  $('mbarGo').onclick = () => { if (!$('openReview').disabled) openReview(); };
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { es.forEach(e => { if (e.target.id === 'finish') finishSeen = e.isIntersecting; else toolSeen = e.isIntersecting; }); refresh(); })
      .observe($('finish'));
    new IntersectionObserver(es => { toolSeen = es[0].isIntersecting; refresh(); }).observe($('herramienta'));
  }

  /* ---------- Reset ---------- */
  $('reset').onclick = () => {
    state.items.forEach(it => { it.removed = true; dropOut(it); URL.revokeObjectURL(it.url); dropVideo(it.av); });
    state.chosen.clear();
    queue.length = 0; flash = '';
    Object.assign(state, { items: [], current: null, sel: null });
    canvas.width = canvas.height = 0;
    showItem();
  };

  refresh();

  // Another language chosen (i18n.js): every text made here is drawn again
  document.addEventListener('langchange', () => {
    facesShown = '';
    showItem(); renderOuts();
    if (dlg.open) { buildStrip(); showReview(); }
  });

  // Installable app (PWA): the service worker only keeps the page's own files, never media
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || LOCAL)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
