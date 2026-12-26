{
const { money, parsePrice, normCode, fold, search, readList, writeList, total, units, profit, periodStart, moveStock, parseStock } = Logic;
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

// ---------- Datos ----------
// Productos y ventas: base del artefacto si la página corre dentro de Claude, si no IndexedDB en el teléfono.
// La venta en curso siempre queda en localStorage.
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
let products = new Map(), sales = new Map(), cart = read('cart', []), ready = false, db = null, idb = null;
const maps = () => ({ products, sales });
const saveCart = () => save('cart', cart);

const byCode = code => code ? [...products.values()].find(p => p.code === code) : undefined;
const notice = t => { $('notice').textContent = t; $('notice').hidden = !t; };

const asProduct = (id, v) => ({ id, code: String(v.code ?? ''), name: String(v.name ?? ''), price: Number(v.price) || 0,
  cost: v.cost == null ? null : Number(v.cost) || 0, stock: v.stock == null ? null : Math.trunc(Number(v.stock)) || 0 });
const asSale = (id, v) => ({ id, at: Number(v.at) || 0, items: (Array.isArray(v.items) ? v.items : []).map(l => ({
  pid: String(l.pid ?? ''), name: String(l.name ?? ''), price: Number(l.price) || 0, cost: l.cost == null ? null : Number(l.cost) || 0, qty: Number(l.qty) || 0 })) });
const put = (store, v) => ({ store, id: v.id, v }), del = (store, id) => ({ store, id, v: null });
const apply = o => o.v ? maps()[o.store].set(o.id, o.v) : maps()[o.store].delete(o.id);

function openIdb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('precios', 1);
    r.onupgradeneeded = () => { for (const n of ['products', 'sales']) r.result.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
const idbAll = n => new Promise((ok, no) => { const r = idb.transaction(n).objectStore(n).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

async function sendDoc(o) {
  const ref = db.doc(o.store + '/' + o.id);
  for (let n = 0; ; n++) {
    try {
      if (o.v) { const { id, ...body } = o.v; await ref.set(body); } else await ref.delete();
      return apply(o);
    } catch (e) {
      if (n > 3 || !['unavailable', 'resource_exhausted'].includes(e.code)) throw e;
      await new Promise(r => setTimeout(r, 800 * 2 ** n + Math.random() * 400));
    }
  }
}
// En el teléfono se guarda todo o nada. En línea va primero la operación 0: si falla no se hace el resto;
// si falla alguna posterior, se devuelve en la lista para avisar.
async function commit(ops, onStep) {
  if (!db) {
    await new Promise((ok, no) => {
      const t = idb.transaction(['products', 'sales'], 'readwrite');
      t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error);
      for (const o of ops) o.v ? t.objectStore(o.store).put(o.v) : t.objectStore(o.store).delete(o.id);
    });
    ops.forEach(apply);
    return [];
  }
  const failed = [];
  await sendDoc(ops[0]);
  for (let i = 1; i < ops.length; i += 5) {
    await Promise.all(ops.slice(i, i + 5).map(o => sendDoc(o).catch(() => failed.push(o))));
    onStep?.(Math.min(i + 5, ops.length));
  }
  return failed;
}

async function loadData() {
  if (window.claude?.use) {
    notice('Cargando productos…');
    db = await window.claude.use('db').catch(() => null);
  }
  if (!db) {
    try {
      idb = await openIdb();
      products = new Map((await idbAll('products')).map(p => [p.id, asProduct(p.id, p)]));
      sales = new Map((await idbAll('sales')).map(v => [v.id, asSale(v.id, v)]));
      // La primera versión guardaba los productos en localStorage.
      const old = read('products', []);
      if (old.length && !products.size) await commit(old.map(p => put('products', asProduct(p.id, p))));
      if (old.length) localStorage.removeItem('products');
    } catch { return notice('Este navegador no deja guardar datos. Si estás en modo privado, abrí la app en modo normal.'); }
    ready = true;
    const ios = /iPhone|iPad/.test(navigator.userAgent), installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    notice(window.claude?.use ? 'Los datos se guardan sólo en este navegador.'
      : ios && !installed ? 'Instalala antes de cargar productos: en Safari tocá Compartir y después Agregar a inicio.' : '');
    navigator.storage?.persist?.().catch(() => {});
    syncCart(); return render();
  }
  const slow = setTimeout(() => notice('No se pudieron cargar los datos todavía. Revisá la conexión.'), 10000);
  const lost = () => { clearTimeout(slow); ready = false; notice('Se cortó la conexión con los datos. Volvé a abrir la app.'); };
  const got = { products: false, sales: false };
  const listen = (store, as) => db.collection(store).onSnapshot(snap => {
    const m = new Map(snap.docs.map(d => [d.id, as(d.id, d.data())]));
    if (store === 'products') products = m; else sales = m;
    if (!snap.metadata.fromCache) got[store] = true;
    if (!ready && got.products && got.sales) { ready = true; clearTimeout(slow); notice(''); }
    syncCart(); render();
  }, lost);
  listen('products', asProduct); listen('sales', asSale);
}

// ---------- Venta ----------
function syncCart() {
  for (const l of cart) { const p = products.get(l.pid); if (p) { l.name = p.name; l.price = p.price; l.cost = p.cost; } }
  saveCart();
}
function addToCart(p) {
  const line = cart.find(l => l.pid === p.id);
  if (line) { line.qty++; cart = [line, ...cart.filter(l => l !== line)]; }
  else cart.unshift({ pid: p.id, name: p.name, price: p.price, cost: p.cost, qty: 1 });
  saveCart(); renderSale();
}
function setQty(line, qty) {
  if (qty < 1) {
    const before = cart;
    cart = cart.filter(l => l !== line);
    toast('Se quitó ' + line.name, () => { cart = before; saveCart(); renderSale(); });
  } else line.qty = qty;
  saveCart(); renderSale();
}

// Suma o resta stock según el valor actual, así un cambio hecho en el medio no se pisa.
const stockOps = (lines, sign) => moveStock(products, lines, sign).map(p => put('products', p));
let busy = false;
async function run(task) {
  if (busy) return;
  busy = true;
  try { await task(); } catch { toast('No se pudo guardar. Probá de nuevo.'); }
  busy = false; syncCart(); render();
}
const warnStock = failed => failed.length > 0 && !toast('No se pudo actualizar el stock de: ' + failed.map(o => o.v.name).join(', ') + '. Corregilo en Productos.');

$('finish').onclick = () => run(async () => {
  if (!cart.length || !ready) return;
  const lines = cart.map(({ pid, name, price, cost, qty }) => ({ pid, name, price, cost: cost ?? null, qty }));
  const sale = { id: 'v' + newId().slice(1), at: Date.now(), items: lines };
  const failed = await commit([put('sales', sale), ...stockOps(lines, -1)]);
  cart = []; saveCart();
  const short = lines.map(l => products.get(l.pid)).filter(p => p && p.stock != null && p.stock < 0).map(p => p.name);
  if (warnStock(failed)) return;
  toast(`Venta finalizada: ${money(total(lines))}` + (short.length ? `. Vendiste más que el stock de ${short.join(', ')}` : ''), () => run(async () => {
    await commit([del('sales', sale.id), ...stockOps(lines, 1)]);
    // Si ya empezó otra venta, no se pisa: la anulada sólo devuelve el stock.
    if (!cart.length) cart = lines;
  }));
});

// ---------- Pantallas ----------
let shown = 100;
const itemButton = (name, sub, price, onclick, low = false) =>
  el('button', { className: 'item', onclick }, el('span', {}, name, el('small', { textContent: sub, className: low ? 'low' : '' })), el('b', { textContent: money(price) }));

const productSub = p => (p.code || 'Sin código') + (p.stock == null ? '' : p.stock > 0 ? ` · Stock ${p.stock}` : p.stock ? ` · Stock ${p.stock}, revisalo` : ' · Sin stock');
const productItem = (p, onclick) => itemButton(p.name, productSub(p), p.price, onclick, p.stock != null && p.stock <= 0);
function lineSub(l) {
  const stock = products.get(l.pid)?.stock, base = l.qty > 1 ? `${l.qty} × ${money(l.price)}` : 'Tocá para editar';
  return stock != null && l.qty > stock ? [`Stock: ${stock}` + (l.qty > 1 ? ` · ${base}` : ''), true] : [base, false];
}
function fit(out, text) {
  out.textContent = text;
  out.style.fontSize = text.length > 10 ? `min(76px, ${Math.floor(200 / text.length)}vw)` : '';
}

function renderSale() {
  const t = total(cart), n = units(cart);
  $('s-total').textContent = money(t); fit($('total'), money(t));
  $('count').textContent = n === 0 ? 'Sin productos' : n === 1 ? '1 producto' : n + ' productos';
  $('clear').hidden = !n; $('finish-bar').hidden = !n || view() !== 'venta';
  $('cart').replaceChildren(...cart.map(l => el('li', {},
    itemButton(l.name, lineSub(l)[0], l.price * l.qty,
      () => products.has(l.pid) ? openEditor({ product: products.get(l.pid) }) : toast('Ese producto ya no está cargado'), lineSub(l)[1]),
    el('div', { className: 'qty' },
      el('button', { textContent: '−', ariaLabel: `Quitar uno de ${l.name}`, onclick: () => setQty(l, l.qty - 1) }),
      el('output', { textContent: l.qty }),
      el('button', { textContent: '+', ariaLabel: `Sumar uno de ${l.name}`, onclick: () => setQty(l, l.qty + 1) })))));
  renderHits();
}
function renderHits() {
  const q = $('sale-q').value.trim(), hits = q ? search([...products.values()], q).slice(0, 8) : [];
  $('hits').hidden = !q;
  $('hits').replaceChildren(...hits.map(p => el('li', {}, productItem(p, () => pick(p)))));
  if (q && !hits.length) $('hits').append(el('li', {}, el('button', { className: 'item', textContent: `Cargar “${q}” como producto nuevo`, onclick: createFromSearch })));
  $('cart-empty').hidden = cart.length > 0 || !!q;
}
function pick(p) { $('sale-q').value = ''; addToCart(p); }
function createFromSearch() {
  const q = $('sale-q').value.trim(), isCode = /^\d{6,}$/.test(q);
  openEditor({ code: isCode ? normCode(q) : '', name: isCode ? '' : q, after: p => pick(p) });
}
function renderProducts() {
  const q = $('prod-q').value.trim();
  const list = (q ? search([...products.values()], q) : [...products.values()]).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  $('products').replaceChildren(...list.slice(0, shown).map(p => el('li', {}, productItem(p, () => openEditor({ product: p })))));
  $('more').hidden = list.length <= shown;
  $('products-empty').hidden = list.length > 0 || !ready;
  $('pe-title').textContent = q ? 'No hay resultados' : 'Todavía no hay productos';
  $('pe-text').textContent = q ? 'Probá con otra palabra o con el código.' : 'Escaneá un código para cargarlo, tocá Nuevo o importá una lista.';
  $('export').disabled = !products.size;
}

let period = read('period', 'todo'), salesShown = 50;
const saleDate = at => new Date(at).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
function renderSales() {
  const from = periodStart(period), list = [...sales.values()].filter(v => v.at >= from).sort((a, b) => b.at - a.at);
  const lines = list.flatMap(v => v.items), { gain, noCost } = profit(lines);
  $('g-title').textContent = { hoy: 'Ganancia de hoy', mes: 'Ganancia del mes', todo: 'Ganancia acumulada' }[period];
  fit($('gain'), money(gain));
  $('g-sub').textContent = `${list.length === 1 ? '1 venta' : list.length + ' ventas'} por ${money(total(lines))}`;
  $('g-note').hidden = !noCost;
  $('g-note').textContent = `${noCost === 1 ? '1 unidad vendida no tenía' : noCost + ' unidades vendidas no tenían'} costo cargado, así que no suma${noCost === 1 ? '' : 'n'} a la ganancia.`;
  for (const b of $('periods').children) b.ariaPressed = String(b.dataset.p === period);
  $('sales').replaceChildren(...list.slice(0, salesShown).map(v => {
    const g = profit(v.items), n = units(v.items);
    const sub = `${n === 1 ? '1 producto' : n + ' productos'} · Ganancia ${g.noCost === n ? 'sin datos' : money(g.gain)}`;
    return el('li', {}, itemButton(saleDate(v.at), sub, total(v.items), () => openSale(v)));
  }));
  $('sales-more').hidden = list.length <= salesShown;
  $('sales-empty').hidden = list.length > 0 || !ready;
}
$('periods').onclick = e => { const p = e.target.dataset.p; if (p) { period = p; salesShown = 50; save('period', p); renderSales(); } };
$('sales-more').onclick = () => { salesShown += 50; renderSales(); };

let openedSale = null;
function openSale(v) {
  openedSale = v;
  const g = profit(v.items);
  $('d-title').textContent = 'Venta del ' + saleDate(v.at);
  $('d-items').replaceChildren(...v.items.map(l => el('li', {}, el('span', { textContent: `${l.qty} × ${l.name}` }), el('b', { textContent: money(l.price * l.qty) }))));
  $('d-sum').textContent = `Total ${money(total(v.items))} · Ganancia ${money(g.gain)}` + (g.noCost ? ' (falta el costo de algún producto)' : '');
  $('detail').showModal();
}
$('d-close').onclick = () => $('detail').close();
$('d-void').onclick = () => run(async () => {
  const v = openedSale; $('detail').close();
  if (warnStock(await commit([del('sales', v.id), ...stockOps(v.items, 1)]))) return;
  toast('Venta anulada. Los productos volvieron al stock.', () => run(async () => { warnStock(await commit([put('sales', v), ...stockOps(v.items, -1)])); }));
});

function render() { renderSale(); renderProducts(); renderSales(); }

const VIEWS = { venta: 'sale', productos: 'products', ventas: 'sales' };
const view = () => Object.hasOwn(VIEWS, location.hash.slice(1)) ? location.hash.slice(1) : 'venta';
function route() {
  for (const [h, id] of Object.entries(VIEWS)) {
    $('view-' + id).hidden = h !== view();
    if (h === view()) $('tab-' + id).setAttribute('aria-current', 'page'); else $('tab-' + id).removeAttribute('aria-current');
    $('tab-' + id).onclick = () => { location.hash = h; };
  }
  render();
}
addEventListener('hashchange', route);

let toastTimer, undo;
function toast(text, onUndo) {
  const t = $('toast'); clearTimeout(toastTimer);
  $('toast-text').textContent = text; undo = onUndo; $('toast-undo').hidden = !onUndo;
  // Volver a mostrarlo lo deja por encima de los diálogos abiertos.
  if (t.matches(':popover-open')) t.hidePopover();
  t.showPopover();
  toastTimer = setTimeout(() => t.hidePopover(), onUndo ? 7000 : 4000);
}
$('toast-undo').onclick = () => { $('toast').hidePopover(); undo?.(); };

$('clear').onclick = () => {
  const before = cart; cart = []; saveCart(); renderSale();
  toast('Venta vaciada', () => { cart = before; saveCart(); renderSale(); });
};
$('sale-q').oninput = renderHits;
// Enter también sirve para lectores Bluetooth, que escriben el código y mandan Enter.
$('sale-q').onkeydown = e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const q = e.target.value.trim(); if (!q || !ready) return;
  const exact = byCode(normCode(q)), hits = search([...products.values()], q);
  if (exact || hits.length === 1) pick(exact || hits[0]);
  else if (!hits.length) createFromSearch();
};
$('prod-q').oninput = () => { shown = 100; renderProducts(); };
$('more').onclick = () => { shown += 100; renderProducts(); };
$('new').onclick = () => openEditor({});

// ---------- Alta y edición ----------
let editing = null; // { id, after }
function openEditor({ product, code = '', name = '', after }) {
  if (!ready) return toast('Los productos todavía no cargaron');
  editing = { id: product?.id ?? null, after };
  $('e-title').textContent = product ? 'Editar producto' : 'Nuevo producto';
  $('e-code').value = product?.code ?? code;
  $('e-name').value = product?.name ?? name;
  $('e-price').value = product ? money(product.price).slice(2) : '';
  $('e-cost').value = product?.cost != null ? money(product.cost).slice(2) : '';
  $('e-stock').value = product?.stock ?? ''; $('e-in').value = '';
  $('e-in-row').hidden = !product;
  showGain();
  $('e-err').textContent = '';
  $('e-delete').hidden = !product;
  $('editor').showModal();
  const f = product || name ? $('e-price') : $('e-name');
  f.focus(); if (product) f.select();
}
function showGain() {
  const price = parsePrice($('e-price').value), cost = $('e-cost').value.trim() ? parsePrice($('e-cost').value, true) : null;
  $('e-gain').textContent = price && cost != null ? `Ganás ${money(price - cost)} por unidad` : 'Cargá el costo para calcular la ganancia.';
}
$('e-price').oninput = $('e-cost').oninput = showGain;
$('e-form').onsubmit = async e => {
  e.preventDefault();
  if ($('e-save').disabled) return;
  const code = normCode($('e-code').value), name = $('e-name').value.trim(), price = parsePrice($('e-price').value);
  const fail = (t, f) => { $('e-err').textContent = t; $(f).focus(); };
  const dup = byCode(code);
  if (dup && dup.id !== editing.id) return fail(`Ese código ya es de ${dup.name}`, 'e-code');
  if (!name) return fail('Falta el nombre', 'e-name');
  if (price === null) return fail('Escribí un precio mayor a cero, por ejemplo 1.500,50', 'e-price');
  const cost = $('e-cost').value.trim() ? parsePrice($('e-cost').value, true) : null;
  if (cost === null && $('e-cost').value.trim()) return fail('Revisá el costo', 'e-cost');
  let stock = parseStock($('e-stock').value); const entered = parseStock($('e-in').value);
  if (stock === undefined) return fail('El stock tiene que ser un número entero', 'e-stock');
  if (entered === undefined || entered < 0) return fail('Revisá la cantidad que entró', 'e-in');
  if (entered) stock = (stock ?? 0) + entered;
  const p = { id: editing.id ?? newId(), code, name, price, cost, stock }, after = editing.after;
  $('e-save').disabled = true;
  try { await commit([put('products', p)]); }
  catch { return fail('No se pudo guardar. Probá de nuevo.', 'e-price'); }
  finally { $('e-save').disabled = false; }
  $('editor').close(); syncCart(); render();
  if (after) after(p); else toast(`${name}: ${money(price)}`);
};
$('e-cancel').onclick = () => $('editor').close();
$('editor').addEventListener('close', () => { editing = null; if ($('scanner').open) resumeScan(); });
$('e-delete').onclick = async () => {
  const p = products.get(editing.id); if (!p) return $('editor').close();
  try { await commit([del('products', p.id)]); } catch { $('e-err').textContent = 'No se pudo borrar. Probá de nuevo.'; return; }
  $('editor').close(); render();
  toast('Se borró ' + p.name, async () => { try { await commit([put('products', p)]); render(); } catch { toast('No se pudo recuperar ' + p.name); } });
};
$('e-scan').onclick = () => openScanner(code => { $('e-code').value = code; $('scanner').close(); });

// ---------- Importar y guardar copia ----------
$('import').onclick = $('restore').onclick = () => ready ? $('import-file').click() : toast('Los productos todavía no cargaron');
$('import-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const buf = await f.arrayBuffer(); let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  if (/^\s*\{/.test(text)) return restore(text);
  const { items, bad } = readList(text);
  if (!items.length) return toast('No encontré productos. Revisá que las columnas sean código, nombre y precio.');
  // Mismo código (o mismo nombre, si no tiene código) actualiza el producto que ya existe.
  const key = p => p.code ? 'c' + p.code : 'n' + fold(p.name), have = new Map([...products.values()].map(p => [key(p), p.id])), out = new Map();
  for (const it of items) { const k = key(it), id = have.get(k) ?? newId(); have.set(k, id); out.set(id, { cost: null, stock: null, ...products.get(id), ...out.get(id), ...it, id }); }
  $('import').disabled = true;
  try {
    const failed = await commit([...out.values()].map(p => put('products', p)), n => notice(`Importando ${n} de ${out.size}…`));
    if (failed.length) throw failed;
    toast(`${out.size} productos importados` + (bad.length ? `. Sin importar, filas: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '…' : ''}` : ''));
  } catch { toast('La importación se cortó. Podés repetirla: no se duplica nada.'); }
  $('import').disabled = false; notice(''); syncCart(); render();
};
async function restore(text) {
  let d; try { d = JSON.parse(text); } catch { /* se avisa abajo */ }
  if (d?.app !== 'precios' || !Array.isArray(d.products) || !Array.isArray(d.sales)) return toast('Ese archivo no es una copia de esta app.');
  // Si acá ya hay un producto con el mismo código, se actualiza ese y las ventas apuntan a él.
  const ids = new Map(), ops = [], okId = id => /^[\w-]{1,60}$/.test(id);
  for (const r of d.products) {
    if (!r || !okId(r.id)) continue;
    const p = asProduct(r.id, r); p.id = byCode(p.code)?.id ?? r.id;
    ids.set(r.id, p.id); ops.push(put('products', p));
  }
  for (const r of d.sales) if (r && okId(r.id)) {
    const v = asSale(r.id, r); v.items.forEach(l => { l.pid = ids.get(l.pid) ?? l.pid; }); ops.push(put('sales', v));
  }
  if (!ops.length) return toast('La copia está vacía.');
  await run(async () => {
    const failed = await commit(ops, n => notice(`Recuperando ${n} de ${ops.length}…`)).finally(() => notice(''));
    toast(failed.length ? 'La copia no se recuperó completa. Podés repetirla: no se duplica nada.' : `Copia recuperada. Productos: ${d.products.length}. Ventas: ${d.sales.length}.`);
  });
}
async function saveFile(name, ext, type, text) {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const filename = `${name}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${ext}`;
  const file = new File([text], filename, { type });
  if (window.claude?.use) {
    const dl = await window.claude.use('downloads').catch(() => null);
    if (!dl) return toast('Acá no se pueden guardar archivos');
    return dl.save({ filename, data: file }).catch(() => toast('No se guardó el archivo'));
  }
  // En el celular, el menú Compartir permite guardar en Archivos o mandarlo por WhatsApp o mail.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] }))
    return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') toast('No se guardó el archivo'); });
  const a = el('a', { href: URL.createObjectURL(file), download: filename }); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
$('export').onclick = () => saveFile('productos', 'csv', 'text/csv', writeList([...products.values()]));
$('backup').onclick = () => ready ? saveFile('copia-precios', 'json', 'application/json',
  JSON.stringify({ app: 'precios', version: 1, products: [...products.values()], sales: [...sales.values()] })) : toast('Los datos todavía no cargaron');

// ---------- Escáner ----------
const FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39'];
let engine, stream, onCode, paused = true, session = 0, last = '', lastSeen = 0, candidate = '', audio;

function loadEngine() {
  return engine ??= new Promise((ok, no) => {
    const s = el('script', { src: 'vendor/zxing-wasm.js', onload: ok, onerror: no }); document.head.append(s);
  }).then(() => {
    const bin = Uint8Array.from(atob(self.ZXING_WASM), c => c.charCodeAt(0));
    self.ZXING_WASM = null;
    return ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: bin.buffer }, fireImmediately: true });
  }).catch(e => { engine = null; throw e; });
}
async function decode(image) {
  await loadEngine();
  const r = await ZXingWASM.readBarcodes(image, { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 1 });
  return r[0]?.isValid ? normCode(r[0].text) : '';
}
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });

