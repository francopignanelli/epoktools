# Servicios del proyecto Mago

## GCBA (Gobierno de la Ciudad - con autenticacion)

| URL | Descripcion |
|-----|-------------|
| `https://callejero-api-hml.gcba.gob.ar:443/direcciones/geocoder?direccion={direccion}` | **Geocoder directo.** Convierte una direccion en coordenadas + SMP. Requiere `client_id`/`client_secret`. |
| `https://datosabiertos-callejeros-apis.buenosaires.gob.ar:443/calles/nombre?calle={calle}` | **Callejero.** Busca calles por nombre y devuelve rangos de altura validos. Requiere `client_id`/`client_secret`. |

## USIG (Unidad de Sistemas de Informacion Geografica)

| URL | Descripcion |
|-----|-------------|
| `https://servicios.usig.buenosaires.gob.ar/normalizar/?direccion=...&geocodificar=true&srid=4326` | **Normalizar direccion.** Normaliza y geocodifica una direccion de CABA. |

## EPOK Catastro

| URL | Descripcion |
|-----|-------------|
| `https://epok.buenosaires.gob.ar/catastro/smp/{seccion}/{manzana}/{parcela}/` | **Indice SMP.** Consulta directa por Seccion/Manzana/Parcela. |
| `https://epok.buenosaires.gob.ar/catastro/parcela/?smp=...` | **Datos de parcela.** Devuelve info catastral. Acepta `smp`, `codigo_calle+altura`, o `lng+lat`. |
| `https://epok.buenosaires.gob.ar/catastro/geometria/?smp=...` | **Geometria.** Devuelve los limites/poligono de una parcela por SMP o SM. |
| `https://epok.buenosaires.gob.ar/catastro/pm/{pm}/` | **Partida Matriz.** Consulta datos por numero de partida matriz. |

## EPOK CUR3D (Codigo Urbanistico)

| URL | Descripcion |
|-----|-------------|
| `https://epok.buenosaires.gob.ar/cur3d/mixtura_usos/?smp=...` | **Mixtura de usos.** Devuelve el nivel de mixtura (1-4) para un SMP. |
| `https://epok.buenosaires.gob.ar/cur3d/seccion_edificabilidad/?smp=...` | **Edificabilidad.** Devuelve proteccion patrimonial, altura maxima, FOT, etc. para un SMP. |
| `https://epok.buenosaires.gob.ar/cur3d/categorias/` | **Categorias.** Lista todas las categorias de usos del suelo. |
| `https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/rubros/?categoria=...&mixtura=...` | **Rubros.** Lista rubros permitidos filtrados por categoria y nivel de mixtura. |
| `https://epok.buenosaires.gob.ar/cur3d/cuadrosdeuso/referencias/?categoria=...&mixtura=...&rubro=...` | **Referencias.** Detalle de un rubro especifico dentro de un cuadro de usos. |

## EPOK General

| URL | Descripcion |
|-----|-------------|
| `https://epok.buenosaires.gob.ar/buscar?texto=...` | **Buscador general.** Busca objetos por texto libre, con filtro de categoria opcional. |
| `https://epok.buenosaires.gob.ar/getCategorias` | **Categorias generales.** Lista las categorias disponibles en el buscador general. |
| `https://epok.buenosaires.gob.ar/getObjectContent?id=...` | **Contenido de objeto.** Devuelve el detalle completo de un objeto por su ID. |
| `https://epok.buenosaires.gob.ar/reverseGeocoderLugares?x=...&y=...` | **Geocoder inverso.** Dado un punto (x,y), devuelve lugares cercanos filtrados por categorias y radio. |
