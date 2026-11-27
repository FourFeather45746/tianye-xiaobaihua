/**
 * 在场者的"淡墨"呈现（T5.2 §F2）——这条用来说给编译器之外的人看。
 *
 * 为什么值得单独一个测试文件：在场者的滤镜是一个**纯视觉常量**，它写错了不会有任何报错。
 * T5.1 就是把它写成 brightness(.55)，结果水墨立绘本来大面积浓黑，再压暗 45% 之后
 * 整张脸糊成一块黑——present[].mood 写得再准也没人看得见。
 *
 * 所以这里把"不许往暗里压、必须去饱和"变成断言，任何人想调这个数都会被拦一次。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/ui/theme.css'), 'utf8');

/** 取某个自定义属性的值（只处理本案的单行声明） */
function token(name: string): string {
  const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(css);
  if (!match?.[1]) throw new Error(`theme.css 里找不到 ${name}`);
  return match[1].trim();
}

describe('在场者滤镜（T5.2 §F2/§2.3）', () => {
  it('滤镜里不得出现小于 1 的 brightness（不许再压暗，压暗=脸没了）', () => {
    const filter = token('--portrait-present-filter');
    const values = [...filter.matchAll(/brightness\(\s*([\d.]+)\s*\)/g)].map((m) => Number(m[1]));
    for (const v of values) expect(v).toBeGreaterThanOrEqual(1);
  });

  it('必须有去饱和（grayscale 或 saturate<1）——"退到后面"靠浓淡不靠变黑', () => {
    const filter = token('--portrait-present-filter');
    const gray = /grayscale\(\s*([\d.]+)\s*\)/.exec(filter);
    const sat = /saturate\(\s*([\d.]+)\s*\)/.exec(filter);
    const hasGray = gray ? Number(gray[1]) > 0 : false;
    const hasSat = sat ? Number(sat[1]) < 1 : false;
    expect(hasGray || hasSat).toBe(true);
  });

  it('尺寸与透明度是任务单定的数：86% 与 92%', () => {
    expect(Number(token('--portrait-present-scale'))).toBeCloseTo(0.86, 3);
    expect(Number(token('--portrait-present-opacity'))).toBeCloseTo(0.92, 3);
  });

  it('样式真的用上了这几个变量（不是改了变量却没人引用）', () => {
    const block = /\.portrait-present\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? '';
    expect(block).toContain('var(--portrait-present-filter)');
    expect(block).toContain('var(--portrait-present-opacity)');
    expect(block).toContain('var(--portrait-present-scale)');
  });
});
