/**
 * 章节链路探针（验收用，可重复运行）
 * 用真实章节数据走一遍 ScriptPlayer，验证：
 *   1. 每条选择路径读到的确实是变体文本，不是兜底；
 *   2. history 记的是变体文本；
 *   3. 本章物证在 enter() 里全部授予；
 *   4. 能一路走到本章 endNode。
 *
 * 用法：npx tsx tools/probe_chapters.ts [ch01|ch02|prologue ...]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildNodeIndex, ScriptPlayer } from '../src/core/script-player';
import { createInitialState } from '../src/core/state';
import type { CardDef, ChapterId, ScriptNode } from '../src/core/types';

const root = process.cwd();
const read = (p: string) => JSON.parse(readFileSync(resolve(root, p), 'utf-8')) as unknown;
const chapters = read('data/script/chapters.json');
const allDecisions = read('data/script/decision-nodes.json') as { nodes: ScriptNode[] };
const cardList = read('data/cards.json') as { cards: CardDef[] };
// 真相卡表要传给 ScriptPlayer，否则节点上的 unlockCards 会因找不到卡片而抛错
const cards = Object.fromEntries(cardList.cards.map((c) => [c.id, c]));

interface ChapterSpec {
  id: ChapterId;
  file: string;
  entry: string;
  end: string;
  /** 变体节点 id → 标记名 */
  afterNodes: Record<string, string>;
  /** 章末节点上的变体：按同一个决策的取值给不同的收尾 */
  endVariants?: { nodeId: string; mark: string; decision: string };
  /** 本章必须授予的物证 */
  items: string[];
  /** 决策节点 id → 取值域顺序（与 decision-nodes.json 的 choices 顺序一致） */
  marks: Record<string, string[]>;
}

const SPECS: ChapterSpec[] = [
  {
    id: 'prologue',
    file: 'data/script/nodes/ch00_prologue.json',
    entry: 'prologue_entry',
    end: 'prologue_end',
    afterNodes: {},
    items: [],
    marks: {},
  },
  {
    id: 'ch01',
    file: 'data/script/nodes/ch01_huan.json',
    entry: 'ch01_entry',
    end: 'ch01_end',
    afterNodes: { s02_three_mu_field_after_B01: 'M01', s03_main_hall_after_B02: 'M02' },
    items: [
      'item_shepherd_purse',
      'item_shoulder_pole',
      'item_fertilizer_bag',
      'item_faded_photo',
    ],
    marks: {
      B01: ['pole', 'cough', 'steps'],
      B02: ['baihua', 'shian', 'self'],
    },
  },
  {
    id: 'ch02',
    file: 'data/script/nodes/ch02_mo.json',
    entry: 'ch02_entry',
    end: 'ch02_end',
    afterNodes: { s04_wheat_field_after_B04: 'M04', s05_drought_field_after_B03: 'M03' },
    items: ['item_older_bro_hand', 'item_cracked_soil', 'item_small_mound'],
    marks: {
      B03: ['pole', 'breath', 'water'],
      B04: ['bottle', 'cough', 'silence'],
    },
  },
  {
    id: 'ch03',
    file: 'data/script/nodes/ch03_yi.json',
    entry: 'ch03_entry',
    end: 'ch03_end',
    afterNodes: { s07_old_mans_hall_after_B05: 'M05', s08_egg_road_after_B06: 'M06' },
    endVariants: { nodeId: 'ch03_end', mark: 'M05', decision: 'B05' },
    items: [
      'item_old_mans_pipe',
      'item_egg_shoulder_pole',
      'item_half_basket_eggs',
      'item_torn_textbook',
    ],
    marks: {
      B05: ['mother', 'father', 'none'],
      B06: ['shout', 'laugh', 'silence'],
    },
  },
  {
    id: 'ch04',
    file: 'data/script/nodes/ch04_zui.json',
    entry: 'ch04_entry',
    end: 'ch04_end',
    afterNodes: {
      s12_night_road_after_B07: 'M07',
      s12_night_road_after_B08: 'M08',
      s14_shiping_hall_night_after_B09: 'M09',
    },
    items: ['item_hand_torch', 'item_stone_edge', 'item_one_shoe', 'item_corn_stalk', 'item_distant_siren'],
    marks: {
      B07: ['light', 'stone', 'hand'],
      B08: ['blood', 'breath', 'torch'],
      B09: ['self', 'sister'],
    },
  },
  {
    id: 'ch05',
    file: 'data/script/nodes/ch05_li.json',
    entry: 'ch05_entry',
    end: 'ch05_end',
    afterNodes: { s16_stairwell_after_B10: 'M10' },
    items: ['item_lantern', 'item_mothers_scarf'],
    marks: {
      B10: ['truth', 'joke', 'silence'],
    },
  },
  {
    id: 'ch06',
    file: 'data/script/nodes/ch06_meng.json',
    entry: 'ch06_entry',
    end: 'ch06_end',
    afterNodes: {
      s22_dream_blood_after_B12: 'M12',
      s26_village_after_B11: 'M11',
    },
    items: [
      'item_empty_wine_bottle',
      'item_old_portrait',
      'item_grave_clod',
      'item_shepherd_seed',
    ],
    marks: {
      B11: ['hand', 'lamp', 'year'],
      B12: ['door', 'sleeve', 'air'],
    },
  },
];

