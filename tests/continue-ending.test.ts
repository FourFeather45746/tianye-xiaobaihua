/**
 * 「继续」指向结局存档（D-38 / P-1 拍板：2026-11-23）。
 *
 * 拍板结论：通关之后，标题界面的「继续」**不回退、也不置灰**——
 * 它载入最新的存档，也就是那个写着结局的自动存档，玩家因此能重看一遍结局。
 *
 * 这条路看起来理所当然，其实**曾经是悬空的**，所以本文件把它钉住：
 *
 *   1. `ending` 章的 `entryNode`（`ending_entry`）是**给校验器用的锚点，运行时不会播到它**
 *      （见 `data/script/chapters.json` 的 ending 章 note）。真玩家的路径是
 *      `ch07_end → resolveEnding → ending_E?_001`。
 *   2. 所以读档回到结局时，**不是**走章末跳转那条 `next.id === 'ending'` 的分支，
 *      而是直接 `enter(state.nodeId)`。这一条要是哪天被改坏，症状是
 *      「通关后点继续 → 白屏 / 报错」，而且只在通关后出现，普通流程测不出来。
 *   3. 五个结局的入口节点都得在索引里，缺一个就是「某个结局重看不了」。
 *
 * 用真实的 `ending_gui.json` 与真实的 `chapters.json`，不是 mock —— 这条链路
 * 一旦和真实数据脱节，mock 测试照样绿。
 */
import { describe, expect, it } from 'vitest';
import { ChapterRunner } from '../src/core/chapter-runner';
import { ChapterScriptLoader } from '../src/core/script-loader';
import type { ChapterModules } from '../src/core/script-loader';
import chaptersFile from '../data/script/chapters.json';
import endingNodes from '../data/script/nodes/ending_gui.json';
import { createInitialState } from '../src/core/state';
import { previewHint } from '../src/app';
import type { ChaptersFile, EndingId, RuntimeState } from '../src/core/types';

const chapters = chaptersFile as unknown as ChaptersFile;

/**
 * loader 只认纯文件名（`ending_gui.json`）或 `./nodes/ending_gui.json`。
 * 这里只给结局章一个模块——本文件验的就是"读档直接落在结局第一屏"，
 * 不需要其他章的文件。
 */
const MODULES: ChapterModules = {
  'ending_gui.json': async () => ({ default: endingNodes }),
};

/** 造一个"通关后自动存档"该有的样子：停在某结局的第一屏 */
function endingSave(ending: EndingId): RuntimeState {
  return {
    ...createInitialState(),
    chapterId: 'ending',
    nodeId: `ending_${ending}_001`,
    ending,
    unlockedEndings: [ending],
  };
}

describe('「继续」指向结局存档', () => {
  it('读档直接落在结局的第一屏，不走 ending_entry 锚点', async () => {
    const runner = await ChapterRunner.start({
      chapters,
      decisionNodes: [],
      loader: new ChapterScriptLoader(MODULES),
      resume: endingSave('E1'),
    });

    const current = runner.player.current;
    expect(current?.id).toBe('ending_E1_001');
    expect(current?.id).not.toBe('ending_entry');
    expect(runner.player.state.chapterId).toBe('ending');
    expect(runner.player.state.ending).toBe('E1');
    // 第一屏得有内容，不能是空屏
    expect((current?.lines ?? []).length).toBeGreaterThan(0);
  });

  it('五个结局的第一屏都能落（缺一个就是"某个结局重看不了"）', async () => {
    for (const ending of ['E1', 'E2', 'E3', 'E4', 'E5'] as const) {
      const runner = await ChapterRunner.start({
        chapters,
        decisionNodes: [],
        loader: new ChapterScriptLoader(MODULES),
        resume: endingSave(ending),
      });
      expect(runner.player.current?.id).toBe(`ending_${ending}_001`);
      expect(runner.player.state.ending).toBe(ending);
    }
  });

  it('标题「继续」的提示说清楚这是结局，不含糊', () => {
    // 「继续」= 载入最新存档。通关后最新存档就是结局，提示必须如实说。
    const hint = previewHint({ chapterId: 'ending' }, chapters.chapters);
    expect(hint).toContain('结局');
    expect(hint).toContain('二〇二六');
  });
});
