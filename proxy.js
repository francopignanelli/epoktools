const https = require('https');

function fetchRemote(targetUrl, extraHeaders, allowSelfSigned) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: 'GET',
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, */*',
      }, extraHeaders || {}),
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
};

function enc(v) { return encodeURIComponent(v); }
function err(code, msg) { return { statusCode: code, headers: CORS, body: JSON.stringify({ error: msg }) }; }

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

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  const p = event.queryStringParameters || {};
  const action = (event.path || '').replace('/.netlify/functions/proxy/', '').replace('/api/', '');

  try {
    let url;
    let extraHeaders = null;
    let allowSelfSigned = false;

    switch (action) {

      // === Geocoder (same as wizard) ===
      case 'geocoder': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        url = GCBA_ENDPOINTS.geocoder + '/direcciones/geocoder?direccion=' + enc(p.direccion);
        extraHeaders = { 'client_secret': GCBA_CREDENTIALS.geocoder.clientSecret, 'client_id': GCBA_CREDENTIALS.geocoder.clientId };
        allowSelfSigned = true;
        break;
      }

      // === Callejero (street lookup) ===
      case 'callejero': {
        if (!p.calle) return err(400, 'Falta "calle"');
        url = GCBA_ENDPOINTS.callejero + '/calles/nombre?calle=' + enc(p.calle);
        extraHeaders = { 'client_secret': GCBA_CREDENTIALS.callejero.clientSecret, 'client_id': GCBA_CREDENTIALS.callejero.clientId };
        allowSelfSigned = true;
        break;
      }

      // === USIG: Normalizar dirección ===
      case 'normalizar': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        const qs = new URLSearchParams({ direccion: p.direccion, geocodificar: 'true', srid: '4326' });
        if (p.maxOptions) qs.set('maxOptions', p.maxOptions);
        url = 'https://servicios.usig.buenosaires.gob.ar/normalizar/?' + qs;
        break;
      }

      // === EPOK Catastro: Datos de parcela ===
      case 'parcela': {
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
        const path = [p.seccion, p.manzana, p.parcela].filter(Boolean).join('/');
        url = 'https://epok.buenosaires.gob.ar/catastro/smp/' + path + '/' + (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // === EPOK Catastro: Partida Matriz ===
      case 'pm': {
        if (!p.pm) return err(400, 'Falta "pm"');
        url = 'https://epok.buenosaires.gob.ar/catastro/pm/' + p.pm + '/' + (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // === EPOK CUR3D: Mixtura de usos ===
      case 'mixtura': {
        if (!p.smp) return err(400, 'Falta "smp"');
        url = 'https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=' + enc(p.smp);
        break;
      }

      // === EPOK CUR3D: Sección edificabilidad ===
      case 'edificabilidad': {
        if (!p.smp) return err(400, 'Falta "smp"');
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
        const parts = [];
        if (p.categoria) parts.push('categoria=' + p.categoria);
        if (p.mixtura) parts.push('mixtura=' + p.mixtura);
        url = 'https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?' + parts.join('&');
        break;
      }

      // === EPOK CUR3D: Referencias ===
      case 'referencias': {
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
        const qs = new URLSearchParams();
        ['x','y','categorias','srid','radio'].forEach(function(k) { if (p[k]) qs.set(k, p[k]); });
        url = 'https://epok.buenosaires.gob.ar/reverseGeocoderLugares?' + qs;
        break;
      }

      default:
        return err(404, 'Endpoint "' + action + '" no encontrado');
    }

    const result = await fetchRemote(url, extraHeaders, allowSelfSigned);
    return { statusCode: result.status, headers: CORS, body: result.body };

  } catch (e) {
    return { statusCode: 502, headers: CORS, body: JSON.stringify({ error: 'Error al procesar la solicitud. Intente nuevamente.' }) };
  }
};
