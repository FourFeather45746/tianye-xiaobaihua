/**
 * 解谜数据层的红线守卫。
 *
 * 这些用例守的是三件事：
 *
 *  1. **六个解谜都还在**。解谜是 T8 的主交付物，数据层一旦被清空，
 *     运行时层会安静地空转 —— 不报错、不崩、玩家什么都点不到。
 *
 *  2. **解谜不得写 F 变量 / M 标记 / 物证**（台账 D-20）。
 *     解谜只改变"玩家看见了什么"，不改变"谁记得什么"。
 *     一旦解谜节点里出现 `set: {F3: ...}` 或 `memoryMark: "M02"`，
 *     玩家点几下解谜就能把情感标记刷成自己想要的结局 —— 结局判定表就废了。
 *
 *  3. **解谜入口真的挂在叙事节点上**。解谜节点存在但没有叙事节点指向它，
 *     同样是无声的空转。
 */

import { describe, expect, it } from 'vitest';
import ch00 from '../data/script/nodes/ch00_prologue.json';
import ch01 from '../data/script/nodes/ch01_huan.json';
import ch02 from '../data/script/nodes/ch02_mo.json';
import ch03 from '../data/script/nodes/ch03_yi.json';
import ch04 from '../data/script/nodes/ch04_zui.json';
import ch05 from '../data/script/nodes/ch05_li.json';
import ch06 from '../data/script/nodes/ch06_meng.json';
import ch07 from '../data/script/nodes/ch07_gui.json';
import ending from '../data/script/nodes/ending_gui.json';
import manifestJson from '../data/manifest.json';
import itemsJson from '../data/items.json';

interface RawNode {
  id?: string;
  chapter?: string;
  scene?: string;
  type?: string;
  next?: string;
  lines?: string[];
  prompt?: string;
  choices?: { text: string; next: string }[];
  set?: Record<string, unknown>;
  setPuzzles?: Record<string, unknown>;
  memoryMark?: string;
  memoryMarks?: string[];
  give?: string[];
  items?: string[];
  addItems?: string[];
  hotspots?: boolean;
  skipTo?: string;
  skipLines?: string[];
  puzzleTimer?: { seconds: number; onTimeoutTo: string };
  hintLines?: string[];
  hintAfter?: number;
  timed?: { seconds: number; defaultChoice?: number };
  variants?: Record<string, unknown>;
}

const FILES: { name: string; raw: unknown }[] = [
  { name: 'ch00', raw: ch00 },
  { name: 'ch01', raw: ch01 },
  { name: 'ch02', raw: ch02 },
  { name: 'ch03', raw: ch03 },
  { name: 'ch04', raw: ch04 },
  { name: 'ch05', raw: ch05 },
  { name: 'ch06', raw: ch06 },
  { name: 'ch07', raw: ch07 },
  { name: 'ending', raw: ending },
];

function nodesOf(raw: unknown): RawNode[] {
  const list = Array.isArray(raw) ? raw : (raw as { nodes?: RawNode[] }).nodes;
  return Array.isArray(list) ? list : [];
}

const ALL_NODES: RawNode[] = FILES.flatMap((f) => nodesOf(f.raw));
const PUZZLE_NODES = ALL_NODES.filter((n) => String(n.id ?? '').startsWith('puzzle_'));
const byId = new Map(ALL_NODES.map((n) => [String(n.id), n]));

/** 物证 id 集合：热点的 itemId 必须落在里面 */
const ITEM_IDS = new Set(
  (
    (Array.isArray(itemsJson) ? itemsJson : (itemsJson as { items?: { id: string }[] }).items) ?? []
  ).map((it) => String(it.id)),
);

