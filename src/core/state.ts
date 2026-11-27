/**
 * 运行时状态：初始值、派生值、写入、门禁。
 *
 * 这一层是 T3 的"脑"，也是后面所有批次的底座（记忆册、结局演出、多周目都读它）。
 * 三条自我约束，写在这里是为了以后别忘：
 *
 * 1. **全是纯函数**。不改传入的 state，一律返回新对象。Phaser 的 update 循环里
 *    随时可能读 state，原地改会让"上一帧还在的物证，下一帧变成 undefined"。
 * 2. **规则只能活在这里**。UI 与场景层只许调用，不许自己判断"F5 够不够"。
 * 3. **数据错就抛 ScriptDataError**，不静默修正。静默修正的后果是：剧本写错了
 *    某个 flag，游戏照样能跑，只是结局永远不对——那种 bug 半年都找不到。
 */
import { ScriptDataError } from './errors';
import type {
  CardDef,
  ChapterId,
  Choice,
  ChoiceRequires,
  Derived,
  DialogueRecord,
  Flags,
  ItemDef,
  MoodKey,
  MoodMark,
  RuntimeState,
  ScriptNode,
} from './types';

/* ------------------------------------------------------------------ *
 * 1. 初始状态
 * ------------------------------------------------------------------ */

/**
 * 新游戏的起点。默认值不是"随便挑个安全的"，每一个都有设计侧的理由：
 *
 * - F3 = 'light'、F6 = 'idle' 实际读不到（Ch4 必过 B07、Ch7 必过 B13 都会覆写），
 *   只是枚举里没有"空"档，且**不要**自己加 'none'——多加一个枚举值，结局判定
 *   与校验器都要跟着改，收益为零。
 * - F7 = 'silent' 是保守默认：新游戏绝不能默认"真相已经说出去了"，
 *   否则 E5 的门禁（要求当众说）形同虚设。
 */
export function createInitialState(): RuntimeState {
  return {
    saveVersion: 1,
    chapterId: 'prologue',
    nodeId: '',
    flags: {
      F1: false,
      F2: false,
      F3: 'light',
      F4a: 0,
      F4b: 0,
      F6: 'idle',
      F7: 'silent',
      F8a: 0,
      F8b: 0,
    },
    marks: {},
    items: [],
    unlockedCards: [],
    readNodes: [],
    history: [],
    playSeconds: 0,
    readChapters: [],
    puzzles: {},
  };
}

/* ------------------------------------------------------------------ *
 * 2. 派生值
 * ------------------------------------------------------------------ */

/** F5 分档：0–5 件→0、6–11→1、12–17→2、18–24→3。边界必须精确到个位。 */
export function truthTier(itemCount: number): 0 | 1 | 2 | 3 {
  if (itemCount <= 5) return 0;
  if (itemCount <= 11) return 1;
  if (itemCount <= 17) return 2;
  return 3;
}

/**
 * 派生值 = 由 state 算出来、但**不属于 state** 的数。
 *
 * 为什么不做成字段、每次写入时同步维护？因为那样就有两个真相源：字段和 items
 * 长度。T2 评审里 8 个节点的 Flag 恒值、F4 被两个节点互相覆盖，都是"同一件事
 * 记在两处"的后果。派生值只留一份真相（items / F4a+F4b），算出来用。
 */
export function derive(state: RuntimeState): Derived {
  return {
    F5: truthTier(state.items.length),
    F4: clamp2(state.flags.F4a + state.flags.F4b),
    F8: clamp2(state.flags.F8a + state.flags.F8b),
  };
}

function clamp2(n: number): 0 | 1 | 2 {
  // 类型上 F4a/F4b 只能是 0/1，但存档是从 localStorage 读回来的，
  // 手改过的存档能塞进 7。夹一下，代价是一次比较，收益是结局判定不会算出 F4=14。
  if (n <= 0) return 0;
  if (n === 1) return 1;
  return 2;
}

/* ------------------------------------------------------------------ *
 * 3. 可写变量的形状
 * ------------------------------------------------------------------ */

const ENUMS = {
  F3: ['light', 'stone', 'hand'],
  F6: ['keep', 'sell', 'idle'],
  F7: ['say', 'write', 'silent'],
} as const;

