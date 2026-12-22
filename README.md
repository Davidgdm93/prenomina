# Pre nómina

App web instalable que funciona sin conexión.

## Publicar datos

- La fuente es el artefacto privado Pre nómina en Claude (su página y su base de datos). Primero se cambia allí y luego se publica aquí.
- `tools/preparar.mjs` genera `data/datos.json`, siempre cifrado con el código público guardado en `data/codigo-publico.txt`.
- Nunca subir rosters, nóminas, nombres ni perfiles sin cifrar.

## Publicar una versión nueva de la app

Subir el número en `VERSION` (`app.js`) y en `V` (`sw.js`): sin eso, los móviles siguen con la versión guardada.
