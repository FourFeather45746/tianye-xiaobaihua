/**
 * 数据契约校验器（任务书 §5-T2）。
 *
 * 用法：
 *   pnpm validate            # 日常：R1 的悬空引用记为警告（剧本还在分批交付）
 *   pnpm validate --strict   # CI/发版：悬空引用升级为错误
 *   pnpm validate ./some-dir # 指定项目根目录（测试用）
 *
 * 两层职责，故意分开：
 *   1) JSON Schema（data/schema/*.json）管"形状"——缺字段、拼错键、类型不对；
 *   2) 本文件的 R1–R7 管"语义"——悬空引用、F5 被写、跨文件对不上、字数超标。
 * 分开的原因是：Schema 只能报 additionalProperties，而编剧需要看到的是
 * "B09 的选项写了 F5"这种能直接改的话。
 *
 * 退出码：有 error → 1；只有 warning → 0。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv, { type ErrorObject } from 'ajv';
import { fileOfChapter, chapterIdOfFile } from '../src/core/chapter-files';
import { checkChapterEdges } from '../src/core/script-loader';
import { resolveRoleNames } from '../src/core/portrait';
import { createRoster, describeSilhouettes, findCharacter, type CharacterRoster } from '../src/core/characters';
import type { DossierDef } from '../src/core/memory-book';
import { PUZZLE_RANGES } from '../src/core/state';
import type {
  AssetManifest,
  CardDef,
  ChaptersFile,
  EndingMeta,
  ItemDef,
  PortraitMoodsFile,
  ScriptNode,
} from '../src/core/types';

/* ------------------------------------------------------------------ *
 * 0. 契约常量
 * ------------------------------------------------------------------ */

const SCHEMA_DIR = 'data/schema';
const SCHEMA_BASE = 'https://tianye.local/schema/';

/**
 * 可写 Flag 的类型表。派生值（F4/F5/F8）故意不在表里——它们只能被算出来，不能写。
 *
 * F4/F8 各自拆成两半：F4 = F4a + F4b、F8 = F8a + F8b。
 * 拆的理由是"每个可写变量只有一个写入来源"：B08 和 B09 都想影响 F4，
 * 若共用一个键，后写的会覆盖先写的，玩家的前一个选择就被吃掉了。
 */
const FLAG_TYPES = {
  F1: 'boolean',
  F2: 'boolean',
  F3: ['light', 'stone', 'hand'],
  F4a: [0, 1],
  F4b: [0, 1],
  F6: ['keep', 'sell', 'idle'],
  F7: ['say', 'write', 'silent'],
  F8a: [0, 1],
  F8b: [0, 1],
} as const;

/** 派生值：只读，节点写它就是错。取值范围用于 R5 的门禁检查。 */
const DERIVED_TYPES = {
  F4: [0, 1, 2],
  F5: [0, 1, 2, 3],
  F8: [0, 1, 2],
} as const;

/**
 * 每章节点数配额（设计基线 §3.2）。合计 459 = 主线 3.6–4 小时。
 *
 * 写死在代码里、不去 import 设计文档：文档会被人改，改了也不会有任何东西响；
 * 这份常量改错则 `pnpm validate` 立刻红，而且红在"节点数"，改稿的人一眼知道该看哪。
 */
const NODE_QUOTA: Record<string, number> = {
  prologue: 18,
  ch01: 62,
  ch02: 55,
  ch03: 70,
  ch04: 96,
  ch05: 58,
  ch06: 84,
  ch07: 34,
};

const isDerivedKey = (k: string): k is keyof typeof DERIVED_TYPES => k in DERIVED_TYPES;

/** 派生值的来路，报错时直接告诉作者该怎么算，而不是只说"不许写"。 */
const DERIVED_HINT: Record<string, string> = {
  F4: 'F4 = F4a + F4b（B08 写 F4a、B09 写 F4b）',
  F5: 'F5 由物证件数分档（0–5 件=0、6–11=1、12–17=2、18–24=3）',
  F8: 'F8 = F8a + F8b（B10 写 F8a、B11 写 F8b）',
};

/**
 * 说话人别名：剧本里会出现「11 岁的家满」这种年龄变体，立绘却只有一个。
 *
 * 别名表现在只有一份，在 src/core/portrait.ts —— 运行时要靠它决定画谁，
 * 校验器要靠它判断"这个 speaker 有没有立绘"，两处各存一份必然漂开。
 * 设计侧新增别名时写进 data/portrait-moods.json 的 aliases 即可，优先级更高。
 */

/** 节点字数上限（设计侧 §6④：按节点类型分档，超出仅警告） */
const LINE_BUDGET: Record<string, { lines: number; chars: number }> = {
  memory: { lines: 2, chars: 60 },
  line: { lines: 4, chars: 120 },
  narrative: { lines: 4, chars: 120 },
  cg: { lines: 4, chars: 120 },
  chapterEnd: { lines: 4, chars: 120 },
};

/* ------------------------------------------------------------------ *
 * 1. 报告结构
 * ------------------------------------------------------------------ */

export interface Issue {
  /** 出问题的文件（相对项目根） */
  file: string;
  /** 能定位到节点就带上节点 id */
  node?: string;
  /** 数据里的位置，如 choices[0].set.F5 */
  path?: string;
  rule: string;
  message: string;
}

export interface Stats {
  nodes: number;
  decisionNodes: number;
  choices: number;
  items: number;
  cards: number;
  scenes: number;
  roles: number;
  nodeChars: number;
}

export interface Report {
  errors: Issue[];
  warnings: Issue[];
  notes: string[];
  stats: Stats;
}

export interface ProjectData {
  manifest: AssetManifest;
  moods: PortraitMoodsFile;
  /**
   * 角色名录：谁存在（characters.json），与立绘表 moods 各管一件事。
   * R16 查名录，不查立绘表——剪影人物写得进 present，只是运行时画不出来。
   */
  roster: CharacterRoster;
  chapters: ChaptersFile;
  decisionNodes: { nodes: ScriptNode[]; memoryMarks: Record<string, string[]> };
  /** data/script/nodes/*.json 摊平后的节点（尚未交付时为空） */
  nodes: ScriptNode[];
  items: ItemDef[];
  cards: CardDef[];
  /** 结局表（data/endings.json 的数组层）；判定式在 core，这里只管元数据 */
  endings: EndingMeta[];
  /** 人物档案（data/dossiers.json 的数组层）；记忆册按章解锁的料全在这里 */
  dossiers: DossierDef[];
  /** 音频编排（data/audio.json）；形状归 audio.schema.json 管，这里只取交叉校验要用的几段 */
  audio: AudioConfig;
}

/**
 * `data/audio.json` 里交叉校验真正用到的部分。
 *
 * 只声明要用到的键：schema 已经把形状锁死了，这里多写一遍类型只会让两处真相源
 * 有机会对不上——而它们对不上时，谁也说不清该信哪个。
 */
export interface AudioConfig {
  titleBgm?: string;
  chapterBgm: Record<string, string>;
  endingBgm: Record<string, string>;
  chapterAmbient: Record<string, { key: string; gain: number }>;
}

interface Opts {
  strict?: boolean;
  /** 项目根目录。CLI 传真实路径，单测不传时用 cwd——用来核对 public/assets 下的文件是否存在 */
  root?: string;
}

/* ------------------------------------------------------------------ *
 * 2. 读盘
 * ------------------------------------------------------------------ */

function readJson<T>(root: string, rel: string): T {
  const p = join(root, rel);
  if (!existsSync(p)) throw new Error(`找不到文件：${rel}`);
  return JSON.parse(readFileSync(p, 'utf8')) as T;
}

export function loadProject(root: string): { data: ProjectData; nodesFile: string[] } {
  const nodesDir = join(root, 'data/script/nodes');
  const nodesFile = existsSync(nodesDir)
    ? readdirSync(nodesDir).filter((f) => f.endsWith('.json')).sort()
    : [];
  const nodes: ScriptNode[] = [];
  for (const f of nodesFile) {
    const arr = readJson<ScriptNode[]>(root, `data/script/nodes/${f}`);
    nodes.push(...arr);
  }

  return {
    nodesFile,
    data: {
      manifest: readJson<AssetManifest>(root, 'data/manifest.json'),
      moods: readJson<PortraitMoodsFile>(root, 'data/portrait-moods.json'),
      roster: createRoster(readJson<unknown>(root, 'data/characters.json')),
      chapters: readJson<ChaptersFile>(root, 'data/script/chapters.json'),
      decisionNodes: readJson(root, 'data/script/decision-nodes.json'),
      nodes,
      items: readJson<{ items: ItemDef[] }>(root, 'data/items.json').items,
      cards: readJson<{ cards: CardDef[] }>(root, 'data/cards.json').cards,
      endings: readJson<{ endings: EndingMeta[] }>(root, 'data/endings.json').endings,
      dossiers: readJson<{ dossiers: DossierDef[] }>(root, 'data/dossiers.json').dossiers,
      audio: readJson<AudioConfig>(root, 'data/audio.json'),
    },
  };
}

/* ------------------------------------------------------------------ *
 * 3. JSON Schema 层
 * ------------------------------------------------------------------ */

