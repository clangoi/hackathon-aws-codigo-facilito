# Backend

API en Python ([FastAPI](https://fastapi.tiangolo.com/)) que detecta rostros con Amazon Rekognition.

Requisito: no guardar ninguna imagen ni video. Las fotos se reciben en memoria (sin archivos temporales en disco), se envían a Rekognition y se descartan. No se usan colecciones de Rekognition, así que AWS tampoco guarda datos de las caras.

## Cómo correrlo en tu computadora

Necesitas Python 3.11 o superior y credenciales de AWS con permiso para `rekognition:DetectFaces` y `rekognition:CompareFaces` (por ejemplo, configuradas con `aws configure`).

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Después abre `frontend/index.html`: la página ya llama a `http://localhost:8000`.

Para usar un perfil específico de `~/.aws`, por ejemplo uno creado con `aws login`:

```bash
AWS_PROFILE=rekognition-dev AWS_REGION=us-east-2 .venv/bin/uvicorn app.main:app --reload --port 8000
```

Los perfiles de `aws login` necesitan `boto3[crt]`, que ya está en `requirements.txt`. Sin ese paquete, boto3 falla con `MissingDependencyException`.

### Variables de entorno

| Variable | Por defecto | Para qué |
|---|---|---|
| `AWS_REGION` | `us-east-1` | Región de Rekognition. |
| `AWS_PROFILE` | (el por defecto) | Perfil de `~/.aws` a usar. |
| `ALLOWED_ORIGINS` | `*` | Orígenes permitidos por CORS, separados por coma. En producción, pon el dominio del frontend. |
| `SIMILARITY_THRESHOLD` | `90` | Similitud mínima (0–100) para considerar que una cara es de una persona de referencia. |

Si `SIMILARITY_THRESHOLD` o `DAILY_LIMIT` tienen un valor que no es un número, se usa el valor por defecto y se registra un aviso en los logs (la API no se cae al arrancar).

### Tests

Usan un Rekognition simulado: no llaman a AWS ni necesitan credenciales.

```bash
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest
```

### Estructura

- `app/main.py`: rutas HTTP, CORS, límites de tamaño y manejo de errores.
- `app/faces.py`: llamadas a Rekognition y cálculo de qué caras quedan visibles.
- `tests/test_api.py`: tests.

## Endpoints

### `GET /health`

Responde `{ "ok": true }` si el servidor está arriba.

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

**Errores:**

| Código | Cuándo |
|---|---|
| 400 | Archivo vacío, que no es una imagen, o más de 10 referencias. |
| 413 | Un archivo pesa más de 15 MB. |
| 502 | Rekognition devolvió un error. |
| 503 | Faltan credenciales de AWS, vencieron, o no tienen permiso para Rekognition. |

**URL:** por defecto el frontend usa `http://localhost:8000`. Para cambiarla, define `window.RESGUARDO_API_URL` antes del script de `frontend/index.html`.

## Despliegue en AWS Lambda

El backend corre en AWS Lambda (Python 3.12) con una URL pública (Function URL), en `us-east-2`. Para desplegarlo o actualizarlo:

```bash
cd backend
AWS_PROFILE=rekognition-dev AWS_REGION=us-east-2 ./deploy-lambda.sh
```

El script se puede ejecutar varias veces: crea lo que falta y actualiza el código. Crea:

- **Rol IAM `resguardo-api-role`:** solo puede escribir logs y usar `rekognition:DetectFaces` y `rekognition:CompareFaces`.
- **Función `resguardo-api`:** 1024 MB y 30 s. El código entra por `app/lambda_handler.py`, usa Mangum y los paquetes de `requirements-lambda.txt`.
- **Function URL pública:** CORS lo maneja la app. Por defecto acepta `localhost:8765` y todas las URLs de `resguardo.amplify.app` (`ALLOWED_ORIGINS`, `ALLOWED_ORIGIN_REGEX`).

URL actual: `https://yr7l5pqb4vxhxvfru23podzzke0zsgim.lambda-url.us-east-2.on.aws`. La página la usa cuando no se abre desde `localhost`.

**Costo y abuso:** la URL no pide inicio de sesión, así que cualquiera que la conozca puede llamar a Rekognition con la cuenta del proyecto. Para limitar las llamadas simultáneas existe `MAX_CONCURRENCY=5 ./deploy-lambda.sh`, pero hoy **no se puede usar**: la cuenta tiene un tope de 10 ejecuciones simultáneas de Lambda en total, y AWS exige dejar 10 sin reservar (`InvalidParameterValueException`). Ese tope de cuenta ya limita la función a 10 llamadas a la vez. Para fijar 5, primero hay que pedir más concurrencia en Service Quotas (Lambda → Concurrent executions).

**Límite de tamaño:** Lambda acepta peticiones de hasta 6 MB. Una foto JPEG de 2400 px más algunas referencias suele quedar bajo ese límite.

## Seguridad

- **Sin documentación pública:** `/docs`, `/redoc` y `/openapi.json` están apagados (se encienden con `ENABLE_DOCS=1` para desarrollo).
- **Límites:** máximo 40 MB por petición, 15 MB por archivo y 50 megapíxeles por imagen (frena imágenes "bomba" que crecen en memoria).
- **Cabeceras:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` y `Cache-Control: no-store` en todas las respuestas.
- **CORS:** solo `localhost:8765` y las URLs de `resguardo.amplify.app`.
- **IAM mínimo:** el rol de Lambda solo puede usar `DetectFaces`, `CompareFaces` y escribir logs.
- **Logs:** se guardan 14 días y solo con códigos de error, nunca imágenes.
- **Dependencias:** versiones exactas en `requirements-lambda.txt`, revisadas con `pip-audit -r requirements-lambda.txt`.
- **Página:** tiene Content Security Policy; solo carga su propio `app.js`, Google Fonts y este backend. Si cambia la URL del backend, actualiza `connect-src` en `frontend/index.html`.

## Pendiente

- Videos: `POST /videos`, `GET /videos/{job_id}` y `GET /videos/{job_id}/result`.
