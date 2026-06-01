const https = require('https');

function fetchRemote(targetUrl, extraHeaders, allowSelfSigned) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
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
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, */*',
        'Host': parsed.host,
      }, extraHeaders || {}),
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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
};

const CALLEJERO_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
  'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
  'Netlify-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
};

function enc(v) { return encodeURIComponent(v); }
function err(code, msg) { return { statusCode: code, headers: CORS, body: JSON.stringify({ error: msg }) }; }

// --- Vu5: Validaciones server-side (flexibles) ---
const VALID_SMP = /^\d{1,4}-\d{1,4}-\d{1,4}[A-Za-z]?$/;
const VALID_SM = /^\d{1,4}-\d{1,4}$/;
const VALID_SECCION = /^\d{1,4}$/;
const VALID_COORD = /^-?\d+(\.\d+)?$/;
const VALID_SRID = /^\d{4,6}$/;
const VALID_NUMERIC = /^\d+$/;
const MAX_TEXT_LENGTH = 500;

function validateSmp(val) { return !val || VALID_SMP.test(val.trim()); }
function validateSm(val) { return !val || VALID_SM.test(val.trim()); }
function validateSeccion(val) { return !val || VALID_SECCION.test(val.trim()); }
function validateCoord(val) { return !val || VALID_COORD.test(val.trim()); }
function validateSrid(val) { return !val || VALID_SRID.test(val.trim()); }
function validateNumeric(val) { return !val || VALID_NUMERIC.test(val.trim()); }
function validateTextLength(val) { return !val || val.length <= MAX_TEXT_LENGTH; }

// --- Vu9: Rate limiting básico por IP (en memoria) ---
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minuto
const RATE_LIMIT_MAX_REQUESTS = 120;     // max requests por IP por ventana

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitMap.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  entry.count++;
  if (entry.count > RATE_LIMIT_MAX_REQUESTS) return true;
  return false;
}

// Limpiar entradas viejas cada 5 minutos para evitar memory leak
setInterval(function() {
  const now = Date.now();
  for (const [ip, entry] of rateLimitMap) {
    if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS * 2) rateLimitMap.delete(ip);
  }
}, 5 * 60 * 1000);

function getEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error('Falta la variable de entorno ' + name);
  return value;
}
function getAnyEnv(names) {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  throw new Error('Falta alguna de estas variables de entorno: ' + names.join(', '));
}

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

function getFirstHeader(headers, names) {
  for (const name of names) {
    const value = headers[name];
    if (value) return value;
  }
  return '';
}

function getClientIp(headers) {
  const forwarded = getFirstHeader(headers, ['x-forwarded-for', 'client-ip', 'x-nf-client-connection-ip']);
  if (!forwarded) return 'unknown';
  return forwarded.split(',')[0].trim();
}

function getSiteOrigin(headers) {
  const host = getFirstHeader(headers, ['x-forwarded-host', 'host']);
  const proto = getFirstHeader(headers, ['x-forwarded-proto']) || 'https';
  return host ? proto + '://' + host : '';
}

function extractOriginLike(value) {
  if (!value) return '';
  try {
    return new URL(value).origin;
  } catch (e) {
    return '';
  }
}

function isAllowedRequestOrigin(headers) {
  const siteOrigin = getSiteOrigin(headers);
  const origin = extractOriginLike(getFirstHeader(headers, ['origin']));
  const refererOrigin = extractOriginLike(getFirstHeader(headers, ['referer', 'referrer']));
  const allowed = new Set([
    siteOrigin,
    'http://localhost:3456',
    'http://127.0.0.1:3456',
  ].filter(Boolean));

  if (origin && allowed.has(origin)) return true;
  if (refererOrigin && allowed.has(refererOrigin)) return true;
  // Same-origin browser requests don't send Origin header — allow if neither is present
  if (!origin && !refererOrigin) return true;
  return false;
}

function logRequest(event, meta) {
  const headers = event.headers || {};
  const payload = {
    ts: new Date().toISOString(),
    fn: 'proxy',
    action: meta.action,
    method: event.httpMethod,
    ip: getClientIp(headers),
    origin: getFirstHeader(headers, ['origin']) || null,
    referer: getFirstHeader(headers, ['referer', 'referrer']) || null,
    host: getFirstHeader(headers, ['host', 'x-forwarded-host']) || null,
    query: event.queryStringParameters || {},
    status: meta.status,
    duration_ms: meta.durationMs,
    blocked: !!meta.blocked,
    cache: meta.cache || null,
    note: meta.note || null,
  };
  console.log(JSON.stringify(payload));
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  const p = event.queryStringParameters || {};
  const action = (event.path || '').replace('/.netlify/functions/proxy/', '').replace('/api/', '');
  const startedAt = Date.now();
  const authProtectedActions = new Set(['callejero', 'geocoder']);

  // --- Vu9: Rate limiting por IP ---
  const clientIp = getClientIp(event.headers || {});
  if (isRateLimited(clientIp)) {
    const response = err(429, 'Demasiadas solicitudes. Intente nuevamente en un momento.');
    logRequest(event, { action, status: 429, durationMs: Date.now() - startedAt, blocked: true, note: 'rate_limited' });
    return response;
  }

  try {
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

    let url;
    let extraHeaders = null;
    let allowSelfSigned = false;

    switch (action) {

      // === Geocoder (same as wizard) ===
      case 'geocoder': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        if (!validateTextLength(p.direccion)) return err(400, 'El parametro "direccion" es demasiado largo');
        url = GCBA_ENDPOINTS.geocoder + '/direcciones/geocoder?direccion=' + enc(p.direccion);
        extraHeaders = { 'client_secret': GCBA_CREDENTIALS.geocoder.clientSecret, 'client_id': GCBA_CREDENTIALS.geocoder.clientId };
        allowSelfSigned = true;
        break;
      }

      // === Callejero (street lookup) ===
      case 'callejero': {
        if (!p.calle) return err(400, 'Falta "calle"');
        if (!validateTextLength(p.calle)) return err(400, 'El parametro "calle" es demasiado largo');
        url = GCBA_ENDPOINTS.callejero + '/calles/nombre?calle=' + enc(p.calle);
        extraHeaders = { 'client_secret': GCBA_CREDENTIALS.callejero.clientSecret, 'client_id': GCBA_CREDENTIALS.callejero.clientId };
        allowSelfSigned = true;
        break;
      }

      // === USIG: Normalizar dirección ===
      case 'normalizar': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        if (!validateTextLength(p.direccion)) return err(400, 'El parametro "direccion" es demasiado largo');
        if (p.maxOptions && !validateNumeric(p.maxOptions)) return err(400, 'El parametro "maxOptions" debe ser numerico');
        const qs = new URLSearchParams({ direccion: p.direccion, geocodificar: 'true', srid: '4326' });
        if (p.maxOptions) qs.set('maxOptions', p.maxOptions);
        url = 'https://servicios.usig.buenosaires.gob.ar/normalizar/?' + qs;
        break;
      }

      // === EPOK Catastro: Datos de parcela ===
      case 'parcela': {
        if (p.smp && !validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        if (p.codigo_calle && !validateNumeric(p.codigo_calle)) return err(400, 'El parametro "codigo_calle" debe ser numerico');
        if (p.altura && !validateNumeric(p.altura)) return err(400, 'El parametro "altura" debe ser numerico');
        if (p.lng && !validateCoord(p.lng)) return err(400, 'Coordenada "lng" invalida');
        if (p.lat && !validateCoord(p.lat)) return err(400, 'Coordenada "lat" invalida');
        const parts = [];
        if (p.codigo_calle && p.altura) parts.push('codigo_calle=' + p.codigo_calle + '&altura=' + p.altura);
        else if (p.smp) parts.push('smp=' + enc(p.smp));
        else if (p.lng && p.lat) parts.push('lng=' + p.lng + '&lat=' + p.lat);
        else return err(400, 'Necesitás codigo_calle+altura, smp, o lng+lat');
        ['ib','ft','ph','pt','aprox'].forEach(function(f) { if (p[f] !== undefined) parts.push(f); });
        url = 'https://epok.buenosaires.gob.ar/catastro/parcela/?' + parts.join('&');
        break;
      }

      // === EPOK Catastro: Geometría ===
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

      // === EPOK Catastro: Índice SMP ===
      case 'smp': {
        if (p.seccion && !validateSeccion(p.seccion)) return err(400, 'Formato de "seccion" invalido');
        if (p.manzana && !validateSeccion(p.manzana)) return err(400, 'Formato de "manzana" invalido');
        if (p.parcela && !validateSeccion(p.parcela)) return err(400, 'Formato de "parcela" invalido');
        if (p.srid && !validateSrid(p.srid)) return err(400, 'SRID invalido');
        const path = [p.seccion, p.manzana, p.parcela].filter(Boolean).join('/');
        url = 'https://epok.buenosaires.gob.ar/catastro/smp/' + path + '/' + (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // === EPOK Catastro: Partida Matriz ===
      case 'pm': {
        if (!p.pm) return err(400, 'Falta "pm"');
        if (!validateNumeric(p.pm)) return err(400, 'El parametro "pm" debe ser numerico');
        if (p.srid && !validateSrid(p.srid)) return err(400, 'SRID invalido');
        url = 'https://epok.buenosaires.gob.ar/catastro/pm/' + p.pm + '/' + (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // === EPOK CUR3D: Mixtura de usos ===
      case 'mixtura': {
        if (!p.smp) return err(400, 'Falta "smp"');
        if (!validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        url = 'https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=' + enc(p.smp);
        break;
      }

      // === EPOK CUR3D: Sección edificabilidad ===
      case 'edificabilidad': {
        if (!p.smp) return err(400, 'Falta "smp"');
        if (!validateSmp(p.smp)) return err(400, 'Formato de SMP invalido');
        url = 'https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=' + enc(p.smp);
        break;
      }

      // === EPOK CUR3D: Categorías de usos ===
      case 'categorias': {
        url = 'https://epok.buenosaires.gob.ar/cur3d/categorias/';
        break;
      }

      // === EPOK CUR3D: Rubros ===
      case 'rubros': {
        if (p.mixtura && !validateNumeric(p.mixtura)) return err(400, 'El parametro "mixtura" debe ser numerico');
        if (p.categoria && !validateTextLength(p.categoria)) return err(400, 'El parametro "categoria" es demasiado largo');
        const parts = [];
        if (p.categoria) parts.push('categoria=' + p.categoria);
        if (p.mixtura) parts.push('mixtura=' + p.mixtura);
        url = 'https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?' + parts.join('&');
        break;
      }

      // === EPOK CUR3D: Referencias ===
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

      // === EPOK General: Buscar ===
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

      // === EPOK General: getCategorias ===
      case 'getCategorias': {
        url = 'https://epok.buenosaires.gob.ar/getCategorias';
        break;
      }

      // === EPOK General: getObjectContent ===
      case 'getObjectContent': {
        if (!p.id) return err(400, 'Falta "id"');
        url = 'https://epok.buenosaires.gob.ar/getObjectContent?id=' + enc(p.id);
        break;
      }

      // === EPOK General: reverseGeocoderLugares ===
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

      default:
        return err(404, 'Endpoint "' + action + '" no encontrado');
    }

    let result;
    try {
      result = await fetchRemote(url, extraHeaders, allowSelfSigned);
    } catch (fetchError) {
      if (action === 'callejero') {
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
      throw fetchError;
    }
    const response = {
      statusCode: result.status,
      headers: action === 'callejero' ? Object.assign({}, CORS, CALLEJERO_CACHE_HEADERS) : CORS,
      body: result.body,
    };
    logRequest(event, {
      action,
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
      cache: action === 'callejero' ? 'cdn-300s' : null,
    });
    return response;

  } catch (e) {
    const response = { statusCode: 502, headers: CORS, body: JSON.stringify({ error: 'Error al procesar la solicitud. Intente nuevamente.' }) };
    logRequest(event, {
      action,
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
      note: e.message,
    });
    return response;
  }
};
