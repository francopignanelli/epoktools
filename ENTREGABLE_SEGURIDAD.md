# Entregable de Seguridad — MAGO (EPOK Tools) v2.0

**Aplicacion:** MAGO — EPOK Tools
**Version:** 2.0
**Fecha:** 30/03/2026
**Referencia:** ES0902 - Estandar de Seguridad - Agencia de Sistemas - Version 6.2

---

## E1 — Web Services

### Estructura

La aplicacion expone una API RESTful a traves de un proxy server-side (Netlify Functions) que actua como intermediario entre el frontend y los servicios externos del GCBA. Todos los endpoints son de solo lectura (metodo GET).

#### Endpoints expuestos

| Endpoint | Metodo | Descripcion | Parametros |
|----------|--------|-------------|------------|
| `/api/geocoder` | GET | Geocodificacion directa: convierte direccion en coordenadas + SMP | `direccion` (string, requerido) |
| `/api/callejero` | GET | Busqueda de calles por nombre con rangos de altura validos | `calle` (string, requerido) |
| `/api/normalizar` | GET | Normalizacion y geocodificacion de direcciones de CABA | `direccion` (requerido), `maxOptions` (numerico, opcional) |
| `/api/parcela` | GET | Datos catastrales de una parcela | `smp` o `codigo_calle`+`altura` o `lng`+`lat`; flags opcionales: `ib`,`ft`,`ph`,`pt`,`aprox` |
| `/api/geometria` | GET | Poligono/limites de una parcela | `smp` o `sm` (requerido), `srid` (opcional) |
| `/api/smp` | GET | Consulta directa por Seccion/Manzana/Parcela | `seccion`, `manzana`, `parcela`, `srid` (opcional) |
| `/api/pm` | GET | Consulta por numero de Partida Matriz | `pm` (numerico, requerido), `srid` (opcional) |
| `/api/mixtura` | GET | Nivel de mixtura de usos para un SMP | `smp` (requerido) |
| `/api/edificabilidad` | GET | Edificabilidad, FOT, altura maxima, proteccion patrimonial | `smp` (requerido) |
| `/api/categorias` | GET | Lista categorias de usos del suelo | Ninguno |
| `/api/rubros` | GET | Rubros permitidos por categoria y mixtura | `categoria`, `mixtura` (opcionales) |
| `/api/referencias` | GET | Detalle de requisitos de un rubro especifico | `categoria`, `mixtura`, `rubro` (opcionales) |
| `/api/buscar` | GET | Busqueda general de objetos por texto | `texto` (requerido), `categoria`, `start`, `limit` (opcionales) |
| `/api/getCategorias` | GET | Categorias del buscador general | Ninguno |
| `/api/getObjectContent` | GET | Detalle de un objeto por ID | `id` (requerido) |
| `/api/reverseGeocoderLugares` | GET | Geocoder inverso por coordenadas | `x`, `y`, `categorias`, `srid`, `radio` (opcionales) |

#### Ejemplos de utilizacion

**Geocoder directo:**
```
GET /api/geocoder?direccion=Yatay%2022
→ Respuesta: { direccion, coordenadas, SMP, barrio, comuna }
```

**Callejero:**
```
GET /api/callejero?calle=Yatay
→ Respuesta: { calles: [{ nombre, codigo, rangos_altura }] }
```

**Normalizar direccion:**
```
GET /api/normalizar?direccion=Av.%20Corrientes%202400&maxOptions=5
→ Respuesta: { direccionesNormalizadas: [...], coordenadas }
```

**Parcela por SMP:**
```
GET /api/parcela?smp=017-001-036D
→ Respuesta: { smp, superficie, frente, fondo, partida_matriz, puertas }
```

**Edificabilidad:**
```
GET /api/edificabilidad?smp=017-001-036D
→ Respuesta: { proteccion_patrimonial, distrito, altura_maxima, FOT, ... }
```

**Mixtura de usos:**
```
GET /api/mixtura?smp=017-022-018
→ Respuesta: { mixtura: 1-4 }
```

**Rubros por categoria y mixtura:**
```
GET /api/rubros?categoria=1&mixtura=2
→ Respuesta: [{ id, nombre, ... }]
```

