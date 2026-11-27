import { defineConfig } from 'vite';

/**
 * 设计约束（见任务书 §2 / §6）：
 * - base 用相对路径，产物可整目录丢到任意静态托管（含 itch.io 的 zip 上传）。
 * - phaser 单独成 chunk：它约 1.2 MB 未压缩，单独打包才能让首包预算（≤15 MB）
 *   与游戏代码的体积分开核算，也避免每次改业务代码都让玩家重下引擎。
 * - 不做 sourcemap 发布，但保留 dev 下的浏览体验。
 */
export default defineConfig({
  base: './',
  server: {
    port: 5199,
    strictPort: true,
  },
  preview: {
    port: 5198,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    // phaser 本身就是 1 MB 量级，这个阈值只用于压制噪声，不是放宽预算。
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          phaser: ['phaser'],
        },
      },
    },
  },
});
