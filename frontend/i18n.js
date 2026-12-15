// Resguardo: page language (Spanish or English).
// The pages are written in Spanish. In English, each text is looked up by its Spanish wording in
// EN below: texts of the page itself (found once, when the page loads) and texts made by app.js
// (through I18N.t). Choosing a language keeps it in this browser (localStorage) and tells app.js
// with a 'langchange' event, so it draws its own texts again.
(function () {
  const STORE = 'resguardo-lang';

  /* ---------- Page texts (index.html and privacidad.html) ---------- */
  const PAGE = {
    // index.html: header and hero
    'Resguardo · Protege el rostro de niñas, niños y adolescentes': 'Resguardo · Protect the faces of babies, children and teens',
    'Saltar a la herramienta': 'Skip to the tool',
    'Principal': 'Main',
    'Cómo funciona': 'How it works',
    'Privacidad': 'Privacy',
    'Proteger una foto': 'Protect a photo',
    'Para familias, escuelas y creadores': 'For families, schools and creators',
    'Comparte el momento, <em>no su rostro.</em>': 'Share the moment, <em>not their face.</em>',
    'Cubre el rostro de bebés, niñas, niños y adolescentes en tus fotos y videos antes de publicarlos. Elige un difuminado o un sticker y descarga el resultado.':
      'Cover the faces of babies, children and teens in your photos and videos before you post them. Choose a blur or a sticker and download the result.',
    'Subir una foto o video': 'Upload a photo or video',
    'Qué pasa con mis archivos': 'What happens to my files',
    'No guardamos tus archivos': "We don't keep your files",
    'Sin crear cuenta': 'No account needed',
    'Gratis': 'Free',
    'Logo de Resguardo: tres niños con los ojos difuminados dentro de un escudo, con una cámara de video y un candado.':
      'Resguardo logo: three children with blurred eyes inside a shield, with a video camera and a padlock.',
    // Tool
    '01 — Herramienta': '01 — Tool',
    'Protege tus fotos y videos': 'Protect your photos and videos',
    'Arrastra aquí o haz clic': 'Drag here or click',
    'Toca para elegir': 'Tap to choose',
    'Proteger': 'Protect',
    'Revisar y descargar': 'Review and download',
    'Buscando caras…': 'Looking for faces…',
    '{n} archivo listo': '{n} file ready',
    '{n} archivos listos': '{n} files ready',
    '{n} por revisar': '{n} to review',
    'Toca cada rostro. Arrastra una máscara para moverla.': 'Tap each face. Drag a mask to move it.',
    'Toca una cara para verla en la imagen; tócala dos veces para cubrirla o dejarla visible. Para elegir varias, arrastra un cuadrado con el dedo.': 'Tap a face to see it in the image; tap it twice to cover it or leave it visible. To pick several, drag a box with your finger.',
    'Encontramos {n} rostro. Revisa que no falte ninguno: puedes agregar más tocando la imagen.': 'We found {n} face. Check that none is missing: you can add more by tapping the image.',
    'Encontramos {n} rostros. Revisa que no falte ninguno: puedes agregar más tocando la imagen.': 'We found {n} faces. Check that none is missing: you can add more by tapping the image.',
    'No encontramos rostros. Puedes marcarlos a mano tocando cada uno.': "We didn't find any faces. You can mark them by hand by tapping each one.",
    'No encontramos rostros en el video. Puedes agregar una máscara fija tocando la imagen.': "We didn't find any faces in the video. You can add a fixed mask by tapping the image.",
    'Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes agregar máscaras fijas tocando cada rostro, o volver mañana.': "Today the service reached its limit of automatic detections. You can add fixed masks by tapping each face, or come back tomorrow.",
    'Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes cubrir los rostros a mano tocando cada uno, o volver mañana.': "Today the service reached its limit of automatic detections. You can cover the faces by hand by tapping each one, or come back tomorrow.",
    'No pudimos analizar el video. Puedes agregar máscaras fijas tocando cada rostro.': "We couldn't analyze the video. You can add fixed masks by tapping each face.",
    'No pudimos conectar con el servidor de detección. Puedes cubrir los rostros a mano tocando cada uno.': "We couldn't reach the detection server. You can cover the faces by hand by tapping each one.",
    'Sube fotos o videos': 'Upload photos or videos',
    'Los archivos se procesan y se descartan. Buscar los rostros de un video tarda aprox. 1,5 segundos por cada segundo de video.':
      'Files are processed and then discarded. Finding the faces in a video takes about 1.5 seconds per second of video.',
    'Elegir archivos': 'Choose files',
    'Tomar foto': 'Take a photo',
    'Grabar video': 'Record a video',
    'JPG · PNG · WEBP · MP4 · MOV · videos de hasta 1 minuto · hasta 50 archivos': 'JPG · PNG · WEBP · MP4 · MOV · videos up to 1 minute · up to 50 files',
    'Tamaño': 'Size',
    'Tamaño de la máscara': 'Mask size',
    'Quitar esta máscara': 'Remove this mask',
    'Quitar': 'Remove',
    'Agregar rostro manual': 'Add a face manually',
    'Activa el modo y dibuja un rectángulo alrededor del rostro. Con el teclado, pulsa Enter para usar una caja centrada.':
      'Turn on the mode and draw a rectangle around the face. With the keyboard, press Enter to use a centered box.',
    'Ventana': 'Window',
    'Duración de la ventana de reanálisis': 'Reanalysis window length',
    '±0,5 s': '±0.5 s',
    '±1 s': '±1 s',
    'Duración de la extensión': 'Extension length',
    '+0,5 s': '+0.5 s',
    '+1 s': '+1 s',
    'Hasta el final': 'To the end',
    'Extender máscara': 'Extend mask',
    'Retroceder un momento': 'Back one moment',
    'Retroceder un momento (←)': 'Back one moment (←)',
    'Avanzar un momento': 'Forward one moment',
    'Avanzar un momento (→)': 'Forward one moment (→)',
    'Posición del video': 'Video position',
    'Velocidad de reproducción': 'Playback speed',
    'Cargando archivo…': 'Loading file…',
    'Toca un rostro para cubrirlo': 'Tap a face to cover it',
    'Con el teclado: Enter agrega una máscara en el centro de la imagen; las flechas mueven la máscara seleccionada (con Mayúsculas, más rápido); + y − cambian su tamaño; Supr la quita; Esc quita la selección. Para elegir qué caras cubrir, usa la lista de caras.':
      'With the keyboard: Enter adds a mask in the middle of the image; the arrow keys move the selected mask (faster with Shift); + and − change its size; Delete removes it; Esc clears the selection. To choose which faces to cover, use the list of faces.',
    'Archivo': 'File',
    '¿Cómo funciona?': 'How does it work?',
    'Sube un archivo para empezar': 'Upload a file to start',
    'Tipo de máscara': 'Mask type',
    'Paso 1': 'Step 1', 'Paso 2': 'Step 2', 'Paso 3': 'Step 3', 'Paso 4': 'Step 4', 'Paso 5': 'Step 5',
    'Difuminado': 'Blur',
    'Pixelado': 'Pixelate',
    'Vista previa': 'Preview',
    'Intensidad': 'Strength',
    'Elige un emoji': 'Choose an emoji',
    'Busca: :smile:, perro, corazón…': 'Search: :smile:, dog, heart…',
    'Buscar un emoji': 'Search for an emoji',
    'Se aplicará a los archivos que agregues.': 'It will apply to the files you add.',
    'Qué caras cubrir': 'Which faces to cover',
    'Cubrir todas': 'Cover all',
    'Caras de este archivo': 'Faces in this file',
    'Quitar selección': 'Clear selection',
    'Cubrir seleccionadas': 'Cover selected',
    'Dejar visibles': 'Leave visible',
    'Sube un archivo para ver sus caras.': 'Upload a file to see its faces.',
    'Rostros': 'Faces',
    'Rostros cubiertos': 'Covered faces',
    'Cubierta': 'Covered',
    'Visible': 'Visible',
    'Detectar de nuevo': 'Detect again',
    'Quitar todas': 'Remove all',
    'Haz clic sobre cada rostro. Arrastra una máscara para moverla.': 'Click each face. Drag a mask to move it.',
    'Revisar': 'Review',
    'Antes de descargar, mira cómo quedará cada archivo.': 'Before downloading, see how each file will look.',
    'Revisar con vista previa': 'Review with preview',
    'Empezar de nuevo': 'Start over',
    'Procesar y descargar': 'Process and download',
    'Procesar archivos': 'Process files',
    'Seleccionar todos': 'Select all',
    'Archivos procesados': 'Processed files',
    'Descargar todo': 'Download all',
    'Descargar seleccionados': 'Download selected',
    'Compartir (WhatsApp, Instagram…)': 'Share (WhatsApp, Instagram…)',
    // How it works
    '02 — Cómo funciona': '02 — How it works',
    'Tres pasos, sin registro': 'Three steps, no sign-up',
    'Pensado para quien publica fotos de niñas, niños y adolescentes: madres, padres, docentes, clubes deportivos y medios.':
      'Made for anyone who posts photos of children and teens: parents, teachers, sports clubs and the media.',
    'Sube tus archivos': 'Upload your files',
    'Una o muchas fotos y videos a la vez, desde tu teléfono o computadora.': 'One or many photos and videos at once, from your phone or computer.',
    'Cubre los rostros': 'Cover the faces',
    'Detectamos los rostros y tú decides cuáles tapar, con difuminado o con un sticker.': 'We find the faces and you decide which ones to cover, with a blur or a sticker.',
    'Revisa y descarga': 'Review and download',
    'Mira cómo quedará cada archivo, confirma los que tienen algo que revisar y descárgalos juntos en un .zip. No se guarda nada en ningún servidor.':
      'See how each file will look, confirm the ones that need checking and download them together as a .zip. Nothing is stored on any server.',
    'Los detalles': 'The details',
    'Cada archivo tiene su propio tipo de máscara: difuminado, pixelado o sticker. Los archivos que agregues empiezan con el último tipo elegido.':
      'Each file has its own mask type: blur, pixelate or sticker. Files you add start with the last type chosen.',
    'El difuminado y el pixelado tienen intensidad. Para el sticker puedes buscar un emoji o subir tu propia imagen.':
      'Blur and pixelate have a strength setting. For the sticker you can search for an emoji or upload your own image.',
    'Puedes mover una máscara arrastrándola. Al seleccionar una cara cubierta, aparece bajo ella el control para cambiar el tamaño de su máscara. Si haces un clic donde no hay una máscara, agregas una (y la puedes quitar desde ese mismo control).':
      'You can move a mask by dragging it. When you select a covered face, a control to change the size of its mask appears under it. If you click where there is no mask, you add one (and you can remove it from that same control).',
    'En cada archivo te mostramos la lista de caras que encontramos, cada una con una foto pequeña sacada del mismo archivo. En los videos, cada cara aparece una vez aunque se mueva.':
      'For each file we show you the list of faces we found, each with a small picture taken from that file. In videos, each face appears once even if it moves.',
    'Todas las caras empiezan cubiertas. Con un clic en una cara de la lista la destacamos en la imagen (en un video, saltamos al momento en que aparece). Con doble clic la dejas visible, y con otro doble clic vuelves a cubrirla. <b>Cubrir todas</b> las marca o desmarca de una vez.':
      'Every face starts covered. Click a face in the list to highlight it in the image (in a video, we jump to the moment it appears). Double-click it to leave it visible, and double-click again to cover it. <b>Cover all</b> checks or unchecks them all at once.',
    'Para elegir varias caras a la vez, mantén el clic y arrastra un cuadrado sobre la imagen (en el teléfono, con el dedo) o sobre la lista. Después usa <b>Cubrir seleccionadas</b> o <b>Dejar visibles</b>, o haz doble clic en una de ellas para cambiarlas todas. Esc quita la selección.':
      'To choose several faces at once, hold the click and drag a square over the image (on a phone, with your finger) or over the list. Then use <b>Cover selected</b> or <b>Leave visible</b>, or double-click one of them to change them all. Esc clears the selection.',
    'Lo que eliges vale solo para ese archivo.': 'What you choose applies to that file only.',
    'En un video, si una persona sale y vuelve a entrar, o se da vuelta, puede aparecer más de una vez en la lista: revisa cada una.':
      'In a video, if a person leaves and comes back, or turns around, they may appear more than once in the list: check each one.',
    'Si no encontramos una cara, tócala en la imagen para cubrirla. También aparecerá en la lista.': "If we miss a face, tap it in the image to cover it. It will also appear in the list.",
    'Videos': 'Videos',
    'Aceptamos videos de hasta 1 minuto. Buscar los rostros tarda aprox. 1,5 segundos por cada segundo de video; te mostramos cuánto falta.':
      'We accept videos up to 1 minute long. Finding the faces takes about 1.5 seconds per second of video; we show you how long is left.',
    'Al servidor enviamos solo algunos cuadros, 4 por segundo, nunca el video completo. Entre esos cuadros, tu navegador sigue cada cara y ajusta la máscara a su tamaño.':
      'We send the server only some frames, 4 per second, never the whole video. Between those frames, your browser follows each face and fits the mask to its size.',
    'Para revisar con calma, pausa o avanza de a poco con ‹ › (o las flechas del teclado) y baja la velocidad a 0,5× o 0,25×.':
      'To check calmly, pause or step through with ‹ › (or the arrow keys) and lower the speed to 0.5× or 0.25×.',
    'Lo que eliges en la lista vale para todo el video: la máscara sigue a esa cara. Si arrastras una máscara, corriges su posición en ese momento y el cambio se suaviza en los 10 cuadros anteriores y posteriores. Si tocas donde no hay una cara detectada, agregas una máscara fija para todo el video.':
      'What you choose in the list applies to the whole video: the mask follows that face. Dragging a mask corrects its position at that moment, and the change is smoothed over the previous and next 10 frames. If you tap where no face was detected, you add a fixed mask for the whole video.',
    'Revisar, procesar y descargar': 'Review, process and download',
    'Antes de procesar, revisa los archivos que tienen algo que mirar: caras dudosas, caras visibles o videos que hay que ver completos.':
      'Before processing, check the files that need a look: uncertain faces, visible faces or videos you need to watch in full.',
    '<b>Procesar</b> prepara cada archivo una sola vez. Después puedes descargar todo (en un .zip), descargar solo los seleccionados o compartirlos por WhatsApp, Instagram y otras apps sin esperar de nuevo.':
      '<b>Process</b> prepares each file only once. Then you can download everything (as a .zip), download only the selected ones or share them on WhatsApp, Instagram and other apps without waiting again.',
    'Si cambias algo en un archivo ya procesado, hay que procesarlo de nuevo: te lo indicamos en su vista previa.':
      'If you change something in a file that was already processed, it has to be processed again: we point it out on its preview.',
    'Los videos se procesan reproduciéndolos, así que tardan lo mismo que duran. No cambies de pestaña mientras tanto.':
      "Videos are processed by playing them, so it takes as long as they last. Don't switch tabs meanwhile.",
    'Los archivos descargados no incluyen la ubicación ni otros datos de los originales.': "Downloaded files don't include the location or other data from the originals.",
    'Tus fotos y videos no se guardan en ningún servidor: se revisan en memoria y se descartan.': "Your photos and videos aren't stored on any server: they are checked in memory and discarded.",
    'Los archivos procesados quedan solo en esta pestaña hasta que la cierres o empieces de nuevo.': 'Processed files stay only in this tab until you close it or start over.',
    'Las fotos pequeñas de cada cara se crean en tu navegador y no salen de él.': 'The small pictures of each face are made in your browser and never leave it.',
    'Más detalles en <a href="privacidad.html">Privacidad</a>.': 'More details in <a href="privacidad.html">Privacy</a>.',
    'Teclado y lector de pantalla': 'Keyboard and screen reader',
    'Puedes usar toda la herramienta con el teclado y con lectores de pantalla como NVDA, JAWS, VoiceOver o TalkBack. Te avisamos en voz alta cuando terminamos de buscar caras, cuando cambias una cara y cuando los archivos están listos.':
      'You can use the whole tool with the keyboard and with screen readers such as NVDA, JAWS, VoiceOver or TalkBack. We announce when we finish finding faces, when you change a face and when the files are ready.',
    'En la lista de caras, cada cara dice dónde está en la imagen (por ejemplo, «arriba a la izquierda») y, en los videos, en qué momento aparece. Actívala con Enter o Espacio para cubrirla o dejarla visible.':
      'In the list of faces, each face says where it is in the image (for example, “top left”) and, in videos, when it appears. Activate it with Enter or Space to cover it or leave it visible.',
    'Sobre la imagen: Enter agrega una máscara en el centro; las flechas la mueven (con Mayúsculas, más rápido); + y − cambian su tamaño; Supr la quita y Esc quita la selección. En un video sin máscara seleccionada, las flechas ← y → avanzan o retroceden un momento.':
      'On the image: Enter adds a mask in the middle; the arrow keys move it (faster with Shift); + and − change its size; Delete removes it and Esc clears the selection. In a video with no mask selected, the ← and → arrows step forward or back one moment.',
    'Puedes cambiar el idioma entre español e inglés con el botón de arriba de la página.': 'You can switch between Spanish and English with the button at the top of the page.',
    // Privacy section (index.html)
    '03 — Privacidad': '03 — Privacy',
    'Tus archivos no se quedan con nosotros': "Your files don't stay with us",
    'La herramienta existe para proteger a menores. Por eso no guardamos ninguna imagen ni video, antes ni después de procesarlo.':
      "This tool exists to protect minors. That's why we don't keep any image or video, before or after processing it.",
    'Sin almacenamiento': 'No storage',
    'Los archivos se procesan en memoria y se descartan al terminar. No hay copias ni respaldos.': 'Files are processed in memory and discarded when done. There are no copies or backups.',
    'Sin cuenta': 'No account',
    'No pedimos correo, nombre ni teléfono para usar la herramienta.': "We don't ask for your email, name or phone number to use the tool.",
    'Sin metadatos': 'No metadata',
    'La descarga no incluye ubicación GPS, fecha ni modelo de cámara.': "Downloads don't include GPS location, date or camera model.",
    'Sin entrenamiento': 'No training',
    'Ni nosotros ni AWS usamos tus imágenes para entrenar modelos ni para ningún otro fin.': 'Neither we nor AWS use your images to train models or for any other purpose.',
    'Cómo protegemos tus datos, en detalle': 'How we protect your data, in detail',
    'Resguardo · Proyecto para el Hackathon AWS × Código Facilito · Equipo HarmanitasMacagi': 'Resguardo · Project for the AWS × Código Facilito Hackathon · Team HarmanitasMacagi',
    'Volver a la herramienta': 'Back to the tool',
    // Review dialog
    'Revisión antes de descargar': 'Review before downloading',
    'Cerrar la revisión': 'Close review',
    'Vista previa de cómo quedará el archivo descargado': 'Preview of how the downloaded file will look',
    'Está bien': 'Looks good',
    'Corregir en el editor': 'Fix in the editor',
    '← Anterior': '← Previous',
    'Siguiente →': 'Next →',
    'Archivos para revisar': 'Files to review',

    // privacidad.html
    'Cómo protegemos tus datos · Resguardo': 'How we protect your data · Resguardo',
    'Para familias y colegios': 'For families and schools',
    'Cómo protegemos tus datos': 'How we protect your data',
    'Resguardo existe para cuidar a niñas, niños y adolescentes. Aquí te contamos, sin letra chica, qué pasa con cada foto o video que usas.':
      'Resguardo exists to look after children and teens. Here we tell you, with no fine print, what happens to every photo or video you use.',
    'Qué pasa con tu foto, paso a paso': 'What happens to your photo, step by step',
    'Tu foto se abre en tu teléfono o computadora': 'Your photo opens on your phone or computer',
    'Al elegir una foto o un video, se abre en tu navegador. No hay que crear cuenta ni dar tu nombre, correo o teléfono.':
      "When you choose a photo or video, it opens in your browser. You don't need an account or to give your name, email or phone number.",
    'Enviamos una copia limpia para encontrar las caras': 'We send a clean copy to find the faces',
    'Mandamos a nuestro servidor una copia de la foto sin ubicación ni datos de la cámara. En los videos mandamos solo algunos cuadros, nunca el video completo. El servidor la revisa en su memoria, responde dónde están las caras y la descarta. No queda guardada en ningún disco.':
      'We send our server a copy of the photo without location or camera data. For videos we send only some frames, never the whole video. The server checks it in memory, replies with where the faces are and discards it. It is never saved to any disk.',
    'La máscara se pone en tu dispositivo': 'The mask is applied on your device',
    'El difuminado, el pixelado o el sticker se aplican en tu navegador. La foto final, ya protegida, no pasa por ningún servidor.':
      'The blur, pixelation or sticker is applied in your browser. The final, protected photo never goes through any server.',
    'Tú decides qué hacer con ella': 'You decide what to do with it',
    'La descargas o la compartes directo desde tu teléfono. Cuando cierras la página, no queda nada: ni tus fotos, ni los resultados.':
      'You download it or share it straight from your phone. When you close the page, nothing is left: not your photos, not the results.',
    'En resumen': 'In short',
    'Qué guardamos y qué no': "What we keep and what we don't",
    'No guardamos': "We don't keep",
    'Tus fotos ni tus videos, ni antes ni después de protegerlos.': 'Your photos or videos, before or after protecting them.',
    'Datos de las caras: no creamos "huellas" de rostros ni listas de personas.': 'Face data: we don\'t create face "prints" or lists of people.',
    'Tu nombre, correo, teléfono ni cuenta: no hay que registrarse.': 'Your name, email, phone number or account: there is no sign-up.',
    'La ubicación ni los datos de la cámara de tus fotos.': 'The location or camera data of your photos.',
    'Sí guardamos': 'We do keep',
    'Cuántas detecciones se hicieron cada día, para poner un tope y evitar abusos. Es solo un número y se borra a los 2 días.':
      'How many detections were made each day, to set a limit and prevent abuse. It is just a number and is deleted after 2 days.',
    'Registros técnicos de errores por 14 días, con el tipo de error y sin imágenes.': 'Technical error logs for 14 days, with the type of error and no images.',
    'Quién nos ayuda': 'Who helps us',
    'Qué hace Amazon Web Services (AWS)': 'What Amazon Web Services (AWS) does',
    'Resguardo funciona sobre AWS, el servicio de nube de Amazon. Para encontrar las caras usamos Amazon Rekognition: recibe la copia limpia de la foto y nos dice dónde están las caras. No usamos sus funciones para guardar o reconocer rostros de forma permanente.':
      "Resguardo runs on AWS, Amazon's cloud service. To find the faces we use Amazon Rekognition: it receives the clean copy of the photo and tells us where the faces are. We don't use its features to store or recognize faces permanently.",
    'Tenemos activada la exclusión de uso de datos de IA de AWS en todas nuestras cuentas. Por eso Amazon no guarda ni usa las fotos que procesa Rekognition para mejorar sus servicios ni para entrenar sus modelos.':
      "We have the AWS AI services data opt-out turned on in all our accounts. That's why Amazon doesn't store or use the photos Rekognition processes to improve its services or to train its models.",
    'Preguntas frecuentes': 'Frequently asked questions',
    'Lo que más nos preguntan': 'What people ask us most',
    '¿Alguien de Resguardo puede ver mis fotos?': 'Can anyone at Resguardo see my photos?',
    'No. Las fotos no se guardan, así que no hay dónde mirarlas. El servidor solo las tiene en memoria los segundos que tarda en encontrar las caras.':
      "No. Photos aren't stored, so there is nowhere to look at them. The server only holds them in memory for the seconds it takes to find the faces.",
    '¿Se puede quitar el difuminado después?': 'Can the blur be removed later?',
    'No. La máscara se pinta sobre la imagen y la foto descargada ya no tiene el rostro original. Por eso el difuminado tiene una intensidad mínima del 50%.':
      "No. The mask is painted over the image and the downloaded photo no longer has the original face. That's why the blur has a minimum strength of 50%.",
    '¿La detección puede equivocarse?': 'Can the detection make mistakes?',
    'Sí. Puede no ver caras pequeñas, de perfil o tapadas. Por eso, antes de descargar, la página te muestra cómo quedará cada archivo y te pide revisar los que tienen algo dudoso. Siempre puedes agregar máscaras a mano.':
      'Yes. It may miss small faces, faces in profile or partly covered faces. That\'s why, before downloading, the page shows you how each file will look and asks you to check the ones with something uncertain. You can always add masks by hand.',
    '¿Y si uso la cámara desde la página?': 'What if I use the camera from the page?',
    'La foto o el video llega directo a la página para protegerlo. En la mayoría de los teléfonos no queda guardado en la galería; solo se guarda la versión protegida si tú la descargas.':
      'The photo or video goes straight to the page to be protected. On most phones it is not saved to the gallery; only the protected version is saved, if you download it.',
    '¿Cómo sé que es seguro para un colegio?': 'How do I know it is safe for a school?',
    'No hay cuentas, no se guardan imágenes y la página solo se conecta a nuestro servidor de detección. Si tu colegio necesita más detalles técnicos, el código está publicado en GitHub.':
      'There are no accounts, no images are stored and the page only connects to our detection server. If your school needs more technical details, the code is published on GitHub.',
  };

  /* ---------- Texts made by app.js ({name}: a value filled in) ---------- */
  const APP = {
    'Nuestro procesamiento tarda aprox. 1,5 segundos por cada segundo de video': 'Our processing takes about 1.5 seconds per second of video',
    'No encontramos ese emoji. Prueba otra palabra o pega el emoji directamente.': "We couldn't find that emoji. Try another word or paste the emoji directly.",
    'Subir mi propia imagen': 'Upload my own image',
    'tu imagen': 'your image',
    '{c} de {n} cubiertas': '{c} of {n} covered',
    '{n} caras seleccionadas': '{n} faces selected',
    'Buscando las caras del video…': 'Finding the faces in the video…',
    'Buscando caras…': 'Finding faces…',
    'No encontramos caras. Si hay alguna, tócala en la imagen para cubrirla.': "We didn't find any faces. If there is one, tap it in the image to cover it.",
    'Un clic muestra la cara en la imagen; doble clic la cubre o la deja visible. Para elegir varias, mantén el clic y arrastra un cuadrado.':
      'One click shows the face in the image; a double click covers it or leaves it visible. To choose several, hold the click and drag a square.',
    'Cubrir cara {i}, {pos}': 'Cover face {i}, {pos}',
    'Cubrir cara {i}, {pos}, en {t}': 'Cover face {i}, {pos}, at {t}',
    'Cara {i}: {state}': 'Face {i}: {state}',
    'cubierta': 'covered', 'visible': 'visible',
    'arriba a la izquierda': 'top left', 'arriba al centro': 'top center', 'arriba a la derecha': 'top right',
    'al medio a la izquierda': 'middle left', 'en el centro': 'center', 'al medio a la derecha': 'middle right',
    'abajo a la izquierda': 'bottom left', 'abajo al centro': 'bottom center', 'abajo a la derecha': 'bottom right',
    'Cara {i}, {pos}: cubierta.': 'Face {i}, {pos}: covered.',
    'Cara {i}, {pos}: visible.': 'Face {i}, {pos}: visible.',
    'Cara {i}, {pos}.': 'Face {i}, {pos}.',
    '{n} caras cubiertas.': '{n} faces covered.',
    '{n} caras visibles.': '{n} faces visible.',
    'Todas las caras cubiertas.': 'All faces covered.',
    'Todas las caras visibles.': 'All faces visible.',
    'Se seleccionó una cara.': 'One face selected.',
    'Se seleccionaron {n} caras.': '{n} faces selected.',
    'Ninguna cara en el cuadrado.': 'No faces inside the square.',
    'Máscara agregada en el centro. Muévela con las flechas; + y − cambian su tamaño.': 'Mask added in the middle. Move it with the arrow keys; + and − change its size.',
    'Máscara quitada.': 'Mask removed.',
    'Tamaño {n}%.': 'Size {n}%.',
    'Selección quitada.': 'Selection cleared.',
    '{n} archivo no se agregó: solo fotos y videos, hasta {max} en total.': "{n} file wasn't added: only photos and videos, up to {max} in total.",
    '{n} archivos no se agregaron: solo fotos y videos, hasta {max} en total.': "{n} files weren't added: only photos and videos, up to {max} in total.",
    'Se agregó 1 archivo. Buscando rostros…': '1 file added. Finding faces…',
    'Se agregaron {n} archivos. Buscando rostros…': '{n} files added. Finding faces…',
    'Encontramos {n} rostro. Revisa que no falte ninguno: puedes agregar más con un clic.': 'We found {n} face. Check that none is missing: you can add more with a click.',
    'Encontramos {n} rostros. Revisa que no falte ninguno: puedes agregar más con un clic.': 'We found {n} faces. Check that none is missing: you can add more with a click.',
    'No encontramos rostros. Puedes marcarlos a mano con un clic.': "We didn't find any faces. You can mark them by hand with a click.",
    'No encontramos rostros en el video. Puedes agregar una máscara fija con un clic.': "We didn't find any faces in the video. You can add a fixed mask with a click.",
    'Encontramos {n} rostro en el video. Reproduce el video, o avanza de a poco con ‹ ›, para revisar que las máscaras sigan cada cara.':
      'We found {n} face in the video. Play the video, or step through with ‹ ›, to check that the masks follow each face.',
    'Encontramos {n} rostros en el video. Reproduce el video, o avanza de a poco con ‹ ›, para revisar que las máscaras sigan cada cara.':
      'We found {n} faces in the video. Play the video, or step through with ‹ ›, to check that the masks follow each face.',
    'Arrastra una máscara para corregir su posición en ese momento; el cambio se suaviza en los {n} cuadros anteriores y posteriores (30 fps).':
      'Drag a mask to correct its position at that moment; the change is smoothed over the previous and next {n} frames (30 fps).',
    'Cancelar dibujo': 'Cancel drawing',
    'Dibuja un rectángulo alrededor del rostro, o pulsa Enter para usar una caja centrada.': 'Draw a rectangle around the face, or press Enter to use a centered box.',
    'Dibuja un rectángulo alrededor del rostro.': 'Draw a rectangle around the face.',
    'Elige una pista para extender su máscara.': 'Select a track to extend its mask.',
    'La máscara se extenderá durante {n}.': 'The mask will be extended for {n}.',
    'hasta el final': 'until the end',
    'Reanalizando {a}–{b}…': 'Reanalyzing {a}–{b}…',
    'Se agregó el rostro y se actualizaron las máscaras de la ventana.': 'The face was added and masks in the window were updated.',
    'El rostro ya estaba en una pista; se completó su seguimiento sin duplicarlo.': 'The face was already on a track; its tracking was completed without duplicating it.',
    'No se detectaron caras en la ventana; la caja manual cubre ese rango.': 'No faces were detected in the window; the manual box covers that range.',
    'No pudimos reanalizar la ventana. Inténtalo de nuevo.': 'We could not reanalyze the window. Try again.',
    'Hoy se alcanzó el límite diario de detecciones. Vuelve mañana.': "Today's detection limit was reached. Come back tomorrow.",
    'Reanalizando…': 'Reanalyzing…',
    ' No pudimos analizar {f} de {n} momentos del video: revísalo con atención antes de descargar.': " We couldn't analyze {f} of {n} moments of the video: check it carefully before downloading.",
    'Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes agregar máscaras fijas con un clic sobre cada rostro, o volver mañana.':
      "Today's limit of automatic detections was reached. You can add fixed masks with a click on each face, or come back tomorrow.",
    'Hoy se alcanzó el límite de detecciones automáticas del servicio. Puedes cubrir los rostros a mano haciendo clic sobre cada uno, o volver mañana.':
      "Today's limit of automatic detections was reached. You can cover the faces by hand by clicking each one, or come back tomorrow.",
    'No pudimos analizar el video. Puedes agregar máscaras fijas con un clic sobre cada rostro.': "We couldn't analyze the video. You can add fixed masks with a click on each face.",
    'No pudimos conectar con el servidor de detección. Puedes cubrir los rostros a mano haciendo clic sobre cada uno.': "We couldn't reach the detection server. You can cover the faces by hand by clicking each one.",
    'Buscando rostros en la foto…': 'Finding faces in the photo…',
    'No pudimos abrir este archivo.': "We couldn't open this file.",
    'Este video dura más de 1 minuto. Recórtalo y súbelo de nuevo.': 'This video is longer than 1 minute. Trim it and upload it again.',
    'Pausa y toca un rostro para cubrirlo en todo el video': 'Pause and tap a face to cover it in the whole video',
    'Cargando': 'Loading', 'En cola': 'Queued', 'Detectando…': 'Detecting…', 'Sin conexión': 'No connection', 'No se pudo abrir': "Couldn't open", 'Muy largo': 'Too long',
    'Analizando {p}%': 'Analyzing {p}%',
    '{n} cubierto': '{n} covered', '{n} cubiertos': '{n} covered',
    ' · {n} visible': ' · {n} visible', ' · {n} visibles': ' · {n} visible',
    'Tus archivos ({n})': 'Your files ({n})',
    'Detectando rostros: {a} de {b} archivos listos': 'Finding faces: {a} of {b} files ready',
    '{n} foto': '{n} photo', '{n} fotos': '{n} photos', '{n} video': '{n} video', '{n} videos': '{n} videos',
    'Abrir {name}: {state}': 'Open {name}: {state}',
    'Abrir {name}': 'Open {name}',
    'Quitar {name}': 'Remove {name}',
    'Agregar': 'Add',
    'Agregar más archivos': 'Add more files',
    'Analizando…': 'Analyzing…',
    'Analizar de nuevo': 'Analyze again',
    'Analizando el video: {p}%': 'Analyzing the video: {p}%',
    ', quedan aprox. {t}': ', about {t} left',
    ' (este video: unos {d})': ' (this video: about {d})',
    '. Enviamos solo algunos cuadros para buscar rostros; el video no sale de tu dispositivo y los cuadros no se guardan.':
      '. We send only some frames to find faces; the video never leaves your device and the frames are not stored.',
    'Este video está en cola para buscar rostros.': 'This video is queued for finding faces.',
    ': este tardará unos {d}.': ': this one will take about {d}.',
    'Cuando termine la detección podrás ver cómo quedará cada archivo.': "When detection finishes you'll be able to see how each file will look.",
    '{n} archivo necesita tu revisión antes de procesarlo: caras dudosas, caras visibles o videos que hay que mirar completos.':
      '{n} file needs your review before processing: uncertain faces, visible faces or videos to watch in full.',
    '{n} archivos necesitan tu revisión antes de procesarlos: caras dudosas, caras visibles o videos que hay que mirar completos.':
      '{n} files need your review before processing: uncertain faces, visible faces or videos to watch in full.',
    'Todo revisado. Igual puedes ver la vista previa de cómo quedará cada archivo.': 'All reviewed. You can still preview how each file will look.',
    'Antes de procesar, mira cómo quedará cada archivo.': 'Before processing, see how each file will look.',
    'Detectando rostros ({a}/{b})…': 'Finding faces ({a}/{b})…',
    'Procesar {n} archivo': 'Process {n} file', 'Procesar {n} archivos': 'Process {n} files',
    'Procesar {n} archivo más': 'Process {n} more file', 'Procesar {n} archivos más': 'Process {n} more files',
    'Todo procesado': 'All processed',
    'Revisa {n} archivo para poder procesarlo. ': 'Review {n} file to be able to process it. ',
    'Revisa {n} archivos para poder procesarlos. ': 'Review {n} files to be able to process them. ',
    'Los videos tardarán unos {t}.': 'The videos will take about {t}.',
    'Descargar todo ({n}, .zip)': 'Download all ({n}, .zip)',
    'Descargar seleccionados ({n})': 'Download selected ({n})',
    'Compartir seleccionados ({n})': 'Share selected ({n})',
    'Compartir todo (WhatsApp, Instagram…)': 'Share all (WhatsApp, Instagram…)',
    'Este navegador no puede crear videos; prueba con Chrome, Edge, Firefox o Safari actualizados.': "This browser can't create videos; try an up-to-date Chrome, Edge, Firefox or Safari.",
    'Procesando {i} de {n}': 'Processing {i} of {n}',
    'Procesando': 'Processing',
    'El navegador no permitió copiar el sonido: algún video quedó sin audio.': "The browser didn't allow copying the sound: some video has no audio.",
    'No pudimos procesar los archivos. Inténtalo de nuevo sin cambiar de pestaña.': "We couldn't process the files. Try again without switching tabs.",
    'Listo: 1 archivo procesado. Ya puedes descargarlo o compartirlo.': 'Done: 1 file processed. You can now download or share it.',
    'Listo: {n} archivos procesados. Ya puedes descargarlos o compartirlos.': 'Done: {n} files processed. You can now download or share them.',
    '{name}: cambió, procésalo de nuevo': '{name}: changed, process it again',
    '{n} de {m} seleccionados': '{n} of {m} selected',
    'Tu teléfono no permite compartir estos archivos juntos. Descárgalos y compártelos desde la galería.': "Your phone doesn't allow sharing these files together. Download them and share them from your gallery.",
    'Archivos protegidos con Resguardo': 'Files protected with Resguardo',
    'No pudimos abrir el menú para compartir.': "We couldn't open the share menu.",
    'archivos-protegidos.zip': 'protected-files.zip',
    'archivo': 'file',
    '-protegida': '-protected',
    'La detección automática no funcionó en este archivo: confirma que todas las caras estén cubiertas.': "Automatic detection didn't work on this file: confirm that all faces are covered.",
    'No hay ninguna cara cubierta. Confirma que en este archivo no aparece nadie.': 'No face is covered. Confirm that nobody appears in this file.',
    'Todas las caras quedan visibles. Confirma que nadie más necesita protección.': 'All faces stay visible. Confirm that nobody else needs protection.',
    'Una cara quedará visible: confirma que es la persona correcta.': 'One face will stay visible: confirm it is the right person.',
    '{n} caras quedarán visibles: confirma que son las personas correctas.': '{n} faces will stay visible: confirm they are the right people.',
    'Mira el video completo para confirmar que cada máscara sigue su cara todo el tiempo.': 'Watch the whole video to confirm that each mask follows its face all the time.',
    'No pudimos analizar {n} momento del video: revísalo con atención.': "We couldn't analyze {n} moment of the video: check it carefully.",
    'No pudimos analizar {n} momentos del video: revísalo con atención.': "We couldn't analyze {n} moments of the video: check it carefully.",
    'Una cara se detectó con poca seguridad: revisa que esté bien cubierta.': 'One face was detected with low confidence: check that it is well covered.',
    '{n} caras se detectaron con poca seguridad: revisa que estén bien cubiertas.': '{n} faces were detected with low confidence: check that they are well covered.',
    'Hay caras muy pequeñas: revisa que no falte ninguna cerca de ellas.': 'There are very small faces: check that none is missing near them.',
    '{n} archivo por revisar': '{n} file to review', '{n} archivos por revisar': '{n} files to review',
    'Todo revisado': 'All reviewed',
    'Confirma los archivos marcados con "!" para poder procesarlos.': 'Confirm the files marked with "!" to be able to process them.',
    'Todo listo. Los archivos se crean en tu dispositivo y no se guardan en ningún servidor.': 'All set. The files are made on your device and are not stored on any server.',
    'Reproducir': 'Play', 'Pausar': 'Pause',
    'Velocidad: {s}×': 'Speed: {s}×',
    '{a} de {b}': '{a} of {b}',
    'Por revisar': 'To review', 'Revisado': 'Reviewed', 'Sin observaciones': 'No issues',
    'No encontramos nada que revisar. Igual puedes mirarlo antes de descargar.': "We found nothing to check. You can still look at it before downloading.",
    'Revisar {name}: {state}': 'Review {name}: {state}',
    'Vista previa de {name}: {c} cubiertas y {v} visibles. Para elegir qué caras cubrir, usa la lista de caras.':
      'Preview of {name}: {c} covered and {v} visible. To choose which faces to cover, use the list of faces.',
    'Vista previa de {name}: no hay caras marcadas. Enter agrega una máscara.': 'Preview of {name}: no faces marked. Enter adds a mask.',
    '{name}: {note}': '{name}: {note}',
    'Terminamos de buscar rostros en {n} archivos.': 'We finished finding faces in {n} files.',
    'Idioma: español': 'Language: Spanish',
    'Language: English': 'Language: English',
  };

  const EN = Object.assign({}, PAGE, APP);
  const clean = s => s.replace(/\s+/g, ' ').trim();
  let lang = 'es';
  try { const s = localStorage.getItem(STORE); if (s === 'es' || s === 'en') lang = s; else if (/^en\b/i.test(navigator.language || '')) lang = 'en'; } catch (_) {}

  function t(s, vars) {
    const known = Object.prototype.hasOwnProperty.call(EN, s);
    let out = lang === 'en' && known ? EN[s] : s;
    // Texts the same in both languages need no entry; anything else missing is reported once
    if (lang === 'en' && !known && /[áéíóúñ¿¡]|\b(de|la|el|los|las|una?|para|con|que|no|se|en|y)\b/i.test(s) && !t.missing.has(s)) { t.missing.add(s); console.warn('[i18n] missing English text:', s); }
    if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    return out;
  }
  t.missing = new Set();

  /* The page's own texts: found once, with their Spanish wording kept to switch back */
  const INLINE = new Set(['B', 'EM', 'I', 'STRONG', 'A', 'BR', 'CODE', 'SMALL']);
  const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
  const entries = [];
  function scan(el) {
    if (el.matches('script,style,template,svg,[data-lang-toggle]')) return;
    ATTRS.forEach(a => { const v = el.getAttribute(a); if (v && EN[clean(v)]) entries.push({ el, attr: a, es: v }); });
    const kids = [...el.children];
    if (kids.length && kids.every(k => INLINE.has(k.tagName) && !k.children.length)) {
      const html = clean(el.innerHTML);
      if (EN[html]) { entries.push({ el, html: true, es: el.innerHTML, key: html }); return; }
    }
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3) {
        const k = clean(n.data);
        if (k && EN[k]) entries.push({ node: n, es: n.data, key: k });
      } else if (n.nodeType === 1) scan(n);
    }
  }
  function applyPage() {
    for (const e of entries) {
      if (e.attr) e.el.setAttribute(e.attr, lang === 'en' ? EN[clean(e.es)] : e.es);
      else if (e.html) e.el.innerHTML = lang === 'en' ? EN[e.key] : e.es;
      else e.node.data = lang === 'en' ? e.es.match(/^\s*/)[0] + EN[e.key] + e.es.match(/\s*$/)[0] : e.es;
    }
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-lang-toggle]').forEach(b => {
      // The button is written in the language it switches to, and marked as such for screen readers
      const to = lang === 'es' ? 'en' : 'es';
      b.lang = to;
      b.textContent = to === 'en' ? 'English' : 'Español';
      b.setAttribute('aria-label', to === 'en' ? 'Read this page in English' : 'Ver esta página en español');
    });
  }
  function set(l) {
    if (l !== 'es' && l !== 'en') return;
    lang = l;
    try { localStorage.setItem(STORE, l); } catch (_) {}
    applyPage();
    document.dispatchEvent(new CustomEvent('langchange', { detail: { lang } }));
  }

  scan(document.documentElement);
  applyPage();
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-lang-toggle]');
    if (b) set(lang === 'es' ? 'en' : 'es');
  });
  window.I18N = { t, set, lang: () => lang };
})();
