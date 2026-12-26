{
const { money, parsePrice, normCode, fold, search, readList, writeList, total, units, profit, periodStart, costAt, parseStock } = Logic;
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

// ---------- Datos ----------
// Productos y ventas viven en la base compartida (cloud.js). La venta en curso queda en cada teléfono.
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
let products = new Map(), sales = new Map(), cart = read('cart', []), ready = false, me = null;
const raw = Cloud.raw, isOwner = () => me?.role === 'owner';
const saveCart = () => save('cart', cart);

const byName = (x, y) => x.name.localeCompare(y.name, 'es');
// Categorías vigentes por id. Si se borra una, sus productos quedan sin categoría.
let cats = new Map(), catsOff = false, cat = null; // cat: null = todos, '' = sin categoría
const catOf = p => cats.has(p.cat) ? p.cat : '';
const byCode = code => code ? [...products.values()].find(p => p.code === code) : undefined;
const notice = t => { $('notice').textContent = t; $('notice').hidden = !t; };

const asProduct = (id, v) => ({ id, code: String(v.code ?? ''), name: String(v.name ?? ''), cat: String(v.cat ?? ''), price: Math.round(Number(v.price)) || 0,
  cost: v.cost == null ? null : Math.round(Number(v.cost)) || 0, stock: v.stock == null ? null : Math.trunc(Number(v.stock)) || 0 });
const asSale = (id, v) => ({ id, at: Math.trunc(Number(v.at)) || 0, by: String(v.by ?? ''), byName: String(v.byName ?? ''), items: (Array.isArray(v.items) ? v.items : []).map(l => ({
  pid: String(l.pid ?? ''), name: String(l.name ?? ''), price: Number(l.price) || 0, cost: l.cost == null ? null : Number(l.cost) || 0, qty: Number(l.qty) || 0 })) });

function buildProducts() {
  products = new Map();
  for (const [id, v] of raw.products) if (!v.deleted) products.set(id, asProduct(id, { ...v, cost: raw.costs.get(id)?.cost }));
}
// El vendedor no conoce los costos: la ganancia se calcula acá, con el costo que regía al momento de cada venta.
function buildSales() {
  sales = new Map();
  for (const [id, v] of raw.sales) {
    if (v.voided) continue;
    const s = asSale(id, v), fixed = raw.saleCosts.get(id)?.costs;
    s.items.forEach((l, i) => { l.cost = fixed ? fixed[i] ?? null : costAt(raw.costs.get(l.pid)?.hist, s.at); });
    sales.set(id, s);
  }
}
function buildCats() {
  cats = new Map([...raw.categories].filter(([, v]) => !v.deleted).map(([id, v]) => [id, { id, name: String(v.name ?? '') }]).sort((x, y) => byName(x[1], y[1])));
  if (cat && !cats.has(cat)) cat = null;
}
let dirty = null;
function changed(store) {
  if (!dirty) { dirty = new Set(); setTimeout(refresh); }
  dirty.add(store);
}
function refresh() {
  const d = dirty; dirty = null;
  if (!d) return;
  if (d.has('categories')) buildCats();
  if (d.has('products') || d.has('costs')) buildProducts();
  if (d.has('sales') || d.has('costs') || d.has('saleCosts')) buildSales();
  if (ready) syncCart();
  render();
}

// Operaciones para guardar un producto. Si ya existía sólo se mandan los campos que cambiaron, así dos teléfonos no se pisan.
// stock: número o null para fijarlo, Cloud.increment(n) para sumar, undefined para no tocarlo.
function productOps(p, old, stock) {
  const ops = [];
  if (!old) ops.push({ store: 'products', id: p.id, mode: 'set', data: { code: p.code, name: p.name, price: p.price, stock: stock ?? null, deleted: false, ...(p.cat && { cat: p.cat }) } });
  else {
    const data = {};
    for (const k of ['code', 'name', 'price']) if (p[k] !== old[k]) data[k] = p[k];
    if (p.cat !== undefined && p.cat !== old.cat) data.cat = p.cat;
    if (stock !== undefined) data.stock = stock;
    if (Object.keys(data).length) ops.push({ store: 'products', id: p.id, mode: 'update', data });
  }
  if ((p.cost ?? null) !== (old?.cost ?? null)) ops.push({ store: 'costs', id: p.id, mode: 'merge', data: { cost: p.cost, hist: Cloud.append({ at: Date.now(), cost: p.cost }) } });
  return ops;
}
function stockOps(lines, sign, extra = {}) {
  const move = new Map();
  for (const l of lines) if (products.get(l.pid)?.stock != null) move.set(l.pid, (move.get(l.pid) ?? 0) + sign * l.qty);
  return [...move].map(([id, n]) => ({ store: 'products', id, mode: 'update', data: { stock: Cloud.increment(n), ...extra } }));
}
const voidOps = (sale, voided) => [{ store: 'sales', id: sale.id, mode: 'update', data: { voided } }, ...stockOps(sale.items, voided ? 1 : -1)];
// No se espera la respuesta: sin señal queda guardado en el teléfono y se manda después.
const send = ops => { if (ops.length) Cloud.write(ops).catch(() => toast('La base rechazó un cambio y no se guardó. Revisá el producto o la venta.')); };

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

let confirmTimer;
function resetFinish() { clearTimeout(confirmTimer); $('finish').textContent = 'Finalizar venta'; delete $('finish').dataset.sure; }
$('finish').onclick = () => {
  if (!cart.length || !ready) return;
  // El vendedor no puede anular, así que confirma antes. El dueño puede deshacer después.
  if (!isOwner() && !$('finish').dataset.sure) {
    $('finish').dataset.sure = '1'; $('finish').textContent = 'Tocá otra vez para confirmar ' + money(total(cart));
    confirmTimer = setTimeout(resetFinish, 4000); return;
  }
  resetFinish();
  const before = cart, id = 'v' + newId().slice(1);
  const sale = { id, at: Date.now(), by: me.uid, byName: me.name, items: cart.map(({ pid, name, price, qty }) => ({ pid, name, price, qty })) };
  const short = cart.filter(l => products.get(l.pid)?.stock != null && l.qty > products.get(l.pid).stock).map(l => l.name);
  const { id: _, ...data } = sale;
  send([{ store: 'sales', id, mode: 'set', data: { ...data, voided: false } }, ...stockOps(sale.items, -1, { lastSale: id })]);
  cart = []; saveCart(); renderSale();
  toast(`Venta finalizada: ${money(total(sale.items))}` + (short.length ? `. Vendiste más que el stock de ${short.join(', ')}` : ''), isOwner() ? () => {
    send(voidOps(sale, true));
    // Si ya empezó otra venta, no se pisa: la anulada sólo devuelve el stock.
    if (!cart.length) { cart = before; syncCart(); renderSale(); }
  } : undefined);
};

// ---------- Pantallas ----------
let shown = 100;
const itemButton = (name, sub, price, onclick, low = false) =>
  el('button', { className: 'item', onclick }, el('span', {}, name, el('small', { textContent: sub, className: low ? 'low' : '' })), el('b', { textContent: money(price) }));

const productSub = p => (p.code || 'Sin código') + (p.stock == null ? '' : p.stock > 0 ? ` · Stock ${p.stock}` : p.stock ? ` · Stock ${p.stock}, revisalo` : ' · Sin stock');
const productItem = (p, onclick) => itemButton(p.name, productSub(p), p.price, onclick, p.stock != null && p.stock <= 0);
function lineSub(l) {
  const stock = products.get(l.pid)?.stock, base = l.qty > 1 ? `${l.qty} × ${money(l.price)}` : isOwner() ? 'Tocá para editar' : l.pid && stock != null ? `Stock: ${stock}` : '';
  return stock != null && l.qty > stock ? [`Stock: ${stock}` + (l.qty > 1 ? ` · ${base}` : ''), true] : [base, false];
}
function fit(out, text) {
  out.textContent = text;
  out.style.fontSize = text.length > 10 ? `min(76px, ${Math.floor(200 / text.length)}vw)` : '';
}

function renderSale() {
  resetFinish();
  const t = total(cart), n = units(cart);
  $('s-total').textContent = money(t); fit($('total'), money(t));
  $('count').textContent = n === 0 ? 'Sin productos' : n === 1 ? '1 producto' : n + ' productos';
  $('clear').hidden = !n; $('finish-bar').hidden = !n || view() !== 'venta';
  $('cart').replaceChildren(...cart.map(l => el('li', {},
    itemButton(l.name, lineSub(l)[0], l.price * l.qty,
      () => !isOwner() ? showProduct(l) : products.has(l.pid) ? openEditor({ product: products.get(l.pid) }) : toast('Ese producto ya no está cargado'), lineSub(l)[1]),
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
  if (q && !hits.length) $('hits').append(!isOwner() ? el('li', {}, el('p', { className: 'item', textContent: 'No está cargado. Pedile a un dueño que lo cargue.' })) : el('li', {}, el('button', { className: 'item', textContent: `Cargar “${q}” como producto nuevo`, onclick: createFromSearch })));
  $('cart-empty').hidden = cart.length > 0 || !!q;
}
const showProduct = p => toast(`${p.name}: ${money(p.price)}` + (products.get(p.id ?? p.pid)?.stock != null ? ` · Stock ${products.get(p.id ?? p.pid).stock}` : ''));
function pick(p) { $('sale-q').value = ''; addToCart(p); }
function createFromSearch() {
  if (!isOwner()) return;
  const q = $('sale-q').value.trim(), isCode = /^\d{6,}$/.test(q);
  openEditor({ code: isCode ? normCode(q) : '', name: isCode ? '' : q, after: p => pick(p) });
}
function renderProducts() {
  const q = $('prod-q').value.trim();
  renderCats();
  const inCat = [...products.values()].filter(p => cat === null || catOf(p) === cat);
  const list = (q ? search(inCat, q) : inCat).sort(byName);
  $('products').replaceChildren(...list.slice(0, shown).map(p => el('li', {}, productItem(p, () => isOwner() ? openEditor({ product: p }) : showProduct(p)))));
  $('more').hidden = list.length <= shown;
  $('products-empty').hidden = list.length > 0 || !ready;
  $('pe-title').textContent = q ? 'No hay resultados' : cat !== null ? 'No hay productos en esta categoría' : 'Todavía no hay productos';
  $('pe-text').textContent = q ? (cat !== null ? 'Probá con otra palabra o buscá en Todos.' : 'Probá con otra palabra o con el código.') : cat ? (isOwner() ? 'Tocá Agregar productos para elegirlos de la lista.' : '') : cat === '' ? '' : isOwner() ? 'Escaneá un código para cargarlo, tocá Nuevo o importá una lista.' : 'Un dueño tiene que cargarlos.';
  $('export').disabled = !products.size;
}

let period = read('period', 'todo'), salesShown = 50;
const saleDate = at => new Date(at).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
function renderSales() {
  if (!isOwner()) return;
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
    return el('li', {}, itemButton(saleDate(v.at) + (v.byName ? ` · ${v.byName}` : ''), sub, total(v.items), () => openSale(v)));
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
  $('d-title').textContent = 'Venta del ' + saleDate(v.at) + (v.byName ? `, de ${v.byName}` : '');
  $('d-items').replaceChildren(...v.items.map(l => el('li', {}, el('span', { textContent: `${l.qty} × ${l.name}` }), el('b', { textContent: money(l.price * l.qty) }))));
  $('d-sum').textContent = `Total ${money(total(v.items))} · Ganancia ${money(g.gain)}` + (g.noCost ? ' (falta el costo de algún producto)' : '');
  $('detail').showModal();
}
$('d-close').onclick = () => $('detail').close();
$('d-void').onclick = () => {
  const v = openedSale; $('detail').close();
  // Otro dueño pudo haberla anulado mientras estaba abierta.
  if (!sales.has(v.id)) return toast('Esa venta ya estaba anulada');
  send(voidOps(v, true));
  toast('Venta anulada. Los productos volvieron al stock.', () => send(voidOps(v, false)));
};

// ---------- Categorías ----------
function renderCats() {
  const chip = (id, text) => el('button', { textContent: text, ariaPressed: String(cat === id), onclick: () => { cat = id; shown = 100; renderProducts(); } });
  if (cat === '' && ![...products.values()].some(p => !catOf(p))) cat = null;
  const loose = cats.size && [...products.values()].some(p => !catOf(p));
  $('cats').replaceChildren(...(cats.size ? [chip(null, 'Todos')] : []), ...[...cats.values()].map(c => chip(c.id, c.name)), ...(loose ? [chip('', 'Sin categoría')] : []),
    ...(isOwner() && !catsOff ? [el('button', { textContent: '+ Categoría', onclick: () => openCat() })] : []));
  $('cats').hidden = !$('cats').children.length;
  $('cat-tools').hidden = !cat; $('cat-off').hidden = !catsOff;
}
let catEditing = null; // { id, after }
function openCat(c, after) {
  if (!ready) return toast('Los productos todavía no cargaron');
  catEditing = { id: c?.id, after };
  $('c-title').textContent = c ? 'Editar categoría' : 'Nueva categoría';
  $('c-name').value = c?.name ?? ''; $('c-err').textContent = ''; $('c-delete').hidden = !c;
  $('cat-dialog').showModal(); $('c-name').focus();
}
$('c-form').onsubmit = e => {
  e.preventDefault();
  const name = $('c-name').value.trim().replace(/\s+/g, ' '), { id: old, after } = catEditing;
  if (!name) { $('c-err').textContent = 'Falta el nombre'; return; }
  if ([...cats.values()].some(c => c.id !== old && fold(c.name) === fold(name))) { $('c-err').textContent = 'Ya hay una categoría con ese nombre'; return; }
  const id = old ?? 'c' + newId().slice(1);
  send([{ store: 'categories', id, mode: 'set', data: { name, deleted: false } }]);
  raw.categories.set(id, { name, deleted: false }); buildCats();
  $('cat-dialog').close();
  if (after) return after(id);
  cat = id; shown = 100; renderProducts();
  $('cats').querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
};
$('c-cancel').onclick = () => $('cat-dialog').close();
$('c-delete').onclick = () => {
  const c = cats.get(catEditing.id); $('cat-dialog').close(); if (!c) return;
  const mark = deleted => send([{ store: 'categories', id: c.id, mode: 'update', data: { deleted } }]);
  mark(true); toast(`Se borró ${c.name}. Los productos siguen cargados.`, () => mark(false));
};
$('cat-edit').onclick = () => openCat(cats.get(cat));

let picked = null; // { id, on: ids elegidos, was: ids que ya estaban }
$('cat-add').onclick = () => {
  const was = new Set([...products.values()].filter(p => catOf(p) === cat).map(p => p.id));
  picked = { id: cat, was, on: new Set(was) };
  $('k-title').textContent = 'Productos en ' + cats.get(cat).name; $('k-q').value = '';
  renderPicker(); $('picker').showModal(); $('k-list').scrollTop = 0; $('k-title').focus?.();
};
function renderPicker() {
  const q = $('k-q').value.trim(), all = [...products.values()], list = (q ? search(all, q) : all).sort(byName);
  // Primero los que no tienen categoría, que son los que suelen faltar.
  const rank = p => catOf(p) === '' ? 0 : 1;
  list.sort((x, y) => rank(x) - rank(y));
  $('k-list').replaceChildren(...list.slice(0, 200).map(p => {
    const box = el('input', { type: 'checkbox', checked: picked.on.has(p.id), onchange: () => { box.checked ? picked.on.add(p.id) : picked.on.delete(p.id); count(); } });
    return el('li', {}, el('label', {}, box, el('span', {}, p.name, el('small', { textContent: cats.get(catOf(p))?.name ?? 'Sin categoría' }))));
  }), ...(list.length > 200 ? [el('li', {}, el('p', { textContent: 'Buscá por nombre para ver el resto.' }))] : []));
  count();
}
const count = () => { $('k-save').textContent = `Guardar (${picked.on.size})`; };
$('k-q').oninput = renderPicker;
$('k-cancel').onclick = () => $('picker').close();
$('k-save').onclick = () => {
  const { id, was, on } = picked, ops = [];
  for (const p of products.values()) {
    if (on.has(p.id) === was.has(p.id)) continue;
    ops.push({ store: 'products', id: p.id, mode: 'update', data: { cat: on.has(p.id) ? id : '' } });
  }
  $('picker').close(); send(ops);
  if (ops.length) toast(ops.length === 1 ? 'Se cambió 1 producto' : `Se cambiaron ${ops.length} productos`);
};

function fillCats(value) {
  $('e-cat').replaceChildren(new Option('Sin categoría', ''), ...[...cats.values()].map(c => new Option(c.name, c.id)), new Option('Nueva categoría…', '+'));
  $('e-cat').value = cats.has(value) ? value : ''; $('e-cat').dataset.prev = $('e-cat').value;
  $('e-cat-row').hidden = catsOff;
}
$('e-cat').onchange = () => {
  if ($('e-cat').value !== '+') { $('e-cat').dataset.prev = $('e-cat').value; return; }
  $('e-cat').value = $('e-cat').dataset.prev;
  openCat(null, fillCats);
};

function render() { renderSale(); renderProducts(); renderSales(); }

const VIEWS = { venta: 'sale', productos: 'products', ventas: 'sales', cuenta: 'account' };
const TABS = { venta: 'sale', productos: 'products', ventas: 'sales' };
function view() {
  const h = location.hash.slice(1);
  if (!Object.hasOwn(VIEWS, h)) return 'venta';
  return h === 'ventas' && !isOwner() ? 'cuenta' : h;
}
function route() {
  for (const [h, id] of Object.entries(VIEWS)) $('view-' + id).hidden = h !== view();
  for (const [h, id] of Object.entries(TABS)) {
    if (h === view() || (h === 'ventas' && view() === 'cuenta')) $('tab-' + id).setAttribute('aria-current', 'page'); else $('tab-' + id).removeAttribute('aria-current');
    $('tab-' + id).onclick = () => { location.hash = h; };
  }
  render();
}
addEventListener('hashchange', route);
$('to-account').onclick = () => { location.hash = 'cuenta'; };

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
  editing = { id: product?.id ?? null, old: product, after };
  $('e-title').textContent = product ? 'Editar producto' : 'Nuevo producto';
  $('e-code').value = product?.code ?? code;
  $('e-name').value = product?.name ?? name;
  fillCats(product ? product.cat : cat && view() === 'productos' ? cat : '');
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
$('e-form').onsubmit = e => {
  e.preventDefault();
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
  const { id, old, after } = editing;
  // Si no se tocó el stock no se manda, y lo que entró se suma: así no se pisa una venta hecha recién en otro teléfono.
  const same = old && stock === old.stock;
  const change = !old ? (entered ? (stock ?? 0) + entered : stock) : same ? (entered ? Cloud.increment(entered) : undefined) : (stock ?? 0) + (entered ?? 0);
  const p = { id: id ?? newId(), code, name, cat: $('e-cat').value === catOf(old ?? {}) ? old?.cat ?? '' : $('e-cat').value, price, cost, stock: entered ? (stock ?? 0) + entered : stock };
  send(productOps(p, old, old && !same && stock === null && !entered ? null : change));
  products.set(p.id, p);
  $('editor').close(); syncCart(); render();
  if (after) after(p); else toast(`${name}: ${money(price)}`);
};
$('e-cancel').onclick = () => $('editor').close();
$('editor').addEventListener('close', () => { editing = null; if ($('scanner').open) resumeScan(); });
$('e-delete').onclick = () => {
  const p = products.get(editing.id); $('editor').close(); if (!p) return;
  const mark = deleted => send([{ store: 'products', id: p.id, mode: 'update', data: { deleted } }]);
  mark(true);
  toast('Se borró ' + p.name, () => mark(false));
};
$('e-scan').onclick = () => openScanner(code => { $('e-code').value = code; $('scanner').close(); });

// ---------- Importar y guardar copia ----------
$('import').onclick = $('restore').onclick = () => ready ? $('import-file').click() : toast('Los productos todavía no cargaron');
$('import-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const buf = await f.arrayBuffer(); let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  if (!navigator.onLine) return toast('Para importar hace falta internet');
  if (/^\s*\{/.test(text)) return restoreFile(text);
  const { items, bad } = readList(text);
  if (!items.length) return toast('No encontré productos. Revisá que las columnas sean código, nombre y precio.');
  // Mismo código (o mismo nombre, si no tiene código) actualiza el producto que ya existe.
  const key = p => p.code ? 'c' + p.code : 'n' + fold(p.name), have = new Map([...products.values()].map(p => [key(p), p.id])), out = new Map();
  for (const it of items) { const k = key(it), id = have.get(k) ?? newId(); have.set(k, id); out.set(id, { ...out.get(id), ...it, id }); }
  const ops = [...out.values()].flatMap(p => { const old = products.get(p.id); return productOps({ cost: old?.cost ?? null, ...p }, old, p.stock); });
  if (await upload(ops, 'Importando')) toast(`${out.size} productos importados` + (bad.length ? `. Sin importar, filas: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '…' : ''}` : ''));
};
async function upload(ops, verb) {
  $('import').disabled = $('restore').disabled = $('m-go').disabled = true;
  try { notice(`${verb}…`); await Cloud.write(ops, n => notice(`${verb} ${n} de ${ops.length}…`)); return true; }
  catch { toast('Se cortó antes de terminar. Podés repetirlo: no se duplica nada.'); return false; }
  finally { $('import').disabled = $('restore').disabled = $('m-go').disabled = false; online(); }
}
// Carga una copia: { products, sales }. Si ya hay un producto con el mismo código, se actualiza ese y las ventas apuntan a él.
async function restore(d) {
  const ids = new Map(), catIds = new Map(), ops = [], okId = id => /^[\w-]{1,60}$/.test(id);
  let np = 0, ns = 0;
  if (!catsOff) for (const r of d.categories ?? []) {
    const name = String(r?.name ?? '').slice(0, 40); if (!r || !okId(r.id) || !name) continue;
    const same = [...cats.values()].find(c => fold(c.name) === fold(name));
    catIds.set(r.id, same?.id ?? r.id);
    if (!same) ops.push({ store: 'categories', id: r.id, mode: 'set', data: { name, deleted: false } });
  }
  for (const r of d.products) {
    if (!r || !okId(r.id)) continue;
    const p = asProduct(r.id, r); p.id = byCode(p.code)?.id ?? r.id;
    ids.set(r.id, p.id); np++;
    ops.push({ store: 'products', id: p.id, mode: 'set', data: { code: p.code, name: p.name, price: p.price, stock: p.stock, deleted: false, ...(catIds.has(p.cat) && { cat: catIds.get(p.cat) }) } });
    if (p.cost !== (raw.costs.get(p.id)?.cost ?? null)) ops.push({ store: 'costs', id: p.id, mode: 'merge', data: { cost: p.cost, hist: Cloud.append({ at: Date.now(), cost: p.cost }) } });
  }
  for (const r of d.sales) {
    if (!r || !okId(r.id)) continue;
    const v = asSale(r.id, r); if (!v.items.length) continue;
    ns++;
    ops.push({ store: 'saleCosts', id: v.id, mode: 'set', data: { costs: v.items.map(l => l.cost) } },
      { store: 'sales', id: v.id, mode: 'set', data: { at: v.at, by: v.by, byName: v.byName, voided: false, items: v.items.map(l => ({ pid: ids.get(l.pid) ?? l.pid, name: l.name, price: l.price, qty: l.qty })) } });
  }
  if (!ops.length) { toast('La copia está vacía.'); return false; }
  const ok = await upload(ops, 'Subiendo');
  if (ok) toast(`Listo. Productos: ${np}. Ventas: ${ns}.`);
  return ok;
}
function restoreFile(text) {
  let d; try { d = JSON.parse(text); } catch { /* se avisa abajo */ }
  if (d?.app !== 'precios' || !Array.isArray(d.products) || !Array.isArray(d.sales)) return toast('Ese archivo no es una copia de esta app.');
  return restore(d);
}
// Datos de la versión anterior, que guardaba todo en el teléfono. Se copian a la base; los originales no se borran.
function readOld() {
  return new Promise(ok => {
    const r = indexedDB.open('precios');
    r.onupgradeneeded = () => r.transaction.abort();
    r.onerror = e => { e.preventDefault(); ok(null); };
    r.onsuccess = () => {
      const t = r.result.transaction(['products', 'sales']), p = t.objectStore('products').getAll(), s = t.objectStore('sales').getAll();
      t.oncomplete = () => { r.result.close(); ok({ products: p.result, sales: s.result }); };
      t.onerror = () => ok(null);
    };
  });
}
async function offerOld() {
  if (!isOwner() || raw.products.size || read('migrated', false)) return;
  const old = await readOld().catch(() => null);
  if (!old?.products.length) return;
  $('m-text').textContent = `Este teléfono tiene datos de antes (productos: ${old.products.length}, ventas: ${old.sales.length}). ¿Los subís a la base compartida?`;
  $('migrate').hidden = false;
  $('m-go').onclick = async () => {
    if (!navigator.onLine) return toast('Para subirlos hace falta internet');
    if (await restore(old)) { save('migrated', true); $('migrate').hidden = true; }
  };
}
$('m-no').onclick = () => { $('migrate').hidden = true; };
async function saveFile(name, ext, type, text) {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const filename = `${name}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${ext}`;
  const file = new File([text], filename, { type });
  // En el celular, el menú Compartir permite guardar en Archivos o mandarlo por WhatsApp o mail.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] }))
    return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') toast('No se guardó el archivo'); });
  const a = el('a', { href: URL.createObjectURL(file), download: filename }); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
$('export').onclick = () => saveFile('productos', 'csv', 'text/csv', writeList([...products.values()]));
$('backup').onclick = () => ready ? saveFile('copia-precios', 'json', 'application/json',
  JSON.stringify({ app: 'precios', version: 2, categories: [...cats.values()], products: [...products.values()], sales: [...sales.values()] })) : toast('Los datos todavía no cargaron');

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
  if (!p && !isOwner()) return say(`No está cargado: ${code}. Pedile a un dueño que lo cargue.`);
  if (p) { addToCart(p); const l = cart[0]; return say(`${p.name}, ${money(p.price)}${l.qty > 1 ? ` (van ${l.qty})` : ''}${p.stock != null && l.qty > p.stock ? `. Ojo: stock ${p.stock}` : ''}`); }
  paused = true; say('Código nuevo: ' + code);
  openEditor({ code, after: p => { addToCart(p); say(`${p.name}, ${money(p.price)}`); } });
}
function productCode(code) {
  $('scanner').close();
  const p = byCode(code);
  if (!isOwner()) return p ? showProduct(p) : toast('No está cargado: ' + code);
  openEditor(p ? { product: p } : { code });
}
$('scan').onclick = () => {
  if (!ready) return toast('Los productos todavía no cargaron');
  const inProducts = view() === 'productos';
  if (!inProducts) location.hash = 'venta';
  openScanner(inProducts ? productCode : saleCode);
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

// ---------- Ingreso y equipo ----------
const AUTH_ERR = {
  'auth/invalid-credential': 'Usuario o contraseña incorrectos', 'auth/wrong-password': 'Usuario o contraseña incorrectos', 'auth/user-not-found': 'Usuario o contraseña incorrectos',
  'auth/invalid-email': 'Revisá el usuario o email', 'auth/user-disabled': 'Ese usuario está dado de baja', 'auth/too-many-requests': 'Demasiados intentos. Esperá unos minutos.',
  'auth/network-request-failed': 'No hay conexión', 'auth/email-already-in-use': 'Ese usuario ya existió. Elegí otro nombre de usuario.', 'auth/weak-password': 'La contraseña tiene que tener al menos 6 caracteres',
  'auth/operation-not-allowed': 'Falta activar Correo electrónico/contraseña en Firebase', 'auth/configuration-not-found': 'Falta activar Authentication en Firebase'
};
const authErr = e => AUTH_ERR[e.code] ?? 'No se pudo. Probá de nuevo.';
$('l-form').onsubmit = async e => {
  e.preventDefault(); $('l-err').textContent = '';
  if (!$('l-user').value.trim() || !$('l-pass').value) { $('l-err').textContent = 'Completá usuario y contraseña'; return; }
  $('l-go').disabled = true; $('l-go').textContent = 'Entrando…';
  try { await Cloud.login($('l-user').value, $('l-pass').value); $('l-pass').value = ''; }
  catch (x) { $('l-err').textContent = authErr(x); $('l-go').disabled = false; $('l-go').textContent = 'Entrar'; }
};
$('l-reset').onclick = async () => {
  const mail = $('l-user').value.trim();
  if (!mail.includes('@')) { $('l-err').textContent = 'Los dueños: escriban su email arriba y toquen de nuevo. Los vendedores: pidan un usuario nuevo a un dueño.'; return; }
  try { await Cloud.reset(mail); $('l-err').textContent = ''; toast('Si ese email tiene cuenta, le llega un mensaje para cambiar la contraseña. Mirá también en correo no deseado.'); }
  catch (x) { $('l-err').textContent = authErr(x); }
};
$('logout').onclick = async () => {
  if (cart.length) return toast('Hay una venta sin finalizar. Finalizala o vaciala antes de salir.');
  $('logout').disabled = true;
  if (!await Cloud.logout().catch(() => false)) { $('logout').disabled = false; toast('Hay cambios sin sincronizar. Conectate a internet antes de salir.'); }
};
const ROLE = { owner: 'Dueño', seller: 'Vendedor' };
function renderTeam(team) {
  $('team').replaceChildren(...team.sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name, 'es')).map(u => {
    const b = el('button', { className: 'plain' + (u.active ? ' bad' : ''), textContent: u.active ? 'Dar de baja' : 'Reactivar', hidden: u.uid === me.uid });
    b.onclick = async () => {
      if (u.active && b.textContent !== '¿Confirmar?') { b.textContent = '¿Confirmar?'; setTimeout(() => { b.textContent = 'Dar de baja'; }, 4000); return; }
      try { await Cloud.setActive(u.uid, !u.active); toast(u.name + (u.active ? ' ya no puede entrar' : ' puede volver a entrar')); } catch { toast('No se pudo cambiar'); }
    };
    return el('li', {}, el('span', {}, u.name, el('small', { textContent: `${ROLE[u.role]} · ${u.login}${u.active ? '' : ' · De baja'}` })), b);
  }));
}
let newRole = 'seller';
function showRole() {
  const o = newRole === 'owner';
  for (const b of $('u-role').children) b.ariaPressed = String(b.dataset.r === newRole);
  $('u-pass-row').hidden = o; $('u-login-label').textContent = o ? 'Email' : 'Usuario';
  $('u-login').inputMode = o ? 'email' : 'text';
  $('u-hint').textContent = o ? 'Le llega un email para que elija su contraseña. Ve costos y ganancias y puede cambiar todo.' : 'Vende y ve precios y stock. Pasale el usuario y la contraseña en persona.';
}
$('u-role').onclick = e => { if (e.target.dataset.r) { newRole = e.target.dataset.r; showRole(); } };
$('u-form').onsubmit = async e => {
  e.preventDefault();
  const name = $('u-name').value.trim(), login = $('u-login').value.trim(), pass = $('u-pass').value, o = newRole === 'owner';
  const bad = !name ? 'Falta el nombre' : o && !/^\S+@\S+\.\S+$/.test(login) ? 'Escribí un email válido'
    : !o && !/^[a-z0-9._-]{3,30}$/i.test(login) ? 'El usuario lleva entre 3 y 30 letras o números, sin espacios' : !o && pass.length < 6 ? 'La contraseña tiene que tener al menos 6 caracteres' : '';
  $('u-err').textContent = bad; if (bad) return;
  $('u-go').disabled = true;
  try { await Cloud.addUser({ name, login, role: newRole, pass: o ? undefined : pass }); $('u-form').reset(); toast(o ? `Listo. ${name} tiene que revisar su email.` : `Listo. ${name} entra con el usuario ${login.toLowerCase()}.`); }
  catch (x) { $('u-err').textContent = authErr(x); }
  $('u-go').disabled = false;
};

// ---------- Inicio ----------
function online() { notice(!ready ? 'Cargando datos…' : navigator.onLine ? '' : 'Sin internet. Podés seguir vendiendo: se sincroniza al volver la señal.'); }
addEventListener('online', online); addEventListener('offline', online);
Cloud.start({
  out(msg) { $('login').hidden = false; $('app').hidden = true; $('l-err').textContent = msg; $('l-go').disabled = false; $('l-go').textContent = 'Entrar'; },
  user(u) {
    me = u;
    document.body.classList.toggle('seller', !isOwner());
    $('tab-sales-text').textContent = isOwner() ? 'Ventas' : 'Cuenta';
    $('a-me').textContent = `${u.name} · ${ROLE[u.role]}`;
    $('login').hidden = true; $('app').hidden = false;
    showRole(); online(); route();
  },
  ready() {
    ready = true;
    dirty ??= new Set(); ['products', 'categories', 'costs', 'sales', 'saleCosts'].forEach(x => dirty.add(x));
    refresh(); online(); offerOld();
  },
  change: changed,
  noCategories() { catsOff = true; renderProducts(); },
  team: renderTeam,
  error(e) { notice(e?.code === 'permission-denied' ? 'La base rechazó el acceso. Avisale a un dueño.' : 'Se cortó la conexión con la base. Cerrá y volvé a abrir la app.'); }
});
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // Hay una versión nueva: se aplica sola si no se está en medio de algo.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input')) location.reload(); });
}
}
