# Backend

Pendiente. Se encargará de:

- Detectar rostros en fotos y videos.
- Aplicar la máscara elegida (difuminado o sticker).
- Devolver el archivo procesado.

Requisito: no guardar ninguna imagen ni video. Los archivos se procesan en memoria y se descartan al terminar.

## Endpoint que ya usa el frontend

### `POST /detect-faces`

El frontend lo llama apenas el usuario sube fotos (varias a la vez, de 3 en 3), con el botón "Detectar de nuevo", y otra vez cuando cambian las personas que deben quedar visibles.

**Petición:** `multipart/form-data`

| Campo | Obligatorio | Descripción |
|---|---|---|
| `file` | Sí | La foto, en JPEG, sin metadatos EXIF/GPS y de hasta 2400 px en su lado más largo. |
| `references` | No, puede repetirse | Una foto por cada persona que debe quedar **visible**, por ejemplo la profesora en una foto con sus estudiantes. JPEG de hasta 1200 px. Se envían solo cuando el usuario elige "Todas menos algunas". |

**Cómo procesarla (Amazon Rekognition):**

1. `DetectFaces` sobre `file` para obtener todas las caras.
2. Si llegaron `references`: `CompareFaces` con cada referencia como `SourceImage` y `file` como `TargetImage`, por ejemplo con `SimilarityThreshold` = 90. Una cara de `file` es `match` si coincide con cualquier referencia. Para emparejar los resultados de `CompareFaces` con los de `DetectFaces`, se comparan sus cajas: hay coincidencia si se superponen más del 50% (IoU > 0.5).
3. Convertir las cajas de Rekognition (que vienen en proporciones de 0 a 1) a píxeles de la imagen recibida.
4. No usar colecciones (`IndexFaces`): guardan vectores de las caras en AWS.

**Respuesta (200):**

```json
{
  "faces": [
    { "x": 120, "y": 80, "width": 96, "height": 110, "match": false },
    { "x": 400, "y": 60, "width": 90, "height": 104, "match": true, "similarity": 98.4 }
  ],
  "references_without_face": []
}
```

- Coordenadas en píxeles de la imagen recibida, con origen en la esquina superior izquierda.
- `match: true` significa que la cara es de una persona de referencia y el frontend la deja **visible**. Sin `references`, `match` es siempre `false`.
- `references_without_face`: posiciones, empezando en 0, de las referencias donde no se encontró una cara. El frontend las marca en rojo y pide otra foto. Rekognition lanza `InvalidParameterException` en ese caso, así que hay que capturarla y no devolver error.
- `faces` vacío si no hay rostros.
- Cualquier código distinto de 2xx hace que el frontend muestre un aviso y permita marcar los rostros a mano.

**Privacidad:** ni la foto ni las referencias se guardan. Las referencias viajan en cada petición, así el servidor no necesita recordar nada entre una petición y otra.

**CORS:** debe aceptar peticiones desde el origen donde se sirva el frontend.

**URL:** por defecto el frontend usa `http://localhost:8000`. Para cambiarla, define `window.RESGUARDO_API_URL` antes del script de `frontend/index.html`.
