// ============================================================================
// PROXY.JS — Funcion serverless de Netlify (PRODUCCION)
// ============================================================================
// Este es EL ARCHIVO MAS IMPORTANTE de toda la app en produccion.
// Es una "Netlify Function" — un pedazo de codigo backend que se ejecuta
// en la nube cada vez que alguien hace una peticion a /api/*.
//
// ¿Que es una funcion serverless?
// Es codigo que corre en un servidor de Amazon (AWS Lambda) pero vos no tenes
// que administrar ni pagar por un servidor. Netlify se encarga de todo.
// Se "enciende" solo cuando alguien la llama y se "apaga" cuando termina.
//
// ¿Que hace esta funcion?
// 1. Recibe la peticion del navegador del usuario
// 2. Valida los parametros (seguridad)
// 3. Aplica rate limiting (Vu9)
// 4. Arma la URL real del servicio del GCBA
// 5. Agrega credenciales si es necesario
// 6. Hace la peticion al GCBA
// 7. Devuelve la respuesta al navegador
// ============================================================================


// --- IMPORTAR MODULO HTTPS ---
// Lo usamos para hacer peticiones seguras a los servicios del GCBA.
const https = require('https');


// ============================================================================
// FUNCION: fetchRemote(targetUrl, extraHeaders, allowSelfSigned)
// ============================================================================
// Hace una peticion HTTPS a un servidor externo y devuelve la respuesta.
// Es identica a la de server.js — ambos archivos necesitan esta capacidad.
//
// ¿Por que no se comparte el codigo entre ambos archivos?
// Porque las Netlify Functions se ejecutan de forma aislada. Cada funcion
// debe ser autocontenida — no puede importar archivos de otras carpetas
// fuera de su directorio.
// ============================================================================
function fetchRemote(targetUrl, extraHeaders, allowSelfSigned) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);

    // Agente HTTPS con configuracion de certificados
    const agent = new https.Agent({
      keepAlive: true,
      rejectUnauthorized: !allowSelfSigned,
      servername: parsed.hostname,
    });

    const options = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: 'GET',
      // Object.assign() combina dos objetos. Es equivalente a { ...obj1, ...obj2 }
      // pero funciona en versiones mas viejas de JavaScript.
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, */*',
        'Host': parsed.host,
      }, extraHeaders || {}),  // || {} = si extraHeaders es null/undefined, usar objeto vacio
      agent,
      servername: parsed.hostname,
      rejectUnauthorized: !allowSelfSigned,
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Timeout')); });
    req.end();
  });
}


// ============================================================================
// HEADERS CORS Y DE SEGURIDAD
// ============================================================================
// Estos headers se agregan a TODAS las respuestas de la funcion.
//
// ¿Que es CORS?
// Cross-Origin Resource Sharing. El navegador, por seguridad, bloquea peticiones
// JavaScript que van a un dominio diferente al de la pagina. Los headers CORS
// le dicen al navegador "esta bien, este servidor PERMITE que lo llamen desde otros dominios".
//
// Access-Control-Allow-Origin: '*' = permite desde CUALQUIER dominio.
// En este caso es seguro porque los datos son publicos y las credenciales
// no estan en la respuesta.
// ============================================================================
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',   // Solo permitir GET y OPTIONS
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',

  // --- Headers de seguridad (Vu7 y Vu10) ---
  'X-Content-Type-Options': 'nosniff',              // No adivinar tipo de archivo
  'X-Frame-Options': 'DENY',                         // No permitir iframes
  'X-XSS-Protection': '1; mode=block',               // Filtro anti-XSS
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
};


// --- HEADERS DE CACHE PARA CALLEJERO ---
// El servicio de Callejero (busqueda de calles) se cachea en el CDN de Netlify
// durante 5 minutos (300 segundos). Esto reduce las peticiones al GCBA y
// hace que las respuestas repetidas sean instantaneas.
//
// "stale-while-revalidate" = si el cache expiro, servir la version vieja
// mientras se busca la nueva en segundo plano.
const CALLEJERO_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
  'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
  'Netlify-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
};


// --- FUNCIONES AUXILIARES ---

// Atajo para encodeURIComponent (codifica caracteres especiales en URLs)
function enc(v) { return encodeURIComponent(v); }

// Genera una respuesta de error en formato JSON
function err(code, msg) {
  return {
    statusCode: code,
    headers: CORS,
    body: JSON.stringify({ error: msg })
  };
}


// ============================================================================
// VALIDACIONES SERVER-SIDE (Vu5)
// ============================================================================
// El estandar de seguridad Vu5 dice: "toda validacion del lado del cliente
// debe estar espejada del lado del servidor".
//
// ¿Por que validar en el servidor si ya validamos en el navegador?
// Porque un usuario malicioso puede usar herramientas como Postman o curl
// para enviar peticiones directamente al servidor, saltandose el navegador
// y todas sus validaciones. El servidor NUNCA debe confiar en datos del usuario.
//
// Estas expresiones regulares (regex) definen que formato es valido para cada tipo de dato.
// /^...$/ = la cadena ENTERA debe matchear (^ = inicio, $ = fin)
// ============================================================================

// SMP: 1 a 4 digitos, guion, 1 a 4 digitos, guion, 1 a 4 digitos, opcionalmente una letra
// Ejemplo valido: "017-001-036D"
const VALID_SMP = /^\d{1,4}-\d{1,4}-\d{1,4}[A-Za-z]?$/;

// SM: 1 a 4 digitos, guion, 1 a 4 digitos (Seccion-Manzana, sin parcela)
// Ejemplo valido: "017-001"
const VALID_SM = /^\d{1,4}-\d{1,4}$/;

// Seccion individual: 1 a 4 digitos
const VALID_SECCION = /^\d{1,4}$/;

// Coordenada: numero decimal, opcionalmente negativo
// Ejemplo valido: "-58.4370" o "34.6037"
const VALID_COORD = /^-?\d+(\.\d+)?$/;

// SRID: 4 a 6 digitos (sistema de referencia espacial)
// Ejemplo valido: "4326" (WGS84)
const VALID_SRID = /^\d{4,6}$/;

// Numerico generico: solo digitos
const VALID_NUMERIC = /^\d+$/;

// Largo maximo de texto libre (previene envio de datos enormes)
const MAX_TEXT_LENGTH = 500;

// --- Funciones de validacion ---
// Todas siguen el patron: si el valor no existe (es opcional), es valido.
// Si existe, debe cumplir el regex. Esto hace que sean reutilizables
// tanto para parametros obligatorios como opcionales.
function validateSmp(val) { return !val || VALID_SMP.test(val.trim()); }
function validateSm(val) { return !val || VALID_SM.test(val.trim()); }
function validateSeccion(val) { return !val || VALID_SECCION.test(val.trim()); }
function validateCoord(val) { return !val || VALID_COORD.test(val.trim()); }
function validateSrid(val) { return !val || VALID_SRID.test(val.trim()); }
function validateNumeric(val) { return !val || VALID_NUMERIC.test(val.trim()); }
function validateTextLength(val) { return !val || val.length <= MAX_TEXT_LENGTH; }


// ============================================================================
// RATE LIMITING (Vu9)
// ============================================================================
// Controla que una misma IP no haga demasiadas peticiones en poco tiempo.
// Esto protege contra:
// - Scraping automatizado (bots que extraen datos masivamente)
// - Ataques de denegacion de servicio (DDoS)
// - Uso abusivo que podria afectar la estabilidad del servicio
//
// Implementacion: un Map (diccionario) en memoria que asocia cada IP
// con la cantidad de peticiones que hizo en la ventana de tiempo actual.
// ============================================================================

// Map = estructura de datos clave-valor. Clave = IP, Valor = { windowStart, count }
const rateLimitMap = new Map();

// Ventana de tiempo: 1 minuto (60 * 1000 milisegundos)
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

// Maximo de peticiones permitidas por IP en esa ventana
const RATE_LIMIT_MAX_REQUESTS = 120;

// Funcion que verifica si una IP esta limitada
function isRateLimited(ip) {
  const now = Date.now();  // Timestamp actual en milisegundos
  const entry = rateLimitMap.get(ip);

  // Si la IP no tiene entrada, o su ventana expiro, crear una nueva
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitMap.set(ip, { windowStart: now, count: 1 });
    return false;  // No esta limitada
  }

  // Incrementar el contador
  entry.count++;

  // Si supero el maximo, esta limitada
  if (entry.count > RATE_LIMIT_MAX_REQUESTS) return true;
  return false;
}

// --- Limpieza periodica del Map ---
// Sin esto, el Map creceria indefinidamente con IPs viejas.
// Cada 5 minutos, borra las entradas que tienen mas de 2 ventanas de antiguedad.
//
// ¿Por que no se borra inmediatamente cuando expira?
// Porque verificar en cada peticion seria ineficiente. Es mejor hacer una
// limpieza periodica "en bulk".
setInterval(function() {
  const now = Date.now();
  for (const [ip, entry] of rateLimitMap) {
    if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS * 2) rateLimitMap.delete(ip);
  }
}, 5 * 60 * 1000);  // Cada 5 minutos


// ============================================================================
// CARGA DE VARIABLES DE ENTORNO
// ============================================================================
// En produccion (Netlify), las variables de entorno se configuran desde
// el panel de Netlify. No hay archivo .env.

// Busca una variable obligatoria. Si no existe, lanza error.
function getEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error('Falta la variable de entorno ' + name);
  return value;
}

// Busca la primera variable que exista de una lista.
function getAnyEnv(names) {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  throw new Error('Falta alguna de estas variables de entorno: ' + names.join(', '));
}

// --- Credenciales y endpoints ---
const GCBA_CREDENTIALS = {
  geocoder: {
    clientId: getAnyEnv(['GEOCODER_HML_CLIENT_ID', 'GEOCODER_CLIENT_ID']),
    clientSecret: getAnyEnv(['GEOCODER_HML_CLIENT_SECRET', 'GEOCODER_CLIENT_SECRET']),
  },
  callejero: {
    clientId: getAnyEnv(['CALLEJERO_PRD_CLIENT_ID', 'CALLEJERO_CLIENT_ID']),
    clientSecret: getAnyEnv(['CALLEJERO_PRD_CLIENT_SECRET', 'CALLEJERO_CLIENT_SECRET']),
  },
};

const GCBA_ENDPOINTS = {
  geocoder: process.env.GEOCODER_HML_BASE_URL || 'https://callejero-api-hml.gcba.gob.ar:443',
  callejero: process.env.CALLEJERO_PRD_BASE_URL || 'https://datosabiertos-callejeros-apis.buenosaires.gob.ar:443',
};


// ============================================================================
// FUNCIONES AUXILIARES DE HEADERS Y LOGGING
// ============================================================================

// Busca el primer header que exista de una lista de nombres.
// Los headers HTTP pueden tener diferentes nombres segun el proxy/CDN que los envie.
function getFirstHeader(headers, names) {
  for (const name of names) {
    const value = headers[name];
    if (value) return value;
  }
  return '';
}

// Obtiene la IP real del usuario.
// Cuando hay proxies/CDN intermedios, la IP del usuario viene en headers especiales
// como X-Forwarded-For (estandar) o X-Nf-Client-Connection-Ip (especifico de Netlify).
function getClientIp(headers) {
  const forwarded = getFirstHeader(headers, ['x-forwarded-for', 'client-ip', 'x-nf-client-connection-ip']);
  if (!forwarded) return 'unknown';
  // X-Forwarded-For puede contener multiples IPs separadas por coma.
  // La primera es la del usuario original.
  return forwarded.split(',')[0].trim();
}

// Reconstruye la URL completa del sitio a partir de los headers.
function getSiteOrigin(headers) {
  const host = getFirstHeader(headers, ['x-forwarded-host', 'host']);
  const proto = getFirstHeader(headers, ['x-forwarded-proto']) || 'https';
  return host ? proto + '://' + host : '';
}

// Extrae solo el "origin" (protocolo + dominio + puerto) de una URL completa.
// Ejemplo: "https://epoktools.netlify.app/api/parcela?smp=1" → "https://epoktools.netlify.app"
function extractOriginLike(value) {
  if (!value) return '';
  try {
    return new URL(value).origin;
  } catch (e) {
    return '';
  }
}


// ============================================================================
// FUNCION: isAllowedRequestOrigin(headers)
// ============================================================================
// Verifica que la peticion provenga de un origen permitido.
// Solo se aplica a endpoints con credenciales (callejero, geocoder).
//
// ¿Por que?
// Para evitar que alguien haga un sitio web malicioso que use nuestro proxy
// como "puente" gratuito hacia los servicios del GCBA con nuestras credenciales.
//
// ¿Como funciona?
// Compara el header "Origin" o "Referer" de la peticion con una lista
// de origenes permitidos (el propio sitio + localhost para desarrollo).
//
// Nota: las peticiones same-origin del navegador no envian el header Origin.
// En ese caso, las permitimos (porque vienen del mismo sitio).
// ============================================================================
function isAllowedRequestOrigin(headers) {
  const siteOrigin = getSiteOrigin(headers);
  const origin = extractOriginLike(getFirstHeader(headers, ['origin']));
  const refererOrigin = extractOriginLike(getFirstHeader(headers, ['referer', 'referrer']));

  // Set de origenes permitidos
  const allowed = new Set([
    siteOrigin,                  // El propio sitio en produccion
    'http://localhost:3456',     // Desarrollo local
    'http://127.0.0.1:3456',    // Desarrollo local (variante)
  ].filter(Boolean));  // filter(Boolean) elimina strings vacios

  // Verificar si el origen de la peticion esta en la lista
  if (origin && allowed.has(origin)) return true;
  if (refererOrigin && allowed.has(refererOrigin)) return true;

  // Peticiones same-origin no envian Origin ni Referer — las permitimos
  if (!origin && !refererOrigin) return true;

  return false;
}


// ============================================================================
// FUNCION: logRequest(event, meta)
// ============================================================================
// Registra cada peticion en los logs de Netlify (visible en el panel de Netlify).
// Los logs se guardan en formato JSON estructurado para poder filtrarlos y
// analizarlos facilmente.
//
// ¿Para que sirve?
// - Detectar patrones de abuso (muchas peticiones de la misma IP)
// - Monitorear la salud del servicio (cuantos errores hay)
// - Depurar problemas (que parametros se enviaron, cuanto tardo)
// ============================================================================
function logRequest(event, meta) {
  const headers = event.headers || {};
  const payload = {
    ts: new Date().toISOString(),                // Timestamp ISO 8601
    fn: 'proxy',                                  // Nombre de la funcion
    action: meta.action,                          // Endpoint solicitado (ej: "parcela")
    method: event.httpMethod,                     // Metodo HTTP (GET, POST, etc)
    ip: getClientIp(headers),                     // IP del usuario
    origin: getFirstHeader(headers, ['origin']) || null,
    referer: getFirstHeader(headers, ['referer', 'referrer']) || null,
    host: getFirstHeader(headers, ['host', 'x-forwarded-host']) || null,
    query: event.queryStringParameters || {},     // Parametros de la peticion
    status: meta.status,                          // Codigo HTTP de la respuesta
    duration_ms: meta.durationMs,                 // Cuanto tardo en milisegundos
    blocked: !!meta.blocked,                      // Si fue bloqueada (rate limit, origen)
    cache: meta.cache || null,                    // Si se cacheo
    note: meta.note || null,                      // Nota adicional
  };
  // console.log en una Netlify Function se registra en los logs de Netlify
  console.log(JSON.stringify(payload));
}


// ============================================================================
// HANDLER PRINCIPAL — exports.handler
// ============================================================================
// Esta es la funcion que Netlify ejecuta cuando alguien hace una peticion.
// "exports.handler" es el nombre que Netlify espera — es una convencion.
//
// Parametro "event":
// - event.httpMethod: "GET", "POST", "OPTIONS", etc
// - event.path: "/api/parcela" o "/.netlify/functions/proxy/parcela"
// - event.queryStringParameters: { smp: "017-001-036D" }
// - event.headers: headers HTTP de la peticion
//
// Retorna un objeto con:
// - statusCode: codigo HTTP (200, 400, 404, 429, 502, etc)
// - headers: headers de la respuesta
// - body: contenido de la respuesta (string JSON)
// ============================================================================
exports.handler = async (event) => {

  // --- Manejar peticiones OPTIONS (preflight CORS) ---
  // Antes de hacer una peticion real, el navegador a veces envia una peticion
  // "preflight" con metodo OPTIONS para preguntar "¿me dejas hacer esta peticion?".
  // Respondemos 204 (No Content) con los headers CORS.
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  // --- Extraer parametros y determinar la accion ---
  const p = event.queryStringParameters || {};  // Parametros del query string

  // Extraer el nombre de la accion de la URL.
  // event.path puede ser:
  //   "/.netlify/functions/proxy/parcela" (en produccion)
  //   "/api/parcela" (en desarrollo con netlify dev)
  // Removemos los prefijos para quedarnos solo con "parcela"
  const action = (event.path || '').replace('/.netlify/functions/proxy/', '').replace('/api/', '');

  const startedAt = Date.now();  // Para medir cuanto tarda

  // Endpoints que necesitan credenciales y por lo tanto verificacion de origen
  const authProtectedActions = new Set(['callejero', 'geocoder']);


  // ============================================================================
  // RATE LIMITING (Vu9)
  // ============================================================================
  // Verificar si la IP del usuario supero el limite de peticiones.
  // Si esta limitada, devolver 429 (Too Many Requests) ANTES de procesar nada.
  const clientIp = getClientIp(event.headers || {});
  if (isRateLimited(clientIp)) {
    const response = err(429, 'Demasiadas solicitudes. Intente nuevamente en un momento.');
    logRequest(event, { action, status: 429, durationMs: Date.now() - startedAt, blocked: true, note: 'rate_limited' });
    return response;
  }


  try {

    // ============================================================================
    // VERIFICACION DE ORIGEN (para endpoints con credenciales)
    // ============================================================================
    if (authProtectedActions.has(action) && !isAllowedRequestOrigin(event.headers || {})) {
      const response = err(403, 'Origen no permitido');
      logRequest(event, {
        action,
        status: 403,
        durationMs: Date.now() - startedAt,
        blocked: true,
        note: 'origin_check',
      });
      return response;
    }

    // Variables que se llenan segun el endpoint
    let url;                    // URL real del servicio del GCBA
    let extraHeaders = null;    // Headers adicionales (credenciales)
    let allowSelfSigned = false; // Si aceptar certificados auto-firmados

    // ============================================================================
    // SWITCH DE ACCIONES — Cada case es un endpoint de la API
    // ============================================================================
    // Segun la accion solicitada, se arma la URL correcta y se validan
    // los parametros de entrada.
    switch (action) {

      // === GEOCODER: Direccion → Coordenadas + SMP ===
      case 'geocoder': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        if (!validateTextLength(p.direccion)) return err(400, 'El parametro "direccion" es demasiado largo');
        url = GCBA_ENDPOINTS.geocoder + '/direcciones/geocoder?direccion=' + enc(p.direccion);
        // Agregar credenciales en los headers (NO en la URL, para mayor seguridad)
        extraHeaders = { 'client_secret': GCBA_CREDENTIALS.geocoder.clientSecret, 'client_id': GCBA_CREDENTIALS.geocoder.clientId };
        allowSelfSigned = true;  // El servidor del GCBA usa certificado auto-firmado
        break;
      }

      // === CALLEJERO: Busqueda de calles por nombre ===
      case 'callejero': {
        if (!p.calle) return err(400, 'Falta "calle"');
        if (!validateTextLength(p.calle)) return err(400, 'El parametro "calle" es demasiado largo');
        url = GCBA_ENDPOINTS.callejero + '/calles/nombre?calle=' + enc(p.calle);
        extraHeaders = { 'client_secret': GCBA_CREDENTIALS.callejero.clientSecret, 'client_id': GCBA_CREDENTIALS.callejero.clientId };
        allowSelfSigned = true;
        break;
      }

      // === NORMALIZAR: Normalizacion + geocodificacion de direccion ===
      case 'normalizar': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        if (!validateTextLength(p.direccion)) return err(400, 'El parametro "direccion" es demasiado largo');
        if (p.maxOptions && !validateNumeric(p.maxOptions)) return err(400, 'El parametro "maxOptions" debe ser numerico');
        const qs = new URLSearchParams({ direccion: p.direccion, geocodificar: 'true', srid: '4326' });
        if (p.maxOptions) qs.set('maxOptions', p.maxOptions);
        url = 'https://servicios.usig.buenosaires.gob.ar/normalizar/?' + qs;
        break;  // Sin credenciales — servicio publico
      }

      // === PARCELA: Datos catastrales ===
      case 'parcela': {
        // Validar todos los parametros posibles ANTES de usarlos
        if (p.smp && !validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        if (p.codigo_calle && !validateNumeric(p.codigo_calle)) return err(400, 'El parametro "codigo_calle" debe ser numerico');
        if (p.altura && !validateNumeric(p.altura)) return err(400, 'El parametro "altura" debe ser numerico');
        if (p.lng && !validateCoord(p.lng)) return err(400, 'Coordenada "lng" invalida');
        if (p.lat && !validateCoord(p.lat)) return err(400, 'Coordenada "lat" invalida');

        // Armar la URL segun los parametros proporcionados
        const parts = [];
        if (p.codigo_calle && p.altura) parts.push('codigo_calle=' + p.codigo_calle + '&altura=' + p.altura);
        else if (p.smp) parts.push('smp=' + enc(p.smp));
        else if (p.lng && p.lat) parts.push('lng=' + p.lng + '&lat=' + p.lat);
        else return err(400, 'Necesitás codigo_calle+altura, smp, o lng+lat');

        // Flags booleanos opcionales (se agregan como parametros sin valor)
        ['ib','ft','ph','pt','aprox'].forEach(function(f) { if (p[f] !== undefined) parts.push(f); });
        url = 'https://epok.buenosaires.gob.ar/catastro/parcela/?' + parts.join('&');
        break;
      }

      // === GEOMETRIA: Poligono de parcela ===
      case 'geometria': {
        if (p.smp && !validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        if (p.sm && !validateSm(p.sm)) return err(400, 'Formato de SM invalido');
        if (p.srid && !validateSrid(p.srid)) return err(400, 'SRID invalido');
        const parts = [];
        if (p.smp) parts.push('smp=' + enc(p.smp));
        else if (p.sm) parts.push('sm=' + enc(p.sm));
        else return err(400, 'Falta "smp" o "sm"');
        if (p.srid) parts.push('srid=' + p.srid);
        url = 'https://epok.buenosaires.gob.ar/catastro/geometria/?' + parts.join('&');
        break;
      }

      // === SMP: Indice Seccion/Manzana/Parcela ===
      case 'smp': {
        if (p.seccion && !validateSeccion(p.seccion)) return err(400, 'Formato de "seccion" invalido');
        if (p.manzana && !validateSeccion(p.manzana)) return err(400, 'Formato de "manzana" invalido');
        if (p.parcela && !validateSeccion(p.parcela)) return err(400, 'Formato de "parcela" invalido');
        if (p.srid && !validateSrid(p.srid)) return err(400, 'SRID invalido');
        const path = [p.seccion, p.manzana, p.parcela].filter(Boolean).join('/');
        url = 'https://epok.buenosaires.gob.ar/catastro/smp/' + path + '/' + (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // === PM: Partida Matriz ===
      case 'pm': {
        if (!p.pm) return err(400, 'Falta "pm"');
        if (!validateNumeric(p.pm)) return err(400, 'El parametro "pm" debe ser numerico');
        if (p.srid && !validateSrid(p.srid)) return err(400, 'SRID invalido');
        url = 'https://epok.buenosaires.gob.ar/catastro/pm/' + p.pm + '/' + (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // === MIXTURA: Nivel de mixtura de usos ===
      case 'mixtura': {
        if (!p.smp) return err(400, 'Falta "smp"');
        if (!validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        url = 'https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=' + enc(p.smp);
        break;
      }

      // === EDIFICABILIDAD: Reglas de construccion ===
      case 'edificabilidad': {
        if (!p.smp) return err(400, 'Falta "smp"');
        if (!validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        url = 'https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=' + enc(p.smp);
        break;
      }

      // === CATEGORIAS: Categorias de usos del suelo ===
      case 'categorias': {
        url = 'https://epok.buenosaires.gob.ar/cur3d/categorias/';
        break;
      }

      // === RUBROS: Rubros por categoria y mixtura ===
      case 'rubros': {
        if (p.mixtura && !validateNumeric(p.mixtura)) return err(400, 'El parametro "mixtura" debe ser numerico');
        if (p.categoria && !validateTextLength(p.categoria)) return err(400, 'El parametro "categoria" es demasiado largo');
        const parts = [];
        if (p.categoria) parts.push('categoria=' + p.categoria);
        if (p.mixtura) parts.push('mixtura=' + p.mixtura);
        url = 'https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?' + parts.join('&');
        break;
      }

      // === REFERENCIAS: Detalle de un rubro especifico ===
      case 'referencias': {
        if (p.mixtura && !validateNumeric(p.mixtura)) return err(400, 'El parametro "mixtura" debe ser numerico');
        if (p.categoria && !validateTextLength(p.categoria)) return err(400, 'El parametro "categoria" es demasiado largo');
        if (p.rubro && !validateTextLength(p.rubro)) return err(400, 'El parametro "rubro" es demasiado largo');
        const parts = [];
        if (p.categoria) parts.push('categoria=' + p.categoria);
        if (p.mixtura) parts.push('mixtura=' + p.mixtura);
        if (p.rubro) parts.push('rubro=' + p.rubro);
        url = 'https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/referencias/?' + parts.join('&');
        break;
      }

      // === BUSCAR: Buscador general ===
      case 'buscar': {
        if (!p.texto) return err(400, 'Falta "texto"');
        if (!validateTextLength(p.texto)) return err(400, 'El parametro "texto" es demasiado largo');
        if (p.start && !validateNumeric(p.start)) return err(400, 'El parametro "start" debe ser numerico');
        if (p.limit && !validateNumeric(p.limit)) return err(400, 'El parametro "limit" debe ser numerico');
        const qs = new URLSearchParams({ texto: p.texto });
        if (p.categoria) qs.set('categoria', p.categoria);
        if (p.start) qs.set('start', p.start);
        if (p.limit) qs.set('limit', p.limit);
        url = 'https://epok.buenosaires.gob.ar/buscar?' + qs;
        break;
      }

      // === getCategorias: Categorias del buscador general ===
      case 'getCategorias': {
        url = 'https://epok.buenosaires.gob.ar/getCategorias';
        break;
      }

      // === getObjectContent: Detalle de un objeto ===
      case 'getObjectContent': {
        if (!p.id) return err(400, 'Falta "id"');
        url = 'https://epok.buenosaires.gob.ar/getObjectContent?id=' + enc(p.id);
        break;
      }

      // === reverseGeocoderLugares: Geocoder inverso ===
      case 'reverseGeocoderLugares': {
        if (p.x && !validateCoord(p.x)) return err(400, 'Coordenada "x" invalida');
        if (p.y && !validateCoord(p.y)) return err(400, 'Coordenada "y" invalida');
        if (p.srid && !validateSrid(p.srid)) return err(400, 'SRID invalido');
        if (p.radio && !validateNumeric(p.radio)) return err(400, 'El parametro "radio" debe ser numerico');
        const qs = new URLSearchParams();
        ['x','y','categorias','srid','radio'].forEach(function(k) { if (p[k]) qs.set(k, p[k]); });
        url = 'https://epok.buenosaires.gob.ar/reverseGeocoderLugares?' + qs;
        break;
      }

      // === ENDPOINT NO ENCONTRADO ===
      // Si la accion no coincide con ninguno de los cases anteriores,
      // es una ruta que no existe. Vu6: mensaje de error personalizado.
      default:
        return err(404, 'Endpoint "' + action + '" no encontrado');
    }


    // ============================================================================
    // HACER LA PETICION AL SERVICIO EXTERNO
    // ============================================================================
    let result;
    try {
      result = await fetchRemote(url, extraHeaders, allowSelfSigned);
    } catch (fetchError) {
      // --- FALLBACKS ---
      // Si la peticion al servicio externo falla, en vez de devolver un error 502,
      // para algunos endpoints devolvemos una respuesta "vacia pero valida".
      //
      // ¿Por que?
      // Porque el Callejero y el Geocoder son servicios que a veces no estan disponibles.
      // Si devolvemos un error, el frontend se rompe. Si devolvemos datos vacios,
      // el frontend puede seguir funcionando usando los fallbacks publicos.

      if (action === 'callejero') {
        // Devolver lista de calles vacia + header de cache
        // Asi el CDN cachea la respuesta vacia y no bombardea al servicio caido
        const response = {
          statusCode: 200,
          headers: Object.assign({}, CORS, CALLEJERO_CACHE_HEADERS),
          body: JSON.stringify({
            data: { calles: [] },
            meta: {
              unavailable: true,
              message: 'No se pudo consultar el servicio de rangos de calle.',
            },
          }),
        };
        logRequest(event, {
          action,
          status: response.statusCode,
          durationMs: Date.now() - startedAt,
          cache: 'cdn-300s',
          note: 'fallback_empty_callejero',
        });
        return response;
      }

      if (action === 'geocoder') {
        // Devolver objeto vacio para que el frontend use el fallback (Normalizar + Parcela)
        const response = {
          statusCode: 200,
          headers: CORS,
          body: JSON.stringify({
            data: {},
            meta: {
              unavailable: true,
              message: 'No se pudo consultar el geocoder directo.',
            },
          }),
        };
        logRequest(event, {
          action,
          status: response.statusCode,
          durationMs: Date.now() - startedAt,
          note: 'fallback_empty_geocoder',
        });
        return response;
      }

      // Para cualquier otro endpoint, si falla → re-lanzar el error
      // para que lo atrape el catch de afuera
      throw fetchError;
    }

    // --- Armar y devolver la respuesta exitosa ---
    const response = {
      statusCode: result.status,
      // Para callejero, agregar headers de cache del CDN
      headers: action === 'callejero' ? Object.assign({}, CORS, CALLEJERO_CACHE_HEADERS) : CORS,
      body: result.body,
    };

    // Registrar la peticion exitosa en los logs
    logRequest(event, {
      action,
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
      cache: action === 'callejero' ? 'cdn-300s' : null,
    });

    return response;

  } catch (e) {
    // ============================================================================
    // MANEJO DE ERRORES GENERICO (Vu6)
    // ============================================================================
    // Si algo fallo que no fue atrapado antes, devolvemos un error 502 generico.
    // IMPORTANTE: NO exponemos el mensaje real del error (e.message) al usuario
    // porque podria contener informacion sensible (URLs internas, stack traces).
    // Solo lo registramos en los logs para depuracion.
    const response = {
      statusCode: 502,
      headers: CORS,
      body: JSON.stringify({ error: 'Error al procesar la solicitud. Intente nuevamente.' })
    };
    logRequest(event, {
      action,
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
      note: e.message,  // Solo en logs, NO en la respuesta al usuario
    });
    return response;
  }
};
