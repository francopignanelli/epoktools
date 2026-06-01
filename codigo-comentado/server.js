// ============================================================================
// SERVER.JS — Servidor local para desarrollo
// ============================================================================
// Este archivo SOLO se usa para desarrollar localmente. En produccion se usa
// Netlify + proxy.js. La idea es que puedas probar la app en tu maquina
// sin necesidad de subir nada a internet.
//
// Para ejecutarlo: node server.js
// Luego abrir: http://localhost:3456
// ============================================================================


// --- IMPORTAR MODULOS DE NODE.JS ---
// Node.js viene con modulos "built-in" (incluidos de fabrica). No hay que instalarlos.

// "http" permite crear un servidor web que escucha peticiones HTTP.
const http = require('http');

// "https" permite hacer peticiones HTTPS a otros servidores (como los del GCBA).
const https = require('https');

// "fs" (File System) permite leer y escribir archivos del disco.
const fs = require('fs');

// "path" tiene utilidades para trabajar con rutas de archivos.
// Ejemplo: path.join('/Users', 'public', 'index.html') → '/Users/public/index.html'
const path = require('path');

// "url" permite analizar URLs y extraer sus partes (pathname, query, etc).
const url = require('url');


// --- CONSTANTES DE CONFIGURACION ---

// Puerto donde va a escuchar el servidor. 3456 es un numero arbitrario.
// Los puertos "conocidos" (80 para HTTP, 443 para HTTPS) necesitan permisos especiales.
const PORT = 3456;

// __dirname es una variable magica de Node.js que contiene la carpeta donde esta ESTE archivo.
// PUBLIC_DIR sera algo como "C:/Users/proyecto/public" — donde estan los archivos del frontend.
const PUBLIC_DIR = path.join(__dirname, 'public');

// Ruta al archivo .env donde estan las credenciales (client_id, client_secret, etc).
const ENV_FILE = path.join(__dirname, '.env');


// --- TABLA DE TIPOS MIME ---
// Cuando el servidor envia un archivo, necesita decirle al navegador QUE TIPO de archivo es.
// El navegador usa esa informacion para saber como mostrarlo.
// Por ejemplo: si recibe "text/html", lo renderiza como pagina web.
// Si recibe "image/png", lo muestra como imagen.
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',           // Paginas web
  '.js': 'application/javascript; charset=utf-8',  // Archivos JavaScript
  '.css': 'text/css; charset=utf-8',               // Hojas de estilo
  '.json': 'application/json; charset=utf-8',       // Datos JSON
  '.svg': 'image/svg+xml',                          // Imagenes vectoriales
  '.png': 'image/png',                              // Imagenes PNG
  '.jpg': 'image/jpeg',                             // Imagenes JPG
  '.jpeg': 'image/jpeg',                            // Imagenes JPEG
  '.ico': 'image/x-icon',                           // Favicon
};