function resumeScan() { paused = false; candidate = ''; lastSeen = performance.now(); }
const say = t => { $('s-msg').textContent = t; };

async function openScanner(handler) {
  onCode = handler; last = ''; paused = false; candidate = '';
  $('s-total').hidden = handler !== saleCode;
  $('s-code').value = ''; $('torch').hidden = true; $('frame').hidden = true;
  say('Abriendo la cámara…');
  $('scanner').showModal(); $('s-close').focus();
  try { audio ??= new AudioContext(); audio.resume(); } catch { /* sin sonido */ }
  const mine = ++session;
  loadEngine().catch(() => {});
  if (!navigator.mediaDevices?.getUserMedia) return say('La cámara no está disponible acá. Usá una foto o escribí el código.');
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (mine !== session) return s.getTracks().forEach(t => t.stop());
    stream = s; $('video').srcObject = s; await $('video').play();
    const track = s.getVideoTracks()[0], caps = track.getCapabilities?.() ?? {};
    if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    $('torch').hidden = !caps.torch; $('torch').ariaPressed = 'false';
    await loadEngine();
    if (mine !== session) return;
    $('frame').hidden = false; say('Apuntá al código de barras');
    loop(mine);
  } catch (e) {
    if (mine !== session) return;
    say(e.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Usá una foto o escribí el código.' : 'No se pudo abrir la cámara. Usá una foto o escribí el código.');
  }
}
async function loop(mine) {
  const v = $('video');
  while (mine === session) {
    if (!paused && v.videoWidth) {
      try {
        // Sólo se lee lo que está dentro del recuadro (con un poco de margen).
        const V = v.getBoundingClientRect(), F = $('frame').getBoundingClientRect();
        const k = Math.max(V.width / v.videoWidth, V.height / v.videoHeight);
        const ox = (V.width - v.videoWidth * k) / 2, oy = (V.height - v.videoHeight * k) / 2;
        const x = Math.max(0, -ox / k), y = Math.max(0, (F.top - V.top - 10 - oy) / k);
        const w = Math.min(v.videoWidth - x, V.width / k), h = Math.min(v.videoHeight - y, (F.height + 20) / k);
        canvas.width = w; canvas.height = h;
        ctx.drawImage(v, x, y, w, h, 0, 0, w, h);
        const code = await decode(ctx.getImageData(0, 0, canvas.width, canvas.height)), now = performance.now();
        if (mine === session && !paused && code) {
          // Dos lecturas iguales seguidas; el mismo código vuelve a contar al sacarlo del recuadro.
          if (code === last && now - lastSeen < 1200) lastSeen = now;
          else if (code === candidate) { last = code; lastSeen = now; candidate = ''; hit(code); }
          else candidate = code;
        }
      } catch { /* cuadro ilegible: seguimos con el próximo */ }
    }
    await new Promise(r => setTimeout(r, 60));
  }
}
function hit(code) {
  navigator.vibrate?.(60);
  if (audio?.state === 'running') {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 1800; g.gain.value = .15; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .09);
  }
  $('frame').classList.add('ok'); setTimeout(() => $('frame').classList.remove('ok'), 350);
  onCode(code);
}
function saleCode(code) {
  const p = byCode(code);
  if (p) { addToCart(p); const l = cart[0]; return say(`${p.name}, ${money(p.price)}${l.qty > 1 ? ` (van ${l.qty})` : ''}${p.stock != null && l.qty > p.stock ? `. Ojo: stock ${p.stock}` : ''}`); }
  paused = true; say('Código nuevo: ' + code);
  openEditor({ code, after: p => { addToCart(p); say(`${p.name}, ${money(p.price)}`); } });
}
function productCode(code) {
  $('scanner').close();
  const p = byCode(code);
  openEditor(p ? { product: p } : { code });
}
$('scan').onclick = () => {
  if (!ready) return toast('Los productos todavía no cargaron');
  if (view() === 'ventas') location.hash = 'venta';
  openScanner(view() === 'productos' ? productCode : saleCode);
};
$('scanner').addEventListener('close', () => {
  session++; paused = true;
  stream?.getTracks().forEach(t => t.stop()); stream = null; $('video').srcObject = null;
});
$('s-close').onclick = () => $('scanner').close();
$('torch').onclick = async () => {
  const on = $('torch').ariaPressed !== 'true';
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); $('torch').ariaPressed = String(on); } catch { $('torch').hidden = true; }
};
$('s-form').onsubmit = e => {
  e.preventDefault();
  const code = normCode($('s-code').value); if (!code) return;
  $('s-code').value = ''; $('s-code').blur(); hit(code);
};
$('s-photo').onclick = () => $('s-file').click();
$('s-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  say('Leyendo la foto…');
  try {
    const img = await createImageBitmap(f), k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = el('canvas', { width: img.width * k, height: img.height * k }), x = c.getContext('2d');
    x.drawImage(img, 0, 0, c.width, c.height);
    const code = await decode(x.getImageData(0, 0, c.width, c.height));
    if (!$('scanner').open) return;
    if (code) hit(code); else say('No se ve un código en la foto. Acercate y probá con más luz.');
  } catch { say('No se pudo leer la foto. Probá de nuevo.'); }
};
// Al volver de otra app, iOS puede cortar la cámara: se cierra en vez de quedar en negro.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && $('scanner').open && stream?.getVideoTracks()[0].readyState === 'ended') $('scanner').close();
});

// ---------- Inicio ----------
// Si se publica una versión nueva con el formulario abierto, no se pierde lo escrito.
const FIELDS = ['e-code', 'e-name', 'e-price', 'e-cost', 'e-stock', 'e-in'];
window.claude?.hot?.snapshot?.(() => $('editor').open ? { draft: { id: editing?.id ?? null, v: FIELDS.map(f => $(f).value) } } : {});
route();
loadData();
{
  const start = d => {
    if (!d?.draft?.v) return;
    const t = setInterval(() => {
      if (!ready) return;
      clearInterval(t); openEditor({ product: products.get(d.draft.id) });
      FIELDS.forEach((f, i) => { $(f).value = d.draft.v[i] ?? ''; }); showGain();
    }, 200);
  };
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data);
}
if (!window.claude && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
