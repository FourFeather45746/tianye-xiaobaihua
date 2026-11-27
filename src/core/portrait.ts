/**
 * 情绪标签 → 立绘帧 的解析（T5 前置任务单 §2.2）。
 *
 * 为什么放在 core/：这条规则同时被三处需要——T5 的 DOM 对话层、dev 预览、校验器 R15。
 * 放在 core 里、不碰 DOM 也不碰 phaser，三处才能共用同一份判断，而不是各写一遍
 * "标签没命中就回落 front" 然后慢慢走偏。
 *
 * 真相源的分工（别搞混）：
 *   data/portrait-moods.json   全局标签 → 角色专属表情键（front / expr_2 / expr_3）
 *   data/manifest.json         角色 + 表情键 → 图片路径
 * 本模块只做前一步，路径由 registry.portraitUrl() 拼。core 里不出现任何路径字面量。
 */

import type { MoodTag, PortraitMoodsFile, ScriptNode } from './types';
import type { CharacterEntry, CharacterRoster } from './characters';

/**
 * 剧本里出现、但立绘表里没有的角色名。
 *
 * `jiaman_11` 是"11 岁的家满"——剧本按年龄区分，立绘只有一套，所以映射回 jiaman。
 * 设计侧也可以把这类别名写进 portrait-moods.json 的 aliases，那里的优先级更高。
 */
export const BUILTIN_ALIASES: Readonly<Record<string, string>> = {
  jiaman_11: 'jiaman',
};

/**
 * 把剧本里的 speaker 拆成角色 id 列表。
 *
 * 处理两种情况：
 *   `jiaman_11`           → ['jiaman']（别名）
 *   `shiyi_then_shiping`  → ['shiyi', 'shiping']（一个镜头里先后两个人）
 *
 * 顺序保留：调用方要"先画第一个"时不必再排序。
 */
export function resolveRoleNames(
  speaker: string,
  aliases: Record<string, string> = {},
): string[] {
  const table = { ...BUILTIN_ALIASES, ...aliases };
  const out: string[] = [];
  for (const raw of speaker.split('_then_')) {
    const name = table[raw.trim()] ?? raw.trim();
    if (name.length > 0 && !out.includes(name)) out.push(name);
  }
  return out;
}

/** 这一帧该用哪张图。`source` 说明它是怎么来的，方便调试与 UI 标注。 */
export interface PortraitPick {
  /** 规范化后的角色 id（别名已解开） */
  role: string;
  /** 实际生效的全局标签 */
  tag: MoodTag;
  /** manifest 里的表情键：front / expr_2 / expr_3 / back */
  slot: string;
  /**
   * node              剧本写了 mood，且该角色有这张表情
   * default           剧本没写 mood，用角色默认标签
   * fallback          剧本写了，但这个角色没有对应的脸 → 回落到 front
   * facing            剧本写了 facing: back，用背面帧（此时 mood 不参与）
   * present           在场者，剧本写的 mood 生效
   * present-fallback  在场者，但这个角色没有这张脸 → 回落到 front（画面上看不出来，探针能）
   */
  source: 'node' | 'default' | 'fallback' | 'facing' | 'present' | 'present-fallback';
}

/** 在场者的一帧。source 区分"剧本写的 mood 生效"与"这个角色没这张脸、回落到 front" */
export interface PresentPick extends PortraitPick {
  source: 'present' | 'present-fallback';
  /** 剧本里声明的位置，报错定位用 */
  index: number;
}

/**
 * 在场者被跳过的四种情况。
 *
 * 前两种必须分开：作者看到"不是已知角色"会去改名字，看到"没有立绘，只在背景层"
 * 才知道自己写对了、只是这个人是剪影。**这两条提示把作者带向完全不同的下一步。**
 */
export type PresentSkipReason = 'unknown-role' | 'no-portrait' | 'same-as-speaker' | 'over-limit';

export interface PresentSkip {
  role: string;
  /** 名录里的名字（"姥姥姥爷"），提示语直接用它，别让作者去猜 id */
  name?: string;
  reason: PresentSkipReason;
  index: number;
}

export interface PresentResult {
  picks: PresentPick[];
  skipped: PresentSkip[];
}

/** 一屏最多两个在场者（T5.1 §F2），超过的部分由 R16 报错，这里不静默支持 */
export const PRESENT_LIMIT = 2;

/**
 * 算出这个节点该显示哪一帧立绘。
 *
 * 返回 undefined 的两种情况（都表示"这一屏不出立绘"）：
 *   - 节点没有 speaker（narrative / cg 这类客观镜头）
 *   - speaker 在立绘表里查不到任何角色（比如只活在剪影里的人物）
 *
 * `a_then_b` 这种一个镜头两个人的写法，这里取**第一个**：一行文本只能配一张脸，
 * 真要演交替得让剧本拆成两个节点。T5 若要做"说话人高亮"，改这里一处即可。
 */
