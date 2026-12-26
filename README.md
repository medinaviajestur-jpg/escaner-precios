# Escáner de precios
App web instalable (PWA), sin compilación. Se sirve la carpeta tal cual desde cualquier hosting con HTTPS (la cámara lo exige).
- `logic.js`: precios (en centavos), búsqueda, stock, ganancia y CSV. Prueba: `node tests/logic.test.js`
- `app.js`: pantallas, escáner y guardado. `sw.js`: uso sin internet (subir el número de `CACHE` al cambiar archivos).
- `vendor/`: lector de códigos zxing-wasm 3.1.0.
Fuera de Claude los productos y las ventas se guardan (IndexedDB) en cada teléfono y no se comparten entre equipos.

## Instalar en iPhone
1. En GitHub: Settings → Pages → Deploy from a branch → `main` / root.
2. Abrir la dirección en Safari (iOS 17.5 o posterior) → Compartir → Agregar a inicio.
3. Abrirla desde el ícono y recién ahí cargar productos.
