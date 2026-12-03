import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { localAudio } from './scripts/vite-local-audio.mjs';

// Relative base so the build works on GitHub Pages sub-paths and anywhere else.
// localAudio(): dev server only, serves git-ignored evaluation audio from assets/imports/ (never built or deployed).
export default defineConfig({ base: './', plugins: [react(), localAudio()] });
