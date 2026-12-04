# embodied-qc-agent 展示站

深色工业科技风静态站点（React + TypeScript + Tailwind CSS + Framer Motion + Recharts，Vite 构建）。

## 本地开发

```bash
npm install
npm run dev
```

## 构建与部署

```bash
npm run build          # 产物输出至 dist/
# 默认 base 为 /embodied-qc-agent/（GitHub Pages 项目站点）
# 自定义域名或根路径：SITE_BASE=/ npm run build
```

构建产物发布到仓库 `docs/`，GitHub Pages 从 `main` 分支 `/docs` 目录提供访问。
