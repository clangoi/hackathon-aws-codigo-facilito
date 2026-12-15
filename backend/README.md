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

Después sirve la página desde un origen local (CORS ya lo permite):

```bash
cd frontend
python3 -m http.server 8765
```

Abre `http://localhost:8765`: la página ya llama a `http://localhost:8000`.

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
| `ALLOWED_ORIGINS` | `http://localhost:8765`, `http://127.0.0.1:8765` | Orígenes permitidos por CORS, separados por coma. En producción, pon el dominio del frontend. Un `*` explícito funciona, pero se registra un aviso: cualquier página web podría llamar a la API. |
| `SIMILARITY_THRESHOLD` | `90` | Similitud mínima (0–100) para considerar que una cara es de una persona de referencia. |
| `DAILY_LIMIT` | `5000` | Máximo de llamadas a Rekognition por día. Al pasarse, responde 429 hasta el día siguiente. |
| `CF_SECRET` | (vacío: sin candado) | Secreto compartido con CloudFront. Copia durable en SSM (`/resguardo/cf-origin-secret`) y valor espejo en la Lambda; `backend/.build/cf-secret` es solo caché local. Con él, solo sirven las peticiones con el encabezado `x-resguardo-origin` correcto; lo configura `deploy-cloudfront-waf.sh`. Acepta varios valores separados por coma: al rotar, el script deja `nuevo,viejo` hasta que CloudFront termina de desplegar y luego solo el nuevo, sin cortes. |
| `STATS_TABLE` | (vacío: sin tope) | Tabla de DynamoDB con el contador diario. En Lambda la define el despliegue (`resguardo-stats`). |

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

### `POST /reanalyze-window`

Reanaliza cuadros seleccionados por el navegador alrededor de un rostro dibujado manualmente. El backend no recibe el video ni extrae cuadros: procesa las imágenes en memoria con Rekognition y las descarta.

**Petición:** `multipart/form-data`

| Campo | Obligatorio | Descripción |
|---|---|---|
| `frames` | Sí, repetible | De 1 a 17 cuadros JPEG extraídos localmente, en orden temporal. |
| `frame_times` | Sí | JSON con un tiempo creciente por cuadro, en segundos. |
| `seed_bbox` | Sí | JSON con la caja dibujada en píxeles: `{ "x", "y", "width", "height" }`. |
| `seed_index` | Sí | Índice del cuadro que corresponde a la caja semilla. |

La respuesta contiene `seed_index` y `frames`, cada uno con el tiempo y las detecciones en píxeles. La app usa la caja semilla para iniciar la pista, y combina las detecciones con las máscaras actuales sin duplicar cajas con IoU mayor que 0,5. Cada cuadro cuenta como una llamada a Rekognition para el límite diario. Se aceptan hasta 17 cuadros, con un límite combinado de 5 MB y el límite general de 15 MB por archivo; así la petición se mantiene dentro del límite de 6 MB de Lambda.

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

URL pública del frontend (CloudFront + WAF): `https://dmlku07ej7llv.cloudfront.net`. La página la usa cuando no se abre desde `localhost`. La URL directa de Lambda ya no sirve: responde 403 porque solo CloudFront envía el encabezado secreto `x-resguardo-origin`.

Para crear o actualizar el frente (CloudFront, WAF y el secreto compartido):

```bash
cd backend
AWS_PROFILE=rekognition-dev ./deploy-cloudfront-waf.sh
```

El secreto vive de forma durable en el parámetro SSM `/resguardo/cf-origin-secret` (SecureString) y como `CF_SECRET` en la Lambda; `backend/.build/cf-secret` es solo una copia local. Si se pierde la copia local, ambos scripts la recuperan desde SSM. Si el parámetro desapareciera, `deploy-cloudfront-waf.sh` genera uno nuevo y lo deja consistente en SSM, Lambda y CloudFront. Costo pequeño: web ACL ($5/mes) + una regla ($1/mes) + tráfico de CloudFront.

**Costo y abuso:** la URL pública no pide inicio de sesión, pero hoy un atacante pasa por tres barreras antes de gastar Rekognition: el WAF bloquea por IP sobre 2000 peticiones cada 5 minutos, la URL directa de Lambda está cerrada (403 sin el encabezado secreto) y el tope diario de llamadas a Rekognition es 2000. Para limitar las llamadas simultáneas existe `MAX_CONCURRENCY=5 ./deploy-lambda.sh`, pero hoy **no se puede usar**: la cuenta tiene un tope de 10 ejecuciones simultáneas de Lambda en total, y AWS exige dejar 10 sin reservar (`InvalidParameterValueException`). Para fijar 5, primero hay que pedir más concurrencia en Service Quotas (Lambda → Concurrent executions).

**Límite de tamaño:** Lambda acepta peticiones de hasta 6 MB. Una foto JPEG de 2400 px más algunas referencias suele quedar bajo ese límite.

