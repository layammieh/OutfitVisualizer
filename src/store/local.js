// Local mode: accounts, photos and outfits live in this browser's IndexedDB.
// Good for trying the app out. It is not a shared or secure server.
const SESSION_KEY = 'outfit-visualizer-session';

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function openDb() {
  const req = indexedDB.open('outfit-visualizer', 1);
  req.onupgradeneeded = () => {
    const db = req.result;
    db.createObjectStore('users', { keyPath: 'email' });
    db.createObjectStore('profiles', { keyPath: 'user_id' });
    for (const name of ['garments', 'outfits']) {
      db.createObjectStore(name, { keyPath: 'id' }).createIndex('user_id', 'user_id');
    }
  };
  return wrap(req);
}

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 200000 }, key, 256
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createLocalStore() {
  const db = await openDb();
  let user = null;

  const table = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
  const get = (name, id) => wrap(table(name).get(id));
  const put = (name, row) => wrap(table(name, 'readwrite').put(row));
  const remove = (name, id) => wrap(table(name, 'readwrite').delete(id));
  // One transaction, so two changes to the same row cannot undo each other.
  const change = async (name, id, patch) => {
    const rows = table(name, 'readwrite');
    const row = await wrap(rows.get(id));
    if (row) await wrap(rows.put({ ...row, ...patch }));
  };
  const mine = (name) => wrap(table(name).index('user_id').getAll(user.id));
  const stamp = () => ({
    id: crypto.randomUUID(), user_id: user.id, created_at: new Date().toISOString(),
  });
  const setUser = (row) => {
    localStorage.setItem(SESSION_KEY, row.email);
    return (user = { id: row.id, email: row.email });
  };
  const withUrl = ({ blob, ...row }) => ({ ...row, url: URL.createObjectURL(blob) });

  return {
    async session() {
      const email = localStorage.getItem(SESSION_KEY);
      const row = email && (await get('users', email));
      return row ? setUser(row) : null;
    },
    async signUp(email, password) {
      email = email.toLowerCase();
      if (await get('users', email)) throw new Error('That email already has an account. Log in instead.');
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const row = { id: crypto.randomUUID(), email, salt, hash: await hashPassword(password, salt) };
      await put('users', row);
      return setUser(row);
    },
    async signIn(email, password) {
      const row = await get('users', email.toLowerCase());
      if (!row || row.hash !== (await hashPassword(password, row.salt))) {
        throw new Error('Email or password is incorrect.');
      }
      return setUser(row);
    },
    async signOut() {
      localStorage.removeItem(SESSION_KEY);
      user = null;
    },

    getFigure: async () => (await get('profiles', user.id))?.figure ?? {},
    saveFigure: (figure) => put('profiles', { user_id: user.id, figure }),

    listGarments: async () =>
      (await mine('garments'))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(withUrl),
    async addGarment(fields) {
      const row = { ...fields, ...stamp() };
      await put('garments', row);
      return withUrl(row);
    },
    saveFit: (id, fit) => change('garments', id, { fit }),
    renameGarment: (id, name) => change('garments', id, { name }),
    async deleteGarment({ id }) {
      for (const o of await mine('outfits')) {
        if (o.top_id !== id && o.bottom_id !== id) continue;
        await put('outfits', {
          ...o,
          top_id: o.top_id === id ? null : o.top_id,
          bottom_id: o.bottom_id === id ? null : o.bottom_id,
        });
      }
      await remove('garments', id);
    },

    listOutfits: async () =>
      (await mine('outfits')).sort(
        (a, b) => b.worn_on.localeCompare(a.worn_on) || b.created_at.localeCompare(a.created_at)
      ),
    async addOutfit(outfit) {
      const row = { ...outfit, ...stamp() };
      await put('outfits', row);
      return row;
    },
    deleteOutfit: (id) => remove('outfits', id),
  };
}
