# Guia Tecnica Completa — MAGO (EPOK Tools) v2.0

## Indice

1. [Que es MAGO y para que sirve](#1-que-es-mago-y-para-que-sirve)
2. [Estructura de archivos](#2-estructura-de-archivos)
3. [Arquitectura: como funciona todo junto](#3-arquitectura-como-funciona-todo-junto)
4. [Por que se eligio cada tecnologia](#4-por-que-se-eligio-cada-tecnologia)
5. [El servidor local (server.js)](#5-el-servidor-local-serverjs)
6. [El proxy de produccion (netlify/functions/proxy.js)](#6-el-proxy-de-produccion-netlifyfunctionsproxyjs)
7. [El frontend (public/index.html)](#7-el-frontend-publicindexhtml)
8. [La configuracion de Netlify (netlify.toml)](#8-la-configuracion-de-netlify-netlifytoml)
9. [Flujos de usuario paso a paso](#9-flujos-de-usuario-paso-a-paso)
10. [Seguridad: que se hizo y por que](#10-seguridad-que-se-hizo-y-por-que)
11. [Glosario de terminos](#11-glosario-de-terminos)

---

## 1. Que es MAGO y para que sirve

MAGO es una herramienta web que permite consultar informacion catastral y urbanistica de la Ciudad de Buenos Aires. En palabras simples: vos ingresás una direccion (por ejemplo "Yatay 22") y la app te dice:

- **SMP** (Seccion-Manzana-Parcela): el codigo catastral unico de esa parcela
- **Edificabilidad**: cuanto se puede construir ahi, proteccion patrimonial, altura maxima, FOT
- **Usos permitidos**: que rubros comerciales estan habilitados segun el Codigo Urbanistico

La app NO almacena datos. No tiene base de datos. No tiene usuarios. Simplemente toma tu consulta, la manda a las APIs oficiales del GCBA, y te muestra la respuesta de forma amigable.

---

## 2. Estructura de archivos

```
Mago/
├── package.json              ← Metadatos del proyecto (nombre, version, dependencias)
├── netlify.toml              ← Configuracion de Netlify (hosting, redirects, headers de seguridad)
├── server.js                 ← Servidor local para desarrollo (NO se usa en produccion)
├── proxy.js                  ← Version legacy/alternativa del proxy (NO se usa activamente)
├── servicios.md              ← Documentacion de los servicios externos que consume la app
├── ENTREGABLE_SEGURIDAD.md   ← Documento de cumplimiento de seguridad (ES0902)
├── .env                      ← Variables de entorno con credenciales (NO se sube a git)
├── public/                   ← Carpeta con todo el frontend (lo que ve el usuario)
│   ├── index.html            ← LA aplicacion entera: HTML + CSS + JavaScript
│   └── logo.png              ← Logo de MAGO
└── netlify/
    └── functions/
        └── proxy.js          ← EL PROXY DE PRODUCCION: recibe peticiones y las reenvia al GCBA
```

### Por que hay dos proxy.js?

- `netlify/functions/proxy.js` → Es el que se usa en produccion. Tiene validaciones, rate limiting, logging y fallbacks.
- `proxy.js` (raiz) → Es una version simplificada/legacy. No se usa activamente.
- `server.js` → Es para desarrollo local. Hace algo similar al proxy pero mas simple, para probar sin necesitar Netlify.

---

## 3. Arquitectura: como funciona todo junto

```
                          INTERNET
                            |
    ┌───────────────────────┼────────────────────────┐
    │                       │                        │
    │   ┌───────────┐   ┌───┴────────────┐   ┌──────┴──────────────┐
    │   │ BROWSER   │──►│ NETLIFY CDN    │──►│ NETLIFY FUNCTION    │
    │   │ (usuario) │   │ (archivos      │   │ (proxy.js)          │
    │   │           │◄──│  estaticos)    │◄──│                     │
    │   └───────────┘   └────────────────┘   └──────┬──────────────┘
    │                                                │
    │                                    ┌───────────┼──────────────┐
    │                                    │           │              │
    │                               ┌────┴───┐ ┌────┴───┐   ┌─────┴────┐
    │                               │ EPOK   │ │ USIG   │   │ Callejero│
    │                               │ (GCBA) │ │ (GCBA) │   │ (GCBA)   │
    │                               └────────┘ └────────┘   └──────────┘
    └───────────────────────────────────────────────────────────────────┘
```

### El flujo completo paso a paso:

1. El usuario abre la web en su navegador
2. Netlify CDN le entrega el `index.html` (con todo el CSS y JS incluido)
3. El usuario escribe una direccion y hace clic en "Buscar"
4. El JavaScript del navegador hace un `fetch` a `/api/geocoder?direccion=Yatay 22`
5. Netlify detecta esa ruta y la redirige a la funcion serverless `proxy.js`
6. `proxy.js` arma la URL real del servicio del GCBA y le agrega las credenciales
7. `proxy.js` hace la peticion HTTPS al servicio del GCBA
8. El GCBA responde con los datos
9. `proxy.js` devuelve esos datos al navegador (sin exponer las credenciales)
10. El JavaScript del navegador recibe el JSON y lo muestra de forma bonita

### Por que se necesita un proxy?

**Problema:** Algunos servicios del GCBA (Geocoder, Callejero) requieren `client_id` y `client_secret` para funcionar. Si los pusieras directo en el JavaScript del navegador, cualquier persona podria abrir DevTools, ver tus credenciales y usarlas.

**Solucion:** El proxy server-side. Las credenciales viven en el servidor (variables de entorno de Netlify). El navegador le pide al proxy, el proxy le pide al GCBA con las credenciales, y le devuelve la respuesta al navegador. El usuario nunca ve las credenciales.

---

## 4. Por que se eligio cada tecnologia

### JavaScript vanilla (sin framework)

La app es relativamente simple: 3 pestanas, formularios, y mostrar resultados. No necesita React, Vue ni Angular. Un solo archivo HTML con CSS y JS inline hace que:
- No haya que compilar nada (no hay "build step")
- Se cargue instantaneamente (un solo archivo)
- Sea facil de entender y modificar

### Node.js

Es el lenguaje que Netlify Functions soporta nativamente. Ademas, al ser JavaScript tambien en el backend, todo el proyecto usa un solo lenguaje.

### Netlify

Se eligio Netlify como plataforma porque:
- **Hosting estatico gratuito**: sirve el HTML/CSS/JS sin necesidad de un servidor
- **Functions serverless**: permite ejecutar codigo backend (el proxy) sin administrar servidores
- **CDN global**: entrega los archivos desde el servidor mas cercano al usuario
- **Headers de seguridad**: se configuran en un archivo (`netlify.toml`) sin tocar codigo
- **Variables de entorno**: lugar seguro para guardar las credenciales del GCBA

### HTTPS (no HTTP)

Todas las comunicaciones van por HTTPS porque:
- Las credenciales del GCBA viajan en los headers de las peticiones del proxy
- Los datos catastrales podrian considerarse sensibles en contexto
- El estandar de seguridad (Vu2) lo requiere

---

## 5. El servidor local (server.js)

Este archivo solo se usa para desarrollo. Cuando ejecutas `node server.js`, levanta un servidor HTTP en tu maquina en el puerto 3456.

### Que hace:

1. **Carga el .env**: Lee el archivo `.env` para obtener las credenciales (como `CALLEJERO_CLIENT_ID`)
2. **Sirve archivos estaticos**: Si piden `/` o `/index.html`, devuelve el archivo HTML. Si piden `/logo.png`, devuelve la imagen
3. **Actua como proxy API**: Si piden `/api/parcela?smp=017-001-036D`, arma la URL real de EPOK y reenvia la peticion

### Por que existe si ya hay un proxy en Netlify?

Porque para desarrollar no queres tener que subir a Netlify cada vez que cambias algo. Con `server.js` podes probar todo localmente.

### Diferencias con el proxy de produccion:

| Caracteristica | server.js (local) | proxy.js (produccion) |
|---|---|---|
| Rate limiting | No | Si (120 req/min por IP) |
| Validacion de inputs | No (basica) | Si (regex server-side) |
| Logging estructurado | No | Si (JSON con IP, duracion, etc.) |
| Verificacion de origen | No | Si (para endpoints con credenciales) |
| Fallbacks cuando falla un servicio | No | Si (devuelve arrays vacios) |

---

## 6. El proxy de produccion (netlify/functions/proxy.js)

Este es el archivo mas importante de toda la app. Es una "Netlify Function" (funcion serverless) que:

1. Recibe peticiones del navegador del usuario
2. Decide a que servicio externo del GCBA redirigirlas
3. Agrega credenciales si es necesario
4. Valida los parametros de entrada
5. Aplica rate limiting
6. Hace la peticion al GCBA
7. Devuelve la respuesta

### Estructura interna:

```
proxy.js
├── fetchRemote()         → Funcion que hace peticiones HTTPS a URLs externas
├── Validaciones (regex)  → Verifican formato de SMP, coordenadas, numeros, texto
├── Rate limiting         → Limita a 120 peticiones por minuto por IP
├── isAllowedRequestOrigin() → Verifica que la peticion venga del sitio correcto
├── logRequest()          → Registra cada peticion en los logs de Netlify
└── handler()             → Funcion principal que procesa cada peticion
    └── switch(action)    → Segun el endpoint solicitado, arma la URL correcta
```

### Por que un switch y no algo mas "elegante"?

El switch con un case por cada endpoint es explicitamente verboso a proposito. Cada endpoint tiene parametros diferentes, validaciones diferentes, y URLs destino diferentes. Un patron mas abstracto (como un mapeo generico) seria mas corto pero mucho mas dificil de entender y depurar.

---

## 7. El frontend (public/index.html)

Todo el frontend esta en un solo archivo HTML. Esto es inusual pero tiene sentido para esta app:

### Estructura del HTML:

```
index.html
├── <head>
│   ├── Meta tags (charset, viewport)
│   ├── Titulo y favicon
│   ├── Google Fonts (DM Sans, Playfair Display, JetBrains Mono)
│   └── <style> → TODO el CSS en un solo bloque
├── <body>
│   ├── <nav> → Barra superior con logo, tabs de navegacion
│   ├── <div class="container"> → Contenedor principal
│   │   ├── page-smp → Pestana "Direccion → SMP"
│   │   ├── page-edif → Pestana "Edificabilidad"
│   │   ├── page-usos → Pestana "Consulta de Usos"
│   │   └── page-docs → Pestana "Documentacion"
│   ├── <nav class="bottom-nav"> → Barra inferior (mobile)
│   └── <script> → TODO el JavaScript en un solo bloque
```

### Sistema de navegacion (pestanas):

La app funciona como una SPA (Single Page Application) casera. Las 4 "paginas" estan todas cargadas en el HTML, pero solo una es visible a la vez. Cuando haces clic en una pestana:
1. Se ocultan todas las paginas (se les quita la clase `active`)
2. Se muestra la pagina correspondiente (se le agrega `active`)
3. No hay recarga de pagina ni navegacion real

### Sistema de autocompletado de calles:

Cuando el usuario escribe en el campo de direccion:
1. Se espera 250ms despues de la ultima tecla (para no hacer peticiones de mas)
2. Se extrae solo el nombre de la calle (sin numeros)
3. Se hace una peticion a `/api/callejero?calle=...`
4. Se muestran sugerencias con el nombre de calle y rangos de altura validos
5. Al seleccionar una, se completa el campo con calle + altura

### Funciones principales del JavaScript:

| Funcion | Que hace |
|---------|----------|
| `apiCall(endpoint, params)` | Funcion generica para llamar a cualquier endpoint del proxy |
| `parseDireccionCandidates(raw)` | Analiza texto como "Yatay 22" o "22 Yatay" y extrae calle+altura |
| `resolveDireccionInput(raw)` | Valida la direccion contra el Callejero, verifica rangos de altura |
| `fetchSmpDataFromDireccion(raw)` | Flujo completo: direccion → geocoder → normalizar → parcela → SMP |
| `buscarSMP()` | Ejecuta la busqueda de la pestana SMP |
| `buscarEdif()` | Ejecuta la busqueda de la pestana Edificabilidad |
| `usosPaso1/2/3()` | Flujo escalonado de la pestana Usos (direccion → mixtura → categoria → rubro) |
| `buscarReferencias()` | Paso final de Usos: obtiene si el rubro esta permitido o no |
| `setupAutocomplete()` | Configura el autocompletado de calles en un campo de texto |

### Flujo de resolucion de direccion (la parte mas compleja):

```
Entrada: "Yatay 22"
    │
    ├─ 1) parseDireccionCandidates → [{calle:"Yatay", altura:"22"}]
    │
    ├─ 2) apiCall('callejero', {calle:"Yatay"})
    │     → Valida que "Yatay" existe y obtiene rangos de altura
    │     → Verifica que 22 esta dentro de un rango valido
    │
    ├─ 3) apiCall('geocoder', {direccion:"Yatay 22"})
    │     → Intenta obtener SMP directamente
    │     → Si funciona → listo, tenemos el SMP
    │     → Si falla → sigue al paso 4
    │
    ├─ 4) apiCall('normalizar', {direccion:"Yatay 22"})
    │     → Obtiene codigo_calle + altura normalizada
    │
    ├─ 5) apiCall('parcela', {codigo_calle:..., altura:...})
    │     → Obtiene los datos catastrales y el SMP
    │
    └─ Salida: { smp:"017-022-018", barrio:"Almagro", ... }
```

Hay dos caminos porque:
- El **Geocoder** (paso 3) da la respuesta mas completa pero es un servicio autenticado que a veces no esta disponible
- El **Normalizar + Parcela** (pasos 4-5) es un fallback usando servicios publicos que siempre estan disponibles

---

## 8. La configuracion de Netlify (netlify.toml)

Este archivo le dice a Netlify como funciona la app:

### Seccion [build]:
```
publish = "public"      → La carpeta que contiene el frontend
functions = "netlify/functions"  → La carpeta que contiene las funciones serverless
```

### Seccion [[headers]]:
Define headers de seguridad que Netlify agrega a TODAS las respuestas. Esto cumple con Vu7 y Vu10 del estandar de seguridad.

### Seccion [[redirects]]:
Son reglas que mapean las URLs amigables del frontend a las funciones serverless:
```
/api/parcela  →  /.netlify/functions/proxy/parcela
```

Cuando el navegador pide `/api/parcela?smp=...`, Netlify internamente ejecuta la funcion `proxy.js` y le pasa "parcela" como accion. El usuario nunca ve la URL interna de Netlify.

---

## 9. Flujos de usuario paso a paso

### Pestana SMP:
1. Usuario escribe "Yatay 22"
2. Mientras escribe, aparecen sugerencias de calles (autocompletado)
3. Hace clic en "Buscar SMP"
4. La app ejecuta `fetchSmpDataFromDireccion("Yatay 22")`
5. Internamente prueba Geocoder → fallback a Normalizar+Parcela
6. Muestra resultado: SMP (017-022-018), barrio, comuna, superficie, etc.
7. Botones para copiar SMP, ir a edificabilidad, ir a usos

### Pestana Edificabilidad:
1. Usuario elige "Por Direccion" o "Por SMP"
2. Si es por direccion: resuelve SMP primero (mismo flujo que arriba)
3. Ejecuta dos llamadas en paralelo: `edificabilidad` + `mixtura`
4. Muestra: MEMO, MODELBA, distrito, FOT, altura maxima, mixtura

### Pestana Usos:
1. **Paso 1:** Resuelve SMP y obtiene la mixtura de la parcela
2. **Paso 2:** Carga categorias de uso del suelo y el usuario elige una
3. **Paso 3:** Carga rubros disponibles para esa categoria+mixtura
4. **Paso 4:** Muestra si el rubro esta permitido, con requisitos y observaciones

---

## 10. Seguridad: que se hizo y por que

### Proxy server-side (protege credenciales)
Las credenciales `client_id` y `client_secret` solo existen en el servidor. El navegador nunca las ve.

### Rate limiting (120 req/min por IP)
Evita que un script automatizado abuse del servicio. Se implementa con un `Map` en memoria que cuenta peticiones por IP.

### Validacion de origen
Los endpoints que usan credenciales (`callejero`, `geocoder`) verifican que la peticion venga del mismo sitio web (via headers `Origin` y `Referer`).

### Validacion de inputs (server-side)
Cada parametro se valida con regex antes de usarlo:
- SMP: `^\d{1,4}-\d{1,4}-\d{1,4}[A-Za-z]?$`
- Coordenadas: `^-?\d+(\.\d+)?$`
- Numericos: `^\d+$`
- Texto: maximo 500 caracteres

### Headers de seguridad
- `X-Frame-Options: DENY` → No se puede meter la app dentro de un iframe (previene clickjacking)
- `X-Content-Type-Options: nosniff` → El browser no intenta "adivinar" el tipo de archivo
- `Content-Security-Policy` → Solo permite cargar scripts/estilos/imagenes de origenes confiables
- `Strict-Transport-Security` → Fuerza HTTPS durante 1 ano
- `Referrer-Policy` → Limita que informacion se envia en el header Referer

### Encoding de parametros
Todos los valores del usuario se pasan por `encodeURIComponent()` antes de incluirlos en URLs. Esto previene inyeccion de parametros en las URLs de los servicios externos.

### Mensajes de error personalizados
Ningun error muestra stack traces, nombres de archivos internos, ni informacion tecnica. Solo mensajes descriptivos en espanol.

---

## 11. Glosario de terminos

| Termino | Que significa |
|---------|--------------|
| **SMP** | Seccion-Manzana-Parcela. Codigo catastral unico de un lote en CABA |
| **EPOK** | Plataforma de datos geoespaciales del GCBA |
| **USIG** | Unidad de Sistemas de Informacion Geografica del GCBA |
| **CUR3D** | Codigo Urbanistico 3D — Normativa de edificabilidad y usos |
| **FOT** | Factor de Ocupacion Total — cuanto se puede construir vs. el terreno |
| **Mixtura** | Nivel de diversidad de usos permitidos (1=baja, 4=alta) |
| **Proxy** | Intermediario que recibe peticiones y las reenvia a otro servidor |
| **Serverless** | Funciones que se ejecutan en la nube sin administrar un servidor |
| **CDN** | Red de servidores que entregan archivos desde ubicaciones cercanas al usuario |
| **SPA** | Single Page Application — app que no recarga la pagina al navegar |
| **CORS** | Headers que permiten a un sitio web hacer peticiones a otro dominio |
| **Rate limiting** | Limitar la cantidad de peticiones por usuario en un periodo de tiempo |
| **Fallback** | Alternativa que se usa cuando el camino principal falla |
| **MIME type** | Indicador del tipo de archivo (text/html, application/json, etc.) |
| **.env** | Archivo local con variables de entorno (credenciales, configuracion) |
| **WAF** | Web Application Firewall — firewall especializado en aplicaciones web |