/** 把 Ajv 的错误翻成能直接照着改的中文 */
function describe(err: ErrorObject): string {
  const at = err.instancePath || '(根)';
  switch (err.keyword) {
    case 'required':
      return `${at} 缺少必填字段 "${err.params.missingProperty}"`;
    case 'additionalProperties':
      return `${at} 出现未知字段 "${err.params.additionalProperty}"（拼错了？还是契约里没有这一项）`;
    case 'type':
      return `${at} 类型应为 ${err.params.type}`;
    case 'enum':
      return `${at} 取值 "${err.params.allowedValues?.join(' / ')}" 之一才合法`;
    case 'const':
      return `${at} 必须固定为 ${JSON.stringify(err.params.allowedValue)}`;
    case 'pattern':
      return `${at} 不符合命名规则 ${err.params.pattern}`;
    case 'minLength':
    case 'maxLength':
      return `${at} 长度应在 ${err.params.limit === undefined ? '' : ''}规定范围内（${err.keyword} ${JSON.stringify(err.params)}）`;
    case 'minItems':
    case 'maxItems':
      return `${at} 条数越界（${err.keyword} ${JSON.stringify(err.params)}）`;
    case 'uniqueItems':
      return `${at} 有重复项`;
    case 'minimum':
    case 'maximum':
      return `${at} 数值越界（${err.keyword} ${JSON.stringify(err.params)}）`;
    case 'if':
      return `${at} 条件分支未通过（${err.keyword}）`;
    default:
      return `${at} 不符合 Schema（${err.keyword}）`;
  }
}

const nodeIndexRe = /^\/nodes\/(\d+)/;

function schemaIssues(
  file: string,
  errors: ErrorObject[] | null | undefined,
  raw?: unknown,
): Issue[] {
  if (!errors) return [];
  return errors.map((e) => {
    const node = nodeIndexRe.exec(e.instancePath)?.[1];
    const id =
      node !== undefined && raw && typeof raw === 'object'
        ? ((raw as { nodes?: { id?: string }[] }).nodes?.[Number(node)]?.id ?? undefined)
        : undefined;
    return {
      file,
      node: id,
      path: e.instancePath.replace(nodeIndexRe, 'nodes[i]') || undefined,
      rule: 'Schema',
      message: describe(e),
    };
  });
}

/* ------------------------------------------------------------------ *
 * 4. 语义层 R1–R7
 * ------------------------------------------------------------------ */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 按码点计"字"，去掉空白。中文标点算字数——它占版面。 */
function countChars(s: string): number {
  return [...s.replace(/\s/g, '')].length;
}

/** F/M 键分类 */
function isFlagKey(k: string): k is keyof typeof FLAG_TYPES {
  return k in FLAG_TYPES;
}
function isMoodKey(k: string): boolean {
  return /^M(0[1-9]|1[0-9])$/.test(k);
}

