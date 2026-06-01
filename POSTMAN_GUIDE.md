# Guia para testear MAGO en Postman

## 1. Que estamos testeando

La app usa endpoints propios como `/api/edificabilidad` o `/api/parcela`.
Postman nos permite probar esos endpoints sin usar la pantalla de la app.

El flujo es:

1. Postman llama a `http://localhost:3456/api/...`
2. Tu servidor local recibe esa llamada.
3. El servidor local consulta el servicio externo correspondiente.
4. El servidor devuelve la respuesta a Postman.

Esto confirma si el problema esta en el servicio/API o en la interfaz visual.

## 2. Antes de abrir Postman

La app tiene que estar corriendo en local:

```text
http://localhost:3456
```

Si esa URL no abre en el navegador, Postman tampoco va a poder probar los servicios.

## 3. Importar la coleccion

1. Abrir Postman.
2. Ir a **Import**.
3. Seleccionar el archivo:

```text
postman/MAGO_EPOK_Tools.postman_collection.json
```

4. Postman va a crear una coleccion llamada:

```text
MAGO - EPOK Tools API
```

## 4. Que son las variables

La coleccion usa variables para no repetir datos en cada request.

Ejemplos:

```text
{{baseUrl}} = http://localhost:3456
{{smp}} = 017-001-036D
{{direccion}} = Yatay 22
```

Cuando Postman ve:

```text
{{baseUrl}}/api/edificabilidad?smp={{smp}}
```

en realidad ejecuta:

```text
http://localhost:3456/api/edificabilidad?smp=017-001-036D
```

Importante: las variables no cambian solas solo porque escribas otra direccion, salvo que un test de Postman las actualice.

En esta coleccion, algunas requests ya guardan datos automaticamente:

| Request | Variables que actualiza |
| --- | --- |
| Normalizar direccion | `calle`, `codigoCalle`, `altura`, `x`, `y`, `srid` |
| Geocoder | `smp` |
| Parcela por SMP | `smp`, `seccion`, `manzana`, `parcela`, `pm`, `x`, `y` |
| Parcela por codigo calle y altura | `smp`, `seccion`, `manzana`, `parcela`, `pm`, `x`, `y` |

Por eso, si cambias `direccion`, conviene correr el flujo en orden:

1. **Normalizar direccion**
2. **Parcela por codigo calle y altura**
3. **Edificabilidad**
4. **Mixtura**
5. **Rubros** y **Referencias**, si estas probando usos

## 5. Como correr una prueba

1. Abrir la coleccion.
2. Entrar en la carpeta **Smoke tests - core services**.
3. Abrir, por ejemplo, **Edificabilidad**.
4. Presionar **Send**.
5. Mirar tres cosas:

- **Status**: deberia ser `200 OK`.
- **Body**: es la respuesta JSON del servicio.
- **Test Results**: muestra si pasaron los chequeos automaticos.

## 6. Como correr todas las pruebas juntas

1. Hacer clic derecho en la coleccion.
2. Elegir **Run collection**.
3. Dejar seleccionada la carpeta **Smoke tests - core services**.
4. Presionar **Run**.

Si todo esta bien, la mayoria de tests deben aparecer en verde.

## 7. Como interpretar errores comunes

### Status 200

El servicio respondio bien.

### Status 400

Falta algun parametro o el dato enviado no sirve.

Ejemplo: `/api/parcela` sin `smp`, `codigo_calle + altura`, o `lat + lng`.

### Status 502

El proxy local no pudo obtener una respuesta correcta del servicio externo.
Puede ser un corte del servicio externo, timeout o problema de red.

### Status 301 o 302

El servicio externo esta redireccionando.
En esta app pasa con algunos endpoints opcionales como `buscar` o `getCategorias`.

## 8. Endpoints principales

| Request | Para que sirve |
| --- | --- |
| Normalizar direccion | Convierte una direccion en datos normalizados |
| Callejero | Valida nombre de calle |
| Geocoder | Resuelve direccion a datos catastrales |
| Parcela por SMP | Devuelve datos de una parcela |
| Geometria | Devuelve geometria de la parcela |
| SMP index | Busca por seccion, manzana y parcela |
| Partida matriz | Busca por partida matriz |
| Mixtura | Devuelve nivel de mixtura |
| Edificabilidad | Devuelve datos urbanisticos |
| Categorias de usos | Lista categorias del cuadro de usos |
| Rubros | Lista rubros por categoria y mixtura |
| Referencias | Devuelve restricciones/referencias del rubro |

## 9. Dato importante

Postman no necesita tus credenciales.
Postman llama a tu servidor local, y el servidor local usa las credenciales guardadas en `.env`.

Por eso nunca pegamos las credenciales dentro de Postman.

## 10. Probar URLs originales directas

La carpeta **Original services - direct URLs** no usa tu app local.
Cada request pega directamente al servicio original, por ejemplo:

```text
https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=017-001-036D
```

Esto sirve para comparar:

| Si falla en tu app local pero funciona directo | El problema probablemente esta en tu proxy/app |
| --- | --- |
| Si falla directo y tambien falla en tu app | El problema probablemente esta en el servicio externo o en los parametros |

Hay una diferencia importante:

- Los servicios publicos directos pueden probarse sin credenciales.
- Los servicios **GCBA Callejero** y **GCBA Geocoder** directos necesitan `client_id` y `client_secret`.

Para esos dos, la coleccion trae variables vacias:

```text
callejeroClientId
callejeroClientSecret
geocoderClientId
geocoderClientSecret
```

Si las completas, hacelo solo en tu Postman local.
No exportes ni subas una coleccion con esas variables cargadas.

Si Postman muestra un error de certificado SSL al probar Callejero o Geocoder directo, puede pasar por el certificado del servicio original. En ese caso, para esa prueba puntual, revisa la opcion de Postman **SSL certificate verification**.
