<p align="center">
  <img src="frontend/assets/logo-grande.webp" alt="Resguardo" width="160">
</p>

<h1 align="center">Resguardo</h1>

<p align="center">
  <b>Cubre el rostro de niñas, niños y adolescentes antes de compartir una foto o un video.</b><br>
  Sin cuenta, gratis y sin guardar ningún archivo.
</p>

<p align="center">
  Hackathon AWS × Código Facilito · Reto de Impacto Social · Equipo HermanitasMacagi
</p>

| | |
|---|---|
| 🌐 **Demo en línea** | https://resguardo.amplify.app<br><img src="docs/qr-demo.svg" width="160" alt="Código QR que abre https://resguardo.amplify.app"> |
| 🎬 **Video de presentación** | _(enlace pendiente)_ |
| 📊 **Pitch** | [`docs/pitch/index.html`](docs/pitch/index.html) |
| 🔌 **API** | CloudFront + WAF → AWS Lambda + Rekognition ([documentación](backend/README.md)) |

---

## El problema

Todos los días se comparten fotos y videos de menores: actos del colegio, cumpleaños, partidos del club, grupos de WhatsApp del curso. Niñas, niños y adolescentes no deciden dónde aparece su cara ni quién la ve después, y **una foto publicada no se puede recuperar**.

Taparles la cara hoy es difícil:

- Editar cara por cara toma tiempo, y en un video es casi imposible a mano.
- Muchas herramientas suben la foto completa a sus servidores para procesarla, justo lo que se quiere evitar con imágenes de menores.
- Las apps de stickers obligan a instalar algo, crear una cuenta o tapar una foto a la vez.

## La solución

Resguardo es una página web (instalable como app) que **encuentra las caras con Amazon Rekognition y las cubre en segundos**. La persona decide cuáles tapar y cómo, revisa el resultado y lo descarga o lo comparte directo a WhatsApp o Instagram.

