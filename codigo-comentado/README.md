# Codigo Comentado de MAGO

Esta carpeta contiene una copia comentada de los archivos fuente que explican la app de punta a punta sin tocar el codigo original.

## Que vas a encontrar aca

| Archivo original | Archivo comentado | Para que sirve |
| --- | --- | --- |
| `package.json` | `codigo-comentado/package.json` | Scripts, dependencias y metadatos del proyecto |
| `netlify.toml` | `codigo-comentado/netlify.toml` | Deploy, redirects y headers de seguridad |
| `.env.example` | `codigo-comentado/.env.example` | Variables de entorno y credenciales requeridas |
| `server.js` | `codigo-comentado/server.js` | Servidor local para desarrollo |
| `proxy.js` | `codigo-comentado/proxy.js` | Proxy legacy / referencia historica |
| `netlify/functions/proxy.js` | `codigo-comentado/netlify/functions/proxy.js` | Proxy real de produccion |
| `public/index.html` | `codigo-comentado/public/index.html` | Frontend completo: HTML + CSS + JavaScript |

## Como esta armada la app

La arquitectura real tiene 4 capas:

1. `public/index.html`
   Contiene toda la interfaz y toda la logica de frontend.

2. `netlify.toml`
   Hace que `/api/...` apunte a la funcion serverless sin exponer la URL interna de Netlify.

3. `netlify/functions/proxy.js`
   Es el backend real de produccion. Valida inputs, agrega credenciales, aplica rate limiting y consulta servicios GCBA.

4. APIs externas
   La app consume servicios de Callejero, Geocoder, USIG, EPOK Catastro y EPOK CUR3D.

## Flujos principales

### 1. Direccion -> SMP

1. El usuario escribe una direccion.
2. El frontend valida calle y altura con `callejero`.
3. Intenta resolver el SMP por `geocoder`.
4. Si `geocoder` no responde o no trae SMP, usa fallback:
   `normalizar -> parcela`.
5. Muestra SMP, barrio, comuna y datos catastrales.

### 2. Edificabilidad

1. Parte de una direccion o de un SMP.
2. Si entra direccion, primero resuelve el SMP.
3. Consulta en paralelo:
   `edificabilidad` y `mixtura`.
4. Renderiza MEMO, MODELBA, distritos y el resto de campos devueltos por CUR3D.

### 3. Usos

1. Parte de direccion o SMP.
2. Resuelve mixtura de la parcela.
3. Carga categorias.
4. Carga rubros segun categoria + mixtura.
5. Consulta referencias del rubro seleccionado.

## Orden recomendado para leer

1. `codigo-comentado/README.md`
2. `codigo-comentado/public/index.html`
3. `codigo-comentado/netlify/functions/proxy.js`
4. `codigo-comentado/netlify.toml`
5. `codigo-comentado/server.js`
6. `codigo-comentado/proxy.js`
7. `codigo-comentado/.env.example`

## Idea general

El frontend hace toda la orquestacion del producto.
El proxy protege credenciales y normaliza el acceso a servicios externos.
No hay base de datos, login ni almacenamiento propio: la app es un cliente inteligente sobre APIs oficiales.