export function runChecks(data: ProjectData, opts: Opts = {}): Report {
  const projectRoot = opts.root ?? process.cwd();
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const notes: string[] = [];
  const strict = opts.strict ?? false;

  const { manifest, moods, roster, chapters, decisionNodes, nodes, items, cards } = data;

  const itemIds = new Set(items.map((i) => i.id));
  const cardIds = new Set(cards.map((c) => c.id));
  const sceneIds = new Set(Object.keys(manifest.scenes));
  const portraitIds = new Set(Object.keys(manifest.portraits));

  const allNodes: { node: ScriptNode; file: string }[] = [
    ...decisionNodes.nodes.map((n) => ({ node: n, file: 'data/script/decision-nodes.json' })),
    ...nodes.map((n) => ({ node: n, file: 'data/script/nodes/*.json' })),
  ];
  const nodeIds = new Set(allNodes.map((n) => n.node.id));

  const E = (i: Omit<Issue, 'rule'> & { rule?: string }): void => {
    errors.push({ rule: i.rule ?? 'R?', ...i } as Issue);
  };
  const W = (i: Omit<Issue, 'rule'> & { rule?: string }): void => {
    warnings.push({ rule: i.rule ?? 'R?', ...i } as Issue);
  };

  /* ---- 别名解析：jiaman_11 → jiaman，a_then_b 拆成两个（实现只在 core/portrait 里有一份） ---- */
  const resolveRole = (name: string): string[] => resolveRoleNames(name, moods.aliases);

  /* ================= R1 悬空引用 / 不可达 ================= */
  const dangling: Issue[] = [];
  const chapterEntry = new Map<string, string>();

  if (allNodes.length === 0) {
    notes.push('剧本节点（data/script/nodes/*.json）尚未交付：R1 的悬空引用与可达性检查已跳过。');
  } else {
    for (const { node, file } of allNodes) {
      const targets: { to: string; where: string }[] = [];
      if (node.next) targets.push({ to: node.next, where: 'next' });
      node.choices?.forEach((c, i) => targets.push({ to: c.next, where: `choices[${i}].next` }));
      for (const t of targets) {
        if (!nodeIds.has(t.to)) {
          dangling.push({
            file,
            node: node.id,
            path: t.where,
            rule: 'R1',
            message: `指向不存在的节点 "${t.to}"`,
          });
        }
      }
    }
    // 可达性：从各章 entryNode 出发做 BFS
    const graph = new Map<string, string[]>();
    for (const { node } of allNodes) {
      const outs = [
        node.next,
        node.skipTo,
        node.puzzleTimer?.onTimeoutTo,
        ...(node.choices ?? []).map((c) => c.next),
      ].filter((x): x is string => typeof x === 'string');
      graph.set(node.id, outs);
    }
    const seen = new Set<string>();
    const queue: string[] = [];
    for (const ch of Object.values(chapters.chapters)) {
      chapterEntry.set(ch.id, ch.entryNode);
      if (nodeIds.has(ch.entryNode)) queue.push(ch.entryNode);
      else
        W({
          file: 'data/script/chapters.json',
          path: `${ch.id}.entryNode`,
          rule: 'R1',
          message: `章节入口节点 "${ch.entryNode}" 还没有写（编剧未交付该章）`,
        });
    }
    // 热点也是入口：玩家点场景里的一块地方就会跳进那个节点。
    // 不把 manifest 里的节点算进来，解谜分支会被整片误报成"到不了"。
    for (const scene of Object.values(manifest.scenes ?? {})) {
      for (const hotspot of scene.hotspots ?? []) {
        if (typeof hotspot.nodeId === 'string' && nodeIds.has(hotspot.nodeId)) queue.push(hotspot.nodeId);
      }
    }
    while (queue.length) {
      const cur = queue.shift() as string;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of graph.get(cur) ?? []) if (!seen.has(nxt)) queue.push(nxt);
    }
    const unreachable = allNodes.filter((n) => !seen.has(n.node.id)).map((n) => n.node.id);
    if (unreachable.length)
      W({
        file: 'data/script/*',
        rule: 'R1',
        message: `${unreachable.length} 个节点从任何章节入口都到不了：${unreachable.slice(0, 8).join('、')}${unreachable.length > 8 ? '…' : ''}`,
      });
  }

  if (dangling.length) {
    // strict 下悬空是错误；日常模式下它是警告——剧本按章交付，中途必然悬空
    for (const d of dangling) (strict ? E : W)(d);
    if (!strict)
      notes.push(`R1 有 ${dangling.length} 处悬空 next（剧本分批交付中，--strict 会升级为错误）。`);
  }

  /* ================= R2 set 的类型与取值 ================= */
  const checkSet = (
    file: string,
    nodeId: string | undefined,
    where: string,
    set: unknown,
  ): void => {
    if (!isPlainObject(set)) return;
    for (const [k, v] of Object.entries(set)) {
      const path = `${where}.${k}`;
      if (isDerivedKey(k)) continue; // R4 专门处理，避免一个错报两遍
      if (isMoodKey(k)) {
        if (typeof v !== 'string') {
          E({ file, node: nodeId, path, rule: 'R2', message: `${k} 只能写字符串（当前是 ${typeof v}）` });
          continue;
        }
        const allowed = decisionNodes.memoryMarks?.[k];
        if (!allowed) {
          E({ file, node: nodeId, path, rule: 'R2', message: `${k} 没有在 memoryMarks 里声明` });
        } else if (!allowed.includes(v)) {
          E({
            file,
            node: nodeId,
            path,
            rule: 'R2',
            message: `${k} 的值 "${v}" 不在词表 [${allowed.join(', ')}] 里`,
          });
        }
        continue;
      }
      if (!isFlagKey(k)) {
        E({ file, node: nodeId, path, rule: 'R2', message: `"${k}" 不是可写变量` });
        continue;
      }
      const spec = FLAG_TYPES[k];
      if (typeof spec === 'string') {
        if (typeof v !== spec)
          E({ file, node: nodeId, path, rule: 'R2', message: `${k} 是${spec === 'boolean' ? '布尔' : '字符串'}值，不能写 ${JSON.stringify(v)}` });
      } else if (spec.some((x) => typeof x === 'number')) {
        const [lo, hi] = [spec[0] as number, spec[spec.length - 1] as number];
        if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi)
          E({ file, node: nodeId, path, rule: 'R2', message: `${k} 必须是 ${lo}–${hi} 的整数，不能写 ${JSON.stringify(v)}` });
      } else if (!spec.includes(v as never)) {
        E({ file, node: nodeId, path, rule: 'R2', message: `${k} 只能取 ${spec.join(' / ')}，不能写 ${JSON.stringify(v)}` });
      }
    }
  };

  for (const { node, file } of allNodes) {
    checkSet(file, node.id, 'set', node.set);
    node.choices?.forEach((c, i) => checkSet(file, node.id, `choices[${i}].set`, c.set));
  }

  /* ================= R3 grants / unlockCards ================= */
  const grantOwner = new Map<string, string>();
  for (const { node, file } of allNodes) {
    for (const id of node.grants ?? []) {
      if (!itemIds.has(id))
        E({ file, node: node.id, path: 'grants', rule: 'R3', message: `授予了不存在的物证 "${id}"` });
      const owner = grantOwner.get(id);
      if (owner && owner !== node.id)
        E({ file, node: node.id, path: 'grants', rule: 'R3', message: `"${id}" 已被 ${owner} 授予，同一物证不得在两处授予（会让 F5 计数虚高）` });
      else grantOwner.set(id, node.id);
    }
    for (const id of node.unlockCards ?? []) {
      if (!cardIds.has(id))
        E({ file, node: node.id, path: 'unlockCards', rule: 'R3', message: `解锁了不存在的真相卡 "${id}"` });
    }
  }

  /* ================= R4 派生值禁写（F4 / F5 / F8） ================= */
  for (const { node, file } of allNodes) {
    const hits: { path: string; key: string }[] = [];
    const scan = (set: unknown, where: string): void => {
      if (!isPlainObject(set)) return;
      for (const k of Object.keys(set)) if (isDerivedKey(k)) hits.push({ path: `${where}.${k}`, key: k });
    };
    scan(node.set, 'set');
    node.choices?.forEach((c, i) => scan(c.set, `choices[${i}].set`));
    for (const h of hits)
      E({
        file,
        node: node.id,
        path: h.path,
        rule: 'R4',
        message: `${h.key} 是派生值，任何节点都不得写入——${DERIVED_HINT[h.key] ?? ''}`,
      });
  }

  // R4 附带的对账：数据里登记的派生值必须与代码里的算法一致。
  // 两处各写一份说明迟早会飘（数据说 0–2、代码算出 0–3 这种），飘了就直接报。
  const declaredDerived =
    (decisionNodes as { derivedVars?: Record<string, { expr: string; range: string; desc: string }> }).derivedVars ?? {};
  for (const k of Object.keys(DERIVED_TYPES))
    if (!(k in declaredDerived))
      E({
        file: 'data/script/decision-nodes.json',
        path: `derivedVars.${k}`,
        rule: 'R4',
        message: `${k} 是代码里的派生值，但数据里没登记它的算法——补一条 {expr, range, desc}，让写剧本的人知道它从哪来`,
      });
  for (const [k, v] of Object.entries(declaredDerived)) {
    if (!isDerivedKey(k)) {
      E({
        file: 'data/script/decision-nodes.json',
        path: `derivedVars.${k}`,
        rule: 'R4',
        message: `${k} 登记成了派生值，但代码里它不在派生值名单内（${Object.keys(DERIVED_TYPES).join('/')}）——要么它该是可写的，要么 derive() 漏算了`,
      });
      continue;
    }
    const spec = DERIVED_TYPES[k];
    const expect = `${spec[0]}–${spec[spec.length - 1]}`;
    const actual = v.range.replace('-', '–');
    if (actual !== expect)
      E({
        file: 'data/script/decision-nodes.json',
        path: `derivedVars.${k}.range`,
        rule: 'R4',
        message: `${k} 的区间写的是 ${v.range}，按代码里的算法应为 ${expect}`,
      });
  }

  /* ================= R5 requires ================= */
  for (const { node, file } of allNodes) {
    node.choices?.forEach((c, i) => {
      const r = c.requires;
      if (!r) return;
      const path = `choices[${i}].requires`;
      const writable = isFlagKey(r.flag);
      const derived = isDerivedKey(r.flag);
      if (!writable && !derived) {
        E({
          file,
          node: node.id,
          path,
          rule: 'R5',
          message: `requires.flag 只能引用可写变量（F1/F2/F3/F4a/F4b/F6/F7/F8a/F8b）或派生值（F4/F5/F8），不能是 "${r.flag}"`,
        });
        return;
      }
      // 派生值一定是数值，走数值分支；可写变量按 FLAG_TYPES 查
      const spec: string | readonly (string | number)[] = derived
        ? (DERIVED_TYPES[r.flag as keyof typeof DERIVED_TYPES] as readonly number[])
        : (FLAG_TYPES[r.flag as keyof typeof FLAG_TYPES] as string | readonly (string | number)[]);
      if (typeof spec === 'string') {
        if (r.op !== 'eq')
          E({ file, node: node.id, path: `${path}.op`, rule: 'R5', message: `${r.flag} 是布尔值，只能用 eq 比较` });
        if (typeof r.value !== 'boolean')
          E({ file, node: node.id, path: `${path}.value`, rule: 'R5', message: `${r.flag} 是布尔值，value 必须是 true/false` });
      } else if (spec.some((x) => typeof x === 'number')) {
        if (typeof r.value !== 'number')
          E({ file, node: node.id, path: `${path}.value`, rule: 'R5', message: `${r.flag} 是数值，value 必须是数字` });
        else if (r.op === 'eq' && !spec.includes(r.value))
          E({
            file,
            node: node.id,
            path: `${path}.value`,
            rule: 'R5',
            message: `${r.flag} 的取值只能是 ${spec.join('/')}，写 ${r.value} 永远不会成立`,
          });
      } else {
        if (typeof r.value !== 'string')
          E({ file, node: node.id, path: `${path}.value`, rule: 'R5', message: `${r.flag} 是枚举，value 必须是字符串` });
        else if (!spec.includes(r.value))
          E({
            file,
            node: node.id,
            path: `${path}.value`,
            rule: 'R5',
            message: `${r.flag} 只能取 ${spec.join(' / ')}，写 "${r.value}" 永远不会成立`,
          });
      }
    });
  }

  /* ================= R8 变量单一来源 ================= */
  // 一个可写变量只能由一个节点写；而且那个节点的选项必须真的写出差别。
  // 这是 D1 那个 bug 的通用防线：D1 只看"同一节点内三选项同值"，
  // 看不到"B03 写 F1、B04 也写 F1"这种跨节点覆盖。
  const sources = new Map<string, Map<string, Set<string>>>(); // var -> nodeId -> 该节点写过的值
  for (const { node } of allNodes) {
    const record = (set: unknown): void => {
      if (!isPlainObject(set)) return;
      for (const [k, v] of Object.entries(set)) {
        if (!isFlagKey(k)) continue; // 派生值禁写由 R4 管，M 标记本来就允许多处写
        const perNode = sources.get(k) ?? new Map<string, Set<string>>();
        const vals = perNode.get(node.id) ?? new Set<string>();
        vals.add(JSON.stringify(v));
        perNode.set(node.id, vals);
        sources.set(k, perNode);
      }
    };
    record(node.set);
    node.choices?.forEach((c) => record(c.set));
  }
  for (const [k, perNode] of sources) {
    if (perNode.size > 1) {
      const who = [...perNode.keys()];
      E({
        file: 'data/script/decision-nodes.json',
        rule: 'R8',
        message: `${k} 有 ${who.length} 个写入来源（${who.join('、')}）——后写的会覆盖先写的，玩家在前一个节点的选择就白做了`,
      });
      continue;
    }
    const [onlyNode, vals] = [...perNode.entries()][0]!;
    if (vals.size < 2)
      E({
        file: 'data/script/decision-nodes.json',
        node: onlyNode,
        path: k,
        rule: 'R8',
        message: `只有 ${onlyNode} 写 ${k}，而它的所有选项都写同一个值（${[...vals].join(' / ')}）——玩家怎么选，${k} 都不变，这个变量等于没写`,
      });
  }

  /* ================= R9 节点数配额（错误级） ================= */
  // 节点数直接换算成时长（459 节点 ≈ 3.6–4 小时），多 20 个节点 ≈ 多 8 分钟。
  // 这是玩家能直接感觉到的东西，不能靠人记，所以是错误不是警告。
  // 只核对"已交付"的章节：T4 是按章交付的，没交的章节不该红一片。
  // T8：解谜节点（`puzzle_` 前缀）**不计入配额**——它们是"解谜的枝节"，
  // 不属于正文节奏；把它们算进配额会让每个加解谜的章都超配额，
  // 而真正的正文配额反而没人看（施工图 §3.7）。
  const delivered = new Set(nodes.map((n) => n.chapter));
  for (const ch of Object.values(chapters.chapters)) {
    if (!delivered.has(ch.id)) continue;
    const fromFile = nodes.filter((n) => n.chapter === ch.id && !isPuzzleNode(n.id)).length;
    const fromDecisions = decisionNodes.nodes.filter(
      (n) => n.chapter === ch.id && !isPuzzleNode(n.id),
    ).length;
    const total = fromFile + fromDecisions;
    const quota = NODE_QUOTA[ch.id];
    if (quota !== undefined && total !== quota) {
      const diff = total - quota;
      E({
        file: `data/script/nodes/${fileOfChapter(ch.id)}`,
        node: ch.id,
        path: '节点数',
        rule: 'R9',
        message: `${ch.id} 交了 ${total} 个节点，配额 ${quota}，差 ${diff > 0 ? '+' : ''}${diff}（本章 ${fromFile} 个 + 决策节点 ${fromDecisions} 个）`,
      });
    }
  }

  // 文件 → 章节对账：文件名对不上章节，加载器会安静地少加载一章，玩家走到那章才白屏。
  const nodesDir = join(projectRoot, 'data/script/nodes');
  if (existsSync(nodesDir)) {
    const files = readdirSync(nodesDir).filter((f) => f.endsWith('.json'));
    for (const f of files) {
      if (!chapterIdOfFile(f))
        E({
          file: `data/script/nodes/${f}`,
          rule: 'R9',
          message: `文件名对不上任何章节（映射表在 src/core/chapter-files.ts）——加载器会直接忽略这个文件`,
        });
    }
    const missing = Object.values(chapters.chapters)
      .filter((ch) => !files.includes(fileOfChapter(ch.id)))
      .map((ch) => ch.id);
    if (missing.length > 0)
      W({
        file: 'data/script/nodes/',
        rule: 'R9',
        message: `${missing.length} 章剧本尚未交付：${missing.join('、')}——按章交付期间属正常`,
      });
  }

  /* ================= R12 变体合法性（错误级） ================= */
  // 「记忆选择」的手感全在 variants 上：三个选项汇到同一个 after 节点时，
  // 没有变体就意味着一字不差地读到同一段——选择等于没做。
  // 这里查的是"变体写得对不对"；"该写的变体有没有写"归 R14。
  const marksDomain = decisionNodes.memoryMarks ?? {};
  for (const { node, file } of allNodes) {
    if (!node.variants) continue;
    for (const [mark, byValue] of Object.entries(node.variants)) {
      if (!/^M(0[1-9]|1[0-9])$/.test(mark)) {
        E({
          file,
          node: node.id,
          path: `variants.${mark}`,
          rule: 'R12',
          message: `变体挂在 "${mark}" 上，但情感标记只有 M01–M19——写错名字的变体永远不会被读到`,
        });
        continue;
      }
      const domain = marksDomain[mark];
      if (!domain || domain.length === 0) {
        E({
          file,
          node: node.id,
          path: `variants.${mark}`,
          rule: 'R12',
          message: `memoryMarks 里没有声明 ${mark} 的取值——没有声明域，就无从判断这些变体写得对不对`,
        });
        continue;
      }

      const lineLimit = node.type === 'memory' ? 2 : 4;
      for (const [value, lines] of Object.entries(byValue)) {
        const path = `variants.${mark}.${value}`;
        if (!domain.includes(value)) {
          E({
            file,
            node: node.id,
            path,
            rule: 'R12',
            message: `取值 "${value}" 不在 ${mark} 的声明域（${domain.join(' / ')}）里——玩家永远选不到它，这段文本是死代码`,
          });
        }
        if (lines.length > lineLimit) {
          E({
            file,
            node: node.id,
            path,
            rule: 'R12',
            message: `${node.type} 节点的变体最多 ${lineLimit} 行，当前 ${lines.length} 行`,
          });
        }
        if (lines.some((l) => !l.trim())) {
          E({ file, node: node.id, path, rule: 'R12', message: '变体里有空行——空行会被读成一屏空白' });
        }
      }

      const missing = domain.filter((v) => !(v in byValue));
      if (missing.length > 0) {
        W({
          file,
          node: node.id,
          path: `variants.${mark}`,
          rule: 'R12',
          message: `variants.${mark} 少了 ${missing.join('、')}——选了这些取值的玩家会读到兜底文本（lines），等于没做变体`,
        });
      }
    }
  }

  /* ================= R14 变体覆盖（错误级） ================= */
  // R12 只查"写下的变体合不合法"，查不出"根本没写"。
  // 而最可能的半成品是：variants 字段加了，但只写了自己顺手想到的那个取值，
  // 玩家选另一个就掉回 lines——读到的和没做变体一模一样。
  //
  // 判定方式：每次写 M 标记，都从它指向的节点往后走最多 5 个节点，
  // 这一段里必须至少有一个节点给出对应取值的文本。
  // 为什么是"往后 5 个"而不是"某个指定节点"：编剧把变体放在 after 节点还是再往后一句，
  // 都是合格的写法；只要玩家在几步之内看得到差异就行。走到决策点或章末就停——
  // 再往后已经是另一个场景，不该替前一次选择还债。
  const nodeById = new Map(allNodes.map(({ node }) => [node.id, node]));
  const COVER_WINDOW = 5;
  const covered = new Set<string>();
  for (const { node, file } of allNodes) {
    const sources: { mark: string; value: string; target: string; path: string }[] = [];
    for (const [k, v] of Object.entries(node.set ?? {})) {
      if (isMoodKey(k) && typeof v === 'string' && node.next) {
        sources.push({ mark: k, value: v, target: node.next, path: `set.${k}` });
      }
    }
    node.choices?.forEach((c, i) => {
      for (const [k, v] of Object.entries(c.set ?? {})) {
        if (isMoodKey(k) && typeof v === 'string') {
          sources.push({ mark: k, value: v, target: c.next, path: `choices[${i}].set.${k}` });
        }
      }
    });

    for (const src of sources) {
      const key = `${src.mark}=${src.value}@${src.target}`;
      if (covered.has(key)) continue;
      covered.add(key);

      if (!nodeById.has(src.target)) continue; // 后续节点还没交付，无从判断（R1 会报悬空）

      let cur: string | undefined = src.target;
      const seen = new Set<string>();
      let found = false;
      for (let hop = 0; hop < COVER_WINDOW && cur && !seen.has(cur); hop++) {
        const next: ScriptNode | undefined = nodeById.get(cur);
        if (!next) break;
        seen.add(cur);
        if (next.variants?.[src.mark as keyof NonNullable<ScriptNode['variants']>]?.[src.value]) {
          found = true;
          break;
        }
        if (next.type === 'memory' || next.type === 'chapterEnd') break;
        cur = next.next;
      }

      if (!found) {
        E({
          file,
          node: node.id,
          path: src.path,
          rule: 'R14',
          message: `${node.id} 写了 ${src.mark}="${src.value}"，但从 ${src.target} 起的 ${COVER_WINDOW} 个节点里没有任何一个提供 variants.${src.mark}.${src.value} 的文本——玩家选了这个分支，读到的仍是兜底文本，和没做变体一样`,
        });
      }
    }
  }

  /* ================= R13 章首章末（错误级） ================= */
  // 「entry 指向 chapterEnd」「章末不是 chapterEnd」这两种错，在数据里都长得像正常节点：
  // R1 查引用、R9 查数量、R10 查计时，没有一条会响。而后果是"一进章就结束"或"下一章永不开始"。
  // 实现直接复用运行时那一个 assertChapterEdges——规则只允许有一份，否则两边必然漂开。
  for (const ch of Object.values(chapters.chapters)) {
    const own = nodes.filter((n) => n.chapter === ch.id);
    if (own.length === 0) continue; // 本章还没交付，无从谈章首章末
    for (const problem of checkChapterEdges(ch, own, `data/script/nodes/${fileOfChapter(ch.id)}`)) {
      E({
        file: `data/script/nodes/${fileOfChapter(ch.id)}`,
        node: ch.id,
        rule: 'R13',
        message: problem.message.replace(/^\[剧本数据\] /, ''),
      });
    }
  }

  /* ================= R15 情绪标签（错误级） ================= */
  // mood 决定"这一屏用哪张脸"。它只有三种处境：
  //   1) 没有 speaker 的镜头（narrative / cg）：写了也用不上——这是编剧最容易犯的错，
  //      因为它看起来"给这一屏定个调"，实际运行时根本没有立绘可换；
  //   2) 有 speaker，但那个角色没有立绘（只活在剪影里的人）：写了不显示，降为警告；
  //   3) 有 speaker 且有立绘：标签必须是 8 个全局标签之一。
  // 第 3 条与 Schema 的 enum 重叠，但 Schema 只会说 "must be equal to one of the allowed
  // values"，编剧看不懂；这里给的是"该改成什么、为什么"。
  const moodTags: string[] = moods.tags ?? [];
  for (const { node, file } of allNodes) {
    const mood = (node as { mood?: unknown }).mood;
    if (mood === undefined) continue;

    if (!node.speaker) {
      E({
        file,
        node: node.id,
        path: 'mood',
        rule: 'R15',
        message:
          node.type === 'narrative'
            ? '客观镜头没有说话人，无法挂表情（narrative 节点不要写 mood）'
            : `节点 ${node.id} 没有 speaker，mood 无处可挂`,
      });
      continue;
    }

    if (typeof mood !== 'string' || !moodTags.includes(mood)) {
      E({
        file,
        node: node.id,
        path: 'mood',
        rule: 'R15',
        message: `mood="${String(mood)}" 不是全局标签。只允许 ${moodTags.join(' / ')}；expr_2、guilt 这类角色专属表情名不进入剧本`,
      });
      continue;
    }

    if (resolveRole(node.speaker).filter((r) => r in (moods.roles ?? {})).length === 0) {
      W({
        file,
        node: node.id,
        path: 'mood',
        rule: 'R15',
        message: `speaker "${node.speaker}" 没有立绘，mood 写了也不会显示（剧情不受影响）`,
      });
    }
  }

  /* ================= R16 在场者与朝向（错误级） ================= */
  // 三个镜头字段全是"写了但没生效"的高危区：
  //   - present 里写错角色名 → 那一屏少一个人，画面看起来"就是这样"，没人会去查；
  //   - present 超过两个 → 构图挤成一团，属于设计上限而不是运行时报错；
  //   - facing 写错值 → Schema 会拦，但只会说"不在枚举内"，编剧还得自己去翻文档。
  //
  // 白名单查的是**角色名录**，不是立绘表（T5.2 §1.2）：
  //   名录里有立绘 → 通过；
  //   名录里有、没立绘（姥姥姥爷、野孩子头领、接生婆子…）→ **通过**，运行时静默跳过；
  //   名录里没有 → 报错，这才是错字。
  // 立绘表回答"谁能画"，名录回答"谁存在"，把两者混用会把正确写法判成错误。
  const knownRoles = roster.ids;
  const silhouettes = describeSilhouettes(roster);
  for (const { node, file } of allNodes) {
    const present = (node as { present?: unknown }).present;
    if (Array.isArray(present)) {
      if (present.length > 2) {
        E({
          file,
          node: node.id,
          path: 'present',
          rule: 'R16',
          message: `present 有 ${present.length} 个在场者，一屏最多 2 个（第 3 个起渲染时会挤到主立绘身上）`,
        });
      }
      for (let i = 0; i < present.length; i += 1) {
        const entry = present[i] as { role?: unknown; mood?: unknown } | undefined;
        if (!entry || typeof entry !== 'object') continue;
        const role = entry.role;
        if (typeof role !== 'string') {
          E({
            file,
            node: node.id,
            path: `present[${i}].role`,
            rule: 'R16',
            message: `present[${i}].role 必须是角色 id 字符串`,
          });
        } else if (!findCharacter(roster, role)) {
          E({
            file,
            node: node.id,
            path: `present[${i}].role`,
            rule: 'R16',
            message:
              `present[${i}].role=${JSON.stringify(role)} 不是已知角色：角色名录里没有它（已知：${knownRoles.join(' / ')}）。` +
              `如果你要写的是剪影人物——${silhouettes}——那些 id 是合法的，只是没有立绘、运行时只出现在背景层`,
          });
        }
        const mood = entry.mood;
        if (mood !== undefined && (typeof mood !== 'string' || !moodTags.includes(mood))) {
          E({
            file,
            node: node.id,
            path: `present[${i}].mood`,
            rule: 'R16',
            message: `present[${i}].mood=${JSON.stringify(mood)} 不是全局标签。只允许 ${moodTags.join(' / ')}`,
          });
        }
      }
    }

    const facing = (node as { facing?: unknown }).facing;
    if (facing !== undefined && facing !== 'front' && facing !== 'back') {
      E({
        file,
        node: node.id,
        path: 'facing',
        rule: 'R16',
        message: `facing=${JSON.stringify(facing)} 只能是 "front"（正面）或 "back"（背对镜头）`,
      });
    }
  }

  /* ================= R10 memory 必须有 timed（错误级） ================= */
  // 静默失效的典型：startTimer 只在 node.timed 存在时起表，漏写等于玩家可以无限思考，
  // 而且没有任何一条现有规则会响。R10 把它变成构建期错误。
  for (const { node, file } of allNodes) {
    if (node.type === 'memory' && !node.timed) {
      E({
        file,
        node: node.id,
        path: 'timed',
        rule: 'R10',
        message: `节点 ${node.id} 是 memory 类型但没有 timed——漏写会导致玩家可以无限思考，且不报错`,
      });
    }
  }

  /* ================= R11 memory 的 lines >2 行（错误级） ================= */
  // 决策节点是"选择前的最后一屏"。超过 2 行，玩家会先读完再想，倒计时就白设了。
  // 这是节奏问题，不是格式洁癖，所以从 R6 的警告升级成错误。
  for (const { node, file } of allNodes) {
    if (node.type === 'memory' && node.lines.length > 2) {
      E({
        file,
        node: node.id,
        path: 'lines',
        rule: 'R11',
        message: `memory 节点最多 2 行，当前 ${node.lines.length} 行——超了玩家会先读完再想，计时就失去意义`,
      });
    }
  }

  /* ================= R6 字数（警告，不阻断） ================= */
  let nodeChars = 0;
  for (const { node, file } of allNodes) {
    const budget = LINE_BUDGET[node.type];
    if (!budget) continue;
    const chars = node.lines.reduce((n, l) => n + countChars(l), 0);
    nodeChars += chars;
    // memory 的行数上限归 R11（错误级）管，这里不再重复报一条警告
    if (node.lines.length > budget.lines && node.type !== 'memory')
      W({
        file,
        node: node.id,
        path: 'lines',
        rule: 'R6',
        message: `${node.type} 节点建议 ≤${budget.lines} 行，当前 ${node.lines.length} 行`,
      });
    if (chars > budget.chars)
      W({
        file,
        node: node.id,
        path: 'lines',
        rule: 'R6',
        message: `${node.type} 节点建议 ≤${budget.chars} 字，当前 ${chars} 字`,
      });
    node.lines.forEach((l, i) => {
      if (countChars(l) > 120)
        W({ file, node: node.id, path: `lines[${i}]`, rule: 'R6', message: `单行建议 ≤120 字，当前 ${countChars(l)} 字` });
    });
  }

  /* ================= R7 跨文件引用链 ================= */
  // 7.1 章节 → 场景
  const usedScenes = new Set<string>();
  for (const ch of Object.values(chapters.chapters)) {
    for (const s of ch.scenes) {
      usedScenes.add(s);
      if (!sceneIds.has(s))
        E({ file: 'data/script/chapters.json', path: `${ch.id}.scenes`, rule: 'R7', message: `引用了 manifest 里不存在的场景 "${s}"` });
    }
    for (const b of ch.decisionNodes) {
      const found = decisionNodes.nodes.find((n) => n.id === b);
      if (!found)
        E({ file: 'data/script/chapters.json', path: `${ch.id}.decisionNodes`, rule: 'R7', message: `引用了不存在的决策节点 "${b}"` });
      else if (found.chapter !== ch.id)
        E({ file: 'data/script/decision-nodes.json', node: b, path: 'chapter', rule: 'R7', message: `节点归属 ${found.chapter}，但被 ${ch.id} 引用` });
    }
    // 7.2 章节 → 物证
    for (const id of ch.items)
      if (!itemIds.has(id))
        E({ file: 'data/script/chapters.json', path: `${ch.id}.items`, rule: 'R7', message: `引用了不存在的物证 "${id}"` });
    // 7.2b 章节卡封面
    if (!sceneIds.has(ch.coverScene))
      E({
        file: 'data/script/chapters.json',
        path: `${ch.id}.coverScene`,
        rule: 'R7',
        message: `封面场景 "${ch.coverScene}" 不在 manifest.scenes 里——合册过场会白屏`,
      });
  }
  for (const s of sceneIds)
    if (!usedScenes.has(s))
      W({ file: 'data/manifest.json', path: `scenes.${s}`, rule: 'R7', message: '场景没有被任何章节引用（美术做多了？还是漏挂？）' });

  // 7.3 决策节点 → 场景（必须在自己章的场景里）
  for (const n of decisionNodes.nodes) {
    const ch = chapters.chapters[n.chapter];
    if (ch && !ch.scenes.includes(n.scene))
      E({ file: 'data/script/decision-nodes.json', node: n.id, path: 'scene', rule: 'R7', message: `场景 "${n.scene}" 不属于 ${ch.id}（该章场景：${ch.scenes.join(', ')}）` });
  }

  // 7.4 物证归属：每件只属于一章，且并集 == items.json
  const itemChapter = new Map<string, string>();
  for (const ch of Object.values(chapters.chapters)) {
    for (const id of ch.items) {
      const prev = itemChapter.get(id);
      if (prev) {
        E({ file: 'data/script/chapters.json', path: `${ch.id}.items`, rule: 'R7', message: `物证 "${id}" 同时挂在 ${prev} 与 ${ch.id}（一件物证只能属于一章，二次出现请复用 grants）` });
      } else itemChapter.set(id, ch.id);
    }
  }
  for (const it of items) {
    if (!itemChapter.has(it.id))
      W({ file: 'data/items.json', path: it.id, rule: 'R7', message: '物证没有分配到任何章节，玩家永远拿不到' });
    const chId = itemChapter.get(it.id);
    const ch = chId ? chapters.chapters[chId] : undefined;
    if (ch && it.year > ch.year)
      W({ file: 'data/items.json', path: `${it.id}.year`, rule: 'R7', message: `物证年份 ${it.year} 晚于所属章节 ${ch.id}（${ch.year}）——时间线上不可能` });
    if (!ch && itemChapter.has(it.id))
      E({ file: 'data/items.json', path: it.id, rule: 'R7', message: '所属章节不存在' });
  }

  // 7.5 真相卡 → 物证
  const cardItemCount = new Map<string, number>();
  for (const c of cards) {
    for (const id of c.pair) {
      if (!itemIds.has(id))
        E({ file: 'data/cards.json', path: `${c.id}.pair`, rule: 'R7', message: `配对物证 "${id}" 不存在` });
      cardItemCount.set(id, (cardItemCount.get(id) ?? 0) + 1);
    }
  }
  for (const [id, n] of cardItemCount)
    if (n > 1)
      // 报错而不是警告：重叠会让"某张卡永远凑不齐"，进而让 E5 变成不可达。
      // 这种错在通关测试之前完全静默，必须在构建期拦住。
      E({ file: 'data/cards.json', path: id, rule: 'R7', message: `物证被 ${n} 张真相卡重复配对（设计基线是 6 卡 × 2 件、互不重叠）` });

  // 7.6 立绘与情绪表
  const roles = Object.keys(moods.roles ?? {});
  for (const r of roles)
    if (!portraitIds.has(r))
      E({ file: 'data/portrait-moods.json', path: `roles.${r}`, rule: 'R7', message: '角色在 manifest.portraits 里没有立绘条目' });
  for (const p of portraitIds)
    if (!roles.includes(p))
      E({ file: 'data/manifest.json', path: `portraits.${p}`, rule: 'R7', message: '立绘角色在 portrait-moods.json 里没有情绪映射' });

  // 立绘出包格式由 meta.portraitFormat 决定（设计侧 Q2：webp），不在这里写死
  // 目录名的字符集必须和角色 id 规则（core/characters.ts 的 ID_RE = /^[a-z][a-z0-9_]*$/）一致：
  // 角色 id 允许数字（jiaman_11 这类「同一个人不同年龄」），立绘目录名就是角色 id，
  // 这里若只认字母下划线，就是两套规则漂开了（2026-11-18 Ch.5 登记 11 岁家满时发现）。
  const portraitFormat = manifest.meta?.portraitFormat ?? 'png';
  const portraitFileRe = new RegExp(`^portraits/([a-z0-9_]+)/(front|expr_2|expr_3|back)\\.${portraitFormat}$`);
  for (const [id, p] of Object.entries(manifest.portraits)) {
    const files = [p.front, ...Object.values(p.exprs ?? {}), ...(p.back ? [p.back] : [])];
    for (const f of files) {
      const m = portraitFileRe.exec(f);
      if (!m) {
        E({
          file: 'data/manifest.json',
          path: `portraits.${id}`,
          rule: 'R7',
          message: `路径 "${f}" 不符合 portraits/<id>/(front|expr_2|expr_3|back).${portraitFormat}`,
        });
        continue;
      }
      if (m[1] !== id)
        // 同一个人不同年代（baihua_2018）复用的是 base 角色的立绘，目录自然不一样。
        // 这不是错——D-01 明确旧年代不补图，所以这里只提醒，不当错误。
        W({
          file: 'data/manifest.json',
          path: `portraits.${id}`,
          rule: 'R7',
          message: `复用 ${m[1]} 目录下的立绘（同角色不同年代）`,
        });
    }
    // 立绘出包格式由 meta.portraitFormat 决定（设计侧 Q2：webp，2K PNG 母版不进包）
    const pf = portraitFormat;
    if (!p.front.endsWith(`/front.${pf}`))
      E({ file: 'data/manifest.json', path: `portraits.${id}.front`, rule: 'R7', message: `front 字段必须指向 front.${pf}（默认帧=半身平静）` });
    if (p.back && !p.back.endsWith(`/back.${pf}`))
      E({ file: 'data/manifest.json', path: `portraits.${id}.back`, rule: 'R7', message: `back 字段必须指向 back.${pf}` });
    const exprKeys = Object.keys(p.exprs ?? {});
    if (exprKeys.length > 2)
      E({ file: 'data/manifest.json', path: `portraits.${id}.exprs`, rule: 'R7', message: `一个角色进游戏 4 张（front + expr_2 + expr_3 + back），exprs 最多 2 条，当前 ${exprKeys.length} 条` });
    // 情绪表把标签映射到 manifest 里不存在的帧
    for (const [tag, frame] of Object.entries(moods.roles?.[id]?.map ?? {})) {
      if (frame === 'front' || frame === 'back') {
        if (frame === 'back' && !p.back)
          E({ file: 'data/portrait-moods.json', path: `roles.${id}.map.${tag}`, rule: 'R7', message: `映射到 back，但这个角色没有背面图（5 张背面图待补）` });
        continue;
      }
      if (!(frame in (p.exprs ?? {})))
        E({ file: 'data/portrait-moods.json', path: `roles.${id}.map.${tag}`, rule: 'R7', message: `映射到 ${frame}，但 manifest.portraits.${id}.exprs 里没有这个槽位` });
    }
  }

  // 7.7 说话人 / 可操作角色
  for (const { node, file } of allNodes) {
    if (!node.speaker) continue;
    const resolved = resolveRole(node.speaker);
    for (const r of resolved)
      if (!portraitIds.has(r))
        E({ file, node: node.id, path: 'speaker', rule: 'R7', message: `说话人 "${node.speaker}" 既不是立绘角色，也没有别名规则` });
  }
  for (const ch of Object.values(chapters.chapters))
    for (const r of resolveRole(ch.playable))
      if (!portraitIds.has(r))
        E({ file: 'data/script/chapters.json', path: `${ch.id}.playable`, rule: 'R7', message: `可操作角色 "${ch.playable}" 没有立绘，也没有别名规则` });

  // 7.8 契约里的计数（文档说 28 场景 / 14 决策节点 / 24 物证 / 8 角色 / 32 张图）
  const rules = chapters.rules;
  const portraitFiles = Object.values(manifest.portraits).reduce(
    (n, p) => n + 1 + Object.keys(p.exprs ?? {}).length + (p.back ? 1 : 0),
    0,
  );
  const countCheck: [string, number, number, string, string][] = [
    ['场景', sceneIds.size, rules.sceneCountTotal, 'data/manifest.json', 'scenes'],
    ['决策节点', decisionNodes.nodes.length, rules.decisionNodeCount, 'data/script/decision-nodes.json', 'nodes'],
    ['物证', items.length, rules.itemCount, 'data/items.json', 'items'],
    ['立绘角色', portraitIds.size, rules.portraitRoles, 'data/manifest.json', 'portraits'],
    ['立绘文件', portraitFiles, rules.portraitFilesTotal, 'data/manifest.json', 'portraits'],
  ];
  for (const [label, actual, declared, file, path] of countCheck)
    if (actual !== declared)
      E({ file, path, rule: 'R7', message: `${label}实际 ${actual} 个，契约声明 ${declared} 个` });

  // 7.9 图层格式（设计侧 Q2：webp）
  if (manifest.meta?.layerFormat !== 'webp')
    E({ file: 'data/manifest.json', path: 'meta.layerFormat', rule: 'R7', message: `应为 "webp"（设计侧 Q2 拍板），当前 "${manifest.meta?.layerFormat}"` });

  // 7.11 文件真的在 public/assets 下吗
  // 只报一条汇总警告：剧本与清单先行、美术后到，逐个文件报红会把真正的错淹掉。
  // 打 404 的地方是浏览器运行时的 <img src>，那时已经没人看控制台了，所以这里先说一声。
  const assetFormat = (manifest.meta?.layerFormat as string | undefined) ?? 'png';
  const expected = new Map<string, string[]>();
  const note = (kind: string, rel: string): void => {
    if (!expected.has(kind)) expected.set(kind, []);
    expected.get(kind)!.push(rel);
  };
  for (const entry of Object.values(manifest.scenes))
    for (const key of entry.layers) note('图层', `scenes/${key}.${assetFormat}`);
  for (const p of Object.values(manifest.portraits)) {
    for (const f of [p.front, ...Object.values(p.exprs ?? {}), ...(p.back ? [p.back] : [])]) note('立绘', f);
  }
  for (const rel of Object.values(manifest.ui)) note('界面图', rel);
  const missing: string[] = [];
  let declaredFiles = 0;
  for (const [kind, rels] of expected)
    for (const rel of rels) {
      declaredFiles++;
      if (!existsSync(resolve(projectRoot, 'public/assets', rel))) missing.push(`${kind} ${rel}`);
    }
  if (missing.length) {
    const byKind = new Map<string, number>();
    for (const m of missing) byKind.set(m.split(' ')[0]!, (byKind.get(m.split(' ')[0]!) ?? 0) + 1);
    const tally = [...byKind].map(([k, n]) => `${k} ${n}`).join(' / ');
    W({
      file: 'data/manifest.json',
      path: 'public/assets',
      rule: 'R7',
      message: `清单声明 ${declaredFiles} 个资源，public/assets 下缺 ${missing.length} 个（${tally}），例如 ${missing.slice(0, 3).join('、')}——美术未交付的部分会 404，交付后重跑一次即可`,
    });
  }

  // 7.10 图层 key 命名 sNN_slot
  for (const [sid, entry] of Object.entries(manifest.scenes)) {
    const prefix = sid.slice(0, 3); // s01
    for (const [i, key] of entry.layers.entries()) {
      if (!new RegExp(`^${prefix}_(far|mid|near|fg)$`).test(key))
        E({ file: 'data/manifest.json', path: `scenes.${sid}.layers[${i}]`, rule: 'R7', message: `图层 key "${key}" 不符合 ${prefix}_<far|mid|near|fg>` });
    }
  }

  /* ================= R17 人物档案（T7 记忆册） ================= */
  // 档案是"摆料"的地方：它能说谁、哪一年、见过什么，但不能替玩家把线索接起来。
  // 所以这里只查结构（人、立绘、物证、章序、字数、词表、图标对账），不查"有没有说破"——
  // 说破与否在稿子里，靠人眼。
  {
    const file = 'data/dossiers.json';
    const dossiers = data.dossiers;
    if (dossiers.length !== 9)
      E({ file, rule: 'R17', message: `档案应为 9 份，当前 ${dossiers.length} 份` });

    const portraitKeys = Object.keys(manifest.portraits ?? {});
    const itemIds = new Set(items.map((i) => i.id));
    const chapterIds = new Set(Object.keys(chapters.chapters));
    const order = Object.keys(chapters.chapters);
    const seen = new Set<string>();

    for (const d of dossiers) {
      const at = `dossiers.${d.id}`;
      if (seen.has(d.id)) E({ file, path: at, rule: 'R17', message: `档案 id "${d.id}" 重复` });
      seen.add(d.id);

      for (const cid of d.characterIds) {
        if (!roster.byId.has(cid))
          E({ file, path: `${at}.characterIds`, rule: 'R17', message: `"${cid}" 不在角色名录里` });
      }

      if (d.portrait !== null) {
        if (!portraitKeys.includes(d.portrait))
          E({
            file,
            path: `${at}.portrait`,
            rule: 'R17',
            message: `立绘 "${d.portrait}" 不在 manifest.portraits 里（现有：${portraitKeys.join(' / ')}）`,
          });
        // portrait 必须真的属于这份档案里的某个人：挂错人的头像比没头像更糟
        const owners = d.characterIds
          .map((cid) => roster.byId.get(cid))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
          .map((c) => c.portrait);
        if (owners.length > 0 && !owners.includes(d.portrait))
          E({
            file,
            path: `${at}.portrait`,
            rule: 'R17',
            message: `立绘 "${d.portrait}" 不属于 ${d.characterIds.join('/')} 中的任何一个（他们的立绘是 ${owners.join(' / ') || '（无）'}）`,
          });
      }

      for (const [i, itemId] of d.items.entries()) {
        if (!itemIds.has(itemId))
          E({ file, path: `${at}.items[${i}]`, rule: 'R17', message: `物证 "${itemId}" 不在 items.json 里` });
      }

      if (d.stages.length === 0)
        E({ file, path: `${at}.stages`, rule: 'R17', message: '档案至少要有一段（一个字都没有的档案不该存在）' });

      let lastRank = -1;
      for (const [i, stage] of d.stages.entries()) {
        const sat = `${at}.stages[${i}]`;
        if (!chapterIds.has(stage.chapter))
          E({ file, path: `${sat}.chapter`, rule: 'R17', message: `章 "${stage.chapter}" 不存在` });
        const rank = order.indexOf(stage.chapter);
        if (rank >= 0 && rank <= lastRank)
          E({
            file,
            path: `${sat}.chapter`,
            rule: 'R17',
            message: `段落的章必须严格递增（${stage.chapter} 排在前一段之后了）——两段挂在同一章会同一时刻一起放出来`,
          });
        lastRank = rank;

        if (stage.lines.length > 4)
          E({ file, path: `${sat}.lines`, rule: 'R17', message: `一段最多 4 行，当前 ${stage.lines.length} 行` });
        let total = 0;
        for (const [j, line] of stage.lines.entries()) {
          // 字数口径与 R6、以及 tools/_check_voice.py 的 cjk_len 保持一致：**去空白后计数**。
          // 用 line.length 的话，一行里有几个空格就会多算几个字，两套口径会互相打架
          // （语感脚本过了、validate 却红了），那种 bug 查起来最费时间。
          const n = countChars(line);
          total += n;
          if (n > 40)
            E({
              file,
              path: `${sat}.lines[${j}]`,
              rule: 'R17',
              message: `单行最多 40 字，当前 ${n} 字：「${line}」`,
            });
          const hit = BANNED_WORDS.filter((w) => line.includes(w));
          if (hit.length)
            E({ file, path: `${sat}.lines[${j}]`, rule: 'R17', message: `出现禁用词 ${hit.join('、')}：「${line}」` });
        }
        if (total > 140)
          E({ file, path: `${sat}.lines`, rule: 'R17', message: `一段总计最多 140 字，当前 ${total} 字` });
      }
    }

    // 图标对账：清单里有的图标必须都有人用，有人用的图标必须都在清单里。
    // 两个方向都要查——少一张会 404，多一张说明物证文案改过而图标没跟上。
    const iconKeys = Object.keys(manifest.icons ?? {});
    const wanted = new Set(items.map((i) => i.icon));
    for (const key of iconKeys) {
      if (!wanted.has(key))
        E({ file: 'data/manifest.json', path: `icons.${key}`, rule: 'R17', message: `图标 "${key}" 没有任何物证在用` });
    }
    for (const item of items) {
      if (!iconKeys.includes(item.icon))
        E({
          file: 'data/items.json',
          path: `items.${item.id}.icon`,
          rule: 'R17',
          message: `物证 "${item.id}" 的图标 "${item.icon}" 不在 manifest.icons 里`,
        });
    }
  }

  /* ================= R18 解谜字段（T8，错误级） ================= */
  // 三道检查，都是"现在不报、等玩家卡住才发现"的那种：
  //   ① setPuzzles 的 key 必须在 P 白名单里、值在取值域内 —— schema 只拦 p1–p6 与 0–5，
  //      但 p2 其实只到 4、p3 只到 3，写 5 会让"排对四步"永远等不到完成；
  //   ② skipTo / puzzleTimer.onTimeoutTo 必须指到真节点 —— 断链时玩家点"跳过"就白屏；
  //   ③ hotspots: true 但该场景在 manifest 里一个热点都没有 —— 玩家看得见"能点"的暗示却点不到。
  // 热点数按场景先数一遍：manifest 的 scenes[].hotspots 是数组，缺键等同于空。
  const hotspotCountByScene = new Map<string, number>();
  for (const [sceneId, entry] of Object.entries(data.manifest.scenes)) {
    hotspotCountByScene.set(sceneId, entry.hotspots?.length ?? 0);
  }

  const puzzleNodes = allNodes.filter(({ node }) => node.setPuzzles);  for (const { node, file } of puzzleNodes) {
    for (const [pid, value] of Object.entries(node.setPuzzles ?? {})) {
      const range = PUZZLE_RANGES_UPSTREAM[pid];
      if (!range) {
        E({
          file,
          node: node.id,
          path: `setPuzzles.${pid}`,
          rule: 'R18',
          message: `P 变量 "${pid}" 不在白名单（只认 ${Object.keys(PUZZLE_RANGES_UPSTREAM).join('、')}）——解谜进度不许写进未定义的键`,
        });
        continue;
      }
      if (!Number.isInteger(value) || value < range.min || value > range.max) {
        E({
          file,
          node: node.id,
          path: `setPuzzles.${pid}`,
          rule: 'R18',
          message: `${pid} 的值 ${value} 越界：合法范围 ${range.min}–${range.max} 的整数`,
        });
      }
    }
  }

  const puzzleTargets = new Set(allNodes.map(({ node }) => node.id));
  for (const { node, file } of allNodes) {
    if (node.skipTo && !puzzleTargets.has(node.skipTo))
      E({
        file,
        node: node.id,
        path: 'skipTo',
        rule: 'R18',
        message: `skipTo 指向的节点 "${node.skipTo}" 不存在——玩家点「跳过」会白屏`,
      });
    const timeoutTo = node.puzzleTimer?.onTimeoutTo;
    if (timeoutTo && !puzzleTargets.has(timeoutTo))
      E({
        file,
        node: node.id,
        path: 'puzzleTimer.onTimeoutTo',
        rule: 'R18',
        message: `puzzleTimer.onTimeoutTo 指向的节点 "${timeoutTo}" 不存在——计时器到点无处可去`,
      });
    if (node.skipTo && !node.skipLines?.length)
      W({
        file,
        node: node.id,
        path: 'skipLines',
        rule: 'R18',
        message: '有 skipTo 却没有 skipLines——点「跳过」会直接瞬移，读者不知道跳过了什么',
      });
  }

  for (const { node, file } of allNodes) {
    if (node.hotspots !== true) continue;
    const spots = hotspotCountByScene.get(node.scene) ?? 0;
    if (spots === 0)
      W({
        file,
        node: node.id,
        path: 'hotspots',
        rule: 'R18',
        message: `节点标了 hotspots: true，但场景 "${node.scene}" 在 manifest 里一个热点都没有——这一屏点了不会有反应`,
      });
  }

  /* ================= R19 音频编排交叉校验（T11，错误级） ================= */
  // 两条互为镜像的检查，防的是同一件事：**两处真相源各说各话**。
  //   audio.json 引用了没登记的 key → 运行时 audioUrl 返回空串，静默无声；
  //   manifest 登记了没人引用的 key → 素材白做，包体积白涨。
  // amb_rain / amb_soil 是备用环境音：允许"登记但不引用"，作为 note 列出来，不算错。
  const AMB_SPARE = new Set(['amb_rain', 'amb_soil']);
  const manifestBgm = data.manifest.audio?.bgm ?? {};
  const manifestAmb = data.manifest.audio?.amb ?? {};

  const audioRefs: { key: string; where: string }[] = [];
  if (data.audio?.titleBgm) audioRefs.push({ key: data.audio.titleBgm, where: 'titleBgm' });
  for (const [chapter, key] of Object.entries(data.audio?.chapterBgm ?? {}))
    audioRefs.push({ key, where: `chapterBgm.${chapter}` });
  for (const [ending, key] of Object.entries(data.audio?.endingBgm ?? {}))
    audioRefs.push({ key, where: `endingBgm.${ending}` });
  for (const [chapter, def] of Object.entries(data.audio?.chapterAmbient ?? {}))
    audioRefs.push({ key: def.key, where: `chapterAmbient.${chapter}.key` });

  for (const { key, where } of audioRefs) {
    const table = key.startsWith('amb_') ? manifestAmb : manifestBgm;
    if (!table[key])
      E({
        file: 'data/audio.json',
        path: where,
        rule: 'R19',
        message: `引用的音频 "${key}" 没有在 data/manifest.json 的 audio 段登记——运行时会静默无声`,
      });
  }

  const referenced = new Set(audioRefs.map((r) => r.key));
  const spare: string[] = [];
  for (const key of [...Object.keys(manifestBgm), ...Object.keys(manifestAmb)]) {
    if (referenced.has(key)) continue;
    if (AMB_SPARE.has(key)) {
      spare.push(key);
      continue;
    }
    W({
      file: 'data/manifest.json',
      path: `audio.${key.startsWith('amb_') ? 'amb' : 'bgm'}.${key}`,
      rule: 'R19',
      message: `登记的音频 "${key}" 没有被 data/audio.json 引用——素材白做，包体积白涨`,
    });
  }
  if (spare.length) notes.push(`备用环境音（登记但未引用，按裁决不算错）：${spare.join('、')}`);

  /* ================= 设计漂移探测（我的第二职责：审思路） ================= */
  // D1 选项整组 `set` 一模一样 —— 包括 M 标记在内，三个选项写的东西完全相同。
  // 和 R8 的区别：R8 只看可写 Flag 有没有差异，D1 连情感标记一起看。
  // 两个选项连"记住了什么"都写成一模一样，多半是复制粘贴漏改，而不是设计。
  const constantNodes: string[] = [];
  for (const n of decisionNodes.nodes) {
    const sets = (n.choices ?? []).map((c) => JSON.stringify(c.set ?? {}));
    if (sets.length >= 2 && sets.every((s) => s === sets[0]) && sets[0] !== '{}') constantNodes.push(n.id);
  }
  if (constantNodes.length)
    W({
      file: 'data/script/decision-nodes.json',
      rule: 'D1',
      message: `${constantNodes.length} 个节点的选项写了完全相同的 set（${constantNodes.join('、')}）——连情感标记都一样，玩家选哪个都没有区别（复制粘贴漏改？）`,
    });

  // D2 情感标记词表：M01–M19 共 19 个
  // 注意：词表里混有 _comment 这类说明字段，必须只数 M 开头的键
  const declaredMarks = Object.keys(decisionNodes.memoryMarks ?? {})
    .filter((k) => /^M\d{2}$/.test(k))
    .sort();
  const expectedMarks = 19;
  if (declaredMarks.length !== expectedMarks) {
    const missing = Array.from({ length: 19 }, (_, i) => `M${String(i + 1).padStart(2, '0')}`)
      .filter((k) => !declaredMarks.includes(k));
    W({
      file: 'data/script/decision-nodes.json',
      rule: 'D2',
      message: `memoryMarks 声明了 ${declaredMarks.length} 个（应为 M01–M19 共 ${expectedMarks} 个），${missing.length ? `缺 ${missing.join('、')}` : '编号越界'}`,
    });
  }

  return {
    errors,
    warnings,
    notes,
    stats: {
      nodes: nodes.length,
      decisionNodes: decisionNodes.nodes.length,
      choices: decisionNodes.nodes.reduce((n, x) => n + (x.choices?.length ?? 0), 0),
      items: items.length,
      cards: cards.length,
      scenes: sceneIds.size,
      roles: portraitIds.size,
      nodeChars,
    },
  };
}

