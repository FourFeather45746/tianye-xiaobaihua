import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ScriptPlayer, buildNodeIndex, type NodeIndex } from '../src/core/script-player';
import { createInitialState } from '../src/core/state';
import type { ChaptersFile, RuntimeState, ScriptNode } from '../src/core/types';

/**
 * 二周目快进的地基（T-3）：`alreadyRead` 与 `viaJump`。
 *
 * UI 那层（按住空格自动翻已读屏）不好在单测里断言动画，但它的**依据**可以：
 *   - 进一个没读过的节点 → alreadyRead=false（否则一周目就会被快进，手感全变）；
 *   - 进一个已读节点 → alreadyRead=true；
 *   - viaJump 只有热点跳进来才是 true，顺剧情走到的不算。
 *
 * 硬边界（快进只改呈现、不改节点流）由 tests/ending-puzzle-isolation.test.ts
 * 与 tests/puzzle.test.ts 一起守着，这里只管这两个标记的语义。
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const mini = JSON.parse(readFileSync(resolve(here, 'fixtures/script/mini.json'), 'utf8')) as {
  chapters: ChaptersFile;
  nodes: ScriptNode[];
};

const index: NodeIndex = buildNodeIndex({
  chapters: mini.chapters,
  decisionNodes: mini.nodes.filter((n) => n.type === 'memory'),
  extraNodes: mini.nodes.filter((n) => n.type !== 'memory'),
});

/** mini fixture 里第一个节点（章节入口）——用它当"目标节点" */
const ENTRY = mini.nodes.find((n) => n.type === 'line')?.id ?? '';
const PROLOGUE = mini.chapters.chapters.prologue as { entryNode: string } | undefined;
const START = PROLOGUE?.entryNode ?? ENTRY;

function play(state: RuntimeState) {
  const player = new ScriptPlayer(index, state, {
    cards: {},
    setTimer: () => 1 as never,
    clearTimer: () => undefined,
    now: () => 0,
  });
  const seen: { id: string; alreadyRead: boolean; viaJump: boolean }[] = [];
  player.on('node', ({ node, alreadyRead, viaJump }) => {
    seen.push({ id: node.id, alreadyRead, viaJump });
  });
  return { player, seen };
}

describe('已读标记（T-3）', () => {
  it('没读过的节点：alreadyRead=false', () => {
    const { player, seen } = play(createInitialState());
    player.advance();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.alreadyRead === false)).toBe(true);
    expect(player.current).toBeDefined();
  });

  it('readNodes 里已有的节点：已经读过就是 true', () => {
    const state: RuntimeState = { ...createInitialState(), readNodes: [START] };
    const { player, seen } = play(state);
    // 不走 advance（会进章节加载的异步路径），直接热点跳到这个已读节点
    expect(player.jumpTo(START)).toBe(true);
    const hit = seen.find((s) => s.id === START);
    expect(hit, `没进到 ${START}`).toBeDefined();
    expect(hit?.alreadyRead).toBe(true);
  });

  it('viaJump 只在热点跳进来时为 true', () => {
    const { player, seen } = play(createInitialState());
    expect(player.jumpTo(START)).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.viaJump).toBe(true);
    // 顺剧情走到的那一步不该带 viaJump（用 advance 前先把标记清干净）
    const before = seen.length;
    void player.advance();
    const after = seen.slice(before);
    expect(after.every((s) => s.viaJump === false)).toBe(true);
  });

  it('重访不会把 readNodes 写出重复项', () => {
    const state: RuntimeState = { ...createInitialState(), readNodes: [START] };
    const { player } = play(state);
    player.advance();
    const target = player.current?.id ?? '';
    player.jumpTo(target);
    expect(player.state.readNodes.filter((id) => id === target).length).toBe(1);
  });
});