/** 派生值：出现在 set 里就是数据错（构建期 R4 已拦一次，运行时再拦一次） */
const DERIVED_KEYS = new Set(['F4', 'F5', 'F8']);

/** 可写数值变量：只能是 0 或 1（它们各自代表"这件事发生了没有"） */
const BIT_KEYS = new Set(['F4a', 'F4b', 'F8a', 'F8b']);

const BOOL_KEYS = new Set(['F1', 'F2']);

/**
 * 情感标记的运行时白名单：M01–M19。
 *
 * 这条正则**必须与两处保持一致**，否则就是"校验器绿、运行时炸"：
 *   - `src/core/types.ts` 的 `MoodKey`（类型侧的口径）
 *   - `tools/validate.ts` 的 `isMoodKey`（构建侧的口径，那里是 M01–M19）
 *
 * 2026-11-25 修：这里原来只到 M12，而 Ch.7 的 B13/B14 写 M13/M14，
 * 结局章写 M15–M19。后果是玩家从 Ch.6 走到 Ch.7 时，
 * `mergeNodes` 校验决策节点抛「未知变量 M13」，
 * `beforeChapterSwitch` 把它吞掉并返回 false，
 * 玩家在章末看到「《归》这一章还没装载好。」——**整个归章进不去**。
 *
 * 口径写在三处的原因：类型、构建期、运行期各有一份"白名单"，
 * 任何一处漏改都会变成静默故障。加标记时三处一起改。
 */
const MOOD_RE = /^M(0[1-9]|1[0-9])$/;

/**
 * M07 曾是 B07 改造时废弃的空号，2026-11-16 启用：F3 没有 M 搭档就落不了地，
 * 三个选项会读到一字不差同一段。M07 专供 B07，取值 light / stone / hand。
 * 现在没有废弃标记——以后再有作废的标记，仍然要留在词表里占号、不重编号。
 */
const RETIRED_MOODS = new Set<string>();

export type WritableFlagKey = keyof Flags;

export function isWritableFlag(k: string): k is WritableFlagKey {
  return BOOL_KEYS.has(k) || BIT_KEYS.has(k) || k === 'F3' || k === 'F6' || k === 'F7';
}

export function isDerivedKey(k: string): k is 'F4' | 'F5' | 'F8' {
  return DERIVED_KEYS.has(k);
}

/* ------------------------------------------------------------------ *
 * 4. 写入
 * ------------------------------------------------------------------ */

type SetPayload = Partial<Flags> & MoodMark;

/**
 * 把节点的 `set` 应用到 state 上，返回新 state。
 *
 * 第三个参数 `nodeId` 只用来在报错里指路，可省略——但凡是脚本调用的地方都该传，
 * 否则编剧看到的是"F7 的值不合法"，而不是"ch04_s12_choice2 的 F7 写成了 shout"。
 */
export function applySet(state: RuntimeState, set: SetPayload | undefined, nodeId?: string): RuntimeState {
  if (!set) return state;

  // 数据文件是 JSON，运行期可能是任何形状，所以这里按 unknown 逐键检查
  const entries = Object.entries(set as Record<string, unknown>);
  if (entries.length === 0) return state;

  const nextFlags: Flags = { ...state.flags };
  const nextMarks: MoodMark = { ...state.marks };
  let flagsTouched = false;
  let marksTouched = false;

  for (const [key, value] of entries) {
    const field = `set.${key}`;

    if (isDerivedKey(key)) {
      throw new ScriptDataError(
        `${key} 是派生值，不能写。${
          key === 'F5'
            ? 'F5 由物证件数分档算出（0–5 件=0、6–11=1、12–17=2、18–24=3），想让它变大只能给物证'
            : key === 'F4'
              ? 'F4 = F4a + F4b，写 F4a（B08）/ F4b（B09）'
              : 'F8 = F8a + F8b，写 F8a（B10）/ F8b（B11）'
        }`,
        { nodeId, field },
      );
    }

    if (MOOD_RE.test(key)) {
      if (RETIRED_MOODS.has(key)) {
        throw new ScriptDataError(
          `${key} 是废弃空号（M01–M19 共 19 个），写它就是数据错——这句话值一条报错`,
          { nodeId, field },
        );
      }
      if (typeof value !== 'string') {
        throw new ScriptDataError(`情感标记 ${key} 的值必须是字符串，收到 ${describe(value)}`, {
          nodeId,
          field,
        });
      }
      // 标记值的内容不在这里校验：取值域由 decision-nodes.json 的 memoryMarks 管，
      // 构建期 R2 已经查过。运行时再维护一份词表，迟早会和数据不一致。
      nextMarks[key as MoodKey] = value;
      marksTouched = true;
      continue;
    }

    if (!isWritableFlag(key)) {
      throw new ScriptDataError(
        `未知变量 "${key}"。可写变量只有 F1 F2 F3 F4a F4b F6 F7 F8a F8b，情感标记是 M01–M19`,
        { nodeId, field },
      );
    }

    nextFlags[key] = checkValue(key, value, nodeId) as never;
    flagsTouched = true;
  }

  return {
    ...state,
    flags: flagsTouched ? nextFlags : state.flags,
    marks: marksTouched ? nextMarks : state.marks,
  };
}

