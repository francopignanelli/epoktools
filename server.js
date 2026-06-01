const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = 3456;
const PUBLIC_DIR = path.join(__dirname, 'public');
const ENV_FILE = path.join(__dirname, '.env');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function loadDotEnv() {
  if (!fs.existsSync(ENV_FILE)) return;
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eq = trimmed.indexOf('=');
    if (eq === -1) return;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (!key || process.env[key] !== undefined) return;
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  });
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

function requireAnyEnv(names) {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  throw new Error(`Falta alguna de estas variables de entorno: ${names.join(', ')}`);
}

loadDotEnv();

const GCBA_CREDENTIALS = {
  callejero: {
    clientId: requireAnyEnv(['CALLEJERO_PRD_CLIENT_ID', 'CALLEJERO_CLIENT_ID']),
    clientSecret: requireAnyEnv(['CALLEJERO_PRD_CLIENT_SECRET', 'CALLEJERO_CLIENT_SECRET']),
  },
  geocoder: {
    clientId: requireAnyEnv(['GEOCODER_HML_CLIENT_ID', 'GEOCODER_CLIENT_ID']),
    clientSecret: requireAnyEnv(['GEOCODER_HML_CLIENT_SECRET', 'GEOCODER_CLIENT_SECRET']),
  },
};

const GCBA_ENDPOINTS = {
  callejero: process.env.CALLEJERO_PRD_BASE_URL || 'https://datosabiertos-callejeros-apis.buenosaires.gob.ar:443',
  geocoder: process.env.GEOCODER_HML_BASE_URL || 'https://callejero-api-hml.gcba.gob.ar:443',
};

