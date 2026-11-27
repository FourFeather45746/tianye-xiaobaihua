import { defineConfig } from 'vitest/config';

/**
 * Vitest 配置。
 *
 * 为什么需要这个文件：vitest 默认按「全盘扫描 .test.ts」找测试。
 * 本项目里有几个目录装的是**项目的拷贝**而不是源码 ——
 * `.deploy/source`（部署用的精简源码快照）、`release/`（分发包）、
 * `art/`（原始出图）、`handoff/` `docs/`（内部文档）。
 * 不排除的话，同一批测试会被**数两遍**，跑出来的"48 文件 / 642 条"
 * 是假的 —— 真实数量是 24 文件 / 321 条。
 *
 * 教训：**加了拷贝目录就要想到 glob。** 测试数量突然翻倍，先查是不是扫重了。
 */
export default defineConfig({
  test: {
    exclude: [
      // —— vitest 默认排除项 ——
      '**/node_modules/**',
      '**/dist/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      '**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*',
      // —— 本项目特有：这些是拷贝，不是源码 ——
      '**/.deploy/**',
      '**/release/**',
      '**/art/**',
      '**/handoff/**',
      '**/docs/**',
    ],
  },
});