// ============================================================================
// FUNCION: loadDotEnv()
// ============================================================================
// Lee el archivo .env y carga sus variables en process.env.
//
// ¿Que es .env?
// Es un archivo de texto con formato CLAVE=VALOR, uno por linea. Ejemplo:
//   CALLEJERO_CLIENT_ID=abc123
//   CALLEJERO_CLIENT_SECRET=secreto456
//
// ¿Que es process.env?
// Es un objeto global de Node.js que contiene todas las variables de entorno
// del sistema operativo. Aca se guardan configuraciones y credenciales.
//
// ¿Por que NO se sube el .env a git?
// Porque contiene credenciales secretas. Si lo subieras a GitHub, cualquiera
// podria verlas y usar tus credenciales. Por eso existe el archivo .gitignore.
// ============================================================================
function loadDotEnv() {
  // Si no existe el archivo .env, no hace nada (por ejemplo en produccion,
  // donde las variables se configuran desde el panel de Netlify).
  if (!fs.existsSync(ENV_FILE)) return;

  // Lee el archivo completo como texto y lo divide en lineas.
  // /\r?\n/ es una expresion regular que matchea saltos de linea
  // (tanto \n de Linux/Mac como \r\n de Windows).
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);

  // Procesa cada linea del archivo
  lines.forEach((line) => {
    const trimmed = line.trim(); // Elimina espacios al inicio y final

    // Ignora lineas vacias y comentarios (lineas que empiezan con #)
    if (!trimmed || trimmed.startsWith('#')) return;

    // Busca el primer signo "=" para separar CLAVE y VALOR
    const eq = trimmed.indexOf('=');
    if (eq === -1) return; // Si no hay "=", ignora la linea

    // Extrae la clave (todo lo que esta antes del "=")
    const key = trimmed.slice(0, eq).trim();

    // Extrae el valor (todo lo que esta despues del "=")
    let value = trimmed.slice(eq + 1).trim();

    // Si la clave esta vacia o ya existe en process.env, no la sobreescribe.
    // Esto permite que variables del sistema tengan prioridad sobre el .env.
    if (!key || process.env[key] !== undefined) return;

    // Si el valor esta entre comillas (simples o dobles), se las quita.
    // Ejemplo: CLAVE="valor con espacios" → value = "valor con espacios"
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    // Finalmente, guarda la variable en process.env
    process.env[key] = value;
  });
}


// ============================================================================
// FUNCION: requireEnv(name)
// ============================================================================
// Busca una variable de entorno por nombre. Si no existe, EXPLOTA con un error.
// Se usa para variables que son OBLIGATORIAS — sin ellas la app no puede funcionar.
// ============================================================================
function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}


// ============================================================================
// FUNCION: requireAnyEnv(names)
// ============================================================================
// Busca la PRIMERA variable que exista de una lista.
// Ejemplo: requireAnyEnv(['CALLEJERO_PRD_CLIENT_ID', 'CALLEJERO_CLIENT_ID'])
// → Primero busca CALLEJERO_PRD_CLIENT_ID (produccion).
// → Si no existe, busca CALLEJERO_CLIENT_ID (generico).
// → Si ninguna existe, explota con error.
//
// Esto permite que el mismo codigo funcione con diferentes nombres de variables
// segun el entorno (produccion, homologacion, desarrollo).
// ============================================================================
function requireAnyEnv(names) {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  throw new Error(`Falta alguna de estas variables de entorno: ${names.join(', ')}`);
}


// --- EJECUTAR LA CARGA DEL .env ---
// Esto se ejecuta al iniciar el servidor, ANTES de intentar leer las credenciales.
loadDotEnv();


// ============================================================================
// CREDENCIALES Y ENDPOINTS DEL GCBA
// ============================================================================
// Aca se arman los objetos con las credenciales y URLs de los servicios del GCBA.
// Si falta alguna variable de entorno, el servidor no arranca (requireAnyEnv explota).

const GCBA_CREDENTIALS = {
  // Credenciales para el servicio de Callejero (busqueda de calles por nombre)
  callejero: {
    clientId: requireAnyEnv(['CALLEJERO_PRD_CLIENT_ID', 'CALLEJERO_CLIENT_ID']),
    clientSecret: requireAnyEnv(['CALLEJERO_PRD_CLIENT_SECRET', 'CALLEJERO_CLIENT_SECRET']),
  },
  // Credenciales para el servicio de Geocoder (direccion → coordenadas + SMP)
  geocoder: {
    clientId: requireAnyEnv(['GEOCODER_HML_CLIENT_ID', 'GEOCODER_CLIENT_ID']),
    clientSecret: requireAnyEnv(['GEOCODER_HML_CLIENT_SECRET', 'GEOCODER_CLIENT_SECRET']),
  },
};

