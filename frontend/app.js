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
  const MAX_VIDEO_SECONDS = 60, MAX_SAMPLES = 240, MIN_STEP = 0.25, VIDEO_SIDE = 1280, REF_EVERY = 6;
  // Measured with the deployed backend (Dec 2026): each frame takes about 1 s to analyse and 3
  // go at the same time, so 4 frames per second of video take about 1.5 s. Used for the first
  // estimate; once some frames are back, the time left comes from the real pace.
  const SECONDS_PER_VIDEO_SECOND = 1.5;
  const secs = s => { s = Math.max(1, Math.round(s)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ' ' + (s % 60) + ' s' : ''}`; };
  const PACE_TEXT = 'Nuestro procesamiento tarda aprox. 1,5 segundos por cada segundo de video';
  // Seconds left in a video's analysis, or null when it is not running
  function timeLeft(it) {
    if (it.status !== 'detecting' || !it.total) return null;
    const elapsed = (performance.now() - it.started) / 1000, done = it.done || 0;
    return done >= 3 ? elapsed / done * (it.total - done) : Math.max(1, it.total * MIN_STEP * SECONDS_PER_VIDEO_SECOND - elapsed);
  }
  const Tracks = window.ResguardoTracks;
  // sel: the selected mask (photo) or track (video), or null
  // def: the mask style shown while there are no files, and the one new files start with (the
  // last one chosen). Each file keeps its own copy in item.style.
  const state = { def: { mode: 'blur', intensity: 80, sticker: EMOJIS[1], customSticker: null }, items: [], current: null, sel: null, cover: 'all', refs: [], picks: [], chosen: new Set() };
  const MAX_REFS = 10;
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
    $('intensity').value = st.intensity; $('intensityOut').textContent = st.intensity + '%';
    $('styleNote').textContent = it ? 'Se aplica solo a este archivo. Los archivos que agregues empiezan con el último tipo elegido.'
      : 'Se aplicará a los archivos que agregues. Después podrás cambiarlo en cada archivo.';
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
      b.setAttribute('aria-label', ':' + e.code + ':');
      b.setAttribute('aria-pressed', String(S().sticker !== 'custom' && S().sticker.char === e.char));
      b.onclick = () => selectSticker(e);
      stickersEl.appendChild(b);
    }
    if (!list.length) { const d = document.createElement('div'); d.className = 'empty'; d.textContent = 'No encontramos ese emoji. Prueba otra palabra o pega el emoji directamente.'; stickersEl.appendChild(d); }
    const up = document.createElement('button');
    const st = S();
    up.type = 'button'; up.setAttribute('aria-pressed', String(st.sticker === 'custom'));
    up.setAttribute('aria-label', 'Subir mi propia imagen'); up.title = 'Subir mi propia imagen';
    up.style.cssText = 'border:2px dashed var(--rule);font:700 22px/1 var(--display);color:var(--blue)';
    up.innerHTML = st.customSticker ? `<img alt="" src="${st.customSticker.src}" style="border-radius:50%;object-fit:cover">` : '+';
    up.onclick = () => $('stickerFile').click();
    stickersEl.appendChild(up);
    $('stickerName').textContent = st.sticker === 'custom' ? 'tu imagen' : ':' + st.sticker.code + ':';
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

  /* ---------- Which faces to cover: chosen for each file ----------
     all: every face. except: every face but some people (state.refs). pick: only some people
     (state.picks); every other face stays visible.
     The mode belongs to each file (item.cover); the two lists of people are shared by every
     file, so a person chosen in one file is looked for in all the files with that mode.
     state.cover is the mode shown while there are no files, and the one new files start with.
     A person is a photo of their face: uploaded, or cut from a face tapped in the user's own
     files. Those photos are re-encoded (no EXIF) and only sent along with each detection
     request; the backend compares them with CompareFaces and must not store them. */
  const modeOf = it => (it && it.cover) || state.cover;
  const listFor = mode => (mode === 'pick' ? state.picks : mode === 'except' ? state.refs : []);
  const people = it => listFor(modeOf(it));
  // Whether an automatic face stays visible. cmp, hits: how many times it was compared with the
  // people of the list, and matched. When we are not sure, the face is covered: to stay visible
  // in "except" it must match most of the time; in "pick" a single match covers it.
  function autoKeep(h, it) {
    const mode = modeOf(it);
    if (mode === 'except') return h.cmp > 0 && h.hits / h.cmp >= Tracks.KEEP_RATIO;
    if (mode === 'pick') return !state.picks.length || (h.cmp > 0 && h.hits === 0);
    return false;
  }
  // Faces the user decided by hand (manual) keep their choice; the rest follow the file's mode
  const applyRule = (h, it) => { if (h.auto && !h.manual) h.keep = autoKeep(h, it); };
  // Changing a file's mode undoes the choices made by hand on its detected faces: ask first,
  // in a box like the rest of the page, when there are any
  const MODE_TEXT = {
    all: ['Todas', 'se cubrirán todas las caras'],
    except: ['Todas menos algunas', 'se cubrirán todas las caras, menos las de las personas que elijas'],
    pick: ['Solo algunas', 'solo se cubrirán las personas que elijas y las demás caras quedarán a la vista'],
  };
  document.querySelectorAll('[data-cover]').forEach(b => b.onclick = () => {
    const it = cur(), mode = b.dataset.cover;
    if (modeOf(it) === mode) return;
    const n = it ? handlesOf(it).filter(h => h.auto && h.manual).length : 0;
    if (!n) return setCover(it, mode);
    const [name, rule] = MODE_TEXT[mode], dlgC = $('coverConfirm');
    $('ccTitle').textContent = `¿Cambiar este archivo a «${name}»?`;
    $('ccText').textContent = (n === 1 ? 'En este archivo ajustaste a mano una cara, cubriéndola o dejándola a la vista. ' : `En este archivo ajustaste a mano ${n} caras, cubriéndolas o dejándolas a la vista. `)
      + `Si cambias de modo, esos ajustes se pierden y ${rule}. Los demás archivos no cambian.`;
    $('ccOk').onclick = () => { dlgC.close(); setCover(it, mode); };
    $('ccCancel').onclick = () => dlgC.close();
    dlgC.showModal(); $('ccCancel').focus();
  });
  function setCover(it, mode) {
    if (!it) { state.cover = mode; syncCover(); return; }
    it.cover = mode;
    handlesOf(it).forEach(h => { h.manual = false; });
    syncCover(); rematch(it); draw();
  }
  // The panel shows the mode and the people of the file on screen
  function syncCover() {
    const it = cur(), mode = modeOf(it);
    document.querySelectorAll('[data-cover]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.cover === mode)));
    $('refField').hidden = mode === 'all';
    $('coverNote').textContent = it
      ? `Se aplica solo a «${it.name}». Cada archivo tiene su propio modo; las personas que elijas se usan en todos los archivos con el mismo modo.`
      : 'Se aplicará a los archivos que agregues. Después podrás cambiarlo en cada archivo.';
    renderRefs();
  }
  $('refFile').onchange = async e => {
    const mode = modeOf(cur()), list = listFor(mode);
    const files = [...e.target.files].filter(f => f.type.startsWith('image/')).slice(0, MAX_REFS - list.length);
    e.target.value = '';
    for (const f of files) {
      const blob = await reencode(f, 1200);
      if (blob) list.push({ id: ++uid, blob, url: URL.createObjectURL(blob), bad: false });
    }
    renderRefs(); rematchMode(mode);
  };
  function reencode(file, max) {
    return new Promise(res => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(res, 'image/jpeg', 0.92);
      };
      im.onerror = () => { URL.revokeObjectURL(url); res(null); };
      im.src = url;
    });
  }
  // A person from a face in the user's files: the face with some margin, from the frame on screen
  // h: the face tapped. It is linked to the new person (h.person), so removing the person from
  // the list also undoes the choice made on that face.
  async function personFromFace(it, m, mode, h) {
    const list = listFor(mode);
    if (list.length >= MAX_REFS) return;
    const full = document.createElement('canvas'); full.width = it.w; full.height = it.h;
    full.getContext('2d').drawImage(it.kind === 'video' ? ev : it.img, 0, 0, it.w, it.h);
    const side = Math.min(Math.round(m.r * 3), it.w, it.h);
    const sx = Math.max(0, Math.min(it.w - side, Math.round(m.x - side / 2))), sy = Math.max(0, Math.min(it.h - side, Math.round(m.y - side / 2)));
    // Small faces are enlarged: CompareFaces needs a face of some size in the reference
    const out = Math.max(240, Math.min(600, side)), c = document.createElement('canvas'); c.width = c.height = out;
    c.getContext('2d').drawImage(full, sx, sy, side, side, 0, 0, out, out);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92));
    if (!blob) return;
    const person = { id: ++uid, blob, url: URL.createObjectURL(blob), bad: false, fromFile: true };
    list.push(person); h.person = person.id;
    renderRefs(); scheduleRematch(mode);
  }
  // Each chosen person is either covered (state.picks) or visible (state.refs) in every file.
  // A person changes side: the faces they were chosen from change at once, and the files of both
  // modes are checked again. If the other list is full, the person just leaves.
  const sideOf = id => (state.picks.some(p => p.id === id) ? 'pick' : state.refs.some(p => p.id === id) ? 'except' : null);
  function movePerson(r, from) {
    const src = listFor(from), i = src.indexOf(r);
    if (i < 0) return;
    src.splice(i, 1);
    const to = from === 'pick' ? 'except' : 'pick', dst = listFor(to), stays = dst.length < MAX_REFS;
    if (stays) dst.push(r); else URL.revokeObjectURL(r.url);
    state.items.forEach(it => handlesOf(it).forEach(h => {
      if (h.person !== r.id) return;
      if (stays) { h.keep = to === 'except'; h.manual = true; } else { h.manual = false; delete h.person; }
      it.reviewed = false;
    }));
    renderRefs(); rematchMode('pick'); rematchMode('except');
  }
  function renderRefs() {
    const mode = modeOf(cur()), box = $('refs'), list = listFor(mode), pick = mode === 'pick'; box.innerHTML = '';
    $('refTitle').textContent = pick ? 'Personas que se cubrirán' : 'Personas que quedarán visibles';
    list.forEach(r => {
      const d = document.createElement('div'); d.className = 'ref' + (r.bad ? ' bad' : '') + (pick ? ' cover' : '');
      const move = pick ? 'Dejar visible a esta persona (pasa a «Todas menos algunas»)' : 'Volver a cubrir a esta persona (pasa a «Solo algunas»)';
      d.innerHTML = `<img alt="Persona ${pick ? 'que se cubrirá' : 'que quedará visible'}" src="${r.url}"><button type="button" class="x" aria-label="${move}" title="${move}">×</button>`;
      if (r.bad) d.title = 'No encontramos una cara en esta foto';
      d.querySelector('.x').onclick = () => movePerson(r, mode);
      box.appendChild(d);
    });
    if (list.length < MAX_REFS) {
      const add = document.createElement('label'); add.className = 'ref-add'; add.htmlFor = 'refFile';
      add.setAttribute('aria-label', pick ? 'Subir foto de una persona que se cubrirá' : 'Subir foto de una persona que quedará visible'); add.textContent = '+';
      box.appendChild(add);
    }
    $('refCount').textContent = list.length;
    const bad = list.filter(r => r.bad).length;
    $('refNote').className = 'note' + (bad ? ' warn' : '');
    $('refNote').textContent = bad
      ? `En ${bad === 1 ? 'una de estas fotos' : bad + ' de estas fotos'} (borde rojo) no encontramos una cara. Prueba con otra donde se vea de frente.`
      : (pick
        ? 'Toca en tus archivos la cara de cada persona que quieras cubrir. La buscamos en todo el video y en los demás archivos con «Solo algunas»; las demás caras quedan visibles. También puedes subir una foto de su cara (+).'
        : 'Toca en tus archivos la cara de cada persona que quiera aparecer y elige "Dejar visible a esta persona": la buscamos en todos los archivos con «Todas menos algunas». También puedes subir una foto de su cara de frente (+).')
        + (pick ? ' Con × la persona queda visible y pasa a «Todas menos algunas».' : ' Con × la persona se vuelve a cubrir y pasa a «Solo algunas».')
        + ' Las usamos solo para comparar y no se guardan.';
  }
  const loaded = it => !!(it && (it.img || (it.kind === 'video' && it.w)));
  // A file must be checked again (its mode, or the people of its mode, changed). Without people
  // to compare, the rule is applied right away. Otherwise photos are detected again (one request
  // each) and analysed videos only compare the frames used for comparing, keeping their tracks.
  function rematch(it) {
    if (!loaded(it)) return;
    it.reviewed = false;
    const done = it.kind === 'video' ? it.analyzed : ['ready', 'error'].includes(it.status);
    if (done && !people(it).length) {
      handlesOf(it).forEach(h => { h.cmp = h.hits = 0; applyRule(h, it); });
      if (it.status === 'ready') it.note = it.kind === 'video' ? videoNote(it) : photoNote(it, it.masks.filter(m => m.auto).length);
      if (cur() === it) draw(); else refresh();
    } else enqueueDetect(it, 'match');
  }
  // The people of a mode changed: every file with that mode is checked again
  function rematchMode(mode) {
    clearTimeout(rematchTimers[mode]);
    state.items.filter(it => modeOf(it) === mode).forEach(rematch);
    if (cur()) draw(); else refresh();
  }
  // Taps come in bursts: wait a moment before checking the files again
  const rematchTimers = {};
  const scheduleRematch = mode => { clearTimeout(rematchTimers[mode]); rematchTimers[mode] = setTimeout(() => rematchMode(mode), 1500); };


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
    flash = skipped ? `${skipped} archivo${skipped === 1 ? '' : 's'} no se agregó: solo fotos y videos, hasta ${MAX_FILES} en total.` : '';
    accepted.forEach(file => {
      const item = { id: ++uid, name: file.name, kind: file.type.startsWith('video/') ? 'video' : 'image', url: URL.createObjectURL(file), masks: [], status: 'loading', note: '', warn: false, token: 0, cover: state.cover, style: { ...state.def } };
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
    || (LOCAL ? 'http://localhost:8000' : 'https://yr7l5pqb4vxhxvfru23podzzke0zsgim.lambda-url.us-east-2.on.aws')).replace(/\/$/, '');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function postDetect(blob, refs) {
    const form = new FormData(); form.append('file', blob, 'imagen.jpg');
    refs.forEach((r, i) => form.append('references', r.blob, `referencia-${i + 1}.jpg`));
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
  const toBox = (b, pad) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2, r: Math.max(b.width / 2, b.height / 2.4) * pad, match: b.match === true, conf: b.confidence });
  function markRefs(refs, withoutFace) {
    let changed = false;
    refs.forEach((r, i) => { const bad = withoutFace.has(i); if (r.bad !== bad) { r.bad = bad; changed = true; } });
    if (changed) renderRefs();
  }

  // job: 'detect' finds the faces; 'match' (videos already analyzed) only compares them again
  // with the people of the list
  const queue = []; let active = 0;
  function enqueueDetect(item, job = 'detect') {
    item.reviewed = false; item.status = 'queued'; item.token++;
    item.job = item.kind === 'video' && job === 'match' && item.analyzed && !(queue.includes(item) && item.job === 'detect') ? 'match' : 'detect';
    if (!queue.includes(item)) queue.push(item);
    pump(); refresh();
  }
  function pump() {
    while (active < DETECT_CONCURRENCY && queue.length) {
      const it = queue.shift(); if (it.removed) continue;
      active++;
      (it.kind !== 'video' ? detectItem(it) : it.job === 'match' ? matchVideo(it) : analyzeVideo(it)).finally(() => { active--; pump(); refresh(); });
    }
  }
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  function photoNote(item, n) {
    const kept = item.masks.filter(m => m.keep).length, cov = item.masks.length - kept;
    item.warn = false;
    if (!n) return 'No encontramos rostros. Puedes marcarlos a mano con un clic.';
    const mode = modeOf(item);
    if (mode === 'pick') return state.picks.length
      ? `Encontramos ${plural(n, 'rostro', 'rostros')}: cubrimos ${cov} y ${plural(kept, 'queda visible', 'quedan visibles')}. Toca otra cara para cubrirla también.`
      : `Encontramos ${plural(n, 'rostro', 'rostros')}. Toca las caras que quieras cubrir.`;
    if (mode === 'except' && state.refs.length && !kept) { item.warn = true; return `Encontramos ${plural(n, 'rostro', 'rostros')}, pero ninguno de las personas que quedarán visibles, así que los cubrimos todos. Si sí aparece alguna, selecciona su cara y elige "Dejar esta cara visible".`; }
    return `Encontramos ${plural(n, 'rostro', 'rostros')}` + (kept ? ` y dejamos ${kept} visible${kept === 1 ? '' : 's'}` : '') + '. Revisa que no falte ninguno: puedes agregar más con un clic.';
  }
  function videoNote(item) {
    const auto = item.tracks.filter(t => t.auto), kept = auto.filter(t => t.keep).length, n = item.n || 0, failed = item.failed || 0;
    item.warn = failed > 0;
    const pick = modeOf(item) === 'pick';
    return (!auto.length ? 'No encontramos rostros en el video. Puedes agregar una máscara fija con un clic.'
      : pick && !state.picks.length ? `Encontramos ${plural(auto.length, 'rostro', 'rostros')}. Pausa o avanza de a poco con ‹ › y toca las caras que quieras cubrir: las seguimos en el resto del video.`
      : `Encontramos ${plural(auto.length, 'rostro', 'rostros')} en el video` + (kept ? ` y ${plural(kept, 'queda visible', 'quedan visibles')}` : '') + '. Reproduce el video, o avanza de a poco con ‹ ›, para revisar que las máscaras sigan cada cara.')
      + (failed ? ` No pudimos analizar ${failed} de ${n} momentos del video: revísalo con atención antes de descargar.` : '');
  }
  const errorNote = (e, video) => e && e.daily
    ? `Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes ${video ? 'agregar máscaras fijas con un clic sobre cada rostro' : 'cubrir los rostros a mano haciendo clic sobre cada uno'}, o volver mañana.`
    : video ? 'No pudimos analizar el video. Puedes agregar máscaras fijas con un clic sobre cada rostro.' : 'No pudimos conectar con el servidor de detección. Puedes cubrir los rostros a mano haciendo clic sobre cada uno.';

  async function detectItem(item) {
    const token = item.token;
    item.status = 'detecting'; item.note = 'Buscando rostros en la foto…'; item.warn = false; refresh();
    try {
      const clean = document.createElement('canvas'); clean.width = item.w; clean.height = item.h;
      clean.getContext('2d').drawImage(item.img, 0, 0, item.w, item.h);
      const blob = await new Promise(res => clean.toBlob(res, 'image/jpeg', 0.92));
      const refs = people(item).slice();
      const { faces = [], references_without_face = [] } = await postDetect(blob, refs);
      if (item.removed || token !== item.token) return;
      if (refs.length) markRefs(refs, new Set(references_without_face));
      // Detecting again replaces the automatic masks, but a face the user decided by hand keeps that choice
      const manual = item.masks.filter(m => m.auto && m.manual);
      item.masks = item.masks.filter(m => !m.auto);
      faces.forEach(b => {
        const f = toBox(b, 1.15), m = { auto: true, x: f.x, y: f.y, r: f.r, conf: f.conf, cmp: refs.length ? 1 : 0, hits: f.match ? 1 : 0 };
        const old = manual.find(o => Math.hypot(o.x - m.x, o.y - m.y) < o.r);
        if (old) { Object.assign(m, { manual: true, keep: old.keep, person: old.person, x: old.x, y: old.y, r: old.r }); if (state.sel === old) state.sel = m; } else applyRule(m, item);
        item.masks.push(m);
      });
      item.status = 'ready'; item.note = photoNote(item, faces.length);
    } catch (e) {
      if (item.removed || token !== item.token) return;
      item.status = 'error'; item.warn = true; item.note = errorNote(e, false);
    }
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
  const matchVideo = item => oneAtATime(item, matchVideoNow);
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

  // Sends the frames at the samples `indices` (refsAt(i): people sent with sample i).
  // follow: also follow the faces between samples (only when analysing the whole video).
  // Returns { frames: [{ i, t, compared, faces }] (faces [] when it failed), failed, daily }.
  async function sendSamples(item, indices, refsAt, stale, follow = false) {
    const v = item.av, step = item.step, fol = follow ? makeFollower(item) : null, end = Math.max(0, item.duration - 0.05);
    if (v.readyState < 2) await once(v, 'loadeddata');
    const c = document.createElement('canvas'); c.width = item.w; c.height = item.h;
    const cx = c.getContext('2d');
    const frames = [], inflight = new Set(), noFace = new Set(), used = new Set();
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
      const refs = refsAt(i);
      const p = postDetect(blob, refs)
        .then(({ faces = [], references_without_face = [] }) => {
          const f = { i, t, compared: refs.length > 0, faces: faces.map(b => toBox(b, 1.25)) };
          frames.push(f); if (fol) fol.result(i, f);
          if (refs.length) { used.add(refs); references_without_face.forEach(j => noFace.add(j)); }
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
    used.forEach(refs => markRefs(refs, noFace));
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
      const refs = people(item).slice();
      // Comparing with the references in every frame would multiply the cost: every 1.5 s is enough
      const res = await sendSamples(item, [...Array(n).keys()], i => (refs.length && i % REF_EVERY === 0 ? refs : []), stale, true);
      if (!res) return;
      item.failed = res.failed;
      // Analysing again rebuilds the tracks; a face the user decided by hand keeps that choice
      const manual = item.tracks.filter(t => t.auto && t.manual), step = item.step;
      item.tracks = item.tracks.filter(t => !t.auto).concat(Tracks.build(res.frames).map(tr => {
        const h = { auto: true, keys: tr.keys, cmp: tr.cmp, hits: tr.hits, dx: 0, dy: 0, scale: 1 };
        const old = manual.find(o => tr.keys.filter(k => { const p = Tracks.at(o.keys, k.t, step); return p && Math.hypot(p.x - k.x, p.y - k.y) < p.r; }).length * 2 > tr.keys.length);
        if (old) { Object.assign(h, { manual: true, keep: old.keep, person: old.person, dx: old.dx, dy: old.dy, scale: old.scale }); if (state.sel === old) state.sel = h; } else applyRule(h, item);
        return h;
      }));
      item.analyzed = true; item.status = 'ready'; item.note = videoNote(item);
    } catch (e) {
      if (stale()) return;
      item.status = 'error'; item.warn = true; item.note = errorNote(e, true);
    }
    if (cur() === item) draw();
  }
  // The people changed: compare again only the frames used for comparing, and give each result
  // to the track that is at that face at that moment. The tracks themselves stay as they are.
  async function matchVideoNow(item) {
    const token = item.token, stale = () => item.removed || token !== item.token;
    if (stale()) return;
    item.status = 'detecting'; item.progress = 0; item.warn = false; refresh();
    const auto = item.tracks.filter(t => t.auto);
    let compareFailed = false;
    try {
      const refs = people(item).slice(), step = item.step;
      const res = await sendSamples(item, [...Array(item.n).keys()].filter(i => i % REF_EVERY === 0), () => refs, stale);
      if (!res) return;
      auto.forEach(h => { h.cmp = h.hits = 0; });
      for (const f of res.frames) {
        if (!f.compared) continue;
        const pairs = [];
        f.faces.forEach((d, di) => auto.forEach((h, hi) => {
          const k = h.keys.reduce((a, b) => (Math.abs(b.t - f.t) < Math.abs(a.t - f.t) ? b : a));
          const dist = Math.hypot(k.x - d.x, k.y - d.y);
          if (Math.abs(k.t - f.t) <= step / 2 && dist < Math.max(k.r, d.r)) pairs.push({ di, hi, dist });
        }));
        pairs.sort((a, b) => a.dist - b.dist);
        const usedD = new Set(), usedH = new Set();
        for (const p of pairs) {
          if (usedD.has(p.di) || usedH.has(p.hi)) continue;
          usedD.add(p.di); usedH.add(p.hi);
          auto[p.hi].cmp++; if (f.faces[p.di].match) auto[p.hi].hits++;
        }
      }
      item.failed = res.failed;
    } catch (e) {
      if (stale()) return;
      // Without the comparison, nobody can be told apart: every face not decided by hand is covered
      auto.forEach(h => { h.cmp = h.hits = 0; });
      compareFailed = true;
    }
    auto.forEach(h => applyRule(h, item));
    item.status = 'ready';
    item.note = videoNote(item) + (compareFailed ? ' No pudimos comparar las caras con las personas elegidas: cubrimos todas las demás.' : '');
    if (compareFailed) item.warn = true;
    if (cur() === item) draw();
  }
  $('detect').onclick = () => { const it = cur(); if (loaded(it)) enqueueDetect(it); };

  /* ---------- Masks of a file at a moment ----------
     Photos: their masks. Videos: where each track is at time t, plus its manual adjustments. */
  function masksOf(it, t) {
    if (it.kind !== 'video') return it.masks.map(m => ({ x: m.x, y: m.y, r: m.r, keep: m.keep, h: m }));
    const out = [];
    for (const tr of it.tracks || []) {
      const p = tr.static ? tr.keys[0] : Tracks.at(tr.keys, t, it.step || MIN_STEP);
      if (p) out.push({ x: p.x + tr.dx, y: p.y + tr.dy, r: p.r * tr.scale, keep: tr.keep, h: tr });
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
      if (withUI && m.h === state.sel) {
        c.save(); c.lineWidth = Math.max(2, it.w / 400); c.setLineDash([c.lineWidth * 4, c.lineWidth * 3]);
        c.strokeStyle = '#FFD700'; ellipse(c, { ...m, r: m.r * (st.mode === 'sticker' ? 1.08 : 1) }); c.stroke();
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
    $('vplay').setAttribute('aria-label', ev.paused ? 'Reproducir' : 'Pausar');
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
    ev.playbackRate = next; $('vspeed').textContent = String(next).replace('.', ',') + '×';
    $('vspeed').setAttribute('aria-label', `Velocidad: ${String(next).replace('.', ',')}×`);
  };
  document.addEventListener('keydown', e => {
    if (!/^Arrow(Left|Right)$/.test(e.key) || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || (dlg && dlg.open)) return;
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
  }
  function draw() {
    const it = cur();
    if (loaded(it)) {
      paint();
      const sel = handlesOf(it).includes(state.sel) ? state.sel : null;
      if (!sel) state.sel = null;
      $('selTools').classList.toggle('on', !!sel);
      if (sel) {
        $('size').value = Math.round(it.kind === 'video' ? sel.scale * 100 : sel.r / baseR(it) * 100);
        $('sizeOut').textContent = $('size').value + '%';
        $('toggleKeep').textContent = sel.keep
          ? (modeOf(it) === 'pick' && sel.auto ? 'Cubrir a esta persona' : 'Cubrir esta cara')
          : (modeOf(it) === 'except' && sel.auto ? 'Dejar visible a esta persona' : 'Dejar esta cara visible');
      }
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
    $('loadingMsg').textContent = !it ? '' : it.status === 'broken' ? 'No pudimos abrir este archivo.'
      : it.status === 'toolong' ? 'Este video dura más de 1 minuto. Recórtalo y súbelo de nuevo.' : 'Cargando archivo…';
    $('hint').hidden = true;
    $('hint').firstElementChild.textContent = isVid ? 'Pausa y toca un rostro para cubrirlo en todo el video' : 'Toca un rostro para cubrirlo';
    if (isVid && loaded(it)) { if (ev.dataset.id !== String(it.id)) { ev.pause(); ev.src = it.url; ev.dataset.id = it.id; } }
    else if (ev.dataset.id) { ev.pause(); ev.removeAttribute('src'); ev.dataset.id = ''; ev.load(); }
    if (loaded(it)) { canvas.width = it.w; canvas.height = it.h; }
    syncCover(); syncStyle(); draw(); updateBar();
  }

  /* ---------- Tray + panels ---------- */
  const BADGE = {
    loading: ['Cargando', ''], queued: ['En cola', ''], detecting: ['Detectando…', ''],
    error: ['Sin conexión', 'err'], broken: ['No se pudo abrir', 'err'], toolong: ['Muy largo', 'err'],
  };
  const PENDING = ['loading', 'queued', 'detecting'];
  function badgeFor(it) {
    if (it.kind === 'video' && it.status === 'detecting') { const left = timeLeft(it); return [`Analizando ${Math.round((it.progress || 0) * 100)}%` + (left ? ` · ${secs(left)}` : ''), '']; }
    const hs = handlesOf(it);
    if (it.status === 'ready' || (it.status === 'error' && hs.length)) {
      const cov = hs.filter(m => !m.keep).length, vis = hs.length - cov;
      return [`${cov} cubierto${cov === 1 ? '' : 's'}` + (vis ? ` · ${vis} visible${vis === 1 ? '' : 's'}` : ''), 'ok'];
    }
    return BADGE[it.status] || ['', ''];
  }
  const exportable = it => loaded(it) && !PENDING.includes(it.status) && (it.kind !== 'video' || !!videoType);
  const thumbsEl = $('thumbs');
  function renderTray() {
    $('tray').hidden = state.items.length === 0;
    const imgs = state.items.filter(i => i.kind === 'image'), vids = state.items.length - imgs.length;
    const usable = state.items.filter(i => !['broken', 'toolong'].includes(i.status));
    const pending = usable.filter(i => PENDING.includes(i.status)).length;
    $('trayTitle').textContent = `Tus archivos (${state.items.length})`;
    $('trayStatus').textContent = pending
      ? `Detectando rostros: ${usable.length - pending} de ${usable.length} archivos listos`
      : [imgs.length && `${imgs.length} foto${imgs.length === 1 ? '' : 's'}`, vids && `${vids} video${vids === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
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
        el.querySelector('.pick').setAttribute('aria-label', 'Abrir ' + it.name);
        el.querySelector('.x').setAttribute('aria-label', 'Quitar ' + it.name);
      }
      const [txt, cls] = badgeFor(it), b = el.querySelector('.badge');
      b.textContent = txt; b.className = 'badge ' + cls;
      el.setAttribute('aria-current', String(it.id === state.current));
      if (thumbsEl.children[idx] !== el) thumbsEl.insertBefore(el, thumbsEl.children[idx] || null);
    });
    [...thumbsEl.querySelectorAll('.thumb[data-id]')].forEach(el => { if (!seen.has(el.dataset.id)) el.remove(); });
    let add = thumbsEl.querySelector('.add');
    if (state.items.length < MAX_FILES) {
      if (!add) { add = document.createElement('label'); add.className = 'thumb add'; add.htmlFor = 'file'; add.innerHTML = '<span>+<small>Agregar</small></span>'; }
      thumbsEl.appendChild(add);
    } else if (add) add.remove();
    return { pending, usable };
  }

  function refresh() {
    const { pending, usable } = renderTray(), it = cur();
    // Paso 3: faces of the current file
    $('facesStep').classList.toggle('locked', !it);
    $('panelFile').textContent = it ? it.name : 'Sube un archivo para empezar';
    $('panelFile').title = it ? it.name : '';
    const ok = loaded(it), busy = !!(it && PENDING.includes(it.status)), isVid = !!(it && it.kind === 'video');
    $('detect').disabled = !ok || busy;
    $('detect').textContent = busy ? (isVid ? 'Analizando…' : 'Detectando…') : (isVid ? 'Analizar de nuevo' : 'Detectar de nuevo');
    $('clear').disabled = !ok;
    $('count').textContent = ok ? handlesOf(it).filter(m => !m.keep).length : '–';
    $('legend').hidden = !(ok && handlesOf(it).some(m => m.keep));
    if (!ok) $('selTools').classList.remove('on');
    const note = $('facesNote');
    if (flash) { note.className = 'note warn'; note.textContent = flash; }
    else if (isVid && it.status === 'detecting') {
      note.className = 'note';
      const left = timeLeft(it);
      note.textContent = `Analizando el video: ${Math.round((it.progress || 0) * 100)}%` + (left ? `, quedan aprox. ${secs(left)}` : '') + `. ${PACE_TEXT}`
        + (it.job === 'detect' ? ` (este video: unos ${secs(it.duration * SECONDS_PER_VIDEO_SECOND)})` : '')
        + '. Enviamos solo algunos cuadros para buscar rostros; el video no sale de tu dispositivo y los cuadros no se guardan.';
    } else if (isVid && it.status === 'queued' && it.duration) {
      note.className = 'note';
      note.textContent = `Este video está en cola para buscar rostros. ${PACE_TEXT}: este tardará unos ${secs(it.duration * SECONDS_PER_VIDEO_SECOND)}.`;
    } else { note.className = 'note' + (it && it.warn ? ' warn' : ''); note.textContent = (it && it.note) || 'Haz clic sobre cada rostro. Arrastra una máscara para moverla.'; }
    // Paso 4: review. Files with something to check must be confirmed before processing.
    const ready = state.items.filter(exportable), toReview = ready.filter(needsReview).length;
    $('finish').hidden = state.items.length === 0;
    $('reviewStep').classList.toggle('locked', ready.length === 0);
    $('openReview').disabled = pending > 0 || ready.length === 0 || exporting;
    $('reviewNote').className = 'note' + (toReview ? ' warn' : '');
    $('reviewNote').textContent = pending > 0 ? 'Cuando termine la detección podrás ver cómo quedará cada archivo.'
      : toReview ? `${plural(toReview, 'archivo necesita', 'archivos necesitan')} tu revisión antes de procesarlos: caras dudosas, caras visibles o videos que hay que mirar completos.`
      : ready.length ? 'Todo revisado. Igual puedes ver la vista previa de cómo quedará cada archivo.' : 'Antes de procesar, mira cómo quedará cada archivo.';
    // Paso 5: process once, then download or share what was processed
    $('downloadStep').classList.toggle('locked', state.items.length === 0);
    const todo = toProcess(), fresh = processed();
    if (!exporting) {
      const pbtn = $('process');
      pbtn.disabled = pending > 0 || !todo.length;
      pbtn.textContent = pending > 0 ? `Detectando rostros (${usable.length - pending}/${usable.length})…`
        : todo.length ? (state.items.some(i => i.out) ? `Procesar ${plural(todo.length, 'archivo', 'archivos')} más` : `Procesar ${plural(todo.length, 'archivo', 'archivos')}`)
        : fresh.length ? 'Todo procesado' : 'Procesar archivos';
      const vids = todo.filter(i => i.kind === 'video'), secsVid = vids.reduce((a, i) => a + i.duration, 0);
      $('processNote').className = 'note' + (toReview ? ' warn' : '');
      $('processNote').textContent = (toReview ? `Revisa ${plural(toReview, 'archivo', 'archivos')} para poder procesarlos. ` : '')
        + (todo.length ? 'Procesamos cada archivo una sola vez; después puedes descargarlos o compartirlos sin esperar.'
          + (vids.length ? ` Los videos se procesan reproduciéndolos: estos tardarán unos ${secs(secsVid)}. No cambies de pestaña mientras tanto.` : '')
          : fresh.length ? 'Elige qué descargar o compartir. Si cambias algo en un archivo, tendrás que procesarlo de nuevo.' : '');
      const chosen = fresh.filter(i => state.chosen.has(i.id));
      $('downloadAll').disabled = !fresh.length;
      $('downloadAll').textContent = fresh.length > 1 ? `Descargar todo (${fresh.length}, .zip)` : 'Descargar todo';
      $('downloadSel').disabled = !chosen.length;
      $('downloadSel').textContent = chosen.length ? `Descargar seleccionados (${chosen.length})` : 'Descargar seleccionados';
      $('share').disabled = !fresh.length;
      $('share').textContent = chosen.length ? `Compartir seleccionados (${chosen.length})` : 'Compartir todo (WhatsApp, Instagram…)';
    }
    renderOuts();
    const vids = state.items.some(i => i.kind === 'video');
    $('downloadNote').textContent = 'Los archivos descargados no incluyen la ubicación ni otros datos de los originales. Los archivos procesados quedan solo en esta pestaña: no se suben a ningún servidor.'
      + (vids && !videoType ? ' Este navegador no puede crear videos; prueba con Chrome, Edge, Firefox o Safari actualizados.' : '');
  }

  /* ---------- Interaction: add, select, drag masks ----------
     Videos: clicking a face selects its track (the mask that follows it). Clicking where
     there is no mask adds a fixed mask for the whole video. Moving or resizing a track
     adjusts it in every frame. */
  const toCanvas = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height }; };
  const nowOf = it => (it.kind === 'video' ? ev.currentTime : 0);
  const hit = (masks, p) => { for (let i = masks.length - 1; i >= 0; i--) { const m = masks[i]; const k = S().mode === 'sticker' ? 1.08 : 1; if (((p.x - m.x) / (m.r * k)) ** 2 + ((p.y - m.y) / (m.r * 1.2 * k)) ** 2 <= 1) return m.h; } return null; };
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    const it = cur(); if (!loaded(it)) return;
    flash = '';
    if (it.kind === 'video') ev.pause();
    const p = toCanvas(e); let h = hit(masksOf(it, nowOf(it)), p);
    // "Solo algunas": tapping a visible face covers it, and that person is looked for everywhere
    if (h && modeOf(it) === 'pick' && h.keep) setKeep(it, h, false);
    if (!h) {
      if (it.kind === 'video') { h = { static: true, keys: [{ t: 0, x: p.x, y: p.y, r: baseR(it) }], keep: false, dx: 0, dy: 0, scale: 1 }; it.tracks.push(h); }
      else { h = { x: p.x, y: p.y, r: baseR(it) }; it.masks.push(h); }
      it.reviewed = false;
    }
    state.sel = h;
    drag = it.kind === 'video' ? { p, ox: h.dx, oy: h.dy } : { p, ox: h.x, oy: h.y };
    canvas.setPointerCapture(e.pointerId); draw();
  });
  canvas.addEventListener('pointermove', e => {
    const it = cur(); if (!loaded(it)) return;
    const p = toCanvas(e);
    if (drag && state.sel) {
      const nx = drag.ox + p.x - drag.p.x, ny = drag.oy + p.y - drag.p.y;
      if (it.kind === 'video') { state.sel.dx = nx; state.sel.dy = ny; } else { state.sel.x = nx; state.sel.y = ny; }
      it.reviewed = false; paint();
    } else canvas.style.cursor = hit(masksOf(it, nowOf(it)), p) ? 'move' : 'crosshair';
  });
  canvas.addEventListener('pointerup', () => drag = null);

  $('size').oninput = e => {
    const it = cur(), m = state.sel; if (!it || !m) return;
    if (it.kind === 'video') m.scale = (+e.target.value) / 100; else m.r = baseR(it) * (+e.target.value) / 100;
    it.reviewed = false; draw();
  };
  // A choice made by hand on a face. In "except" (made visible) and "pick" (covered), the face
  // also becomes one of the people of the list, so it is looked for in the other files and in
  // the rest of the video.
  // Undoing the choice on the face a person was taken from also takes that person out of the list.
  // A face chosen from a person that is already in a list moves that person to the other side.
  function setKeep(it, h, keep) {
    const mode = modeOf(it), joins = (mode === 'except' && keep) || (mode === 'pick' && !keep);
    const side = h.person && sideOf(h.person);
    h.keep = keep; h.manual = true; it.reviewed = false;
    if (side) {
      const want = keep ? 'except' : 'pick';
      if (side !== want) movePerson(listFor(side).find(p => p.id === h.person), side);
    } else {
      const m = masksOf(it, nowOf(it)).find(x => x.h === h);
      if (joins && h.auto && m) personFromFace(it, m, mode, h);
    }
    draw();
  }
  $('toggleKeep').onclick = () => { const it = cur(); if (it && state.sel) setKeep(it, state.sel, !state.sel.keep); };
  $('remove').onclick = () => {
    const it = cur(); if (!it || !state.sel) return;
    if (it.kind === 'video') it.tracks = it.tracks.filter(t => t !== state.sel); else it.masks = it.masks.filter(m => m !== state.sel);
    it.reviewed = false; state.sel = null; draw();
  };
  $('clear').onclick = () => { const it = cur(); if (!it) return; if (it.kind === 'video') it.tracks = []; else it.masks = []; it.reviewed = false; state.sel = null; draw(); };
  document.addEventListener('keydown', e => { if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) $('remove').click(); });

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
      const base = (it.name.replace(/\.[^.]+$/, '') || 'archivo').replace(/[\\/:*?"<>|]+/g, '-') + '-protegida';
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
      ? it.tracks.map(t => [t.keep, t.dx, t.dy, t.scale, t.static ? t.keys.map(k => [k.t, k.x, k.y, k.r]) : keysId(t.keys)])
      : it.masks.map(m => [m.keep, m.x, m.y, m.r]);
    return JSON.stringify([s.mode, s.intensity, st, hs]);
  }
  const prepared = it => !!(it.out && it.out.sig === signature(it));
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
        const prefix = items.length > 1 ? `Procesando ${i + 1} de ${items.length}` : 'Procesando';
        const label = extra => { btn.textContent = `${prefix}${items[i].kind === 'video' ? ' (video)' : ''}… ${extra || ''}`.trim(); };
        label();
        await prepareOne(items[i], label);
        renderOuts();
      }
      if (items.some(i => i.out && i.out.silent)) flash = 'El navegador no permitió copiar el sonido: algún video quedó sin audio.';
    } catch (_) {
      flash = 'No pudimos procesar los archivos. Inténtalo de nuevo sin cambiar de pestaña.';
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
      el.setAttribute('aria-label', `${it.name}${fresh ? '' : ': cambió, procésalo de nuevo'}`);
      if (box.children[idx] !== el) box.insertBefore(el, box.children[idx] || null);
    });
    [...box.children].forEach(el => { if (!seen.has(el.dataset.id)) el.remove(); });
    const fresh = processed(), n = fresh.filter(i => state.chosen.has(i.id)).length;
    $('selectAll').checked = !!fresh.length && n === fresh.length;
    $('selectAll').indeterminate = n > 0 && n < fresh.length;
    $('selectAll').disabled = !fresh.length;
    $('selCount').textContent = fresh.length ? `${n} de ${fresh.length} seleccionados` : '';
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
        if (!navigator.canShare({ files: list })) { flash = 'Tu teléfono no permite compartir estos archivos juntos. Descárgalos y compártelos desde la galería.'; return; }
        try { await navigator.share({ files: list, title: 'Archivos protegidos con Resguardo' }); flash = ''; }
        catch (e) { if (e.name !== 'AbortError') flash = 'No pudimos abrir el menú para compartir.'; }
      } else if (files.length === 1) save(files[0].blob, files[0].name);
      else {
        const data = [];
        for (const f of files) data.push({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) });
        save(makeZip(data), 'archivos-protegidos.zip');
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
    if (it.status === 'error') out.push('La detección automática no funcionó en este archivo: confirma que todas las caras estén cubiertas.');
    if (!hs.length) out.push('No hay ninguna cara cubierta. Confirma que en este archivo no aparece nadie.');
    else if (!covered) out.push('Todas las caras quedan visibles. Confirma que nadie más necesita protección.');
    else if (vis) out.push(`${vis === 1 ? 'Una cara quedará visible' : vis + ' caras quedarán visibles'}: confirma que son las personas correctas.`);
    if (it.kind === 'video') {
      out.push('Mira el video completo para confirmar que cada máscara sigue su cara todo el tiempo.');
      if (it.failed) out.push(`No pudimos analizar ${plural(it.failed, 'momento', 'momentos')} del video: revísalo con atención.`);
    } else {
      const auto = hs.filter(m => m.auto && !m.keep);
      const low = auto.filter(m => m.conf != null && m.conf < LOW_CONF).length;
      if (low) out.push(`${low === 1 ? 'Una cara se detectó' : low + ' caras se detectaron'} con poca seguridad: revisa que estén bien cubiertas.`);
      if (auto.some(m => (m.r * 2) / 1.15 < SMALL_FACE * Math.min(it.w, it.h))) out.push('Hay caras muy pequeñas: revisa que no falte ninguna cerca de ellas.');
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
      b.setAttribute('aria-label', 'Revisar ' + it.name);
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
      mk.className = 'mk ' + (todo ? 'todo' : 'ok'); mk.textContent = todo ? '!' : '✓';
    });
    const left = rvItems.filter(needsReview).length;
    $('rvCount').textContent = left ? `${plural(left, 'archivo', 'archivos')} por revisar` : 'Todo revisado';
    $('rvFoot').textContent = left ? 'Confirma los archivos marcados con "!" para poder procesarlos.'
      : 'Todo listo. Los archivos se crean en tu dispositivo y no se guardan en ningún servidor.';
    $('rvDownload').disabled = left > 0 || exporting;
    $('rvDownload').textContent = 'Procesar archivos';
  }
  function rvBar(it, v) {
    $('rvPlay').textContent = v.paused ? '▶' : '❚❚';
    $('rvPlay').setAttribute('aria-label', v.paused ? 'Reproducir' : 'Pausar');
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
    $('rvState').textContent = todo ? 'Por revisar' : issues.length ? 'Revisado' : 'Sin observaciones';
    const ul = $('rvIssues'); ul.innerHTML = '';
    (issues.length ? issues : ['No encontramos nada que revisar. Igual puedes mirarlo antes de descargar.'])
      .forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
    $('rvOk').hidden = !todo;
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

  /* ---------- Reset ---------- */
  $('reset').onclick = () => {
    state.items.forEach(it => { it.removed = true; dropOut(it); URL.revokeObjectURL(it.url); dropVideo(it.av); });
    state.chosen.clear();
    queue.length = 0; flash = '';
    [...state.refs, ...state.picks].forEach(r => URL.revokeObjectURL(r.url)); state.refs = []; state.picks = []; state.cover = 'all';
    Object.assign(state, { items: [], current: null, sel: null });
    canvas.width = canvas.height = 0;
    showItem();
  };

  syncCover();
  refresh();

  // Installable app (PWA): the service worker only keeps the page's own files, never media
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || LOCAL)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