const only = process.argv.slice(2);
const specs = only.length ? SPECS.filter((s) => only.includes(s.id)) : SPECS;

let failed = 0;
const fail = (msg: string) => {
  failed++;
  console.log('  ✗ ' + msg);
};

for (const spec of specs) {
  const nodes = read(spec.file) as ScriptNode[];
  const decisions = allDecisions.nodes.filter((d) => d.chapter === spec.id);
  const index = buildNodeIndex({
    chapters: chapters as Parameters<typeof buildNodeIndex>[0]['chapters'],
    decisionNodes: decisions,
    extraNodes: nodes,
  });

  const choiceIds = Object.keys(spec.marks);
  const combos: number[][] =
    choiceIds.length === 0
      ? [[]]
      : choiceIds.length === 1
        ? [0, 1, 2].map((i) => [i])
        : [0, 1, 2].flatMap((a) => [0, 1, 2].map((b) => [a, b]));

  console.log(`\n── ${spec.id} · ${nodes.length} 节点 · ${combos.length} 条路径 ──`);

  for (const combo of combos) {
    const seen: Record<string, string[]> = {};
    const player = new ScriptPlayer(
      index,
      {
        ...createInitialState(),
        chapterId: spec.id,
        nodeId: spec.entry,
      },
      { cards },
    );
    player.on('node', (p) => {
      seen[p.node.id] = p.lines;
    });

    let guard = 0;
    while (guard++ < 800) {
      const cur = player.current;
      if (!cur || cur.type === 'chapterEnd') break;
      if (player.awaitingChoice) {
        const idx = choiceIds.indexOf(cur.id);
        player.choose(combo[idx] ?? 0);
        continue;
      }
      player.advance();
    }

    const valueOf = (decisionId: string, pick: number): string =>
      (spec.marks[decisionId] ?? [])[pick] ?? '?';
    const label = combo.length
      ? choiceIds.map((id, i) => `${id}=${valueOf(id, combo[i] ?? 0)}`).join(' / ')
      : '无决策';
    const endId = player.current?.id;
    if (endId !== spec.end) fail(`${label} · 没走到章末（停在 ${endId}）`);

    for (const [nodeId, mark] of Object.entries(spec.afterNodes)) {
      const decisionId = choiceIds.find((id) => nodeId.includes(id)) ?? '';
      const pick = combo[choiceIds.indexOf(decisionId)] ?? 0;
      const value = valueOf(decisionId, pick);
      const variants = index.nodes.get(nodeId)?.variants as
        | Record<string, Record<string, string[]>>
        | undefined;
      const branch = variants?.[mark]?.[value];
      const shown = seen[nodeId] ?? [];
      if (!branch) fail(`${label} · ${nodeId} 上没有 ${mark}=${value} 分支`);
      else if (JSON.stringify(shown) !== JSON.stringify(branch))
        fail(`${label} · ${nodeId} 显示的不是 ${value} 分支`);
      const h = player.state.history.find((x) => x.nodeId === nodeId);
      const first = branch?.[0];
      if (!h || !first || !h.text.includes(first))
        fail(`${label} · history 里 ${nodeId} 不是变体文本`);
    }

    const held = player.state.items;
    for (const it of spec.items) if (!held.includes(it)) fail(`${label} · 物证未授予：${it}`);

    // 章末节点上的变体：同一决策的不同取值，章末要读到不同的收尾
    if (spec.endVariants) {
      const { nodeId, mark, decision } = spec.endVariants;
      const pick = combo[choiceIds.indexOf(decision)] ?? 0;
      const value = valueOf(decision, pick);
      const variants = index.nodes.get(nodeId)?.variants as
        | Record<string, Record<string, string[]>>
        | undefined;
      const branch = variants?.[mark]?.[value];
      const shown = seen[nodeId] ?? [];
      if (!branch) fail(`${label} · ${nodeId} 上没有 ${mark}=${value} 分支`);
      else if (JSON.stringify(shown) !== JSON.stringify(branch))
        fail(`${label} · ${nodeId} 显示的不是 ${value} 分支`);
    }
  }

  if (!failed)
    console.log(
      `  ✓ ${spec.id} 全部路径通过（变体正确 / history 正确 / 物证齐 / 抵达 ${spec.end}）`,
    );
}

console.log(failed ? `\n✗ 探针失败 ${failed} 条` : '\n✓ 全部章节通过');
process.exit(failed ? 1 : 0);
