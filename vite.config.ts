import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/**
 * Three pages, three windows: the transparent overlay the frog lives in, the
 * settings window the tray opens, and the big pond, made only while it is open.
 * One bundle each, sharing the pet chunk.
 *
 * Port 1420 is the one `tauri.conf.json` points `devUrl` at. `strictPort`,
 * because a dev server that quietly moves to 1421 leaves Tauri loading nothing.
 */
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Cargo's build output lives under src-tauri, and watching it fails with
    // EBUSY on the DLL the linker is still holding — which kills the server.
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    // `three` is most of the overlay, and it is loaded from disk, not a network.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        overlay: page('index.html'),
        settings: page('settings.html'),
        pond: page('pond.html'),
      },
    },
  },
})
