// ============================================================================
// PROXY.JS - Version legacy / simplificada del proxy
// ============================================================================
// Este archivo existe como referencia historica. La app NO lo usa en produccion.
//
// Uso real hoy:
// - Produccion: netlify/functions/proxy.js
// - Desarrollo local simple: server.js
//
// Aun asi conviene entenderlo porque muestra la idea base del proyecto:
// 1. Recibir una accion del frontend
// 2. Traducirla a una URL externa
// 3. Agregar credenciales cuando hace falta
// 4. Reenviar la respuesta al navegador
// ============================================================================

const https = require('https');


// ============================================================================
// fetchRemote(targetUrl, extraHeaders, allowSelfSigned)
// ============================================================================
// Hace una peticion HTTPS saliente.
//
// Parametros:
// - targetUrl: URL completa del servicio remoto.
// - extraHeaders: headers opcionales. Se usan para client_id y client_secret.
// - allowSelfSigned: si es true, permite certificados auto-firmados.
//
// Devuelve:
// - Promise que resuelve con { status, body }.
// ============================================================================
function fetchRemote(targetUrl, extraHeaders, allowSelfSigned) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: 'GET',
      headers: Object.assign(
        {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json, */*',
        },
        extraHeaders || {}
      ),
      rejectUnauthorized: !allowSelfSigned,
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });

    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy();
      reject(new Error('Timeout'));
    });
    req.end();
  });
}


// ============================================================================
// Headers basicos de CORS
// ============================================================================
// Este archivo legacy solo devuelve CORS minimo.
// La version real de produccion agrega mas headers de seguridad.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
};

function enc(v) {
  return encodeURIComponent(v);
}

function err(code, msg) {
  return {
    statusCode: code,
    headers: CORS,
    body: JSON.stringify({ error: msg }),
  };
}


// ============================================================================
// getAnyEnv(names)
// ============================================================================
// Busca la primera variable de entorno disponible dentro de una lista.
//
// Ejemplo:
// getAnyEnv(['GEOCODER_HML_CLIENT_ID', 'GEOCODER_CLIENT_ID'])
//
// Esto permite compatibilidad entre nombres nuevos y viejos de variables.
// ============================================================================
function getAnyEnv(names) {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  throw new Error('Falta alguna de estas variables de entorno: ' + names.join(', '));
}


// ============================================================================
// Credenciales y endpoints remotos
// ============================================================================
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
// exports.handler(event)
// ============================================================================
// Es la firma que espera Netlify para ejecutar una funcion serverless.
//
// event.path:
// - "/.netlify/functions/proxy/parcela"
// - "/api/parcela"
//
// event.queryStringParameters:
// - Objeto con los parametros del query string.
// ============================================================================
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }

  const p = event.queryStringParameters || {};
  const action = (event.path || '')
    .replace('/.netlify/functions/proxy/', '')
    .replace('/api/', '');

  try {
    let url;
    let extraHeaders = null;
    let allowSelfSigned = false;

    switch (action) {
      // ----------------------------------------------------------------------
      // geocoder(direccion)
      // ----------------------------------------------------------------------
      // Intenta resolver direccion -> SMP directamente.
      case 'geocoder': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        url = GCBA_ENDPOINTS.geocoder + '/direcciones/geocoder?direccion=' + enc(p.direccion);
        extraHeaders = {
          client_secret: GCBA_CREDENTIALS.geocoder.clientSecret,
          client_id: GCBA_CREDENTIALS.geocoder.clientId,
        };
        allowSelfSigned = true;
        break;
      }

      // ----------------------------------------------------------------------
      // callejero(calle)
      // ----------------------------------------------------------------------
      // Busca una calle por nombre y devuelve rangos de altura.
      case 'callejero': {
        if (!p.calle) return err(400, 'Falta "calle"');
        url = GCBA_ENDPOINTS.callejero + '/calles/nombre?calle=' + enc(p.calle);
        extraHeaders = {
          client_secret: GCBA_CREDENTIALS.callejero.clientSecret,
          client_id: GCBA_CREDENTIALS.callejero.clientId,
        };
        allowSelfSigned = true;
        break;
      }

      // ----------------------------------------------------------------------
      // normalizar(direccion, maxOptions?)
      // ----------------------------------------------------------------------
      // Servicio publico de USIG.
      case 'normalizar': {
        if (!p.direccion) return err(400, 'Falta "direccion"');
        const qs = new URLSearchParams({
          direccion: p.direccion,
          geocodificar: 'true',
          srid: '4326',
        });
        if (p.maxOptions) qs.set('maxOptions', p.maxOptions);
        url = 'https://servicios.usig.buenosaires.gob.ar/normalizar/?' + qs;
        break;
      }

      // ----------------------------------------------------------------------
      // parcela()
      // ----------------------------------------------------------------------
      // Formas validas:
      // - codigo_calle + altura
      // - smp
      // - lng + lat
      case 'parcela': {
        const parts = [];
        if (p.codigo_calle && p.altura) {
          parts.push('codigo_calle=' + p.codigo_calle + '&altura=' + p.altura);
        } else if (p.smp) {
          parts.push('smp=' + enc(p.smp));
        } else if (p.lng && p.lat) {
          parts.push('lng=' + p.lng + '&lat=' + p.lat);
        } else {
          return err(400, 'Necesitas codigo_calle+altura, smp, o lng+lat');
        }

        // Flags opcionales del servicio catastral.
        ['ib', 'ft', 'ph', 'pt', 'aprox'].forEach(function (flag) {
          if (p[flag] !== undefined) parts.push(flag);
        });

        url = 'https://epok.buenosaires.gob.ar/catastro/parcela/?' + parts.join('&');
        break;
      }

      // ----------------------------------------------------------------------
      // geometria(smp|sm, srid?)
      // ----------------------------------------------------------------------
      case 'geometria': {
        const parts = [];
        if (p.smp) parts.push('smp=' + enc(p.smp));
        else if (p.sm) parts.push('sm=' + enc(p.sm));
        else return err(400, 'Falta "smp" o "sm"');

        if (p.srid) parts.push('srid=' + p.srid);
        url = 'https://epok.buenosaires.gob.ar/catastro/geometria/?' + parts.join('&');
        break;
      }

      // ----------------------------------------------------------------------
      // smp(seccion, manzana, parcela, srid?)
      // ----------------------------------------------------------------------
      case 'smp': {
        const path = [p.seccion, p.manzana, p.parcela].filter(Boolean).join('/');
        url =
          'https://epok.buenosaires.gob.ar/catastro/smp/' +
          path +
          '/' +
          (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // ----------------------------------------------------------------------
      // pm(pm, srid?)
      // ----------------------------------------------------------------------
      case 'pm': {
        if (!p.pm) return err(400, 'Falta "pm"');
        url =
          'https://epok.buenosaires.gob.ar/catastro/pm/' +
          p.pm +
          '/' +
          (p.srid ? '?srid=' + p.srid : '');
        break;
      }

      // ----------------------------------------------------------------------
      // mixtura(smp)
      // ----------------------------------------------------------------------
      case 'mixtura': {
        if (!p.smp) return err(400, 'Falta "smp"');
        url = 'https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=' + enc(p.smp);
        break;
      }

      // ----------------------------------------------------------------------
      // edificabilidad(smp)
      // ----------------------------------------------------------------------
      case 'edificabilidad': {
        if (!p.smp) return err(400, 'Falta "smp"');
        url =
          'https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=' +
          enc(p.smp);
        break;
      }

      // ----------------------------------------------------------------------
      // categorias()
      // ----------------------------------------------------------------------
      case 'categorias': {
        url = 'https://epok.buenosaires.gob.ar/cur3d/categorias/';
        break;
      }

      // ----------------------------------------------------------------------
      // rubros(categoria?, mixtura?)
      // ----------------------------------------------------------------------
      case 'rubros': {
        const parts = [];
        if (p.categoria) parts.push('categoria=' + p.categoria);
        if (p.mixtura) parts.push('mixtura=' + p.mixtura);
        url =
          'https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?' +
          parts.join('&');
        break;
      }

      // ----------------------------------------------------------------------
      // referencias(categoria?, mixtura?, rubro?)
      // ----------------------------------------------------------------------
      case 'referencias': {
        const parts = [];
        if (p.categoria) parts.push('categoria=' + p.categoria);
        if (p.mixtura) parts.push('mixtura=' + p.mixtura);
        if (p.rubro) parts.push('rubro=' + p.rubro);
        url =
          'https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/referencias/?' +
          parts.join('&');
        break;
      }

      // ----------------------------------------------------------------------
      // buscar(texto, categoria?, start?, limit?)
      // ----------------------------------------------------------------------
      case 'buscar': {
        if (!p.texto) return err(400, 'Falta "texto"');
        const qs = new URLSearchParams({ texto: p.texto });
        if (p.categoria) qs.set('categoria', p.categoria);
        if (p.start) qs.set('start', p.start);
        if (p.limit) qs.set('limit', p.limit);
        url = 'https://epok.buenosaires.gob.ar/buscar?' + qs;
        break;
      }

      // ----------------------------------------------------------------------
      // getCategorias()
      // ----------------------------------------------------------------------
      case 'getCategorias': {
        url = 'https://epok.buenosaires.gob.ar/getCategorias';
        break;
      }

      // ----------------------------------------------------------------------
      // getObjectContent(id)
      // ----------------------------------------------------------------------
      case 'getObjectContent': {
        if (!p.id) return err(400, 'Falta "id"');
        url = 'https://epok.buenosaires.gob.ar/getObjectContent?id=' + enc(p.id);
        break;
      }

      // ----------------------------------------------------------------------
      // reverseGeocoderLugares(x?, y?, categorias?, srid?, radio?)
      // ----------------------------------------------------------------------
      case 'reverseGeocoderLugares': {
        const qs = new URLSearchParams();
        ['x', 'y', 'categorias', 'srid', 'radio'].forEach(function (k) {
          if (p[k]) qs.set(k, p[k]);
        });
        url = 'https://epok.buenosaires.gob.ar/reverseGeocoderLugares?' + qs;
        break;
      }

      default:
        return err(404, 'Endpoint "' + action + '" no encontrado');
    }

    const result = await fetchRemote(url, extraHeaders, allowSelfSigned);
    return {
      statusCode: result.status,
      headers: CORS,
      body: result.body,
    };
  } catch (e) {
    return {
      statusCode: 502,
      headers: CORS,
      body: JSON.stringify({
        error: 'Error al procesar la solicitud. Intente nuevamente.',
      }),
    };
  }
};
