import { createClient } from '@supabase/supabase-js';

const BUCKET = 'garments';

export function createCloudStore(url, key) {
  const db = createClient(url, key);
  const files = db.storage.from(BUCKET);
  let user = null;

  // Supabase returns errors instead of throwing them.
  const run = async (query) => {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
  };
  const setUser = (u) => (user = u ? { id: u.id, email: u.email } : null);

  const withImage = async (row) => {
    try {
      return { ...row, url: URL.createObjectURL(await run(files.download(row.image_path))) };
    } catch {
      return { ...row, url: null };
    }
  };

  return {
    async session() {
      const { session } = await run(db.auth.getSession());
      return setUser(session?.user);
    },
    async signUp(email, password) {
      const { session } = await run(
        db.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } })
      );
      return session ? setUser(session.user) : { needsConfirmation: true };
    },
    async signIn(email, password) {
      const { user: u } = await run(db.auth.signInWithPassword({ email, password }));
      return setUser(u);
    },
    async signOut() {
      await db.auth.signOut({ scope: 'local' });
      user = null;
    },

    async getFigure() {
      const row = await run(db.from('profiles').select('figure').maybeSingle());
      return row?.figure ?? {};
    },
    saveFigure: (figure) => run(db.from('profiles').upsert({ user_id: user.id, figure })),

    async listGarments() {
      const rows = await run(
        db.from('garments').select('*').order('created_at', { ascending: false })
      );
      return Promise.all(rows.map(withImage));
    },
    async addGarment({ blob, ...fields }) {
      const ext = blob.type === 'image/webp' ? 'webp' : 'png';
      const image_path = `${user.id}/${crypto.randomUUID()}.${ext}`;
      await run(files.upload(image_path, blob, { contentType: blob.type }));
      try {
        const row = await run(
          db.from('garments').insert({ ...fields, image_path }).select().single()
        );
        return { ...row, url: URL.createObjectURL(blob) };
      } catch (err) {
        await files.remove([image_path]);
        throw err;
      }
    },
    saveFit: (id, fit) => run(db.from('garments').update({ fit }).eq('id', id)),
    renameGarment: (id, name) => run(db.from('garments').update({ name }).eq('id', id)),
    async deleteGarment(garment) {
      await run(db.from('garments').delete().eq('id', garment.id));
      await files.remove([garment.image_path]);
    },

    listOutfits: () =>
      run(
        db.from('outfits').select('*')
          .order('worn_on', { ascending: false })
          .order('created_at', { ascending: false })
      ),
    addOutfit: (outfit) => run(db.from('outfits').insert(outfit).select().single()),
    deleteOutfit: (id) => run(db.from('outfits').delete().eq('id', id)),
  };
}
