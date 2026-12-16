// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const cesiumRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/cesium/Build/Cesium');
const mime: Record<string, string> = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.css': 'text/css', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.xml': 'application/xml',
};

// Vite 开发服务器会把未匹配路径回退成 index.html；Cesium 天空盒若拿到 HTML 会在解码时中断整帧渲染。
function serveCesiumAssets(): Plugin {
  return {
    name: 'serve-cesium-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (!url.startsWith('/cesium/')) return next();
        const file = path.resolve(cesiumRoot, decodeURIComponent(url.slice('/cesium/'.length)));
        const rel = path.relative(cesiumRoot, file);
        if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.setHeader('Content-Type', mime[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    serveCesiumAssets(),
    viteStaticCopy({
      targets: ['ThirdParty', 'Workers', 'Assets', 'Widgets'].map(name => ({
        src: `node_modules/cesium/Build/Cesium/${name}`,
        dest: 'cesium',
        rename: { stripBase: 4 },
      })),
    }),
  ],
  // Cesium 的 worker、高程解码器和天空纹理在开发与构建产物中使用同一相对位置。
  define: { CESIUM_BASE_URL: JSON.stringify('./cesium/') },
  build: { target: 'es2022', chunkSizeWarningLimit: 7000 },
});
