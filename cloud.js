// Base compartida (Firebase): ingreso, sincronización y usuarios.
// Cada documento lleva "updated" con la hora del servidor. Al abrir se parte de la copia del teléfono y se piden sólo
// los cambios posteriores a la última sincronización, para no volver a descargar todo cada vez.
// Nada se borra de la base: los productos se marcan "deleted" y las ventas "voided", así el cambio llega a todos.
{
const STORES = { owner: ['products', 'categories', 'costs', 'sales', 'saleCosts'], seller: ['products', 'categories'] };
const OVERLAP = 10 * 60 * 1000, LOGIN_DOMAIN = '@usuarios.' + FB_CONFIG.authDomain;
const raw = { products: new Map(), categories: new Map(), costs: new Map(), sales: new Map(), saleCosts: new Map() };
let app, auth, db, me = null, on = {}, stops = [];

function connect(name, persistence) {
  const a = FB.initializeApp(FB_CONFIG, name), au = FB.initializeAuth(a, { persistence });
  if (FB_CONFIG.emulator) FB.connectAuthEmulator(au, 'http://127.0.0.1:9099', { disableWarnings: true });
  return [a, au];
}
const toEmail = login => { const s = login.trim().toLowerCase(); return s.includes('@') ? s : s + LOGIN_DOMAIN; };
const ref = (s, id) => FB.doc(db, s, id);
const plain = snap => ({ ...snap.data({ serverTimestamps: 'estimate' }), id: snap.id });
const cursorKey = s => 'cursor-' + s;

async function sync(store) {
  const col = FB.collection(db, store), map = raw[store];
  const cached = await FB.getDocsFromCache(col).catch(() => null);
  const known = localStorage.getItem(cursorKey(store)) !== null;
  let cursor = Number(localStorage.getItem(cursorKey(store))) || 0;
  cached?.forEach(d => map.set(d.id, plain(d)));
  if (!map.size) cursor = 0;
  let done;
  const ready = new Promise(r => { done = r; });
  // Ya se sincronizó alguna vez: se puede empezar sin señal, aunque la lista esté vacía.
  if (known) done();
  const q = FB.query(col, FB.where('updated', '>', FB.Timestamp.fromMillis(Math.max(0, cursor - OVERLAP))));
  stops.push(FB.onSnapshot(q, { includeMetadataChanges: true }, async snap => {
    for (const c of snap.docChanges()) {
      if (c.type !== 'removed') { map.set(c.doc.id, plain(c.doc)); continue; }
      // Un cambio local que el servidor rechazó: se vuelve a lo que había.
      const old = await FB.getDocFromCache(c.doc.ref).catch(() => null);
      if (old?.exists()) map.set(old.id, plain(old)); else map.delete(c.doc.id);
    }
    if (!snap.metadata.fromCache) {
      snap.forEach(d => { if (!d.metadata.hasPendingWrites) cursor = Math.max(cursor, d.get('updated')?.toMillis() ?? 0); });
      localStorage.setItem(cursorKey(store), cursor);
      done();
    }
    on.change(store);
  }, e => {
    // Las categorías llegaron después: si todavía no se publicaron las reglas nuevas, el resto sigue andando.
    if (store === 'categories') { done(); on.noCategories(); } else on.error(e);
  }));
  return ready;
}

// Borra lo descargado: en un teléfono compartido, un vendedor no tiene que encontrar los costos.
async function wipe(msg = '') {
  stops.forEach(f => f()); stops = [];
  for (const s of Object.keys(raw)) localStorage.removeItem(cursorKey(s));
  localStorage.removeItem('cart');
  await FB.signOut(auth);
  await FB.terminate(db); await FB.clearIndexedDbPersistence(db).catch(() => {});
  sessionStorage.setItem('login-msg', msg);
  location.reload();
}

function watchMe(user) {
  let started = false, tried = false;
  stops.push(FB.onSnapshot(ref('users', user.uid), { includeMetadataChanges: true }, async snap => {
    const u = snap.data();
    if (!u) {
      if (snap.metadata.fromCache || tried) return;
      tried = true;
      // Sólo lo aceptan las reglas para el email del primer dueño.
      const name = user.email.split('@')[0];
      try { await FB.setDoc(ref('users', user.uid), { name, login: user.email, role: 'owner', active: true }); }
      catch { await wipe('Ese usuario no tiene acceso. Pedile a un dueño que te dé de alta.'); }
      return;
    }
    if (snap.metadata.hasPendingWrites) return;
    if (!u.active) return wipe('Ese usuario fue dado de baja.');
    if (started) { if (u.role !== me.role) await wipe('Cambió tu perfil. Volvé a entrar.'); return; }
    started = true; me = { ...u, uid: user.uid };
    on.user(me);
    Promise.all(STORES[me.role].map(sync)).then(() => on.ready(), e => on.error(e));
    if (me.role === 'owner') stops.push(FB.onSnapshot(FB.collection(db, 'users'), s => on.team(s.docs.map(d => ({ ...d.data(), uid: d.id }))), () => {}));
  }, e => on.error(e)));
}

self.Cloud = {
  raw,
  start(handlers) {
    on = handlers;
    [app, auth] = connect('[DEFAULT]', FB.indexedDBLocalPersistence);
    db = FB.initializeFirestore(app, { localCache: FB.persistentLocalCache({ cacheSizeBytes: FB.CACHE_SIZE_UNLIMITED, tabManager: FB.persistentMultipleTabManager() }) });
    if (FB_CONFIG.emulator) FB.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    const first = FB.onAuthStateChanged(auth, u => { first(); if (u) return watchMe(u); on.out(sessionStorage.getItem('login-msg') ?? ''); sessionStorage.removeItem('login-msg'); });
  },
  async login(login, pass) { watchMe((await FB.signInWithEmailAndPassword(auth, toEmail(login), pass)).user); },
  reset: email => FB.sendPasswordResetEmail(auth, email.trim()),
  async logout() {
    // Sin señal no se puede salir con ventas pendientes: se perderían.
    const sent = await Promise.race([FB.waitForPendingWrites(db).then(() => true), new Promise(r => setTimeout(r, 6000, false))]);
    if (!sent) return false;
    await wipe(); return true;
  },
  increment: n => FB.increment(n),
  append: v => FB.arrayUnion(v),
  // ops: { store, id, data, mode: 'set' | 'merge' | 'update' }. Lo local se ve enseguida; la promesa termina cuando el servidor confirma.
  async write(ops, onStep) {
    for (let i = 0; i < ops.length; i += 200) {
      const b = FB.writeBatch(db);
      for (const { store, id, data, mode } of ops.slice(i, i + 200)) {
        const d = { ...data, updated: FB.serverTimestamp() };
        if (mode === 'update') b.update(ref(store, id), d); else b.set(ref(store, id), d, { merge: mode === 'merge' });
      }
      await b.commit();
      onStep?.(Math.min(i + 200, ops.length));
    }
  },
  // Se usa una segunda conexión para que crear a otra persona no cierre la sesión del dueño.
  async addUser({ name, login, role, pass }) {
    const [a, au] = connect('alta', FB.inMemoryPersistence);
    try {
      const email = toEmail(login);
      const { user } = await FB.createUserWithEmailAndPassword(au, email, pass ?? crypto.randomUUID());
      try { await FB.setDoc(ref('users', user.uid), { name, login: login.trim().toLowerCase(), role, active: true }); }
      catch (e) { await user.delete().catch(() => {}); throw e; }
      if (role === 'owner') await FB.sendPasswordResetEmail(au, email);
    } finally { await FB.deleteApp(a); }
  },
  setActive: (uid, active) => FB.updateDoc(ref('users', uid), { active })
};
}
