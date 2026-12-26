// Funciones puras: precios en centavos, códigos y CSV. Se prueban con node tests/logic.test.js
(function (root) {
  const fmt = [0, 2].map(d => new Intl.NumberFormat('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const money = c => (c < 0 ? '-' : '') + '$ ' + fmt[c % 100 ? 1 : 0].format(Math.abs(c) / 100);

  // "1.500" = 1500; "1.500,50" = 1500,50; "1500.5" = 1500,50. Devuelve centavos o null.
  function parsePrice(text, zero) {
    let s = String(text).replace(/[\s$]/g, '');
    if (s.includes(',') && s.lastIndexOf('.') > s.lastIndexOf(',')) s = s.replace(/,/g, '');
    else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    const cents = Math.round(Number(s) * 100);
    return (cents > 0 || zero) && cents <= 1e11 ? cents : null;
  }

  // Unidades enteras. Vacío = null (sin control de stock); inválido = undefined.
  function parseStock(text) {
    const s = String(text ?? '').replace(/[\s.]/g, '').replace('−', '-');
    return s === '' ? null : /^-?\d{1,7}$/.test(s) ? Number(s) : undefined;
  }

  // UPC-A (12 dígitos) y EAN-13 con cero adelante son el mismo código.
  function normCode(c) {
    c = String(c ?? '').trim().replace(/\s+/g, '');
    return /^\d{12}$/.test(c) ? '0' + c : c;
  }

  const fold = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function search(products, q) {
    const words = fold(q).split(/\s+/).filter(Boolean), code = normCode(q);
    return products.filter(p => (code && p.code.includes(code)) || words.every(w => fold(p.name).includes(w) || p.code.includes(w)));
  }

  function parseCSV(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const sep = [';', '\t', ','].find(s => first.includes(s)) || ';';
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') cell += ch;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (ch === '"' && (cell === '' || cell === '=')) quoted = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (ch !== '\r') cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map(r => r.map(c => c.trim()));
  }

  // Filas [código, nombre, precio, costo, stock] (las dos últimas, opcionales) → { items, bad: [números de fila con problemas] }
  function readList(text) {
    const items = [], bad = [];
    parseCSV(text).forEach((r, i) => {
      if (r.every(c => !c)) return;
      if (i === 0 && r.length >= 3 && parsePrice(r[2]) === null && /precio|price|importe/i.test(r[2])) return;
      const code = normCode((r[0] || '').replace(/^=/, '')), name = r[1] || '', price = parsePrice(r[2] ?? '');
      // Excel convierte códigos largos en 7,79E+12: ahí ya se perdieron dígitos.
      const cost = r[3] ? parsePrice(r[3], true) : undefined, stock = r[4] ? parseStock(r[4]) : undefined;
      if (!name || price === null || /e\+/i.test(code) || cost === null || (r[4] && stock === undefined)) return bad.push(i + 1);
      const it = { code, name, price };
      if (cost !== undefined) it.cost = cost;
      if (stock !== undefined) it.stock = stock;
      items.push(it);
    });
    return { items, bad };
  }

  function writeList(products) {
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    const price = c => (c / 100).toFixed(c % 100 ? 2 : 0).replace('.', ',');
    return '\ufeffcodigo;nombre;precio;costo;stock\r\n' + products.map(p =>
      (p.code ? '=' + q(p.code) : '') + ';' + q(p.name) + ';' + price(p.price) + ';' + (p.cost == null ? '' : price(p.cost)) + ';' + (p.stock ?? '')).join('\r\n') + '\r\n';
  }

  const total = cart => cart.reduce((s, l) => s + l.price * l.qty, 0);
  const units = lines => lines.reduce((s, l) => s + l.qty, 0);

  // La ganancia sólo cuenta lo vendido con costo cargado; noCost dice cuántas unidades quedaron afuera.
  function profit(lines) {
    let gain = 0, noCost = 0;
    for (const l of lines) if (l.cost == null) noCost += l.qty; else gain += (l.price - l.cost) * l.qty;
    return { gain, noCost };
  }
  function periodStart(period, now = new Date()) {
    if (period === 'hoy') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (period === 'mes') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return 0;
  }
  // Productos con el stock movido: sign -1 al vender, +1 al anular. Los que no controlan stock no cambian.
  function moveStock(products, lines, sign) {
    const out = new Map();
    for (const l of lines) {
      const p = out.get(l.pid) ?? products.get(l.pid);
      if (p && p.stock != null) out.set(p.id, { ...p, stock: p.stock + sign * l.qty });
    }
    return [...out.values()];
  }
  root.Logic = { money, parsePrice, normCode, fold, search, parseCSV, readList, writeList, total, units, profit, periodStart, moveStock, parseStock };
  if (typeof module !== 'undefined') module.exports = root.Logic;
})(typeof self !== 'undefined' ? self : globalThis);
