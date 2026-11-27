/**
 * ChapterRunner —— 编排层的四条底线。
 *
 * 这一层最容易出"看起来能玩"的错：章末能跳、但跳过去是空章；或者玩家连点两下，
 * 一次跳章变成两次。所以四条用例只问一件事：**章末那一刻到底发生了什么。**
 */
import { describe, expect, it, vi } from 'vitest';
import { ChapterRunner } from '../src/core/chapter-runner';
import { ChapterScriptLoader } from '../src/core/script-loader';
import type { ChapterModules } from '../src/core/script-loader';
import type { ChapterDef, ChapterId, ChaptersFile, ScriptNode } from '../src/core/types';

const SCENE = 's01_empty_house';

function line(id: string, chapter: ChapterId, next: string): ScriptNode {
  return { id, chapter, scene: SCENE, type: 'line', lines: ['……'], next };
}

function ending(id: string, chapter: ChapterId): ScriptNode {
  return { id, chapter, scene: SCENE, type: 'chapterEnd', lines: ['（这一章结束了）'] };
}

function chapter(id: ChapterId, entryNode: string, endNode: string): ChapterDef {
  return {
    id,
    title: id === 'prologue' ? '序' : '欢',
    year: id === 'prologue' ? 2026 : 1985,
    era: id === 'prologue' ? '2026' : '1985',
    playable: 'jiaman',
    scenes: [SCENE],
    entryNode,
    endNode,
    decisionNodes: [],
    items: [],
    puzzle: null,
    subtitle: '（测试用章节卡）',
    oneLine: '（测试用引文）',
    coverScene: SCENE,
  };
}

const CHAPTERS: ChaptersFile = {
  chapters: {
    prologue: chapter('prologue', 'p1', 'p_end'),
    ch01: chapter('ch01', 'c1', 'c_end'),
  },
  eraPalettes: { '1985': { key: '#8FA86B', desc: '暖绿' } },
  rules: {
    immutablePast: '（测试）',
    chapterSubtitle: '（测试）',
    sceneCountTotal: 28,
    decisionNodeCount: 14,
    itemCount: 24,
    puzzleCount: 6,
    endingCount: 5,
    portraitRoles: 8,
    portraitFilesTotal: 32,
  },
};

const PROLOGUE_NODES: ScriptNode[] = [line('p1', 'prologue', 'p_end'), ending('p_end', 'prologue')];
const CH01_NODES: ScriptNode[] = [line('c1', 'ch01', 'c_end'), ending('c_end', 'ch01')];

/** 只给 prologue：用来测"下一章还没交付" */
function modulesOnlyPrologue(): ChapterModules {
  return { 'ch00_prologue.json': async () => ({ default: PROLOGUE_NODES }) };
}

function modulesBoth(): ChapterModules {
  return {
    'ch00_prologue.json': async () => ({ default: PROLOGUE_NODES }),
    'ch01_huan.json': async () => ({ default: CH01_NODES }),
  };
}

describe('ChapterRunner', () => {
  it('正常跨章：章末自动加载下一章，并停在下一章的 entryNode', async () => {
    const loader = new ChapterScriptLoader(modulesBoth());
    const runner = await ChapterRunner.start({ chapters: CHAPTERS, decisionNodes: [], loader });
    const chaptersSeen: string[] = [];
    runner.player.on('chapter', ({ from, to }) => chaptersSeen.push(`${from}>${to}`));

    expect(runner.player.state.nodeId).toBe('p1');
    await runner.player.advance(); // p1 → p_end
    expect(runner.player.state.nodeId).toBe('p_end');

    await runner.player.advance(); // 章末：等下一章进来再跳
    expect(chaptersSeen).toEqual(['prologue>ch01']);
    expect(runner.player.state.nodeId).toBe('c1');
    expect(runner.player.state.chapterId).toBe('ch01');
    expect(runner.isBlocked).toBe(false);

    await runner.player.advance();
    await runner.player.advance(); // 最后一章章末 → end
    const ended: string[] = [];
    runner.player.on('end', ({ chapterId }) => ended.push(chapterId));
    expect(runner.player.state.nodeId).toBe('c_end');
  });

  it('下一章加载失败：停在章末、置 isBlocked、不把异常抛给玩家', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loader = new ChapterScriptLoader(modulesOnlyPrologue(), { allowMissingChapter: true });
    const runner = await ChapterRunner.start({ chapters: CHAPTERS, decisionNodes: [], loader });
    const blocked: string[] = [];
    runner.player.on('chapterBlocked', ({ from, to }) => blocked.push(`${from}>${to}`));

    await runner.player.advance(); // → p_end
    await runner.player.advance(); // 章末，加载 ch01 失败

    expect(blocked).toEqual(['prologue>ch01']);
    expect(runner.isBlocked).toBe(true);
    expect(runner.player.state.nodeId).toBe('p_end'); // 没有前进，也没有白屏
    expect(runner.player.state.chapterId).toBe('prologue');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('重试：下一章这次加载成功就继续，不需要另建一套重试逻辑', async () => {
    let attempts = 0;
    const modules: ChapterModules = {
      'ch00_prologue.json': async () => ({ default: PROLOGUE_NODES }),
      'ch01_huan.json': async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('模拟第一次加载失败（网络/磁盘）');
        return { default: CH01_NODES };
      },
    };
    const loader = new ChapterScriptLoader(modules);
    const runner = await ChapterRunner.start({ chapters: CHAPTERS, decisionNodes: [], loader });

    await runner.player.advance();
    await runner.player.advance(); // 第一次失败
    expect(runner.isBlocked).toBe(true);
    expect(runner.player.state.nodeId).toBe('p_end');

    await runner.retry(); // 第二次成功
    expect(runner.isBlocked).toBe(false);
    expect(runner.player.state.nodeId).toBe('c1');
    expect(attempts).toBe(2);
  });

  it('连点保护：章末加载期间再点一次不会跳过下一章的开头', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const modules: ChapterModules = {
      'ch00_prologue.json': async () => ({ default: PROLOGUE_NODES }),
      'ch01_huan.json': async () => {
        await gate; // 卡住"加载中"
        return { default: CH01_NODES };
      },
    };
    const loader = new ChapterScriptLoader(modules);
    const runner = await ChapterRunner.start({ chapters: CHAPTERS, decisionNodes: [], loader });
    const chaptersSeen: string[] = [];
    runner.player.on('chapter', ({ to }) => chaptersSeen.push(to));

    await runner.player.advance(); // → p_end
    const first = runner.player.advance(); // 章末，开始等加载
    // 加载还没完成时又点了三下：必须全部被 busy 挡掉
    runner.player.advance();
    runner.player.advance();
    runner.player.advance();
    expect(runner.player.state.nodeId).toBe('p_end');

    release?.();
    await first;

    expect(chaptersSeen).toEqual(['ch01']); // 只跳了一次
    expect(runner.player.state.nodeId).toBe('c1'); // 停在章首，没有被连点带进 c_end
  });
});