/** 逐个变量校验值的类型与取值域；错了就抛，绝不做"尽力而为"的转换 */
function checkValue(key: WritableFlagKey, value: unknown, nodeId?: string): boolean | number | string {
  const field = `set.${key}`;

  if (BOOL_KEYS.has(key)) {
    if (typeof value !== 'boolean')
      throw new ScriptDataError(`${key} 是布尔值，只能写 true / false，收到 ${describe(value)}`, {
        nodeId,
        field,
      });
    return value;
  }

  if (BIT_KEYS.has(key)) {
    if (value !== 0 && value !== 1)
      throw new ScriptDataError(`${key} 只能是 0 或 1（"这件事发生了没有"），收到 ${describe(value)}`, {
        nodeId,
        field,
      });
    return value;
  }

  const allowed = key === 'F3' ? ENUMS.F3 : key === 'F6' ? ENUMS.F6 : ENUMS.F7;
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ScriptDataError(`${key} 只能取 ${allowed.join(' / ')}，收到 ${describe(value)}`, {
      nodeId,
      field,
    });
  }
  return value;
}

function describe(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'string') return `字符串 "${v}"`;
  if (Array.isArray(v)) return `数组（${v.length} 项）`;
  return `${typeof v} ${String(v)}`;
}

/* ------------------------------------------------------------------ *
 * 5. 读取与门禁
 * ------------------------------------------------------------------ */

/**
 * 读一个 flag。可写变量读 flags，派生值现场算。
 * 只留这一个入口：两处各写一遍"F5 要 derive、F7 要读 flags"，早晚有一处忘了改。
 */
export function readFlag(state: RuntimeState, key: ChoiceRequires['flag']): boolean | number | string {
  if (isDerivedKey(key)) {
    const d = derive(state);
    return key === 'F4' ? d.F4 : key === 'F5' ? d.F5 : d.F8;
  }
  if (isWritableFlag(key)) return state.flags[key];
  throw new ScriptDataError(`requires.flag 引用了不存在的变量 "${key}"`);
}

export interface ChoiceGate {
  ok: boolean;
  /** 不满足时给玩家看的说明，直接取 choice.hint；没有就是 undefined，UI 自己决定显示什么 */
  hint?: string;
}

/** 数值变量：只有这些能用 gte */
const NUMERIC_KEYS = new Set(['F4a', 'F4b', 'F8a', 'F8b', 'F4', 'F5', 'F8']);

export function canChoose(state: RuntimeState, choice: Choice): ChoiceGate {
  const req = choice.requires;
  if (!req) return { ok: true };

  const actual = readFlag(state, req.flag);

  if (req.op === 'gte') {
    if (!NUMERIC_KEYS.has(req.flag))
      throw new ScriptDataError(
        `"${req.flag}" 不是数值变量，不能用 gte 比较——布尔用 eq true/false，枚举用 eq 具体值`,
        { field: 'requires.op' },
      );
    if (typeof req.value !== 'number')
      throw new ScriptDataError(`gte 的比较值必须是数字，收到 ${describe(req.value)}`, {
        field: 'requires.value',
      });
    const ok = Number(actual) >= req.value;
    return ok ? { ok: true } : { ok: false, hint: choice.hint };
  }

  // eq：严格相等。不做 '1' == 1 的宽容——宽容会让"写成字符串"的数据错误永远不报。
  const ok = actual === req.value;
  return ok ? { ok: true } : { ok: false, hint: choice.hint };
}

