import { defineConfig } from 'vite';

export default defineConfig({
  // data.ts 用顶层 await 从接口取数据，构建目标需要允许
  esbuild: { target: 'esnext' },
  build: { target: 'esnext' },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3200',
        changeOrigin: false
      }
    }
  }
});