## Seguridad

Todo lo implementado hasta hoy, lo primero del proyecto y lo añadido el 2026-12-13.

### Privacidad por diseño

- Las fotos y las referencias viven solo en memoria: sin archivos temporales en disco (el spool de multipart queda al tamaño de la petición) y se descartan al responder.
- No se usan colecciones de Rekognition (`IndexFaces`), así que AWS no guarda vectores de caras. Solo `DetectFaces` y `CompareFaces`.
- El contador diario en DynamoDB guarda un número por día: sin IPs y sin imágenes. Se borra solo tras 2 días (TTL).
- Las referencias viajan en cada petición: el servidor no guarda estado entre peticiones.
- Los logs guardan solo códigos de error, nunca imágenes, y se retienen 14 días.

### Barreras contra abuso

La URL de la función es pública y no pide inicio de sesión; estas son las defensas:

| Ataque | Defensa |
|---|---|
| Cuerpo gigante declarado (`Content-Length`) | FastAPI `max_body_size`: responde 413 sin leer nada. |
| Cuerpo gigante sin declarar (enviado por partes) | Se cuentan los bytes que realmente llegan; corte al tope y 413. Nada pasado el tope se guarda. |
| Archivo enorme | Máximo 15 MB por archivo. |
| Imagen "bomba" que crece en memoria | Tope de 50 megapíxeles, revisado antes de decodificar. |
| Lluvia de llamadas a Rekognition | Tope diario (`DAILY_LIMIT`, por defecto 5000) contado en DynamoDB; responde 429 al pasarse. |
| Ráfaga de peticiones desde una IP | WAF sobre CloudFront: bloquea por encima de 2000 peticiones cada 5 minutos. |
| Uso de la URL directa de Lambda | Con `CF_SECRET`, la API exige el encabezado `x-resguardo-origin`; solo CloudFront lo envía. Directo responde 403. |
| Muchas llamadas a la vez | Timeout de Lambda de 30 s y el tope de concurrencia de la cuenta. |
| Demasiadas referencias en una foto | Máximo 10. |
| Documentación abierta | `/docs`, `/redoc` y `/openapi.json` apagados; solo con `ENABLE_DOCS=1` en desarrollo. |

### Cabeceras

En todas las respuestas, incluida la 413 que genera el propio framework:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Cache-Control: no-store`
- `X-Frame-Options: DENY`
- `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
- `Strict-Transport-Security: max-age=31536000`

### CORS

- Por defecto solo `http://localhost:8765` y `http://127.0.0.1:8765`; en Lambda, esos orígenes y todas las URLs de `resguardo.amplify.app` (con prefijos de preview) por regex.
- Métodos permitidos: solo `GET` y `POST`. Encabezados permitidos: solo `Content-Type`.
- Un `*` explícito funciona, pero registra un aviso: cualquier página web podría llamar a la API.

### Errores y arranque

- Sin credenciales de AWS, vencidas o sin permiso: 503 con mensaje claro.
- Fallo de Rekognition: 502; fallo del contador diario: se sigue atendiendo (fail-open) con aviso en el log.
- Variables numéricas inválidas (`SIMILARITY_THRESHOLD`, `DAILY_LIMIT`): valor por defecto y aviso; la API no se cae al arrancar. El umbral se acota entre 0 y 100.

### Despliegue e IAM

- El rol de Lambda solo escribe logs y llama `rekognition:DetectFaces` y `rekognition:CompareFaces`.
- La política del contador diario está acotada al ARN de la tabla de DynamoDB.
- El zip se arma con versiones exactas de dependencias.

### Dependencias y auditoría

- `requirements-lambda.txt` con versiones exactas; `pip-audit` sin vulnerabilidades conocidas (corrido el 2026-12-13).
- Escaneo del repositorio en busca de llaves de AWS, GitHub y claves privadas: sin hallazgos (solo coincidencias falsas dentro de PNGs).
- Los caminos de ataque de arriba están cubiertos por tests en `tests/test_api.py`.
- **IAM mínimo:** el rol de Lambda solo puede usar `DetectFaces`, `CompareFaces` y escribir logs.
- **Logs:** se guardan 14 días y solo con códigos de error, nunca imágenes.
- **Dependencias:** versiones exactas en `requirements-lambda.txt`, revisadas con `pip-audit -r requirements-lambda.txt`.
- **Página:** tiene Content Security Policy; solo carga su propio `app.js`, Google Fonts y este backend. Si cambia la URL del backend, actualiza `connect-src` en `frontend/index.html`.

## Pendiente

- Videos: `POST /videos`, `GET /videos/{job_id}` y `GET /videos/{job_id}/result`.
- Autenticación de usuarios (opcional): la URL pública sigue sin pedir cuentas a propósito. Si el jurado las exige, la ruta es JWT de Cognito/Amplify Auth verificado en la Lambda.
