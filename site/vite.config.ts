import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages 项目站点：默认部署在 /embodied-qc-agent/ 子路径
// 如需部署到自定义域名或根路径，设置环境变量 SITE_BASE=/ 再构建
export default defineConfig({
  plugins: [react()],
  base: process.env.SITE_BASE ?? '/embodied-qc-agent/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
});