/* ------------------------------------------------------------------ *
 * 5. Schema 层执行（Ajv）
 * ------------------------------------------------------------------ */

/** 文件 → Schema → 从 ProjectData 里取哪一段。（manifest 不在此列：T1 的 registry.ts 已在运行时自校验） */

/* 语感红线 1 的禁用词（与 tools/_check_voice.py 同源，改词表要两边一起改） */
const BANNED_WORDS = ['快乐','悲伤','怀念','温暖','寂寞','幸福','伤心','难过','痛苦','感动','温馨','凄凉','哀伤','欣慰','失落','绝望','希望','害怕','恐惧','愤怒','委屈','孤独','忧伤','喜欢','讨厌','难受','舒服','开心','美丽','漂亮','可爱'];

/* T8：解谜节点的 id 前缀。它们不计入 R9 正文配额，但仍要过 Schema 与语感。 */
const PUZZLE_PREFIX = 'puzzle_';
const isPuzzleNode = (id: string): boolean => id.startsWith(PUZZLE_PREFIX);

/**
 * T8 的 P 变量白名单与取值域。
 *
 * 与 `src/core/state.ts` 的 `PUZZLE_RANGES` 是同一份表——改一处必须改另一处，
 * 所以这里直接 import，不复制一份数字（复制就会漂）。
 */
