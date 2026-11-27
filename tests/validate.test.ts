/**
 * 校验器的回归测试。
 *
 * 思路：不另写一套"假数据"，而是对真实的 data/ 做深拷贝、打一个补丁，然后断言
 * 校验器恰好因为那个补丁报出对应规则。这样测试和真数据不会漂移——真数据变了，
 * 测试跟着变，而不是测试自己维护一份副本慢慢腐烂。
 *
 * fixtures/invalid/*.json 里每条规则一个最小失败样例，格式：
 *   { name, rule, expect, why, opts?, mutate: [{op?, path, value?}], messageIncludes? }
 * `why` 是给人看的：它解释"这条规则不拦会怎样"，比规则名本身重要。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  foldSchemaDuplicates,
  loadProject,
  runChecks,
  validateDataSchemas,
  type Issue,
  type ProjectData,
} from '../tools/validate';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DIR = join(ROOT, 'tests/fixtures/invalid');

interface Mutation {
  op?: 'set' | 'delete' | 'push';
  path: string;
  value?: unknown;
}

interface Fixture {
  name: string;
  rule: string;
  expect: 'error' | 'warning';
  why: string;
  opts?: { strict?: boolean };
  mutate: Mutation[];
  messageIncludes?: string;
}

/** 真数据只读一次；每个用例拿到的是深拷贝，互不影响。 */
const base: ProjectData = loadProject(ROOT).data;

function clone(): ProjectData {
  return structuredClone(base);
}

function walk(root: unknown, parts: string[]): { parent: Record<string, unknown>; key: string } {
  let cur: unknown = root;
  for (const p of parts) {
    if (cur === null || typeof cur !== 'object') throw new Error(`路径走不通：${parts.join('.')}`);
    const isArr = Array.isArray(cur);
    const key = isArr ? String(Number(p)) : p;
    const next = (cur as Record<string, unknown>)[key];
    if (next === undefined) throw new Error(`路径不存在：${parts.join('.')}（在 ${p} 处断了）`);
    cur = next;
  }
  return { parent: cur as Record<string, unknown>, key: '' };
}

/** 按点分路径改一处数据。数组下标直接写数字，如 cards.1.pair.0。 */
function apply(data: ProjectData, mutations: Mutation[]): void {
  for (const m of mutations) {
    const parts = m.path.split('.');
    const last = parts.pop();
    if (!last) throw new Error(`补丁路径为空：${m.path}`);
    const { parent } = walk(data, parts);
    const op = m.op ?? 'set';
    if (Array.isArray(parent)) {
      const idx = Number(last);
      if (!Number.isInteger(idx)) throw new Error(`数组下标必须是数字：${m.path}`);
      if (op === 'delete') parent.splice(idx, 1);
      else if (op === 'push') throw new Error(`push 的目标必须是数组本身：${m.path}`);
      else parent[idx] = m.value;
      continue;
    }
    if (op === 'delete') delete parent[last];
    else if (op === 'push') {
      const arr = parent[last];
      if (!Array.isArray(arr)) throw new Error(`push 的目标不是数组：${m.path}`);
      arr.push(m.value);
    } else parent[last] = m.value;
  }
}

interface Buckets {
  errors: Issue[];
  warnings: Issue[];
}

function check(data: ProjectData, opts: { strict?: boolean } = {}): Buckets {
  const report = runChecks(data, opts);
  return {
    // 与 CLI 同一条合并逻辑：Schema 错误在前，同一处的重复折掉
    errors: [...foldSchemaDuplicates(validateDataSchemas(ROOT, data), report.errors), ...report.errors],
    warnings: report.warnings,
  };
}

const fixtures: Fixture[] = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(FIXTURE_DIR, f), 'utf8')) as Fixture);

