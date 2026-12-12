# Backend

Pendiente. Se encargará de:

- Detectar rostros en fotos y videos.
- Aplicar la máscara elegida (difuminado o sticker).
- Devolver el archivo procesado.

Requisito: no guardar ninguna imagen ni video. Los archivos se procesan en memoria y se descartan al terminar.

## Endpoint que ya usa el frontend

### `POST /detect-faces`

El frontend lo llama apenas el usuario sube una foto, y también con el botón "Detectar rostros".

**Petición:** `multipart/form-data` con un campo `file` (imagen JPEG). El frontend envía una copia limpia de la foto: sin máscaras y sin metadatos EXIF/GPS, de hasta 2400 px en su lado más largo.

**Respuesta (200):**

```json
{
  "faces": [
    { "x": 120, "y": 80, "width": 96, "height": 110 }
  ]
}
```

- Coordenadas en píxeles de la imagen recibida, con origen en la esquina superior izquierda.
- `faces` vacío si no hay rostros.
- Cualquier código distinto de 2xx hace que el frontend muestre un aviso y permita marcar los rostros a mano.

**CORS:** debe aceptar peticiones desde el origen donde se sirva el frontend.

**URL:** por defecto el frontend usa `http://localhost:8000`. Para cambiarla, define `window.RESGUARDO_API_URL` antes del script de `frontend/index.html`.