const PUZZLE_RANGES_UPSTREAM = PUZZLE_RANGES;

const SCHEMA_TARGETS: [string, string, (d: ProjectData) => unknown][] = [
  ['data/script/chapters.json', 'chapters.schema.json', (d) => d.chapters],
  ['data/script/decision-nodes.json', 'decision-nodes.schema.json', (d) => d.decisionNodes],
  ['data/items.json', 'items.schema.json', (d) => ({ items: d.items })],
  ['data/cards.json', 'cards.schema.json', (d) => ({ cards: d.cards })],
  ['data/portrait-moods.json', 'portrait-moods.schema.json', (d) => d.moods],
  ['data/endings.json', 'endings.schema.json', (d) => ({ endings: d.endings })],
  ['data/dossiers.json', 'dossiers.schema.json', (d) => ({ dossiers: d.dossiers })],
  ['data/audio.json', 'audio.schema.json', (d) => d.audio],
];

function buildAjv(root: string): Ajv {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
  const dir = join(root, SCHEMA_DIR);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    ajv.addSchema(JSON.parse(readFileSync(join(dir, f), 'utf8')), SCHEMA_BASE + f);
  }
  return ajv;
}

/**
 * 对内存里的数据跑形状校验。单测要拿"改坏过的数据"来喂，所以入口收 ProjectData 而不是路径；
 * CLI 与单测因此走的是同一条代码路径，不会出现"命令行过了、测试没跑"的情况。
 */
