# Escáner de precios
App web instalable (PWA) para caja: escáner, productos, stock, ventas y ganancia, compartida entre teléfonos. Se sirve tal cual con GitHub Pages desde `main`.

- `app.js`: pantallas y escáner. `logic.js`: precios (en centavos), búsqueda, CSV y ganancia. Prueba: `node tests/logic.test.js`
- `cloud.js`: ingreso, sincronización y usuarios con Firebase (Authentication y Firestore). `config.js`: datos públicos del proyecto.
- `firestore.rules`: permisos. Se pegan en la consola (Firestore → Reglas) reemplazando `EMAIL_DEL_DUEÑO` por el email del primer dueño. No subir ese email al repositorio.
- `sw.js`: uso sin internet. **Subir el número de `CACHE` en cada cambio** para que los teléfonos se actualicen.
- `vendor/`: zxing-wasm 3.1.0 y Firebase 13.5.1. Para rehacer `firebase.js`: `npx esbuild firebase-entry.js --bundle --minify --format=iife --global-name=FB --target=safari17 --outfile=firebase.js`
- `tests/dos-telefonos.manual.js`: dos teléfonos y permisos contra el emulador de Firebase (`firebase emulators:start --project demo-precios`, con las reglas y `dueno@example.com` como dueño) y Playwright.

Requiere iOS 17.5 o posterior.