- **Fotos y videos, muchos a la vez**, desde el computador o el teléfono, incluso con la cámara.
- **Tres tipos de máscara:** difuminado o pixelado con intensidad ajustable, o un sticker (un emoji o una imagen propia).
- **Lista de caras por archivo:** cada cara aparece con una miniatura. Todas empiezan cubiertas; un clic la destaca en la imagen (en un video, salta al momento en que aparece) y un doble clic la deja visible o la vuelve a cubrir.
- **Varias caras a la vez:** se arrastra un cuadrado sobre la imagen o la lista para seleccionarlas y cubrirlas o dejarlas visibles juntas.
- **Ajuste a mano:** cada máscara se arrastra, y su tamaño se cambia con un control que aparece bajo la cara. Un clic donde no hay máscara agrega una.
- **Videos de hasta 1 minuto:** cada máscara sigue su cara cuadro a cuadro.
- **Revisión obligatoria** con vista previa antes de descargar. Las caras dudosas se confirman a mano.
- **Descarga en .zip** o envío directo con la hoja de compartir del teléfono.
- **Sin metadatos:** la descarga no lleva ubicación GPS, fecha ni modelo de cámara.
- **En español e inglés**, y se puede usar solo con teclado o con lector de pantalla ([detalle](#accesibilidad-e-idiomas)).

### Para quién

| Quién | Caso de uso |
|---|---|
| **Docentes y colegios** | Publicar la foto del acto en la página del colegio sin exponer a los estudiantes. |
| **Madres y padres** | Compartir el cumpleaños en redes o en el grupo familiar cubriendo a los amigos de su hijo. |
| **Clubes, talleres y campamentos** | Subir el video del partido de la categoría infantil o del campamento scout. |
| **Fundaciones y hogares de protección** | Mostrar su trabajo sin revelar la identidad de niños que no pueden ser reconocidos. |
| **Salud y municipios** | Difundir jornadas en hospitales pediátricos, operativos y actividades de barrio. |
| **Medios y comunicadores** | Cumplir las normas de protección de la imagen de menores antes de publicar. |
| **Testigos y periodismo ciudadano** | Cubrir a menores y a personas que no quieren ser identificadas en fotos de la calle o de una manifestación. |

### Caso destacado: dejar visibles a algunas personas

Una profesora quiere aparecer en el video del acto; sus estudiantes no.

1. Sube el video. Amazon Rekognition encuentra las caras y la página arma la lista de caras del archivo: cada persona aparece una vez, aunque se mueva por todo el video.
2. Todas empiezan cubiertas. Ella hace doble clic en su propia cara en la lista.
3. Su cara queda visible durante todo el video y las demás siguen cubiertas, con la máscara siguiendo a cada una.

Las miniaturas de la lista se crean en el navegador y no salen de él.

### Cómo se usa

```mermaid
flowchart LR
    A[Subir fotos o videos] --> B[Detectar caras<br/>Amazon Rekognition]
    B --> C[Elegir la máscara<br/>y qué caras cubrir]
    C --> D[Revisar con<br/>vista previa]
    D --> E[Descargar .zip<br/>o compartir]
```

---

## Arquitectura en AWS

```mermaid
flowchart LR
    U([Navegador / teléfono]) -->|HTTPS| AMP[AWS Amplify<br/>Hosting de la página]
    U -->|HTTPS| CF[CloudFront + AWS WAF<br/>frente de la API]
    CF -->|"POST /detect-faces<br/>con encabezado secreto"| URL["Lambda Function URL<br/>(solo acepta CloudFront)"]
    URL --> L[AWS Lambda<br/>Python 3.12 · FastAPI + Mangum]
    L -->|DetectFaces| REK[Amazon Rekognition]
    L -->|contador diario| DDB[(Amazon DynamoDB<br/>resguardo-stats)]
    L -->|solo códigos de error| CW[Amazon CloudWatch Logs<br/>14 días]
    IAM[[IAM: rol de mínimo privilegio]] -.-> L

    classDef aws fill:#FF9900,stroke:#232F3E,color:#232F3E;
    class AMP,URL,L,REK,DDB,CW,IAM aws;
```

| Servicio | Para qué lo usamos |
|---|---|
| **Amazon CloudFront + AWS WAF** | Frente público de la API: HTTPS global, sin caché y un límite de tasa que bloquea por IP por encima de 2000 peticiones cada 5 minutos. CloudFront agrega un encabezado secreto hacia el origen, así que la URL directa de Lambda responde 403 ([script](backend/deploy-cloudfront-waf.sh)). |
| **AWS Amplify (Gen 3)** | Aloja la página web estática (`frontend/`) con HTTPS, sin paso de compilación. Configurado en [`amplify.jsonc`](amplify.jsonc). |
| **AWS Lambda** | API de detección en Python 3.12 (FastAPI adaptada con Mangum), 1024 MB, con una Function URL pública. Escala sola y no cuesta nada mientras nadie la usa. |
| **Amazon Rekognition** | `DetectFaces` encuentra todas las caras de cada foto o cuadro de video, con su posición y la confianza de la detección. La API también acepta fotos de referencia y usa `CompareFaces` para marcar qué caras son de esas personas ([detalle](backend/README.md#post-detect-faces)). |
| **Amazon DynamoDB** | Tabla on-demand con **un solo número por día**: cuántas llamadas a Rekognition se hicieron. Pone un tope diario para que un abuso de la API pública no dispare el costo. Cada contador se borra solo a los 2 días (TTL). No guarda IPs ni imágenes. |
| **AWS IAM** | El rol de la Lambda solo puede llamar a `rekognition:DetectFaces`, `rekognition:CompareFaces`, actualizar el contador de DynamoDB y escribir logs. |
| **Amazon CloudWatch Logs** | Registro de errores (solo el código del error, nunca la imagen), con retención de 14 días. |

**Por qué no usamos S3:** la promesa central del producto es que ninguna imagen se guarde. Las fotos se envían a Rekognition como bytes dentro de la petición (`Image.Bytes`) y nunca pasan por un bucket ni por el disco.

### Diagrama de componentes

```mermaid
flowchart LR
    subgraph NAV["Navegador · frontend/"]
        APP["index.html + app.js<br/>interfaz, cola de detección,<br/>máscaras, grabación y compartir"]
        TRK["video-tracks.js<br/>pistas de caras en video"]
        I18N["i18n.js<br/>español e inglés"]
        SW["sw.js<br/>instalable y sin conexión"]
        WEB["APIs del navegador<br/>Canvas · MediaRecorder · Web Share"]
        APP --> TRK
        APP --> I18N
        APP -.-> WEB
    end
    subgraph API["API · backend/app/ en AWS Lambda"]
        LH["lambda_handler.py<br/>Mangum"]
        MAIN["main.py · FastAPI<br/>cabeceras, secreto de origen, CORS,<br/>límite de tamaño, tope diario"]
        FACES["faces.py<br/>Pillow prepara la imagen,<br/>cajas a píxeles"]
        LH --> MAIN --> FACES
    end
    APP -->|"HTTPS POST /detect-faces<br/>vía CloudFront"| LH
    MAIN -->|boto3| DDB[("Amazon DynamoDB")]
    FACES -->|"boto3 DetectFaces"| REK["Amazon Rekognition"]
```

El navegador hace todo el trabajo de imagen; la API solo recibe una copia de cada foto, la analiza en memoria y devuelve las posiciones de las caras. El pitch incluye este diagrama y el de arquitectura con los íconos oficiales de AWS ([`docs/pitch`](docs/pitch/index.html)).

### Cómo se procesa una foto

```mermaid
sequenceDiagram
    participant N as Navegador
    participant L as Lambda (FastAPI)
    participant D as DynamoDB
    participant R as Rekognition
    N->>N: Reduce a 2400 px, quita EXIF/GPS, re-codifica a JPEG
    N->>L: POST /detect-faces (foto)
    L->>D: Suma 1 al contador del día
    D-->>L: OK (o 429 si se pasó el tope)
    L->>R: DetectFaces(foto)
    R-->>L: Cajas de las caras
    L-->>N: Caras en píxeles
    Note over L: La foto se descarta de la memoria
    N->>N: Aplica las máscaras y genera el archivo final
```

### Cómo se procesa un video

El video **nunca se sube**. El navegador toma hasta 4 cuadros por segundo, los envía uno a uno como fotos pequeñas y descarta cada uno al recibir la respuesta. Luego [`video-tracks.js`](frontend/video-tracks.js) une las caras de cuadros consecutivos en "pistas", predice el movimiento entre cuadros y hace crecer la máscara mientras la cara se mueve. Así cada máscara sigue a su cara aunque Rekognition no la vea en un cuadro (de perfil, borrosa o tapada por un momento), y cada persona aparece una sola vez en la lista de caras. Finalmente el navegador graba el video con las máscaras aplicadas.

---

## Qué tiene de distinto

| | Edición manual | Herramientas en la nube | **Resguardo** |
|---|---|---|---|
| Tiempo por foto | Minutos | Segundos | Segundos, en lotes |
| Videos | Muy lento | Suben el video completo | Solo viajan algunos cuadros, y se descartan |
| Guarda tus archivos | No | Muchas veces sí | **No, en ninguna parte** |
| Dejar visible a una persona | A mano | Poco común | Doble clic en la lista de caras, y vale para todo el video |
| Requiere cuenta o instalar | Programa de edición | Generalmente cuenta | No; es una página que se puede instalar |

### Frente a otras soluciones del mercado

| | Signal | YouTube Studio | Editores en línea (VEED, Picsart, Kapwing) | Empresariales (brighter AI) | **Resguardo** |
|---|---|---|---|---|---|
| Fotos y videos | Solo fotos | Solo videos ya subidos al canal | Sí | Sí | **Sí, muchos a la vez** |
| Máscara que sigue la cara en video | No aplica | Sí | En algunos | Sí | **Sí** |
| El video no se sube | Sí, se procesa en el teléfono | Hay que subirlo a YouTube | Por lo general se sube a sus servidores | Nube o servidor propio | **Solo salen algunos cuadros, y se descartan** |
| Sin cuenta | Requiere cuenta de Signal | Requiere canal de YouTube | Casi siempre piden cuenta | Contrato | **Sí** |
| Gratis y sin marca de agua | Sí | Sí | Planes gratis con límites o marca de agua | Pago, con cotización | **Sí** |
| Dejar visible a una persona | Hay que borrar el difuminado a mano | Se eligen las caras a difuminar | Según el producto | Según el producto | **Doble clic, y vale para todo el video** |

Resguardo es la única de la lista que junta fotos y videos, sin subir el video, sin cuenta y gratis, en español y accesible.

Fuentes (revisadas en diciembre de 2026): [Signal: Blur tools](https://signal.org/blog/blur-tools/) · [YouTube: Blur your videos](https://support.google.com/youtube/answer/9057652) · [Picsart: face blur](https://picsart.com/video-studio/face-blur/) · [Kapwing: blur video](https://www.kapwing.com/tools/blur-video) · [blur.me: comparación de herramientas en línea](https://www.blur.me/blog/blur-online-complete-guide/) · [brighter AI: preguntas frecuentes](https://brighter.ai/frequently-asked-questions). Los planes gratis de los editores en línea cambian seguido; la tabla resume lo que publican sus propios sitios.

Ventajas técnicas:

- **Privacidad por diseño, no por política:** el servidor no tiene dónde guardar las fotos. Las subidas se leen en memoria (se desactiva el volcado a disco de `multipart`), no hay bucket, ni colecciones de Rekognition (`IndexFaces`), ni logs con contenido.
- **Poco consumo de recursos:** el trabajo pesado de imagen (redimensionar, quitar metadatos, aplicar máscaras, codificar el video) lo hace el navegador. La Lambda solo hace de puente con Rekognition, así que cada petición dura poco y cuesta poco.
- **Escala sola y cuesta cero en reposo:** Lambda, Rekognition y DynamoDB on-demand se cobran por uso. No hay servidores encendidos.
- **Menos datos por la red:** se envía una copia de máximo 2400 px de cada foto, y de cada video solo algunos cuadros de 1280 px.
- **Fácil de mantener:** el frontend es HTML, CSS y JavaScript sin compilación; el backend son dos archivos de Python. El despliegue de AWS está en dos scripts que se pueden ejecutar varias veces ([`deploy-lambda.sh`](backend/deploy-lambda.sh) y [`deploy-cloudfront-waf.sh`](backend/deploy-cloudfront-waf.sh)).
- **Probado:** tests del backend con Rekognition simulado y tests del seguimiento de caras en video.

---

## Accesibilidad e idiomas

La herramienta tiene que servir a cualquier persona que publique fotos de menores, no solo a quien usa el mouse.

- **Español e inglés:** botón English/Español en el encabezado. Cambia toda la página, los mensajes de la app y la política de privacidad. La primera vez se usa el idioma del navegador y la elección queda guardada en ese navegador.
- **Lector de pantalla:** la página anuncia en voz alta (`aria-live`) cuando se agregan archivos, termina la detección, cambia una cara y se procesa el resultado. Cada cara de la lista dice su posición y si está cubierta o visible.
- **Solo con teclado:**

  | Dónde | Tecla | Qué hace |
  |---|---|---|
  | Lista de caras | Enter o Espacio | Cubre la cara o la deja visible |
  | Imagen | Enter | Agrega una máscara |
  | Imagen | Flechas | Mueven la máscara seleccionada |
  | Imagen | + y − | Agrandan o achican la máscara |
  | Imagen | Supr | Quita la máscara |
  | Cualquiera | Esc | Quita la selección |

- **Navegación:** enlace "Saltar a la herramienta" al inicio, foco visible en todos los controles y etiquetas accesibles en la selección de archivos.
- **Menos movimiento:** las animaciones solo se muestran si el sistema no pide reducir el movimiento (`prefers-reduced-motion`).

## Privacidad y seguridad

| Compromiso | Cómo se cumple |
|---|---|
| **Sin almacenamiento** | Fotos y cuadros de video se procesan en memoria y se descartan. Sin S3, sin archivos temporales. |
| **El video no se sube** | Solo viajan algunos cuadros como fotos, uno a la vez. |
| **Sin huellas faciales** | No se usan colecciones de Rekognition (`IndexFaces`). Las miniaturas de cada cara se crean en el navegador y no salen de él. |
| **Sin cuenta** | No se pide nombre, correo ni teléfono. |
| **Sin metadatos** | El navegador quita EXIF/GPS antes de enviar y la descarga no los incluye. |
| **AWS no entrena con las fotos** | La cuenta tiene activa la exclusión de uso de datos de servicios de IA para Rekognition. |

| Riesgo | Cómo lo cubrimos |
|---|---|
| Abuso de la API pública | Tres barreras: WAF por IP (2000 peticiones cada 5 min), tope diario de 2000 llamadas a Rekognition en DynamoDB y candado de la URL directa. |
| Uso de la URL directa de Lambda | Encabezado secreto `x-resguardo-origin`: solo CloudFront lo envía; sin él la API responde 403. |
| Imágenes "bomba" | Máximo 50 megapíxeles, 15 MB por archivo y 40 MB por petición; el tope cuenta los bytes reales, no solo el encabezado. |
| Código inyectado en la página | Content Security Policy estricta: solo código propio, Google Fonts y la API. |
| Otros sitios usando la API | CORS limitado a las URLs de Amplify del proyecto y al encabezado `Content-Type`. |
| Caras que la detección no ve | Revisión obligatoria con vista previa; se pueden agregar máscaras a mano. |
| Respuestas en caché o embebidas | `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, CSP `default-src 'none'` y `Strict-Transport-Security`. |

Más detalles en la [política de privacidad](frontend/privacidad.html) y en el [README del backend](backend/README.md#seguridad).

---

## Correrlo localmente

Necesitas Python 3.11+, Node 18+ (solo para los tests) y credenciales de AWS con permiso para `rekognition:DetectFaces` y `rekognition:CompareFaces`.

**Backend** (en `http://localhost:8000`):

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
AWS_REGION=us-east-2 .venv/bin/uvicorn app.main:app --reload --port 8000
```

**Frontend** (en `http://localhost:8765`; cuando se abre desde `localhost`, la página usa el backend local):

```bash
python3 -m http.server 8765 --directory frontend
```

**Tests:**

```bash
cd backend && .venv/bin/pip install -r requirements-dev.txt && .venv/bin/python -m pytest
```

```bash
node --test frontend/tests/video-tracks.test.js
```

Los tests del backend usan un Rekognition simulado: no llaman a AWS ni necesitan credenciales.

## Desplegar en AWS

**Backend y frente** (crea o actualiza el rol IAM, la tabla de DynamoDB, la Lambda con su tope diario y retención de logs; luego CloudFront, el WAF y el secreto compartido):

```bash
cd backend
AWS_PROFILE=rekognition-dev AWS_REGION=us-east-2 ./deploy-lambda.sh
AWS_PROFILE=rekognition-dev AWS_REGION=us-east-2 ./deploy-cloudfront-waf.sh
```

El frente agrega un costo mensual pequeño (ACL de WAF $5 + una regla $1 + tráfico de CloudFront). El secreto compartido se guarda de forma durable en el parámetro SSM `/resguardo/cf-origin-secret` (SecureString); `backend/.build/cf-secret` es solo una copia local y ambos scripts la recuperan desde SSM si se pierde.

**Frontend** (desde la raíz del repo, con AWS CLI 2.43 o superior):

```bash
aws amplifygen3 deploy --prebuilt                 # preview, para probar
aws amplifygen3 deploy --prebuilt -e production   # producción: https://resguardo.amplify.app
```

## Estructura del repositorio

```
├── amplify.jsonc              Configuración de AWS Amplify (hosting de frontend/)
├── frontend/                  Página web, sin compilación
│   ├── index.html             Interfaz
│   ├── app.js                 Carga de archivos, máscaras, revisión, descarga
│   ├── video-tracks.js        Seguimiento de caras entre cuadros de video
│   ├── i18n.js                Textos en español e inglés
│   ├── sw.js, manifest.webmanifest   Instalable como app (PWA)
│   ├── privacidad.html        Política de privacidad
│   └── tests/                 Tests del seguimiento de caras (node --test)
├── backend/                   API de detección
│   ├── app/main.py            Rutas, límites, CORS, tope diario (DynamoDB)
│   ├── app/faces.py           Llamadas a Rekognition y cálculo de coincidencias
│   ├── app/lambda_handler.py  Entrada para AWS Lambda (Mangum)
│   ├── deploy-lambda.sh       Despliegue de la Lambda y sus recursos
│   ├── deploy-cloudfront-waf.sh   Frente público: CloudFront, WAF y secreto
│   └── tests/                 Tests con Rekognition simulado
└── docs/pitch/                Presentación del proyecto
```

## Próximos pasos

- **Más control de uso:** subir la cuota de concurrencia de Lambda para fijar un máximo de llamadas simultáneas.
- **Dominio propio y más capacidad:** la versión de producción ya está en https://resguardo.amplify.app; falta un dominio propio y más capacidad de Lambda para atender colegios completos.
- **Pilotos con colegios:** probar con cursos reales y medir cuántas fotos se protegen antes de publicarse.

## Equipo

**Equipo HermanitasMacagi** · Hackathon AWS × Código Facilito, reto de Impacto Social.