export function validateDataSchemas(root: string, data: ProjectData): Issue[] {
  const ajv = buildAjv(root);
  const out: Issue[] = [];
  for (const [file, schemaName, pick] of SCHEMA_TARGETS) {
    const validate = ajv.getSchema(SCHEMA_BASE + schemaName);
    if (!validate) {
      out.push({ file, rule: 'Schema', message: `Schema ${schemaName} 没有加载成功` });
      continue;
    }
    const doc = pick(data);
    if (!validate(doc)) out.push(...schemaIssues(file, validate.errors, doc));
  }

  // 剧本节点是"每章一个文件、文件里是数组"，逐个节点校验才能报到具体 id
  const nodeValidate = ajv.getSchema(SCHEMA_BASE + 'script-node.schema.json');
  if (nodeValidate) {
    data.nodes.forEach((node, i) => {
      if (!nodeValidate(node))
        out.push(
          ...schemaIssues('data/script/nodes/*', nodeValidate.errors, undefined).map((x) => ({
            ...x,
            node: (node as { id?: string }).id,
            path: `[${i}]${x.path ? '.' + x.path : ''}`,
          })),
        );
    });
  }
  return out;
}

/** 读盘再校验的薄封装，给"我只想校验一遍整个项目"的调用方用。 */
export function validateSchemas(root: string): Issue[] {
  return validateDataSchemas(root, loadProject(root).data);
}

