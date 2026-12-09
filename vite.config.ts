import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';

const VIRTUAL_AUDIO_IDS = 'virtual:static-audio-ids';
const RESOLVED_VIRTUAL_AUDIO_IDS = `\0${VIRTUAL_AUDIO_IDS}`;

function collectStaticAudioMap(rootDir: string): Map<string, string> {
  const map = new Map<string, string>();
  // Prefer public/audio, while also supporting a root-level /audio folder
  const candidates = [path.resolve(rootDir, 'audio'), path.resolve(rootDir, 'public', 'audio')];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.mp3')) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        if (fs.statSync(fullPath).size <= 0) continue;
      } catch {
        continue;
      }
      const id = entry.name.slice(0, -4);
      if (id) {
        map.set(id, fullPath);
      }
    }
  }
  return map;
}

function staticAudioPlugin(rootDir: string, basePath: string): Plugin {
  const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
  const audioPrefix = `${normalizedBase}audio/`;

  return {
    name: 'lexicards-static-audio',
    resolveId(id) {
      if (id === VIRTUAL_AUDIO_IDS) {
        return RESOLVED_VIRTUAL_AUDIO_IDS;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_AUDIO_IDS) {
        const ids = Array.from(collectStaticAudioMap(rootDir).keys()).sort();
        return `export const STATIC_AUDIO_IDS = ${JSON.stringify(ids)};`;
      }
      return null;
    },
    configureServer(server) {
      const publicAudioDir = path.resolve(rootDir, 'public', 'audio');
      const rootAudioDir = path.resolve(rootDir, 'audio');
      for (const dir of [publicAudioDir, rootAudioDir]) {
        if (fs.existsSync(dir)) {
          server.watcher.add(dir);
        }
      }
      const reloadVirtual = (filePath: string) => {
        if (filePath.toLowerCase().endsWith('.mp3')) {
          const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_AUDIO_IDS);
          if (mod) {
            server.moduleGraph.invalidateModule(mod);
          }
        }
      };
      server.watcher.on('add', reloadVirtual);
      server.watcher.on('unlink', reloadVirtual);

      server.middlewares.use((req, res, next) => {
        const reqPath = (req.url || '').split('?')[0];
        if (!reqPath.startsWith(audioPrefix) && !reqPath.startsWith('/audio/')) {
          next();
          return;
        }
        const rawName = decodeURIComponent(reqPath.split('/').pop() || '');
        if (
          !rawName.toLowerCase().endsWith('.mp3') ||
          rawName.includes('/') ||
          rawName.includes('\\') ||
          rawName.includes('..')
        ) {
          next();
          return;
        }
        const rootFile = path.join(rootAudioDir, rawName);
        const publicFile = path.join(publicAudioDir, rawName);
        // Let Vite's native static handler serve public/audio; serve root /audio as fallback
        if (!fs.existsSync(publicFile) && fs.existsSync(rootFile)) {
          res.setHeader('Content-Type', 'audio/mpeg');
          fs.createReadStream(rootFile).pipe(res);
          return;
        }
        next();
      });
    },
    generateBundle() {
      const publicAudioDir = path.resolve(rootDir, 'public', 'audio');
      const rootAudioDir = path.resolve(rootDir, 'audio');
      if (!fs.existsSync(rootAudioDir)) return;
      for (const entry of fs.readdirSync(rootAudioDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.mp3')) continue;
        if (fs.existsSync(path.join(publicAudioDir, entry.name))) continue;
        const source = fs.readFileSync(path.join(rootAudioDir, entry.name));
        if (source.length > 0) {
          this.emitFile({
            type: 'asset',
            fileName: `audio/${entry.name}`,
            source,
          });
        }
      }
    },
  };
}

export default defineConfig(({ command }) => {
  const base = process.env.VITE_BASE_PATH || (command === 'build' ? '/flashcuatoi/' : '/');

  return {
    base,
    plugins: [
      react(),
      staticAudioPlugin(__dirname, base),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'icons/icon-192.svg', 'icons/icon-512.svg'],
        manifest: {
          name: 'LexiCards — Spaced Repetition Vocabulary',
          short_name: 'LexiCards',
          description:
            'Offline-first vocabulary learning app with SM-2 spaced repetition, 5 study modes, and analytics.',
          theme_color: '#4f46e5',
          background_color: '#f8fafc',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            {
              src: 'icons/icon-192.svg',
              sizes: '192x192',
              type: 'image/svg+xml',
              purpose: 'any',
            },
            {
              src: 'icons/icon-512.svg',
              sizes: '512x512',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
          navigateFallbackDenylist: [/\/audio\//],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/.*\.woff2?$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'self-hosted-fonts',
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            dexie: ['dexie', 'dexie-react-hooks'],
            charts: ['recharts'],
            i18n: ['i18next', 'react-i18next'],
          },
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/tests/setup.ts',
      include: ['src/tests/**/*.test.{ts,tsx}'],
      exclude: ['src/tests/e2e/**'],
    },
  };
});