**Referencias de un rubro:**
```
GET /api/referencias?categoria=1&mixtura=2&rubro=169
→ Respuesta: { requisitos, observaciones, ... }
```

### Datos

| Dato | Tipo | Descripcion |
|------|------|-------------|
| `direccion` | String (max 500 chars) | Direccion de CABA en formato libre |
| `calle` | String (max 500 chars) | Nombre de calle para busqueda |
| `smp` | String (formato: `NNN-NNN-NNNA`) | Seccion-Manzana-Parcela |
| `sm` | String (formato: `NNN-NNN`) | Seccion-Manzana |
| `codigo_calle` | Numerico | Codigo de calle USIG |
| `altura` | Numerico | Altura de la calle |
| `lng`, `lat`, `x`, `y` | Coordenada decimal | Coordenadas geograficas |
| `srid` | Numerico (4-6 digitos) | Sistema de referencia espacial (ej: 4326) |
| `categoria`, `mixtura`, `rubro` | String/Numerico | Filtros del Cuadro de Usos |
| `texto` | String (max 500 chars) | Texto libre de busqueda |
| `id` | String | Identificador de objeto EPOK |

**Nota:** La aplicacion no maneja datos personales ni datos sensibles de usuarios. Toda la informacion consultada es de caracter publico (datos catastrales y urbanisticos de CABA).

### Servicio

- **Tipo:** RESTful (JSON sobre HTTPS)
- **Metodo:** Solo GET (lectura)
- **Formato de respuesta:** JSON (Content-Type: application/json; charset=utf-8)

#### Integraciones

La aplicacion integra con los siguientes servicios externos del GCBA:

| Servicio | Tipo | Autenticacion | Protocolo |
|----------|------|---------------|-----------|
| **Geocoder GCBA** (callejero-api-hml.gcba.gob.ar) | REST API | client_id + client_secret (headers) | HTTPS |
| **Callejero GCBA** (datosabiertos-callejeros-apis.buenosaires.gob.ar) | REST API | client_id + client_secret (headers) | HTTPS |
| **USIG Normalizar** (servicios.usig.buenosaires.gob.ar) | REST API | Sin autenticacion (publico) | HTTPS |
| **EPOK Catastro** (epok.buenosaires.gob.ar) | REST API | Sin autenticacion (publico) | HTTPS |
| **EPOK CUR3D** (epok.buenosaires.gob.ar) | REST API | Sin autenticacion (publico) | HTTPS |

Las credenciales de los servicios autenticados (Geocoder, Callejero) se almacenan en variables de entorno del servidor y nunca se exponen al cliente.

---

## E2 — Aplicaciones Web

### Especificaciones

| Campo | Valor |
|-------|-------|
| **URL produccion** | Desplegada en Netlify (URL a confirmar por el equipo de Infraestructura) |
| **URL desarrollo** | http://localhost:3456 |
| **Usuarios y roles** | **No aplica.** La aplicacion no tiene sistema de autenticacion ni gestion de usuarios. Es una herramienta de consulta publica sin login. |

### Documento de Arquitectura

#### Descripcion de los servicios

MAGO es una aplicacion web de pagina unica (SPA) que permite consultar informacion catastral y urbanistica de la Ciudad Autonoma de Buenos Aires. Funcionalidades principales:

1. **Direccion → SMP:** Convierte una direccion en Seccion-Manzana-Parcela con datos catastrales asociados.
2. **Edificabilidad:** Consulta proteccion patrimonial, distritos, altura maxima, FOT, y mixtura de usos para una parcela.
3. **Consulta de Usos:** Verifica si un rubro comercial esta permitido en una parcela segun el Codigo Urbanistico vigente.

#### Descripcion de integraciones

```
┌──────────────┐     HTTPS/GET      ┌────────────────────────┐     HTTPS/GET      ┌──────────────────────┐
│              │  ──────────────►    │                        │  ──────────────►    │                      │
│   Browser    │                    │   Proxy Server-side    │                    │   APIs Externas GCBA │
│   (SPA)      │  ◄──────────────   │   (Netlify Functions)  │  ◄──────────────   │   (EPOK, USIG, etc.) │
│              │     JSON            │                        │     JSON            │                      │
└──────────────┘                    └────────────────────────┘                    └──────────────────────┘
```

