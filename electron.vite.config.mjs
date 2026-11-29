import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

// The dev server needs its HMR websocket, but shipped builds should not allow
// arbitrary localhost connections from the renderer.
const productionCspPlugin = {
  name: 'fucktypora-production-csp',
  apply: 'build',
  transformIndexHtml(html) {
    return html.replace(
      "connect-src 'self' ws://localhost:* ws://127.0.0.1:*;",
      "connect-src 'self';"
    );
  }
};

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        output: {
          format: 'cjs',
          entryFileNames: '[name].js'
        }
      }
    }
  },
  renderer: {
    plugins: [productionCspPlugin]
  }
});
