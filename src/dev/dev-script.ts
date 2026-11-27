/**
 * 开发用剧本装载（仅 DEV，且只在 ?dev=<任意值> 时加载）。
 *
 * 两个来源，优先真剧本：
 * 1. `data/script/nodes/*.json` 有文件 → 走 ChapterScriptLoader，验证懒加载、缓存、
 *    预取这条链路真的能用真数据跑起来；
 * 2. 一个文件都没有 → 回落到下面这份 5 节点的迷你剧本，保证"脑"随时能在控制台里动。
 *
 * 生产包里不会出现这段代码：main.ts 用 `if (import.meta.env.DEV)` 包着动态 import，
 * 构建时该条件恒假，Rollup 会把整个 chunk 连同这些中文假台词一起删掉
 * （验收命令会在 dist 里 grep "苞谷叶子" 来确认这一点）。
 */
import { ChapterRunner } from '../core/chapter-runner';
import { ChapterScriptLoader } from '../core/script-loader';
import { CHAPTER_ORDER } from '../core/chapter-files';
import { CHAPTER_MODULES } from '../script-source';
import type { AssetRegistry } from '../core/registry';
import type { ChapterId, ChaptersFile, ChoiceRequires, PortraitMoodsFile, ScriptNode } from '../core/types';
import { createPortraitView, type PortraitView } from '../ui/portrait-view';
import { ROSTER } from '../characters-source';
import moodsJson from '../../data/portrait-moods.json';

const NODES: ScriptNode[] = [
  {
    id: 'dev_open',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'line',
    speaker: 'jiaman',
    lines: ['（开发样例）门开着，屋里没人。'],
    next: 'dev_choice',
  },
  {
    id: 'dev_choice',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'memory',
    speaker: 'jiaman',
    lines: ['（开发样例）桌上压着一张纸条。'],
    prompt: '你要看它吗？',
    choices: [
      { text: '看', next: 'dev_after', set: { M01: 'paper' } },
      {
        // 故意挂一个当前必然不满足的门禁：用来肉眼确认"灰显 + hint"这一路是通的
        text: '先想想这是谁写的',
        next: 'dev_after',
        requires: { flag: 'F5', op: 'gte', value: 2 } satisfies ChoiceRequires,
        hint: '你还不知道能说什么。',
      },
      { text: '放下', next: 'dev_after', set: { M01: 'none' } },
    ],
    timed: { seconds: 10, defaultChoice: 0 },
  },
  {
    id: 'dev_after',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'line',
    lines: ['（开发样例）纸条上是四个字：别回来。'],
    next: 'dev_end',
  },
  {
    id: 'dev_end',
    chapter: 'prologue',
    scene: 's01_empty_house',
    type: 'chapterEnd',
    lines: ['（开发样例）到这儿就没有下一句了。'],
  },
];

const CHAPTERS: ChaptersFile = {
  chapters: {
    prologue: {
      id: 'prologue',
      title: '序章·空屋（开发样例）',
      year: 2026,
      era: '2026',
      playable: 'jiaman',
      scenes: ['s01_empty_house'],
      entryNode: 'dev_open',
      endNode: 'dev_end',
      decisionNodes: ['dev_choice'],
      items: [],
      puzzle: null,
      subtitle: '2026 · 空屋 —— 这一年的事，已经发生过了。',
      oneLine: '开发样例，不做章节卡。',
      coverScene: 's01_empty_house',
      note: 'dev only',
    },
  },
  eraPalettes: { '2026': { key: 'era-2026', desc: '素白' } },
  rules: {
    immutablePast: '',
    chapterSubtitle: '',
    sceneCountTotal: 1,
    decisionNodeCount: 1,
    itemCount: 0,
    puzzleCount: 0,
    endingCount: 1,
    portraitRoles: 1,
    portraitFilesTotal: 4,
  },
};