// URLs base de los servicios. Si hay una variable de entorno con URL personalizada, la usa.
// Si no, usa la URL por defecto.
const GCBA_ENDPOINTS = {
  callejero: process.env.CALLEJERO_PRD_BASE_URL || 'https://datosabiertos-callejeros-apis.buenosaires.gob.ar:443',
  geocoder: process.env.GEOCODER_HML_BASE_URL || 'https://callejero-api-hml.gcba.gob.ar:443',
};


// ============================================================================
// FUNCION: fetchRemote(targetUrl, extraHeaders, allowSelfSigned)
// ============================================================================
// Esta es la funcion mas importante del backend. Hace una peticion HTTPS a un
// servidor externo (como EPOK o el Callejero del GCBA) y devuelve la respuesta.
//
// Parametros:
// - targetUrl: la URL completa a la que queremos pedir datos
// - extraHeaders: headers adicionales (ej: client_id y client_secret)
// - allowSelfSigned: si true, acepta certificados SSL auto-firmados
//
// Retorna una Promise que se resuelve con { status, body }
//
// ¿Que es una Promise?
// Es la forma de JavaScript de manejar operaciones que tardan (como peticiones HTTP).
// En vez de bloquear el programa esperando la respuesta, devuelve una "promesa"
// de que en algun momento tendra el resultado.
// ============================================================================
function fetchRemote(targetUrl, extraHeaders = {}, allowSelfSigned = false) {
  return new Promise((resolve, reject) => {
    // Parsea la URL para extraer sus partes (hostname, port, path, etc)
    const parsed = new URL(targetUrl);

    // Crea un "agente" HTTPS que mantiene la conexion abierta (keepAlive)
    // y configura si acepta certificados auto-firmados o no.
    //
    // ¿Por que allowSelfSigned?
    // Algunos servidores del GCBA usan certificados SSL que no estan firmados
    // por una autoridad certificadora reconocida. Normalmente Node.js los rechazaria.
    // Con rejectUnauthorized: false, los acepta igual.
    const agent = new https.Agent({
      keepAlive: true,                          // Reutiliza la conexion TCP
      rejectUnauthorized: !allowSelfSigned,     // true = rechaza certificados invalidos
      servername: parsed.hostname,               // Necesario para SNI (Server Name Indication)
    });

    // Arma las opciones de la peticion HTTP
    const options = {
      hostname: parsed.hostname,                 // Ej: "epok.buenosaires.gob.ar"
      port: parsed.port || 443,                  // Puerto HTTPS por defecto: 443
      path: parsed.pathname + parsed.search,     // Ej: "/catastro/parcela/?smp=017-001-036D"
      method: 'GET',                             // Siempre GET (solo lectura)
      headers: {
        // User-Agent: identifica quien hace la peticion. Usamos uno de navegador
        // porque algunos servidores bloquean peticiones que no parecen de un browser.
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, */*',       // Preferimos JSON pero aceptamos todo
        'Host': parsed.host,                      // Header obligatorio en HTTP/1.1
        ...extraHeaders,                          // Agrega headers extra (credenciales)
      },
      agent,
      servername: parsed.hostname,
      rejectUnauthorized: !allowSelfSigned,
    };

    // Hace la peticion HTTPS
    const req = https.request(options, (res) => {
      let data = '';
      // "data" se emite cada vez que llega un pedazo de la respuesta
      res.on('data', c => data += c);
      // "end" se emite cuando llego toda la respuesta
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });

    // Si hay un error de red (DNS, conexion rechazada, etc), rechaza la Promise
    req.on('error', reject);

    // Timeout de 15 segundos. Si el servidor no responde en ese tiempo, aborta.
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Timeout')); });

    // Envia la peticion (como es GET, no hay body que enviar)
    req.end();
  });
}


// ============================================================================
// FUNCIONES AUXILIARES
// ============================================================================

// Atajo para encodeURIComponent: convierte caracteres especiales para que sean
// seguros en una URL. Ejemplo: "Av. Corrientes 2400" → "Av.%20Corrientes%202400"
function enc(v) { return encodeURIComponent(v); }


// --- HEADERS DE SEGURIDAD ---
// Estos headers se agregan a TODAS las respuestas del servidor.
// En produccion los pone Netlify via netlify.toml, pero en desarrollo
// los tenemos que agregar manualmente.
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',          // No adivinar tipo de archivo
  'X-Frame-Options': 'DENY',                     // No permitir iframes
  'X-XSS-Protection': '1; mode=block',           // Filtro anti-XSS del browser
  'Referrer-Policy': 'strict-origin-when-cross-origin',  // Limitar info en Referer
  'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',  // Restringir APIs
};


// ============================================================================
// FUNCION: jsonResp(res, status, data)
// ============================================================================
// Funcion de ayuda para enviar una respuesta JSON al navegador.
// - res: el objeto de respuesta HTTP de Node.js
// - status: codigo HTTP (200 = OK, 400 = error del usuario, 502 = error del servidor externo)
// - data: los datos a enviar (objeto JS que se convierte a JSON, o string ya formateado)
// ============================================================================
function jsonResp(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',  // Le dice al browser que es JSON
    'Access-Control-Allow-Origin': '*',                   // CORS: permite peticiones desde cualquier dominio
    ...SECURITY_HEADERS,                                  // Agrega los headers de seguridad
  });
  // Si data ya es string, lo envia tal cual. Si es un objeto, lo convierte a JSON.
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
}


// ============================================================================
// FUNCION: serveStaticFile(res, filePath)
// ============================================================================
// Sirve un archivo estatico (HTML, CSS, JS, imagen) al navegador.
// Lee el archivo del disco y lo envia con el Content-Type correcto.
// ============================================================================
function serveStaticFile(res, filePath) {
  // fs.readFile lee el archivo de forma ASINCRONICA (no bloquea el servidor)
  fs.readFile(filePath, (err, content) => {
    if (err) {
      // Si el archivo no existe (ENOENT = Error NO ENTry), devuelve 404
      // Si es otro error (permisos, disco, etc), devuelve 500
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      res.end(err.code === 'ENOENT' ? 'Not found' : 'Error');
      return;
    }
    // Determina el tipo MIME segun la extension del archivo
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',  // Fallback: binario generico
      ...SECURITY_HEADERS,
    });
    // Envia el contenido del archivo como respuesta
    res.end(content);
  });
}


// ============================================================================
// TABLA DE RUTAS (ROUTE HANDLERS)
// ============================================================================
// Cada entrada es una funcion que recibe los parametros de la URL (query string)
// y devuelve la URL real del servicio externo del GCBA al que hay que redirigir.
//
// Si los parametros son invalidos o faltan, devuelve null (que el servidor
// interpreta como error 400 "parametros insuficientes").
//
// Ejemplo: si el navegador pide /api/parcela?smp=017-001-036D
// → p = { smp: '017-001-036D' }
// → La funcion devuelve 'https://epok.buenosaires.gob.ar/catastro/parcela/?smp=017-001-036D'
// → El servidor hace fetchRemote() a esa URL y devuelve la respuesta.
// ============================================================================
const routes = {

  // --- USIG: Normalizar direccion ---
  // Convierte una direccion en texto libre a una direccion estandarizada con coordenadas.
  '/api/normalizar': (p) => {
    if (!p.direccion) return null;  // Parametro obligatorio

    // URLSearchParams arma un query string seguro (codifica caracteres especiales)
    const qs = new URLSearchParams({
      direccion: p.direccion,
      geocodificar: 'true',   // Tambien devolver coordenadas
      srid: '4326'            // Sistema de coordenadas WGS84 (el que usa Google Maps)
    });
    if (p.maxOptions) qs.set('maxOptions', p.maxOptions);  // Limite de resultados (opcional)
    return `https://servicios.usig.buenosaires.gob.ar/normalizar/?${qs}`;
  },

  // --- EPOK Catastro: Datos de parcela ---
  // Devuelve informacion catastral (superficie, frente, fondo, etc).
  // Acepta 3 formas de identificar una parcela:
  //   1) codigo_calle + altura
  //   2) SMP (Seccion-Manzana-Parcela)
  //   3) coordenadas lng + lat
  '/api/parcela': (p) => {
    const parts = [];
    if (p.codigo_calle && p.altura) parts.push(`codigo_calle=${p.codigo_calle}&altura=${p.altura}`);
    else if (p.smp) parts.push(`smp=${enc(p.smp)}`);
    else if (p.lng && p.lat) parts.push(`lng=${p.lng}&lat=${p.lat}`);
    else return null;  // Ninguna forma de identificacion → error

    // Flags opcionales que agregan info extra a la respuesta
    // ib = info basica, ft = fotos, ph = prop. horizontal, pt = puertas, aprox = busqueda aproximada
    ['ib','ft','ph','pt','aprox'].forEach(f => { if (p[f] !== undefined) parts.push(f); });

    return `https://epok.buenosaires.gob.ar/catastro/parcela/?${parts.join('&')}`;
  },

  // --- EPOK Catastro: Geometria ---
  // Devuelve el poligono (limites) de una parcela para dibujar en un mapa.
  '/api/geometria': (p) => {
    const parts = [];
    if (p.smp) parts.push(`smp=${enc(p.smp)}`);
    else if (p.sm) parts.push(`sm=${enc(p.sm)}`);  // SM = Seccion-Manzana (sin parcela)
    else return null;
    if (p.srid) parts.push(`srid=${p.srid}`);        // Sistema de referencia espacial
    return `https://epok.buenosaires.gob.ar/catastro/geometria/?${parts.join('&')}`;
  },

  // --- EPOK Catastro: Indice SMP ---
  // Consulta directa por Seccion/Manzana/Parcela como partes de la URL.
  '/api/smp': (p) => {
    // Arma la ruta "/seccion/manzana/parcela/" filtrando valores vacios
    const path = [p.seccion, p.manzana, p.parcela].filter(Boolean).join('/');
    return `https://epok.buenosaires.gob.ar/catastro/smp/${path}/${p.srid ? '?srid='+p.srid : ''}`;
  },

  // --- EPOK Catastro: Partida Matriz ---
  '/api/pm': (p) => {
    if (!p.pm) return null;
    return `https://epok.buenosaires.gob.ar/catastro/pm/${p.pm}/${p.srid ? '?srid='+p.srid : ''}`;
  },

  // --- EPOK CUR3D: Mixtura de usos ---
  // Devuelve el nivel de mixtura (1=baja, 2=media A, 3=media B, 4=alta).
  // La mixtura determina que tan variados son los usos permitidos en esa zona.
  '/api/mixtura': (p) => {
    if (!p.smp) return null;
    return `https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=${enc(p.smp)}`;
  },

  // --- EPOK CUR3D: Seccion edificabilidad ---
  // Devuelve las reglas de construccion: altura maxima, FOT, proteccion patrimonial, etc.
  '/api/edificabilidad': (p) => {
    if (!p.smp) return null;
    return `https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=${enc(p.smp)}`;
  },

  // --- EPOK CUR3D: Categorias de usos ---
  // Lista todas las categorias posibles del Cuadro de Usos (comercial, residencial, etc).
  // No necesita parametros.
  '/api/categorias': () => {
    return `https://epok.buenosaires.gob.ar/cur3d/categorias/`;
  },

  // --- EPOK CUR3D: Rubros ---
  // Lista rubros comerciales para una categoria y nivel de mixtura dados.
  '/api/rubros': (p) => {
    const parts = [];
    if (p.categoria) parts.push(`categoria=${p.categoria}`);
    if (p.mixtura) parts.push(`mixtura=${p.mixtura}`);
    return `https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?${parts.join('&')}`;
  },

  // --- EPOK CUR3D: Referencias ---
  // Devuelve el detalle/requisitos de un rubro especifico en un contexto dado.
  '/api/referencias': (p) => {
    const parts = [];
    if (p.categoria) parts.push(`categoria=${p.categoria}`);
    if (p.mixtura) parts.push(`mixtura=${p.mixtura}`);
    if (p.rubro) parts.push(`rubro=${p.rubro}`);
    return `https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/referencias/?${parts.join('&')}`;
  },

  // --- EPOK General: Buscador ---
  // Busca objetos por texto libre (escuelas, hospitales, plazas, etc).
  '/api/buscar': (p) => {
    if (!p.texto) return null;
    const qs = new URLSearchParams({ texto: p.texto });
    if (p.categoria) qs.set('categoria', p.categoria);  // Filtrar por categoria
    if (p.start) qs.set('start', p.start);               // Paginacion: desde que resultado
    if (p.limit) qs.set('limit', p.limit);               // Paginacion: cuantos resultados
    return `https://epok.buenosaires.gob.ar/buscar?${qs}`;
  },

  // --- EPOK General: Categorias del buscador ---
  '/api/getCategorias': () => 'https://epok.buenosaires.gob.ar/getCategorias',

  // --- EPOK General: Contenido de un objeto ---
  // Dado un ID, devuelve el detalle completo de un objeto (escuela, hospital, etc).
  '/api/getObjectContent': (p) => {
    if (!p.id) return null;
    return `https://epok.buenosaires.gob.ar/getObjectContent?id=${enc(p.id)}`;
  },

  // --- EPOK General: Geocoder inverso ---
  // Dado un punto (x, y), devuelve lugares cercanos.
  '/api/reverseGeocoderLugares': (p) => {
    const qs = new URLSearchParams();
    ['x','y','categorias','srid','radio'].forEach(k => { if (p[k]) qs.set(k, p[k]); });
    return `https://epok.buenosaires.gob.ar/reverseGeocoderLugares?${qs}`;
  },
};


// ============================================================================
// SERVIDOR HTTP — El corazon del archivo
// ============================================================================
// http.createServer() crea un servidor que escucha peticiones HTTP.
// Cada vez que un navegador hace una peticion, se ejecuta esta funcion callback.
//
// Parametros del callback:
// - req: la peticion del navegador (URL, headers, metodo, etc)
// - res: el objeto para enviar la respuesta
//
// "async" permite usar "await" dentro de la funcion para esperar operaciones asincronas.
// ============================================================================
const server = http.createServer(async (req, res) => {
  // Parsea la URL de la peticion para extraer pathname y query string
  // Ejemplo: "/api/parcela?smp=017-001-036D"
  //   → pathname = "/api/parcela"
  //   → query = { smp: "017-001-036D" }
  const parsed = url.parse(req.url, true);  // true = parsear el query string automaticamente
  const pathname = parsed.pathname;

  // --- ARCHIVOS ESTATICOS ---
  // Si piden la raiz "/" o "/index.html", servir el HTML principal
  if (pathname === '/' || pathname === '/index.html') {
    serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    return;  // "return" corta la ejecucion. Sin el, seguiria evaluando las demas condiciones.
  }

  // Para cualquier otra ruta, intentar servir un archivo estatico de la carpeta public.
  // path.normalize() limpia la ruta (resuelve "..", ".", barras dobles, etc).
  // SEGURIDAD: verificamos que la ruta resultante EMPIECE con PUBLIC_DIR.
  // Esto previene ataques de "directory traversal" donde alguien pide "/../../../etc/passwd"
  // para acceder a archivos fuera de la carpeta publica.
  const requestedFile = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (requestedFile.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(requestedFile) && fs.statSync(requestedFile).isFile()) {
    serveStaticFile(res, requestedFile);
    return;
  }

  // --- RUTA API: CALLEJERO (caso especial) ---
  // El Callejero necesita credenciales y acepta certificados auto-firmados.
  // Por eso tiene su propio bloque en vez de estar en la tabla de rutas.
  if (pathname === '/api/callejero') {
    const calle = parsed.query.calle;
    if (!calle) { jsonResp(res, 400, { error: 'Falta "calle"' }); return; }
    try {
      const targetUrl = `${GCBA_ENDPOINTS.callejero}/calles/nombre?calle=${encodeURIComponent(calle)}`;
      // fetchRemote con credenciales en los headers y allowSelfSigned = true
      const result = await fetchRemote(targetUrl, {
        'client_secret': GCBA_CREDENTIALS.callejero.clientSecret,
        'client_id': GCBA_CREDENTIALS.callejero.clientId,
      }, true);  // true = aceptar certificados auto-firmados
      res.writeHead(result.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        ...SECURITY_HEADERS,
      });
      res.end(result.body);
    } catch (err) {
      // Si falla la peticion al GCBA, devolvemos 502 (Bad Gateway)
      // 502 significa "yo (el proxy) intente hablar con otro servidor y fallo"
      jsonResp(res, 502, { error: err.message });
    }
    return;
  }

  // --- RUTA API: GEOCODER (otro caso especial con credenciales) ---
  if (pathname === '/api/geocoder') {
    const direccion = parsed.query.direccion;
    if (!direccion) { jsonResp(res, 400, { error: 'Falta "direccion"' }); return; }
    try {
      const targetUrl = `${GCBA_ENDPOINTS.geocoder}/direcciones/geocoder?direccion=${encodeURIComponent(direccion)}`;
      const result = await fetchRemote(targetUrl, {
        'client_secret': GCBA_CREDENTIALS.geocoder.clientSecret,
        'client_id': GCBA_CREDENTIALS.geocoder.clientId,
      }, true);
      res.writeHead(result.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        ...SECURITY_HEADERS,
      });
      res.end(result.body);
    } catch (err) {
      jsonResp(res, 502, { error: err.message });
    }
    return;
  }

  // --- RUTAS API GENERALES (las de la tabla) ---
  // Busca en la tabla de rutas si hay un handler para el pathname pedido.
  const handler = routes[pathname];
  if (handler) {
    try {
      // Ejecuta el handler pasandole los parametros del query string.
      // El handler devuelve la URL real del servicio externo, o null si faltan parametros.
      const targetUrl = handler(parsed.query);
      if (!targetUrl) {
        jsonResp(res, 400, { error: 'Parámetros insuficientes' });
        return;
      }
      // Hace la peticion al servicio externo (sin credenciales, son servicios publicos)
      const result = await fetchRemote(targetUrl);
      res.writeHead(result.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        ...SECURITY_HEADERS,
      });
      res.end(result.body);
    } catch (err) {
      jsonResp(res, 502, { error: err.message });
    }
    return;
  }

  // --- 404: Ruta no encontrada ---
  // Si llega aca, no es un archivo estatico ni una ruta API conocida.
  res.writeHead(404);
  res.end('Not found');
});


// ============================================================================
// INICIAR EL SERVIDOR
// ============================================================================
// server.listen() le dice al servidor que empiece a escuchar conexiones
// en el puerto especificado. El callback se ejecuta una vez cuando esta listo.
// ============================================================================
server.listen(PORT, () => {
  console.log('');
  console.log('  ╔═══════════════════════════════════════╗');
  console.log('  ║       EPOK Tools — Servidor local     ║');
  console.log('  ║                                       ║');
  console.log(`  ║   http://localhost:${PORT}               ║`);
  console.log('  ║                                       ║');
  console.log('  ║   Ctrl+C para cerrar                  ║');
  console.log('  ╚═══════════════════════════════════════╝');
  console.log('');
});