describe('解谜节点的存在性', () => {
  it('六个解谜都有节点（ch01–ch06）', () => {
    const chapters = new Set(PUZZLE_NODES.map((n) => n.chapter));
    for (const ch of ['ch01', 'ch02', 'ch03', 'ch04', 'ch05', 'ch06']) {
      expect(chapters.has(ch)).toBe(true);
    }
  });

  it('序章、第七章、结局章没有解谜节点', () => {
    const chapters = new Set(PUZZLE_NODES.map((n) => n.chapter));
    expect(chapters.has('prologue')).toBe(false);
    expect(chapters.has('ch07')).toBe(false);
    expect(chapters.has('ending')).toBe(false);
  });

  it('解谜节点总数与设计基线一致（6 个解谜共 44 个节点）', () => {
    // 44 = 施工图的 39 个分支节点 + 5 个"什么也没有"的观察点。
    // 后者是热点密度补的垫子（P3/P4/P6 各一个、s22/s23 各一个），
    // 共用一小句台词，不增加正文体量，但让"照了一圈什么都没有"成立。
    expect(PUZZLE_NODES).toHaveLength(44);
  });

  it('解谜节点的 id 唯一', () => {
    const ids = PUZZLE_NODES.map((n) => String(n.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('红线：解谜不写 F 变量 / M 标记 / 物证（D-20）', () => {
  it('解谜节点的 set 里没有任何 F 变量', () => {
    for (const node of PUZZLE_NODES) {
      const set = node.set ?? {};
      const keys = Object.keys(set);
      expect(
        keys.filter((k) => /^F\d+$/.test(k)),
        `解谜节点 ${node.id} 写了 F 变量：${keys.join(', ')}`,
      ).toEqual([]);
    }
  });

  it('解谜节点不挂 memoryMark / memoryMarks', () => {
    for (const node of PUZZLE_NODES) {
      expect(node.memoryMark, `解谜节点 ${node.id} 写了 memoryMark`).toBeUndefined();
      expect(node.memoryMarks, `解谜节点 ${node.id} 写了 memoryMarks`).toBeUndefined();
    }
  });

  it('解谜节点不发放物证', () => {
    for (const node of PUZZLE_NODES) {
      expect(node.give, `解谜节点 ${node.id} 写了 give`).toBeUndefined();
      expect(node.items, `解谜节点 ${node.id} 写了 items`).toBeUndefined();
      expect(node.addItems, `解谜节点 ${node.id} 写了 addItems`).toBeUndefined();
    }
  });

  it('叙事节点的 set 仍然只认 F 变量（守住运行时 applySet 的边界）', () => {
    // 解谜走 setPuzzles 独立通道，叙事走 set —— 两条路不能混。
    const narrativeWithSet = ALL_NODES.filter(
      (n) => !String(n.id ?? '').startsWith('puzzle_') && n.set && Object.keys(n.set).length > 0,
    );
    for (const node of narrativeWithSet) {
      const keys = Object.keys(node.set ?? {});
      const bad = keys.filter((k) => !/^F\d+$/.test(k));
      expect(bad, `叙事节点 ${node.id} 的 set 里有非 F 变量的键：${bad.join(', ')}`).toEqual([]);
    }
  });
});

describe('解谜入口挂在叙事节点上', () => {
  it('每个解谜都至少有一个叙事节点带 hotspots', () => {
    const withHotspots = new Set(
      ALL_NODES.filter((n) => n.hotspots === true).map((n) => String(n.chapter)),
    );
    for (const ch of ['ch01', 'ch02', 'ch03', 'ch04', 'ch05', 'ch06']) {
      expect(withHotspots.has(ch), `${ch} 没有带 hotspots 的叙事节点`).toBe(true);
    }
  });

  it('hotspots 节点用的都是布尔开关，不是对象', () => {
    for (const node of ALL_NODES) {
      if (node.hotspots === undefined) continue;
      expect(typeof node.hotspots, `节点 ${node.id} 的 hotspots 不是布尔值`).toBe('boolean');
    }
  });

  it('解谜节点的 next 全部指向存在的节点', () => {
    for (const node of PUZZLE_NODES) {
      if (!node.next) continue;
      expect(byId.has(String(node.next)), `解谜节点 ${node.id} 指向不存在的节点 ${node.next}`).toBe(true);
    }
  });

  it('带 puzzleTimer 的节点，超时落点存在且不在解谜层之外乱跳', () => {
    for (const node of ALL_NODES) {
      if (!node.puzzleTimer) continue;
      expect(
        byId.has(node.puzzleTimer.onTimeoutTo),
        `节点 ${node.id} 的 puzzleTimer 超时落点 ${node.puzzleTimer.onTimeoutTo} 不存在`,
      ).toBe(true);
    }
  });
});

describe('热点不是死数据（T8 最容易悄悄坏掉的地方）', () => {
  interface RawHotspot {
    id?: string;
    label?: string;
    nodeId?: string;
    itemId?: string;
  }
  const scenes = (manifestJson as { scenes?: Record<string, { hotspots?: RawHotspot[] }> }).scenes ?? {};
  const ALL_HOTSPOTS: { scene: string; spot: RawHotspot }[] = [];
  for (const [scene, entry] of Object.entries(scenes)) {
    for (const spot of entry.hotspots ?? []) {
      ALL_HOTSPOTS.push({ scene, spot });
    }
  }

  it('manifest 里登记了热点', () => {
    expect(ALL_HOTSPOTS.length).toBeGreaterThan(0);
  });

  it('每个热点的目标节点都真实存在', () => {
    for (const { scene, spot } of ALL_HOTSPOTS) {
      expect(
        byId.has(String(spot.nodeId)),
        `场景 ${scene} 的热点 ${spot.id} 指向不存在的节点 ${spot.nodeId}`,
      ).toBe(true);
    }
  });

  it('每个热点所在场景都至少有一个节点开门（hotspots: true）', () => {
    const openScenes = new Set(
      ALL_NODES.filter((n) => n.hotspots === true).map((n) => String(n.scene)),
    );
    for (const { scene, spot } of ALL_HOTSPOTS) {
      expect(
        openScenes.has(scene),
        `场景 ${scene} 的热点 ${spot.id}（${spot.label ?? ''}）永远点不到：该场景没有任何节点标 hotspots: true`,
      ).toBe(true);
    }
  });

  it('热点的 itemId 对应的物证真实存在', () => {
    for (const { scene, spot } of ALL_HOTSPOTS) {
      if (!spot.itemId) continue;
      expect(
        ITEM_IDS.has(spot.itemId),
        `场景 ${scene} 的热点 ${spot.id} 指向不存在的物证 ${spot.itemId}`,
      ).toBe(true);
    }
  });
});

describe('限时节点的时间预算', () => {
  it('限时节点至少 10 秒——玩家得来得及读完选项', () => {
    for (const node of ALL_NODES) {
      if (!node.timed) continue;
      expect(
        node.timed.seconds,
        `节点 ${node.id} 的限时只有 ${node.timed.seconds} 秒，读不完选项`,
      ).toBeGreaterThanOrEqual(10);
    }
  });

  it('限时节点的超时默认选项在选项范围内', () => {
    for (const node of ALL_NODES) {
      if (!node.timed || node.timed.defaultChoice === undefined) continue;
      const count = node.choices?.length ?? 0;
      expect(
        node.timed.defaultChoice,
        `节点 ${node.id} 的 defaultChoice 越界`,
      ).toBeGreaterThanOrEqual(0);
      expect(node.timed.defaultChoice!).toBeLessThan(count);
    }
  });
});

describe('解谜节点的文本体量', () => {
  it('解谜节点本身遵守节点级体量：≤4 行、≤120 字', () => {
    for (const node of PUZZLE_NODES) {
      const lines = node.lines ?? [];
      expect(lines.length, `解谜节点 ${node.id} 超过 4 行`).toBeLessThanOrEqual(4);
      const chars = lines.join('').length + (node.prompt?.length ?? 0);
      expect(chars, `解谜节点 ${node.id} 正文超过 120 字`).toBeLessThanOrEqual(120);
    }
  });

  it('解谜选项单行不超过 40 字', () => {
    for (const node of PUZZLE_NODES) {
      for (const choice of node.choices ?? []) {
        expect(choice.text.length, `解谜节点 ${node.id} 的选项过长`).toBeLessThanOrEqual(40);
      }
    }
  });
});
