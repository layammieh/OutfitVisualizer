import { defineConfig } from 'vite';

// These let the clothes detector use several processor cores. Without them it
// still works, only slower. Online hosts get the same headers from
// public/_headers (Netlify) and vercel.json (Vercel).
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  server: { headers },
  preview: { headers },
  worker: { format: 'es' },
  optimizeDeps: { include: ['@huggingface/transformers'] },
});
