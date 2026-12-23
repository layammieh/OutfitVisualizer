// Both stores expose the same functions, so the rest of the app never cares
// which one is in use. Supabase is used as soon as .env is filled in.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;

export const isCloud = Boolean(url && key);

export async function openStore() {
  if (isCloud) return (await import('./cloud.js')).createCloudStore(url, key);
  return (await import('./local.js')).createLocalStore();
}
