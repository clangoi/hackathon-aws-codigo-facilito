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
  const state = { mode: 'blur', intensity: 80, sticker: EMOJIS[1], customSticker: null, items: [], current: null, selected: -1, cover: 'all', refs: [] };
  const MAX_REFS = 10;
  const $ = id => document.getElementById(id);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const supportsFilter = 'filter' in ctx;
  const cur = () => state.items.find(it => it.id === state.current) || null;
  let uid = 0;

  /* ---------- Sticker picker with :shortcode: search ---------- */
  const stickersEl = $('stickers'), searchEl = $('emojiSearch');
  function selectSticker(st) { state.sticker = st; ensureEmoji(st.char || '').then(draw); renderStickerButtons(); draw(); }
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
      b.setAttribute('aria-pressed', String(state.sticker !== 'custom' && state.sticker.char === e.char));
      b.onclick = () => selectSticker(e);
      stickersEl.appendChild(b);
    }
    if (!list.length) { const d = document.createElement('div'); d.className = 'empty'; d.textContent = 'No encontramos ese emoji. Prueba otra palabra o pega el emoji directamente.'; stickersEl.appendChild(d); }
    const up = document.createElement('button');
    up.type = 'button'; up.setAttribute('aria-pressed', String(state.sticker === 'custom'));
    up.setAttribute('aria-label', 'Subir mi propia imagen'); up.title = 'Subir mi propia imagen';
    up.style.cssText = 'border:2px dashed var(--rule);font:700 22px/1 var(--display);color:var(--blue)';
    up.innerHTML = state.customSticker ? `<img alt="" src="${state.customSticker.src}" style="border-radius:50%;object-fit:cover">` : '+';
    up.onclick = () => $('stickerFile').click();
    stickersEl.appendChild(up);
    $('stickerName').textContent = state.sticker === 'custom' ? 'tu imagen' : ':' + state.sticker.code + ':';
  }
  searchEl.addEventListener('input', renderStickerButtons);
  searchEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const first = stickersEl.querySelector('button'); if (first) first.click(); } });
  renderStickerButtons();
  ensureEmoji(EMOJIS.map(e => e.char).join('')).then(() => { renderStickerButtons(); draw(); });
  $('stickerFile').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { state.customSticker = im; selectSticker('custom'); }; im.src = r.result; };
    r.readAsDataURL(f); e.target.value = '';
  };

  /* ---------- Mode + intensity ---------- */
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    state.mode = b.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('blurField').hidden = state.mode !== 'blur';
    $('stickerField').hidden = state.mode !== 'sticker';
    draw();
  });
  // Same formula as the canvas blur (radius * intensity * 0.55), for a 32px-radius sample face
  const updateBlurPreview = () => $('bpFace').style.setProperty('--blur', Math.max(6, 32 * (state.intensity / 100) * 0.55) + 'px');
  $('intensity').oninput = e => { state.intensity = +e.target.value; $('intensityOut').textContent = state.intensity + '%'; updateBlurPreview(); draw(); };
  updateBlurPreview();

  /* ---------- Which faces to cover: all, or all except some people ----------
     Reference photos are re-encoded (no EXIF) and only sent along with each detection request.
     The backend compares them with CompareFaces and must not store them. */
  document.querySelectorAll('[data-cover]').forEach(b => b.onclick = () => {
    state.cover = b.dataset.cover;
    document.querySelectorAll('[data-cover]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('refField').hidden = state.cover !== 'except';
    if (state.cover === 'all') state.items.forEach(it => it.masks.forEach(m => { if (m.auto) m.keep = false; }));
    redetectAll();
  });
  $('refFile').onchange = async e => {
    const files = [...e.target.files].filter(f => f.type.startsWith('image/')).slice(0, MAX_REFS - state.refs.length);
    e.target.value = '';
    for (const f of files) {
      const blob = await reencode(f, 1200);
      if (blob) state.refs.push({ id: ++uid, blob, url: URL.createObjectURL(blob), bad: false });
    }
    renderRefs(); redetectAll();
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
  function renderRefs() {
    const box = $('refs'); box.innerHTML = '';
    state.refs.forEach(r => {
      const d = document.createElement('div'); d.className = 'ref' + (r.bad ? ' bad' : '');
      d.innerHTML = `<img alt="Persona de referencia" src="${r.url}"><button type="button" class="x" aria-label="Quitar esta persona">×</button>`;
      if (r.bad) d.title = 'No encontramos una cara en esta foto';
      d.querySelector('.x').onclick = () => { URL.revokeObjectURL(r.url); state.refs = state.refs.filter(x => x !== r); renderRefs(); redetectAll(); };
      box.appendChild(d);
    });
    if (state.refs.length < MAX_REFS) {
      const add = document.createElement('label'); add.className = 'ref-add'; add.htmlFor = 'refFile';
      add.setAttribute('aria-label', 'Agregar persona que quedará visible'); add.textContent = '+';
      box.appendChild(add);
    }
    $('refCount').textContent = state.refs.length;
    const bad = state.refs.filter(r => r.bad).length;
    $('refNote').className = 'note' + (bad ? ' warn' : '');
    $('refNote').textContent = bad
      ? `En ${bad === 1 ? 'una foto de referencia' : bad + ' fotos de referencia'} (borde rojo) no encontramos una cara. Prueba con otra foto donde se vea de frente.`
      : 'Sube una foto de cada persona que quiera aparecer, por ejemplo la profesora o el profesor. Que se vea su cara de frente. Las usamos solo para comparar y no se guardan.';
  }
  renderRefs();
  const usingRefs = () => state.cover === 'except' && state.refs.length > 0;
  function redetectAll() { state.items.forEach(it => { if (it.img) enqueueDetect(it); }); refresh(); }

  /* ---------- Loading many files ---------- */
  const drop = $('drop'), stage = $('stage');
  ['dragenter','dragover'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); const add = $('thumbs').querySelector('.add'); if (add) add.classList.add('over'); }));
  ['dragleave','drop'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); const add = $('thumbs').querySelector('.add'); if (add) add.classList.remove('over'); }));
  stage.addEventListener('drop', e => addFiles(e.dataTransfer.files));
  $('file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };

  let flash = '';
  function addFiles(fileList) {
    const all = [...fileList], media = all.filter(f => /^(image|video)\//.test(f.type));
    const room = MAX_FILES - state.items.length, accepted = media.slice(0, Math.max(0, room));
    const skipped = all.length - accepted.length;
    flash = skipped ? `${skipped} archivo${skipped === 1 ? '' : 's'} no se agregó: solo fotos y videos, hasta ${MAX_FILES} en total.` : '';
    accepted.forEach(file => {
      const item = { id: ++uid, name: file.name, kind: file.type.startsWith('video/') ? 'video' : 'image', url: URL.createObjectURL(file), masks: [], status: 'loading', note: '', warn: false, token: 0 };
      state.items.push(item);
      if (item.kind === 'video') { item.status = 'video'; return; }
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

  function removeItem(id) {
    const i = state.items.findIndex(it => it.id === id); if (i < 0) return;
    const [it] = state.items.splice(i, 1);
    it.removed = true; URL.revokeObjectURL(it.url);
    if (state.current === id) { const next = state.items[i] || state.items[i - 1]; state.current = next ? next.id : null; state.selected = -1; }
    showItem();
  }

  /* ---------- Detection: done by the backend, several files at the same time ----------
     Sends a clean copy of each image (no masks, no EXIF/GPS: re-encoded from a canvas)
     to POST {API_URL}/detect-faces and expects { faces: [{ x, y, width, height }] } in the
     pixel coordinates of the image that was sent. The backend must not store the file. */
  // Local backend while developing on this computer; the AWS Lambda backend everywhere else.
  // window.RESGUARDO_API_URL overrides both.
  const LOCAL = location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  const API_URL = (window.RESGUARDO_API_URL
    || (LOCAL ? 'http://localhost:8000' : 'https://yr7l5pqb4vxhxvfru23podzzke0zsgim.lambda-url.us-east-2.on.aws')).replace(/\/$/, '');
  const queue = []; let active = 0;
  function enqueueDetect(item) { item.status = 'queued'; item.token++; queue.push(item); pump(); refresh(); }
  function pump() {
    while (active < DETECT_CONCURRENCY && queue.length) {
      const it = queue.shift(); if (it.removed) continue;
      active++;
      detectItem(it).finally(() => { active--; pump(); refresh(); });
    }
  }
  async function detectItem(item) {
    const token = item.token;
    item.status = 'detecting'; item.note = 'Buscando rostros en la foto…'; item.warn = false; refresh();
    try {
      const clean = document.createElement('canvas'); clean.width = item.w; clean.height = item.h;
      clean.getContext('2d').drawImage(item.img, 0, 0, item.w, item.h);
      const blob = await new Promise(res => clean.toBlob(res, 'image/jpeg', 0.92));
      const form = new FormData(); form.append('file', blob, 'imagen.jpg');
      const refs = usingRefs() ? state.refs.slice() : [];
      refs.forEach((r, i) => form.append('references', r.blob, `referencia-${i + 1}.jpg`));
      const resp = await fetch(API_URL + '/detect-faces', { method: 'POST', body: form });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const { faces = [], references_without_face = [] } = await resp.json();
      if (item.removed || token !== item.token) return;
      // Mark reference photos where the backend found no face
      let refsChanged = false;
      refs.forEach((r, i) => { const bad = references_without_face.includes(i); if (r.bad !== bad) { r.bad = bad; refsChanged = true; } });
      if (refsChanged) renderRefs();
      item.masks = item.masks.filter(m => !m.auto); // re-detecting replaces earlier automatic masks
      faces.forEach(b => item.masks.push({ auto: true, keep: refs.length > 0 && b.match === true, x: b.x + b.width / 2, y: b.y + b.height / 2, r: Math.max(b.width / 2, b.height / 2.4) * 1.15 }));
      const kept = item.masks.filter(m => m.keep).length;
      item.status = 'ready'; item.warn = false;
      if (!faces.length) item.note = 'No encontramos rostros. Puedes marcarlos a mano con un clic.';
      else if (refs.length && !kept) { item.warn = true; item.note = `Encontramos ${faces.length} rostro${faces.length === 1 ? '' : 's'}, pero ninguno de las personas que quedarán visibles, así que los cubrimos todos. Si sí aparece alguna, selecciona su cara y elige "Dejar esta cara visible".`; }
      else item.note = `Encontramos ${faces.length} rostro${faces.length === 1 ? '' : 's'}` + (kept ? ` y dejamos ${kept} visible${kept === 1 ? '' : 's'}` : '') + '. Revisa que no falte ninguno: puedes agregar más con un clic.';
    } catch (_) {
      if (item.removed || token !== item.token) return;
      item.status = 'error'; item.warn = true;
      item.note = 'No pudimos conectar con el servidor de detección. Puedes cubrir los rostros a mano haciendo clic sobre cada uno.';
    }
    if (cur() === item) draw();
  }
  $('detect').onclick = () => { const it = cur(); if (it && it.img) enqueueDetect(it); };

  /* ---------- Drawing ---------- */
  const baseR = it => Math.min(it.w, it.h) * 0.08;
  function ellipse(c, m) { c.beginPath(); c.ellipse(m.x, m.y, m.r, m.r * 1.2, 0, 0, Math.PI * 2); }

  function drawBlur(c, it, m) {
    const rx = m.r, ry = m.r * 1.2;
    c.save(); ellipse(c, m); c.clip();
    if (supportsFilter) {
      c.filter = `blur(${Math.max(6, m.r * (state.intensity / 100) * 0.55)}px)`;
      // Draw twice so the edges don't leak the original
      c.drawImage(it.img, 0, 0, it.w, it.h);
      c.drawImage(it.img, 0, 0, it.w, it.h);
      c.filter = 'none';
    } else {
      // Fallback: pixelate by downscale/upscale
      const cells = Math.max(3, Math.round(14 - state.intensity / 10)), sx = it.img.naturalWidth / it.w, sy = it.img.naturalHeight / it.h;
      const off = document.createElement('canvas'); off.width = cells; off.height = Math.round(cells * 1.2);
      off.getContext('2d').drawImage(it.img, (m.x - rx) * sx, (m.y - ry) * sy, rx * 2 * sx, ry * 2 * sy, 0, 0, off.width, off.height);
      c.imageSmoothingEnabled = false;
      c.drawImage(off, m.x - rx, m.y - ry, rx * 2, ry * 2);
      c.imageSmoothingEnabled = true;
    }
    c.restore();
  }

  function drawSticker(c, m) {
    const s = m.r * 1.2 * 2.15; // badge diameter covering the whole ellipse
    c.save();
    c.beginPath(); c.arc(m.x, m.y, s / 2, 0, Math.PI * 2);
    if (state.sticker === 'custom' && state.customSticker) {
      c.fillStyle = '#FFFFFF'; c.fill(); c.clip();
      const im = state.customSticker, k = Math.max(s / im.width, s / im.height);
      c.drawImage(im, m.x - im.width * k / 2, m.y - im.height * k / 2, im.width * k, im.height * k);
    } else {
      const e = state.sticker;
      c.fillStyle = e.bg; c.fill(); c.clip();
      c.font = emojiFont(s * 0.98); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      const mt = c.measureText(e.char);
      c.fillText(e.char, m.x, m.y + (mt.actualBoundingBoxAscent - mt.actualBoundingBoxDescent) / 2);
    }
    c.restore();
  }

  function render(c, it, withUI) {
    c.clearRect(0, 0, it.w, it.h);
    c.drawImage(it.img, 0, 0, it.w, it.h);
    it.masks.forEach((m, i) => {
      if (m.keep) {
        if (withUI) { c.save(); c.lineWidth = Math.max(3, it.w / 300); c.strokeStyle = '#20B2AA'; ellipse(c, m); c.stroke(); c.restore(); }
      } else state.mode === 'blur' ? drawBlur(c, it, m) : drawSticker(c, m);
      if (withUI && i === state.selected) {
        c.save(); c.lineWidth = Math.max(2, it.w / 400); c.setLineDash([c.lineWidth * 4, c.lineWidth * 3]);
        c.strokeStyle = '#FFD700'; ellipse(c, { ...m, r: m.r * (state.mode === 'sticker' ? 1.08 : 1) }); c.stroke();
        c.restore();
      }
    });
  }

  function draw() {
    const it = cur();
    if (it && it.img) {
      render(ctx, it, true);
      const sel = it.masks[state.selected];
      $('selTools').classList.toggle('on', !!sel);
      if (sel) { $('size').value = Math.round(sel.r / baseR(it) * 100); $('sizeOut').textContent = $('size').value + '%'; $('toggleKeep').textContent = sel.keep ? 'Cubrir esta cara' : 'Dejar esta cara visible'; }
      $('hint').hidden = it.masks.length > 0 || it.status === 'detecting' || it.status === 'queued';
    }
    refresh();
  }

  /* ---------- Show the current file in the editor ---------- */
  function showItem() {
    const it = cur(), v = $('video');
    drop.hidden = state.items.length > 0;
    $('canvasWrap').classList.toggle('on', !!(it && it.img));
    $('loadingMsg').hidden = !(it && it.kind === 'image' && !it.img);
    $('loadingMsg').textContent = it && it.status === 'broken' ? 'No pudimos abrir este archivo.' : 'Cargando archivo…';
    $('hint').hidden = true;
    if (it && it.kind === 'video') { if (v.dataset.id !== String(it.id)) { v.src = it.url; v.dataset.id = it.id; } v.classList.add('on'); }
    else { v.pause(); v.removeAttribute('src'); v.dataset.id = ''; v.load(); v.classList.remove('on'); }
    if (it && it.img) { canvas.width = it.w; canvas.height = it.h; }
    draw();
  }

  /* ---------- Tray + panels ---------- */
  const BADGE = {
    loading: ['Cargando', ''], queued: ['En cola', ''], detecting: ['Detectando…', ''],
    error: ['Sin conexión', 'err'], broken: ['No se pudo abrir', 'err'], video: ['Video', 'vid'],
  };
  function badgeFor(it) {
    if (it.status === 'ready' || (it.status === 'error' && it.masks.length)) {
      const cov = it.masks.filter(m => !m.keep).length, vis = it.masks.length - cov;
      return [`${cov} cubierto${cov === 1 ? '' : 's'}` + (vis ? ` · ${vis} visible${vis === 1 ? '' : 's'}` : ''), 'ok'];
    }
    return BADGE[it.status] || ['', ''];
  }
  const thumbsEl = $('thumbs');
  function renderTray() {
    $('tray').hidden = state.items.length === 0;
    const imgs = state.items.filter(i => i.kind === 'image'), vids = state.items.length - imgs.length;
    const pending = imgs.filter(i => ['loading', 'queued', 'detecting'].includes(i.status)).length;
    $('trayTitle').textContent = `Tus archivos (${state.items.length})`;
    $('trayStatus').textContent = pending
      ? `Detectando rostros: ${imgs.length - pending} de ${imgs.length} fotos listas`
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
        el.querySelector('.pick').onclick = () => { state.current = it.id; state.selected = -1; showItem(); };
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
    return { imgs, vids, pending };
  }

  function refresh() {
    const { imgs, vids, pending } = renderTray(), it = cur();
    // Paso 2: faces of the current file
    $('facesStep').classList.toggle('locked', !it);
    $('fileName').textContent = it ? it.name : '';
    const isImg = !!(it && it.img);
    $('detect').disabled = !isImg || it.status === 'detecting' || it.status === 'queued';
    $('detect').textContent = it && (it.status === 'detecting' || it.status === 'queued') ? 'Detectando…' : 'Detectar de nuevo';
    $('clear').disabled = !isImg;
    $('count').textContent = isImg ? it.masks.filter(m => !m.keep).length : '–';
    $('legend').hidden = !(isImg && it.masks.some(m => m.keep));
    if (!isImg) $('selTools').classList.remove('on');
    const note = $('facesNote');
    if (it && it.kind === 'video') { note.className = 'note warn'; note.textContent = 'La detección y el cubrimiento de rostros en video se harán en el servidor. Por ahora solo puedes ver la vista previa.'; }
    else if (flash) { note.className = 'note warn'; note.textContent = flash; }
    else { note.className = 'note' + (it && it.warn ? ' warn' : ''); note.textContent = (it && it.note) || 'Haz clic sobre cada rostro. Arrastra una máscara para moverla.'; }
    // Paso 3: downloads
    const ready = imgs.filter(i => i.img);
    $('downloadStep').classList.toggle('locked', state.items.length === 0);
    const all = $('downloadAll');
    if (!zipping) {
      all.disabled = pending > 0 || ready.length === 0;
      all.textContent = pending > 0 ? `Detectando rostros (${imgs.length - pending}/${imgs.length})…`
        : ready.length > 1 ? `Descargar todas (${ready.length} fotos, .zip)` : 'Descargar foto protegida';
    }
    $('download').hidden = ready.length < 2;
    $('download').disabled = !isImg;
    $('downloadNote').textContent = 'Las imágenes descargadas no incluyen la ubicación ni otros datos de las fotos originales.'
      + (vids ? ` Los videos (${vids}) se procesarán en el servidor; esa parte todavía no está disponible.` : '');
  }

  /* ---------- Interaction: add, select, drag masks on the current photo ---------- */
  const toCanvas = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height }; };
  const hit = (it, p) => { for (let i = it.masks.length - 1; i >= 0; i--) { const m = it.masks[i]; const k = state.mode === 'sticker' ? 1.08 : 1; if (((p.x - m.x) / (m.r * k)) ** 2 + ((p.y - m.y) / (m.r * 1.2 * k)) ** 2 <= 1) return i; } return -1; };
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    const it = cur(); if (!it || !it.img) return;
    flash = '';
    const p = toCanvas(e); let i = hit(it, p);
    if (i < 0) { it.masks.push({ x: p.x, y: p.y, r: baseR(it) }); i = it.masks.length - 1; }
    state.selected = i; drag = { dx: p.x - it.masks[i].x, dy: p.y - it.masks[i].y };
    canvas.setPointerCapture(e.pointerId); draw();
  });
  canvas.addEventListener('pointermove', e => {
    const it = cur(); if (!it || !it.img) return;
    const p = toCanvas(e);
    if (drag && state.selected >= 0) { const m = it.masks[state.selected]; m.x = p.x - drag.dx; m.y = p.y - drag.dy; draw(); }
    else canvas.style.cursor = hit(it, p) >= 0 ? 'move' : 'crosshair';
  });
  canvas.addEventListener('pointerup', () => drag = null);

  $('size').oninput = e => { const it = cur(), m = it && it.masks[state.selected]; if (!m) return; m.r = baseR(it) * (+e.target.value) / 100; draw(); };
  $('toggleKeep').onclick = () => { const it = cur(), m = it && it.masks[state.selected]; if (!m) return; m.keep = !m.keep; draw(); };
  $('remove').onclick = () => { const it = cur(); if (!it || state.selected < 0) return; it.masks.splice(state.selected, 1); state.selected = -1; draw(); };
  $('clear').onclick = () => { const it = cur(); if (!it) return; it.masks = []; state.selected = -1; draw(); };
  document.addEventListener('keydown', e => { if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected >= 0 && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) $('remove').click(); });

  /* ---------- Export ---------- */
  function renderToBlob(it) {
    const c = document.createElement('canvas'); c.width = it.w; c.height = it.h;
    render(c.getContext('2d'), it, false);
    return new Promise(res => c.toBlob(res, 'image/png'));
  }
  function save(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function outNames(items) {
    const used = new Map();
    return items.map(it => {
      const base = (it.name.replace(/\.[^.]+$/, '') || 'foto').replace(/[\\/:*?"<>|]+/g, '-') + '-protegida';
      const n = (used.get(base) || 0) + 1; used.set(base, n);
      return base + (n > 1 ? `-${n}` : '') + '.png';
    });
  }

  // Minimal ZIP writer (stored, no compression: PNGs are already compressed)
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

  let zipping = false;
  $('download').onclick = async () => {
    const it = cur(); if (!it || !it.img) return;
    save(await renderToBlob(it), outNames([it])[0]);
  };
  $('downloadAll').onclick = async () => {
    const ready = state.items.filter(i => i.kind === 'image' && i.img);
    if (!ready.length || zipping) return;
    const names = outNames(ready);
    if (ready.length === 1) { save(await renderToBlob(ready[0]), names[0]); return; }
    zipping = true; const btn = $('downloadAll'); btn.disabled = true;
    try {
      const files = [];
      for (let i = 0; i < ready.length; i++) {
        btn.textContent = `Preparando ${i + 1} de ${ready.length}…`;
        const blob = await renderToBlob(ready[i]);
        files.push({ name: names[i], data: new Uint8Array(await blob.arrayBuffer()) });
      }
      save(makeZip(files), 'fotos-protegidas.zip');
    } finally { zipping = false; refresh(); }
  };

  /* ---------- Reset ---------- */
  $('reset').onclick = () => {
    state.items.forEach(it => { it.removed = true; URL.revokeObjectURL(it.url); });
    queue.length = 0; flash = '';
    state.refs.forEach(r => URL.revokeObjectURL(r.url)); state.refs = []; renderRefs();
    Object.assign(state, { items: [], current: null, selected: -1 });
    canvas.width = canvas.height = 0;
    showItem();
  };

  refresh();
})();