export function pickPortrait(
  node: Pick<ScriptNode, 'speaker' | 'mood' | 'facing'>,
  moods: PortraitMoodsFile,
): PortraitPick | undefined {
  const speaker = node.speaker;
  if (!speaker) return undefined;

  const roles = moods.roles ?? {};
  const known = resolveRoleNames(speaker, moods.aliases).filter((name) => name in roles);
  const role = known[0];
  if (!role) return undefined;

  const entry = roles[role];
  if (!entry) return undefined;

  // 背面优先：背对镜头时没有脸可演，mood 一并作废（T5.1 §F3 的优先级规定）。
  // 这里仍然返回一个 tag，只是为了 UI 有东西可读；它不参与选帧。
  if (node.facing === 'back') {
    return { role, tag: entry.default, slot: 'back', source: 'facing' };
  }

  const declared = node.mood;
  const tag = declared ?? entry.default;
  const mapped = entry.map?.[tag];
  const fallbackSlot = moods.fallback ?? 'front';

  if (mapped) {
    return { role, tag, slot: mapped, source: declared ? 'node' : 'default' };
  }
  return { role, tag, slot: fallbackSlot, source: 'fallback' };
}

/**
 * 这一屏该不该画主立绘。
 *
 * 和 pickPortrait 分开，是因为 `noPortrait` 是**镜头指令**而不是"查不到人"：
 *   - 查不到人 → 调用方没得画，属于数据/资源问题；
 *   - noPortrait → 明确要求这一屏不出现主立绘，属于创作者的选择。
 * 两者混在一个返回值里，UI 就分不清"该提醒作者"还是"该闭嘴照做"。
 */
export function pickMainPortrait(
  node: Pick<ScriptNode, 'speaker' | 'mood' | 'facing' | 'noPortrait'>,
  moods: PortraitMoodsFile,
): PortraitPick | undefined {
  if (node.noPortrait === true) return undefined;
  return pickPortrait(node, moods);
}

/**
 * 算出这一屏要站在旁边的都有谁。
 *
 * 四条规矩（T5.2 §1.3）：
 *   1) 名录里查无此人 → 不画，记 unknown-role（这是错字，R16 在构建期就该拦下来）；
 *   2) 名录里有、但没有立绘（剪影人物 / 图还没出）→ 不画，记 no-portrait
 *      ——**这不是错误**，剪影人物本来就只在背景层，提示语要说清楚；
 *   3) 和说话人是同一个人 → 忽略（同一张脸站在自己旁边是最常见的写法错误）；
 *   4) 只取前两个，多的由 R16 在构建期拦下来。
 *
 * 顺序很重要：先查名录再看立绘表。反过来做，剪影人物会被当成"立绘表里没有"，
 * 于是"写对了"和"写错了"共用同一句报错——那正是 T5.1 的毛病。
 *
 * 这里不 warn：core 不写控制台，`skipped` 交给 UI 决定怎么提示。
 */
export function pickPresent(
  node: Pick<ScriptNode, 'speaker' | 'present'>,
  moods: PortraitMoodsFile,
  roster: CharacterRoster,
): PresentResult {
  const declared = node.present ?? [];
  if (declared.length === 0) return { picks: [], skipped: [] };

  const roles = moods.roles ?? {};
  const fallbackSlot = moods.fallback ?? 'front';
  // characters.json 的别名更新，覆盖 portrait-moods 里的旧别名
  const aliases: Record<string, string> = { ...moods.aliases, ...roster.aliases };
  const speakerIds = new Set(resolveRoleNames(node.speaker ?? '', aliases));

  /** 说话人写的是角色 id 还是立绘 id，都要认出来——两套 id 现在可能不同（见 characters.json） */
  const isSameAsSpeaker = (person: CharacterEntry): boolean =>
    speakerIds.has(person.id) || (person.portrait !== null && speakerIds.has(person.portrait));

  const picks: PresentPick[] = [];
  const skipped: PresentSkip[] = [];

  for (let index = 0; index < declared.length; index += 1) {
    const entry = declared[index];
    if (!entry) continue;
    const requested = resolveRoleNames(entry.role, aliases)[0] ?? entry.role;

    const person = roster.byId.get(requested);
    if (!person) {
      // 名录里没有：这才是真的写错了名字
      skipped.push({ role: requested, reason: 'unknown-role', index });
      continue;
    }
    if (person.portrait === null) {
      // 名录里有、但没有立绘：剪影人物，或图还没出（如 shiyi_young）。写法是对的
      skipped.push({ role: requested, name: person.name, reason: 'no-portrait', index });
      continue;
    }

    const portraitRole = person.portrait;
    const info = roles[portraitRole];
    if (!info) {
      // 名录说他能画，立绘表里却没有这张脸：数据漂移，按"没立绘"处理并报名字
      skipped.push({ role: portraitRole, name: person.name, reason: 'no-portrait', index });
      continue;
    }
    if (isSameAsSpeaker(person)) {
      skipped.push({ role: portraitRole, name: person.name, reason: 'same-as-speaker', index });
      continue;
    }
    if (picks.some((p) => p.role === portraitRole)) continue; // 同一个人写两遍，画一次就够
    if (picks.length >= PRESENT_LIMIT) {
      skipped.push({ role: portraitRole, name: person.name, reason: 'over-limit', index });
      continue;
    }

    const tag = entry.mood ?? info.default;
    const mapped = info.map?.[tag];
    picks.push({
      role: portraitRole,
      tag,
      slot: mapped ?? fallbackSlot,
      // 在场者也要能被探针看出"是不是回落了"：没有这张脸时前端只是多画了一张 front，
      // 从画面上看不出来，从 data-source 上一眼能看出来
      source: mapped ? 'present' : 'present-fallback',
      index,
    });
  }

  return { picks, skipped };
}