// ===== Remote fetch =====
function fetchRemote(targetUrl, extraHeaders = {}, allowSelfSigned = false) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const agent = new https.Agent({
      keepAlive: true,
      rejectUnauthorized: !allowSelfSigned,
      servername: parsed.hostname,
    });
    const options = {
      hostname: parsed.hostname, port: parsed.port || 443,
      path: parsed.pathname + parsed.search, method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, */*',
        'Host': parsed.host,
        ...extraHeaders,
      },
      agent,
      servername: parsed.hostname,
      rejectUnauthorized: !allowSelfSigned,
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Timeout')); });
    req.end();
  });
}

function enc(v) { return encodeURIComponent(v); }

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
};

function jsonResp(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    ...SECURITY_HEADERS,
  });
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
}

function serveStaticFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      res.end(err.code === 'ENOENT' ? 'Not found' : 'Error');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...SECURITY_HEADERS,
    });
    res.end(content);
  });
}

// ===== Route handlers =====
const routes = {

  '/api/normalizar': (p) => {
    if (!p.direccion) return null;
    const qs = new URLSearchParams({ direccion: p.direccion, geocodificar: 'true', srid: '4326' });
    if (p.maxOptions) qs.set('maxOptions', p.maxOptions);
    return `https://servicios.usig.buenosaires.gob.ar/normalizar/?${qs}`;
  },

  '/api/parcela': (p) => {
    const parts = [];
    if (p.codigo_calle && p.altura) parts.push(`codigo_calle=${p.codigo_calle}&altura=${p.altura}`);
    else if (p.smp) parts.push(`smp=${enc(p.smp)}`);
    else if (p.lng && p.lat) parts.push(`lng=${p.lng}&lat=${p.lat}`);
    else return null;
    ['ib','ft','ph','pt','aprox'].forEach(f => { if (p[f] !== undefined) parts.push(f); });
    return `https://epok.buenosaires.gob.ar/catastro/parcela/?${parts.join('&')}`;
  },

  '/api/geometria': (p) => {
    const parts = [];
    if (p.smp) parts.push(`smp=${enc(p.smp)}`);
    else if (p.sm) parts.push(`sm=${enc(p.sm)}`);
    else return null;
    if (p.srid) parts.push(`srid=${p.srid}`);
    return `https://epok.buenosaires.gob.ar/catastro/geometria/?${parts.join('&')}`;
  },

  '/api/smp': (p) => {
    const path = [p.seccion, p.manzana, p.parcela].filter(Boolean).join('/');
    return `https://epok.buenosaires.gob.ar/catastro/smp/${path}/${p.srid ? '?srid='+p.srid : ''}`;
  },

  '/api/pm': (p) => {
    if (!p.pm) return null;
    return `https://epok.buenosaires.gob.ar/catastro/pm/${p.pm}/${p.srid ? '?srid='+p.srid : ''}`;
  },

  '/api/mixtura': (p) => {
    if (!p.smp) return null;
    return `https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=${enc(p.smp)}`;
  },

  '/api/edificabilidad': (p) => {
    if (!p.smp) return null;
    return `https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=${enc(p.smp)}`;
  },

  '/api/categorias': () => {
    return `https://epok.buenosaires.gob.ar/cur3d/categorias/`;
  },

  '/api/rubros': (p) => {
    const parts = [];
    if (p.categoria) parts.push(`categoria=${p.categoria}`);
    if (p.mixtura) parts.push(`mixtura=${p.mixtura}`);
    return `https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?${parts.join('&')}`;
  },

  '/api/referencias': (p) => {
    const parts = [];
    if (p.categoria) parts.push(`categoria=${p.categoria}`);
    if (p.mixtura) parts.push(`mixtura=${p.mixtura}`);
    if (p.rubro) parts.push(`rubro=${p.rubro}`);
    return `https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/referencias/?${parts.join('&')}`;
  },

  '/api/buscar': (p) => {
    if (!p.texto) return null;
    const qs = new URLSearchParams({ texto: p.texto });
    if (p.categoria) qs.set('categoria', p.categoria);
    if (p.start) qs.set('start', p.start);
    if (p.limit) qs.set('limit', p.limit);
    return `https://epok.buenosaires.gob.ar/buscar?${qs}`;
  },

  '/api/getCategorias': () => 'https://epok.buenosaires.gob.ar/getCategorias',

  '/api/getObjectContent': (p) => {
    if (!p.id) return null;
    return `https://epok.buenosaires.gob.ar/getObjectContent?id=${enc(p.id)}`;
  },

  '/api/reverseGeocoderLugares': (p) => {
    const qs = new URLSearchParams();
    ['x','y','categorias','srid','radio'].forEach(k => { if (p[k]) qs.set(k, p[k]); });
    return `https://epok.buenosaires.gob.ar/reverseGeocoderLugares?${qs}`;
  },
};

// ===== HTTP Server =====
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;

  // Serve static files
  if (pathname === '/' || pathname === '/index.html') {
    serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }

  const requestedFile = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (requestedFile.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(requestedFile) && fs.statSync(requestedFile).isFile()) {
    serveStaticFile(res, requestedFile);
    return;
  }

  // API routes — special case: callejero (needs auth headers + self-signed cert)
  if (pathname === '/api/callejero') {
    const calle = parsed.query.calle;
    if (!calle) { jsonResp(res, 400, { error: 'Falta "calle"' }); return; }
    try {
      const targetUrl = `${GCBA_ENDPOINTS.callejero}/calles/nombre?calle=${encodeURIComponent(calle)}`;
      const result = await fetchRemote(targetUrl, {
        'client_secret': GCBA_CREDENTIALS.callejero.clientSecret,
        'client_id': GCBA_CREDENTIALS.callejero.clientId,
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

  // API routes — geocoder (same as wizard uses for dirección → SMP)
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

  // API routes
  const handler = routes[pathname];
  if (handler) {
    try {
      const targetUrl = handler(parsed.query);
      if (!targetUrl) {
        jsonResp(res, 400, { error: 'Parámetros insuficientes' });
        return;
      }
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

  res.writeHead(404);
  res.end('Not found');
});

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
