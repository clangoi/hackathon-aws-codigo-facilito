# Frontend

Resguardo: página web que cubre las caras de niños en fotos y videos, dentro del navegador.

Equipo HermanitasMacagi, reto de Impacto Social (AWS + Código Facilito).

## Cómo correrla en tu computadora

1. Levanta el backend (mira `backend/README.md`): queda en `http://localhost:8000`.
2. Sirve esta carpeta:

```bash
cd frontend
python3 -m http.server 8765
```

3. Abre `http://localhost:8765`. La página llama al backend local.

No hay paso de build: son archivos estáticos. Se publica tal cual con Amplify (`amplify.jsonc` en la raíz del repo).

## Qué hace

1. El usuario elige fotos o videos (varios a la vez).
2. Cada archivo se manda al endpoint `/detect-faces` del backend, que devuelve las cajas de las caras.
3. Las caras que deben quedar visibles (las de las fotos de referencia) se marcan; el resto se cubre con pixelado, desenfoque o sticker (emoji o imagen propia).
4. En videos, `video-tracks.js` sigue cada cara entre cuadros (aguanta huecos cortos sin verla) y la cubre durante todo el recorrido. Puedes arrastrar la máscara o cambiar su tamaño para corregirla en el momento actual: la posición y el tamaño se desvanecen linealmente hacia su valor anterior a lo largo de los 10 cuadros previos y siguientes (a 30 fps). El puntero se convierte a coordenadas de la resolución original del cuadro. También puedes extender la máscara de la pista seleccionada por segundos o hasta el final del video.
5. Si falta un rostro, activa **Agregar rostro manual** y dibuja su rectángulo en el video pausado. El navegador extrae cuadros en una ventana de ±0,5 o ±1 segundo, envía únicamente esos JPEG y la caja semilla a `POST /reanalyze-window` y fusiona el seguimiento en la pista existente cuando corresponde. El video completo y las correcciones de posición no salen del navegador.
6. Hay vista previa antes de descargar, botón de compartir y instalación como PWA.

## Privacidad

- La foto y el video se procesan en el navegador; al backend solo sale lo necesario para detectar las caras.
- El reanálisis localizado envía únicamente los cuadros JPEG de su ventana temporal, nunca el video completo.
- Antes de subir, la imagen se vuelve a dibujar en un canvas y se recodifica a JPEG: el archivo enviado no trae metadatos EXIF/GPS.
- El service worker guarda solo los archivos de la página (HTML, JS, iconos): nunca fotos, videos ni respuestas del backend.
- `localStorage` guarda solo el idioma (`es` o `en`).
- No hay cookies ni seguimiento. La única fuente externa es Google Fonts (estilos).

## Idiomas

Español e inglés (`i18n.js`). El botón "English" traduce la página completa; la elección queda guardada en el navegador.

## Seguridad de la página

- CSP estricta (`index.html`): `default-src 'none'`, scripts solo propios y `connect-src` limitado al backend (el dominio de CloudFront o `http://localhost:8000`). Si cambia la URL del backend, actualiza `connect-src`.
- Sin `eval` y sin scripts de terceros.
- Los `innerHTML` existentes solo insertan URLs creadas por la propia página (blob) y textos del propio diccionario; los nombres de archivo van por `textContent`. Auditado el 2026-12-13.
- Para apuntar a otro backend, define `window.RESGUARDO_API_URL` antes del script de `app.js` (y ajusta `connect-src`).

## Tests

Desde la raíz del repo:

```bash
node --test frontend/tests/video-tracks.test.js
```

Cubren el seguimiento de caras en videos: una cara que se mueve es una sola pista, dos caras no se mezclan y un hueco corto no corta la pista.

## Estructura

- `index.html`: la página y su CSP.
- `app.js`: el flujo completo (subida, detección, coberturas, descarga).
- `video-tracks.js`: seguimiento de caras entre cuadros de video.
- `i18n.js`: textos en español e inglés.
- `sw.js` y `manifest.webmanifest`: PWA (instalable y abrible sin conexión).
- `privacidad.html`: política de privacidad.
- `assets/`: logos e iconos.
