import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const build = new Date().toISOString();

export default defineConfig({
  define: { __BUILD__: JSON.stringify(build) },
  // Relative paths, so the same build works on localhost and under github.io/chess-review/.
  base: './',
  plugins: [
    react(),
    {
      // Lets an open app see that a newer version is out (see UpdateBanner).
      name: 'version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
      },
    },
  ],
  build: {
    // The opening book is a ~690 kB lazy-loaded JSON chunk (96 kB gzipped); that's expected.
    chunkSizeWarningLimit: 800,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