export async function installDevScript(registry: AssetRegistry): Promise<void> {
  const loader = new ChapterScriptLoader(CHAPTER_MODULES, { allowMissingChapter: true });
  const available = loader.available().sort();
  const missing = loader.missing();
  console.info(`[dev] 剧本文件：已交付 ${available.join('、') || '（无）'}｜未交付 ${missing.join('、') || '（无）'}`);

  if (available.length === 0) {
    console.info('[dev] 没有任何剧本文件，回落到迷你剧本。');
    // 迷你剧本也走加载器：这样"没有文件"和"有文件"两条路用的都是同一条链路，
    // 不会出现"真剧本能跑、样例剧本跑不了"这种只在开发期存在的差异。
    const fixtureLoader = new ChapterScriptLoader(
      { ...CHAPTER_MODULES, 'ch00_prologue.json': async () => ({ default: NODES }) },
      { allowMissingChapter: true },
    );
    await installRunner(CHAPTERS, fixtureLoader, registry);
    return;
  }

  const first = available[0] as ChapterId;
  try {
    const real = (await import('../../data/script/chapters.json')).default as unknown as ChaptersFile;
    // 只装"已经连续交付"的那几章：Runner 从第一章开始走，中间缺一章就走不过去。
    // 这样哪怕只交付了 prologue，也能在控制台里走到章末；交付到 ch01 之后，
    // 章末跳章会真的跨过去——那正是 T4.3 要验的那一跳。
    const delivered = CHAPTER_ORDER.filter((id) => available.includes(id));
    const chapters = Object.fromEntries(
      delivered.map((id) => {
        const def = real.chapters[id];
        if (!def) throw new Error(`chapters.json 里没有 ${id}`);
        return [id, def];
      }),
    ) as ChaptersFile['chapters'];
    const scoped: ChaptersFile = { ...real, chapters };
    await installRunner(scoped, loader, registry);
    console.info(`[dev] 已加载真剧本：${delivered.join(' → ')}（从 ${first} 起）。`);
  } catch (e) {
    console.warn('[dev] 真剧本装载失败，回落到迷你剧本：', e);
    await installRunner(CHAPTERS, loader, registry);
  }
}

/**
 * 装一个可运行的播放器。
 *
 * 走 ChapterRunner 而不是直接 new ScriptPlayer，是刻意的：Runner 是运行时真正的那条路径
 * （启动加载 → 建索引 → 章末异步加载下一章），dev 里跑它，等于把"章末那一跳"也纳入了肉眼可验的范围。
 */
async function installRunner(
  chapters: ChaptersFile,
  loader: ChapterScriptLoader,
  registry: AssetRegistry,
): Promise<void> {
  const runner = await ChapterRunner.start({
    chapters,
    // 决策节点按章分发，dev 里不接（T5 的运行时再接），免得把未交付场景的悬空 next 提前引爆
    decisionNodes: [],
    loader,
    onLoadError: (error, from, to) => {
      console.warn(`[dev] 从 ${from} 跳到 ${to} 失败，停在章末：`, error);
      console.info('[dev] 修复文件后调用 __dev.retry() 继续。');
    },
  });
  const player = runner.player;

  // 立绘层：dev 里先接上，T5 的对话层可以直接复用它。
  // 放在 #ui 里而不是新开一层——立绘要和对话框共用同一套层级（--z-ui）。
  const ui = document.querySelector<HTMLElement>('#ui');
  const portrait: PortraitView | undefined = ui
      ? createPortraitView({
          parent: ui,
          moods: moodsJson as unknown as PortraitMoodsFile,
          roster: ROSTER,
          urlOf: (role, slot) => registry.portraitUrl(role, slot),
        })
    : undefined;

  player.on('node', ({ node, lines }) => {
    console.info(`[dev] 节点 ${node.id}`, lines);
    console.info('[dev] 状态', player.state.flags, player.state.marks);
    const pick = portrait?.show(node);
    if (pick) console.info(`[dev] 立绘 ${pick.role} ← ${pick.tag} → ${pick.slot}（${pick.source}）`);
  });

  player.on('choice', ({ node, gates }) => {
    node.choices?.forEach((c, i) => {
      const gate = gates[i];
      console.info(`[dev] 选项 ${i}「${c.text}」`, gate?.ok ? '可选' : `灰显：${gate?.hint ?? '不满足条件'}`);
    });
  });

  player.on('chapter', (p) => console.info('[dev] 章末 → 下一章', p.from, '→', p.to));
  player.on('chapterBlocked', ({ from, to }) =>
    console.warn(`[dev] 卡在 ${from} 章末：${to} 还没交付或加载失败。`),
  );
  player.on('end', () => console.info('[dev] 全剧终'));

  // 挂到 window 上方便在控制台一步步点：__dev.advance() / __dev.choose(0) / __dev.retry()
  (globalThis as { __dev?: unknown }).__dev = {
    runner,
    player,
    loader,
    portrait,
    advance: () => player.advance(),
    choose: (i: number) => player.choose(i),
    retry: () => runner.retry(),
    isBlocked: () => runner.isBlocked,
    state: () => player.state,
  };

  // 起始节点的 node 事件在构造期就派发了，监听器来不及接——这里补画第一屏
  if (portrait) {
    const at = player.current;
    if (at) portrait.show(at);
  }

  console.info('[dev] 已装载。控制台里用 __dev.advance() / __dev.choose(0) 推进。');
}
