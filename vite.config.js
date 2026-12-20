import { defineConfig } from 'vite';

export default defineConfig({
  // 相对路径：静态产物体现在任意子路径（/weegames/）下都能跑
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
