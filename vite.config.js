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
    // 污渍生成与完整通关用例会遍历 128×128 网格 × 7 关，逐元素断言约 34 万次；
    // 在 CI 的 node 22 runner 上偶发超过默认 5s 而随机判红（2026-12-20 出现过一次）。
    // 这里放宽整体超时，避免慢机/高负载时误报失败。
    testTimeout: 30000,
  },
});