- El **frontend** (SPA) realiza llamadas a `/api/*` del mismo dominio.
- El **proxy server-side** (Netlify Function) recibe la peticion, valida parametros, aplica rate limiting, y redirige la llamada al servicio externo correspondiente.
- Para los servicios autenticados (Geocoder, Callejero), el proxy inyecta las credenciales en los headers antes de reenviar.
- Las respuestas se devuelven al frontend sin modificacion, con headers de seguridad adicionales.

#### Modelo logico y fisico de datos

**No aplica.** La aplicacion no posee base de datos propia. Actua como intermediario de consulta contra APIs externas del GCBA. No persiste datos de ningún tipo.

#### Arquitectura tecnologica

| Componente | Tecnologia | Version |
|------------|------------|---------|
| **Lenguaje** | JavaScript (ES2020+) | Node.js (runtime) |
| **Runtime** | Node.js | v18+ (segun entorno Netlify) |
| **Hosting/PaaS** | Netlify | - |
| **Funciones serverless** | Netlify Functions | @netlify/functions ^2.4.0 |
| **Servidor local (dev)** | Node.js http nativo | - |
| **Frontend** | HTML5 + CSS3 + JavaScript vanilla | SPA sin framework |
| **Sistema operativo** | Linux (Netlify build environment) | - |
| **Base de datos** | No aplica | - |
| **CDN** | Netlify Edge | - |

---

## Secciones no aplicables

| Entregable | Motivo |
|------------|--------|
| **E3 — Aplicaciones Mobile** | No aplica. MAGO es una aplicacion web, no mobile nativa. |
| **E4 — Servidores** | No aplica. La aplicacion se despliega en Netlify (PaaS serverless), no en servidores administrados. |
| **E5 — Totem** | No aplica. |

---

## Cumplimiento de Vulnerabilidades (ES0902)

| Vu | Requisito | Estado | Detalle |
|----|-----------|--------|---------|
| **Vu1** | Captcha / bloqueo por intentos de sesion | **No aplica** | No hay autenticacion de usuarios ni pagina de login |
| **Vu2** | Datos sensibles no en texto plano | **Cumple** | Credenciales en variables de entorno server-side; todas las comunicaciones via HTTPS |
| **Vu3** | Cierre de browser no debe dejar sesion activa | **No aplica** | No hay gestion de sesiones |
| **Vu4** | Timeout de sesion en stand-by | **No aplica** | No hay sesiones |
| **Vu5** | Validacion client-side espejada en server | **Cumple** | Validaciones con regex en el proxy server-side: SMP, SM, coordenadas, numericos, largo de texto (max 500 chars) |
| **Vu6** | Mensajes de error customizados | **Cumple** | Todos los errores devuelven JSON con mensajes en español. Sin stack traces ni datos internos expuestos |
| **Vu7** | Software de base sin datos privados | **Cumple** | Security headers configurados en netlify.toml y en el codigo: X-Frame-Options, X-Content-Type-Options, CSP, HSTS, Referrer-Policy, Permissions-Policy. Sin headers de version de servidor |
| **Vu8** | Perfiles de usuario respetando roles | **No aplica** | No hay sistema de usuarios ni roles |
| **Vu9** | Control de consumo excesivo | **Cumple** | Rate limiting por IP (120 req/min) con limpieza periodica. Validacion de origen para endpoints autenticados. Logging estructurado de todas las peticiones |
| **Vu10** | OWASP Top 10 | **Cumple** | Encoding de parametros (encodeURIComponent), validacion de inputs, CSP configurado, headers de seguridad (HSTS, X-Frame-Options, nosniff, XSS-Protection), CORS restringido en endpoints sensibles |



## Formulario WAF

Para la aplicacion de politicas de WAF, se debe solicitar el formulario al equipo de Prevencion y completarlo con los siguientes datos relevantes:

- **Dominio:**  epoktools.netlify.app
- **Endpoints a proteger:** `/api/*` (16 endpoints GET)
- **Metodos permitidos:** GET, OPTIONS
- **Content-Type esperado en respuestas:** application/json
- **Rate limiting sugerido:** 120 requests/minuto por IP (ya implementado a nivel aplicacion)
- **Origenes permitidos:** Mismo dominio (ya validado a nivel aplicacion para endpoints autenticados)