/** `[78]./mood` / `./mood` / `mood` 统一成 `mood`，好让两层报错对得上同一处 */
function normalizePath(path: string | undefined): string {
  if (!path) return '';
  return path
    .replace(/^\[\d+\]\.?/, '')
    .replace(/^\.\//, '')
    .split(/[./]/)
    .filter((part) => part.length > 0)
    .join('.');
}

/**
 * 折掉"同一处被两层各报一次"的重复。
 *
 * 典型场景：mood 写了枚举外的值。Schema 说"取值必须是这 8 个之一"，
 * R15 说"只允许这 8 个，别写角色专属表情名"——同一处，两条。
 * 留语义层那条：它能告诉作者该改成什么，而 Schema 只能说"不合法"。
 *
 * 只折「同一文件 + 同一节点 + 同一字段」；语义层那条没有 path 时不折，
 * 免得把一条笼统的规则报错当成"已覆盖"而吞掉真正的结构错误。
 */
export function foldSchemaDuplicates(schema: Issue[], semantic: Issue[]): Issue[] {
  // 节点类错误按"节点 + 字段"配对，不看文件：Schema 那一层是逐节点校验的，
  // 手上只有通配文件名 data/script/nodes/*，而语义层拿的是真实文件路径。
  // 节点 id 本来就是全局唯一的，拿它当主键更稳。
  //
  // 两层的路径写法不一样，先归一：
  //   Schema   nodes[i]/present/0/mood   （整份文件里第 78 个节点）
  //   语义层   present[0].mood
  // 归一后都是 present.0.mood，才对得上。不归一的话，R16 报的每条都会和 Schema
  // 那条并排出现，作者看到的是"同一个错误被骂两次"。
  const canonical = (p: string | undefined): string =>
    normalizePath(p)
      .replace(/^nodes\[i\]\./, '')
      .replace(/\[(\d+)\]/g, '.$1')
      .split('.')
      .filter((part) => part.length > 0)
      .join('.');
  const key = (i: Issue): string =>
    i.node ? `${i.node}|${canonical(i.path)}` : `${i.file}|${canonical(i.path)}`;
  const covered = new Set(
    semantic.filter((i) => canonical(i.path).length > 0).map(key),
  );
  return schema.filter((i) => !covered.has(key(i)));
}

/* ------------------------------------------------------------------ *
 * 6. 打印
 * ------------------------------------------------------------------ */

const RULE_LABEL: Record<string, string> = {
  Schema: '结构',
  R1: '引用',
  R2: '变量',
  R3: '授予',
  R4: '派生值',
  R5: '门禁',
  R6: '字数',
  R7: '跨文件',
  R8: '单一来源',
  R9: '节点配额',
  R10: '计时缺失',
  R11: '决策行数',
  R12: '变体合法',
  R13: '章首章末',
  R14: '变体覆盖',
  R15: '情绪标签',
  R16: '在场与朝向',
  D1: '设计',
  D2: '设计',
};

// 警告按「文件 + 规则」折叠：剧本还没交付时，41 条悬空引用会把真正要看的东西挤出屏幕。
// 错误永不折叠——能一次修完的错误，逐条列全比折叠有用。
const WARN_GROUP_CAP = 3;

function printIssues(list: Issue[], cap = Number.POSITIVE_INFINITY): void {
  const byFile = new Map<string, Issue[]>();
  for (const i of list) {
    const k = i.file;
    (byFile.get(k) ?? byFile.set(k, []).get(k)!).push(i);
  }
  for (const [file, issues] of byFile) {
    console.log(`  ${file}`);
    if (cap === Number.POSITIVE_INFINITY) {
      for (const i of issues) printIssue(i);
      continue;
    }
    const byRule = new Map<string, Issue[]>();
    for (const i of issues) (byRule.get(i.rule) ?? byRule.set(i.rule, []).get(i.rule)!).push(i);
    for (const [rule, group] of byRule) {
      for (const i of group.slice(0, cap)) printIssue(i);
      const rest = group.length - cap;
      if (rest > 0) console.log(`    ${RULE_LABEL[rule] ?? rule}  …同规则还有 ${rest} 条（用 --all 展开）`);
    }
  }
}

function printIssue(i: Issue): void {
  const loc = [i.node, i.path].filter(Boolean).join(' · ');
  console.log(`    ${RULE_LABEL[i.rule] ?? i.rule}${loc ? ` ${loc}` : ''}  ${i.message}`);
}

export function printReport(r: Report, opts: { all?: boolean } = {}): void {
  if (r.notes.length) for (const n of r.notes) console.log(`· ${n}`);
  if (r.errors.length) {
    console.log(`\n✗ ${r.errors.length} 个错误`);
    printIssues(r.errors);
  }
  if (r.warnings.length) {
    console.log(`\n! ${r.warnings.length} 条警告`);
    printIssues(r.warnings, opts.all ? Number.POSITIVE_INFINITY : WARN_GROUP_CAP);
  }
  const s = r.stats;
  const line = `${s.nodes} 剧本节点 / ${s.decisionNodes} 决策节点（${s.choices} 选项）/ ${s.items} 物证 / ${s.cards} 真相卡 / ${s.scenes} 场景 / ${s.roles} 立绘角色 / 正文 ${s.nodeChars} 字`;
  console.log(r.errors.length ? `\n✗ ${line}` : `\n✓ ${line}`);
}

/* ------------------------------------------------------------------ *
 * 7. 入口
 * ------------------------------------------------------------------ */

function main(): void {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const all = args.includes('--all');
  const root = resolve(args.find((a) => !a.startsWith('--')) ?? '.');

  console.log(`校验 ${root}\n`);
  const schema = validateSchemas(root);
  const report = runChecks(loadProject(root).data, { strict });
  // Schema 错误排在最前面：形状不对时，语义规则的报错往往是噪音。
  // 但同一处被两层各报一次时只留语义那条（它说得出"该改成什么"）。
  report.errors = [...foldSchemaDuplicates(schema, report.errors), ...report.errors];
  printReport(report, { all });
  process.exit(report.errors.length ? 1 : 0);
}

// 被 vitest import 时不执行 CLI
if (process.argv[1] && /validate\.(ts|js)$/.test(process.argv[1])) main();



