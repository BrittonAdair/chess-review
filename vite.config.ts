import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative paths, so the same build works on localhost and under github.io/chess-review/.
  base: './',
  plugins: [react()],
  build: {
    // The opening book is a ~690 kB lazy-loaded JSON chunk (96 kB gzipped); that's expected.
    chunkSizeWarningLimit: 800,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