/* ------------------------------------------------------------------ *
 * 6. 物证与真相卡
 * ------------------------------------------------------------------ */

/**
 * 授予物证。**同一件物证只算一次**。
 *
 * 唯一性是 E5 门禁（items.length === 24）成立的前提：只要有一件被数了两次，
 * 24/24 就永远达不到，隐藏结局直接变成传说。所以这里宁可多一次 includes 检查，
 * 也不省那点性能。
 */
export function applyGrants(state: RuntimeState, itemIds: readonly string[] | undefined): RuntimeState {
  if (!itemIds || itemIds.length === 0) return state;
  const seen = new Set(state.items);
  const added: string[] = [];
  for (const id of itemIds) {
    if (!id) throw new ScriptDataError('物证 id 不能为空字符串');
    if (seen.has(id)) continue;
    seen.add(id);
    added.push(id);
  }
  if (added.length === 0) return state;
  return { ...state, items: [...state.items, ...added] };
}

/**
 * 解锁真相卡。一张卡**必须两件配对物证都在手里**才解锁。
 *
 * 第三个参数是卡片表（data/cards.json）。规格里的签名是两参，但两参拿不到配对
 * 关系——要么去 import 一份 JSON（core 不该知道 data 目录在哪），要么在模块里
 * 存一张全局表（测试之间会互相污染）。传进来最干净，两参调用依然合法。
 */
export function unlockCards(
  state: RuntimeState,
  cardIds: readonly string[] | undefined,
  cards: Record<string, CardDef> = {},
): RuntimeState {
  if (!cardIds || cardIds.length === 0) return state;

  const held = new Set(state.items);
  const unlocked = new Set(state.unlockedCards);
  let changed = false;

  for (const id of cardIds) {
    const card = cards[id];
    if (!card) {
      throw new ScriptDataError(`unlockCards 引用了不存在的真相卡 "${id}"——检查 data/cards.json`, {
        field: `unlockCards.${id}`,
      });
    }
    if (unlocked.has(id)) continue;
    // 配对重叠在构建期已被 validate 升为错误；运行时再撞上说明有人绕过了校验，
    // 直接抛，别让它悄悄把某张卡变成永远凑不齐的死卡。
    if (card.pair[0] === card.pair[1]) {
      throw new ScriptDataError(`真相卡 ${id} 的两件配对物证是同一件（${card.pair[0]}），永远凑不齐`, {
        field: `cards.${id}.pair`,
      });
    }
    if (held.has(card.pair[0]) && held.has(card.pair[1])) {
      unlocked.add(id);
      changed = true;
    }
  }

  if (!changed) return state;
  return { ...state, unlockedCards: [...unlocked] };
}

/* ------------------------------------------------------------------ *
 * 7. 历史、已读、时长
 * ------------------------------------------------------------------ */

/**
 * 取这个节点此刻该显示的文本。
 *
 * 规则（与《T4 文本变体机制》一致）：
 * 1. 按 variants 里 key 的声明顺序，找第一个"标记有值、且该值有文本"的；
 * 2. 一个都没命中 → 回退 node.lines（兜底，不是默认）；
 * 3. 永远不抛错——变体缺失不该让游戏崩，最多是玩家没看到差异。
 *
 * 返回的是数组本身，不 copy 也不改：这个函数会被每帧/每次进入调用，
 * 而 lines 是只读数据；要改也应该改数据，不该在运行时悄悄复制一份。
 */
export function resolveLines(node: ScriptNode, marks: MoodMark): string[] {
  const variants = node.variants;
  if (variants) {
    for (const key of Object.keys(variants) as MoodKey[]) {
      const value = marks[key];
      if (value === undefined) continue;
      const lines = variants[key]?.[value];
      if (lines && lines.length > 0) return lines;
    }
  }
  return node.lines;
}