describe('数据本身', () => {
  it('真实数据零错误', () => {
    const r = check(clone());
    expect(r.errors.map((e) => `${e.file} ${e.rule} ${e.message}`)).toEqual([]);
  });

  it('计数与设计基线一致', () => {
    const report = runChecks(clone());
    expect(report.stats).toMatchObject({
      decisionNodes: 14,
      choices: 41,
      items: 24,
      cards: 6,
      scenes: 29,
      // 10 张独立立绘 ＋ baihua_2018 / shiping_2018（复用 base 图，D-01 旧图不补）
      roles: 12,
    });
  });

  it('真实数据不再有设计漂移（2026-11-12 设计侧已修）', () => {
    const w = runChecks(clone()).warnings;
    expect(w.filter((x) => x.rule === 'D1' || x.rule === 'D2')).toEqual([]);
  });

  it('漂移探测本身没失效：塞一份退化的数据仍能报出来', () => {
    // D1：三个选项写完全相同的 set（连情感标记都一样）——典型的复制粘贴漏改
    const d1 = clone();
    apply(d1, [
      { path: 'decisionNodes.nodes.0.choices.0.set', value: { M01: 'pole' } },
      { path: 'decisionNodes.nodes.0.choices.1.set', value: { M01: 'pole' } },
      { path: 'decisionNodes.nodes.0.choices.2.set', value: { M01: 'pole' } },
    ]);
    expect(check(d1).warnings.some((x) => x.rule === 'D1')).toBe(true);

    // D2：词表少一个标记
    const d2 = clone();
    apply(d2, [{ op: 'delete', path: 'decisionNodes.memoryMarks.M12' }]);
    expect(check(d2).warnings.some((x) => x.rule === 'D2')).toBe(true);
  });

  it('--strict 把悬空引用升级成错误', () => {
    // Ch.7 交付前这条测试是靠真实数据里"还没写的章"来触发的；
    // Ch.7 齐了之后真实数据没有悬空引用，所以改成自己造一条断链。
    const make = (): ProjectData => {
      const d = clone();
      const node = d.nodes[0];
      if (!node) throw new Error('缺少节点');
      node.next = '__不存在的节点__';
      return d;
    };

    const lenient = runChecks(make());
    const strict = runChecks(make(), { strict: true });
    expect(lenient.errors.some((e) => e.rule === 'R1')).toBe(false);
    expect(lenient.warnings.some((w) => w.rule === 'R1')).toBe(true);
    expect(strict.errors.some((e) => e.rule === 'R1')).toBe(true);
  });

  it('R16 放行剪影人物：名录里有、没立绘的角色写得进 present', () => {
    // 这是 T5.2 的核心：剪影人物只可能在 present 里出场，
    // 旧白名单（查立绘表）会把"写对了"判成"写错了"
    const d = clone();
    const node = d.nodes[0];
    if (!node) throw new Error('缺少节点');
    (node as { present?: unknown }).present = [{ role: 'grandpa' }, { role: 'wild_kid_leader' }];
    expect(check(d).errors.filter((e) => e.rule === 'R16')).toEqual([]);
  });

  it('R16 仍然拦住真错字，并在文案里点出剪影人物', () => {
    const d = clone();
    const node = d.nodes[0];
    if (!node) throw new Error('缺少节点');
    (node as { present?: unknown }).present = [{ role: 'oldmam' }];
    const errs = check(d).errors.filter((e) => e.rule === 'R16');
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toContain('不是已知角色');
    expect(errs[0]?.message).toContain('grandpa');
  });
});

describe('每条规则都有最小失败样例', () => {
  it('fixtures 覆盖了 R1–R16 与 Schema', () => {
    const rules = new Set(fixtures.map((f) => f.rule));
    for (const r of [
      'Schema',
      'R1',
      'R2',
      'R3',
      'R4',
      'R5',
      'R6',
      'R7',
      'R8',
      'R9',
      'R10',
      'R11',
      'R12',
      'R13',
      'R14',
      'R15',
      'R16',
    ]) {
      expect(rules.has(r), `缺少 ${r} 的失败样例`).toBe(true);
    }
  });

  it.each(fixtures.map((f) => [f.name, f] as const))('%s', (_name, fixture) => {
    const data = clone();
    apply(data, fixture.mutate);
    const buckets = check(data, fixture.opts);
    const pool = fixture.expect === 'error' ? buckets.errors : buckets.warnings;
    const hit = pool.filter((i) => {
      if (i.rule !== fixture.rule) return false;
      if (!fixture.messageIncludes) return true;
      return `${i.path ?? ''} ${i.message}`.includes(fixture.messageIncludes);
    });
    expect(
      hit.length,
      `${fixture.name}（${fixture.rule}）没有报出来。规则意图：${fixture.why}\n` +
        `实际拿到：${pool.map((i) => `${i.rule}:${i.message}`).join(' / ') || '（空）'}`,
    ).toBeGreaterThan(0);
  });
});