/**
 * 记录"玩家看过这个节点"。history 给对话回看用，readNodes 给二周目"跳过已读"用。
 *
 * 这两个数组都在存档里，玩家的进度全靠它们，所以**必须是新数组**——
 * 原地 push 会让调用方手里的旧 state 也变，撤销/回滚就没法做了。
 *
 * `shownLines` 是"玩家实际读到的那一份"：变体命中时它是变体文本，不是 node.lines。
 * 回看里如果显示兜底文本，玩家看到的就和当时读的对不上——这条比变体本身更容易漏。
 */
export function recordVisit(
  state: RuntimeState,
  node: ScriptNode,
  choiceText?: string,
  shownLines?: string[],
): RuntimeState {
  const text = (shownLines ?? node.lines).join('\n');
  const record: DialogueRecord = {
    chapterId: node.chapter,
    nodeId: node.id,
    ...(node.speaker ? { speaker: node.speaker } : {}),
    text,
    ...(choiceText ? { choice: choiceText } : {}),
  };
  const alreadyRead = state.readNodes.includes(node.id);
  return {
    ...state,
    history: [...state.history, record],
    readNodes: alreadyRead ? state.readNodes : [...state.readNodes, node.id],
    nodeId: node.id,
    chapterId: node.chapter,
  };
}

/** 累加游玩时长（秒）。传负数或 NaN 一律当 0，别让计时器把存档写坏。 */
export function addPlayTime(state: RuntimeState, seconds: number): RuntimeState {
  if (!Number.isFinite(seconds) || seconds <= 0) return state;
  return { ...state, playSeconds: state.playSeconds + seconds };
}

/**
 * 记下"这一章读完了"（T7 记忆册的解锁依据）。
 *
 * 幂等：已经记过就返回**同一个** state（下游有按引用比较的短路逻辑）。
 * 只增不减——二周目不清空，记忆册记的是"读过"，不是"这局玩过"。
 */
export function markChapterRead(state: RuntimeState, chapterId: ChapterId): RuntimeState {
  if (state.readChapters.includes(chapterId)) return state;
  return { ...state, readChapters: [...state.readChapters, chapterId] };
}

/* ------------------------------------------------------------------ *
 * 8. 解谜进度（T8）
 * ------------------------------------------------------------------ */

/**
 * P 变量白名单与取值域。
 *
 * 六道解谜各占一个变量，值都是"这一题内的进度"，跟 F / M 完全隔离：
 *   p1 找荠菜 0–5 · p2 浇水 0–4 · p3 躲避 0–3 · p4 手电 0–5 · p5 QTE 0–3 · p6 梦中观察 1–3
 *
 * 唯一真相源：validate.ts 的 R18 与这里的表是同一份，改一处必须改另一处。
 * p6 从 1 起是因为 0 表示"还没看过任何一个"，而"最后看的是哪个"没有第 0 个。
 */
export const PUZZLE_RANGES: Readonly<Record<string, { min: number; max: number }>> = {
  p1: { min: 0, max: 5 },
  p2: { min: 0, max: 4 },
  p3: { min: 0, max: 3 },
  p4: { min: 0, max: 5 },
  p5: { min: 0, max: 3 },
  p6: { min: 1, max: 3 },
};

/**
 * 写解谜进度。
 *
 * 同值写入返回**同一个** state（下游有按引用比较的短路逻辑，重渲染靠它省）。
 * 不做范围裁剪：写进来的值由校验器 R18 保证合法；运行时静默裁剪会把脚本错误藏起来。
 */
export function writePuzzle(state: RuntimeState, id: string, value: number): RuntimeState {
  if (state.puzzles[id] === value) return state;
  return { ...state, puzzles: { ...state.puzzles, [id]: value } };
}

/* ------------------------------------------------------------------ *
 * 9. 小工具（给存档层用）
 * ------------------------------------------------------------------ */

/** 物证表 → Record，方便按 id 查；同时校验 id 唯一 */
export function indexItems(items: readonly ItemDef[]): Record<string, ItemDef> {
  const out: Record<string, ItemDef> = {};
  for (const it of items) {
    if (out[it.id]) throw new ScriptDataError(`物证 id 重复：${it.id}——同一件东西写了两遍`);
    out[it.id] = it;
  }
  return out;
}
