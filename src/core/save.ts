/**
 * 存档：三个手动槽 + 一个自动槽。
 *
 * 三条原则，都是被玩家骂出来的：
 * 1. **存档坏了不能连累玩家**——JSON 解析失败就清掉那一格并 warn，不许把异常抛到界面层；
 * 2. **派生值不入档**——F4/F5/F8 每次读档重算。存进去只会出现"档里 F5=2、
 *    物证补齐后应该是 3"这种自相矛盾的档；
 * 3. **版本只升不降**——读到比自己新的档就返回 null 且**不删**，
 *    玩家可能只是先用手机版玩了一步，回头还要在旧版本上继续。
 */
import { createInitialState } from './state';
import type { ChapterId, DialogueRecord, EndingId, Flags, MoodMark, RuntimeState } from './types';

export const SAVE_VERSION = 2;

export type SlotId = 'slot1' | 'slot2' | 'slot3' | 'auto';

/** 槽位 → localStorage key。前缀统一，方便"清空全部存档"一次扫掉 */
export const SLOT_KEYS: Record<SlotId, string> = {
  slot1: 'tianye.save.slot1',
  slot2: 'tianye.save.slot2',
  slot3: 'tianye.save.slot3',
  auto: 'tianye.save.auto',
};

export const MANUAL_SLOTS: SlotId[] = ['slot1', 'slot2', 'slot3'];
export const ALL_SLOTS: SlotId[] = ['slot1', 'slot2', 'slot3', 'auto'];

/** 存档里最多保留多少条对话——history 是给人看的回顾，不是完整 log */
export const HISTORY_LIMIT = 200;

/* ------------------------------------------------------------------ *
 * 1. 存储后端
 * ------------------------------------------------------------------ */

/** 只依赖这三个方法，方便测试注入假 Storage，也方便以后换 IndexedDB */
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage 不可用时的降级（无痕模式、file:// 打开、被策略禁用） */
export class MemoryStorage implements SaveStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function pickStorage(): SaveStorage {
  try {
    const ls = (globalThis as { localStorage?: SaveStorage }).localStorage;
    if (!ls) return new MemoryStorage();
    // 有些环境 localStorage 存在但一写就抛（配额 0、Safari 无痕）
    const probe = '__tianye_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return new MemoryStorage();
  }
}

/* ------------------------------------------------------------------ *
 * 2. 快照
 * ------------------------------------------------------------------ */

/** 落盘的结构。比 RuntimeState 少了派生值，多了一个列表页用的 preview */
export interface SaveSnapshot {
  saveVersion: number;
  savedAt: number;
  chapterId: ChapterId;
  nodeId: string;
  playSeconds: number;
  flags: Flags;
  marks: MoodMark;
  items: string[];
  unlockedCards: string[];
  readNodes: string[];
  history: DialogueRecord[];
  /** 本局到达的结局（T9-2）。可选：老存档没有这个字段是正常情况 */
  ending?: EndingId;
  /** 已解锁的结局（跨周目累计）。可选，同上 */
  unlockedEndings?: EndingId[];
  /** 读完过的章（T7）。v1 及更早的档没有这个键，靠迁移补空数组 */
  readChapters: ChapterId[];
  /** 解谜进度（T8）。老档没有这个键时按空对象处理，不升版本号 */
  puzzles: Record<string, number>;
  preview: string;
}

/** 列表页要的信息，不解析整份存档也能显示 */
export interface SaveSummary {
  slot: SlotId;
  savedAt: number;
  chapterId: ChapterId;
  nodeId: string;
  playSeconds: number;
  preview: string;
  /** 存档里 items / unlockedCards 的条数（列表页统计用） */
  itemsCount: number;
  cardsCount: number;
  /** 存档版本，比当前新时列表上可以标"来自更新版本" */
  saveVersion: number;
}

/* ------------------------------------------------------------------ *
 * 3. 迁移
 * ------------------------------------------------------------------ */

interface Migration {
  from: number;
  to: number;
  /** 入参是原始对象，返回改好的对象（允许就地改） */
  run(raw: Record<string, unknown>): Record<string, unknown>;
}

type LooseFlags = Record<string, unknown>;

function asFlags(raw: unknown): LooseFlags {
  return raw && typeof raw === 'object' ? { ...(raw as LooseFlags) } : {};
}

/** 读档白名单里三个枚举型变量的取值域（顺序无关，只用于校验与报错文案） */
const F3_VALUES = ['light', 'stone', 'hand'] as const;
const F6_VALUES = ['keep', 'sell', 'idle'] as const;
const F7_VALUES = ['say', 'write', 'silent'] as const;

function describeRaw(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/**
 * v0 → v1：F4/F8 拆成两半，F7 从布尔变三态。
 *
 * 这不是"以后可能会用到"的空壳——T2 之前的档就是 v0 的形状，
 * 而迁移代码如果从来没被跑过，等真需要那天才发现它一直是坏的。
 * 所以 tests/save.test.ts 里有一条专门拿 v0 档跑这条迁移。
 */
const MIGRATIONS: Migration[] = [
  {
    from: 0,
    to: 1,
    run(raw) {
      const flags = asFlags(raw.flags);

      // F4: 0|1|2 → F4a/F4b 两位
      if (typeof flags.F4 === 'number') {
        const n = flags.F4;
        flags.F4a = n >= 1 ? 1 : 0;
        flags.F4b = n >= 2 ? 1 : 0;
      }
      flags.F4a ??= 0;
      flags.F4b ??= 0;

      // F7: true|false → 'say'|'silent'（旧档没有 write 这一档）
      if (typeof flags.F7 === 'boolean') flags.F7 = flags.F7 ? 'say' : 'silent';
      flags.F7 ??= 'silent';

      flags.F8a ??= 0;
      flags.F8b ??= 0;

      // 派生值不留在档里
      delete flags.F4;
      delete flags.F5;
      delete flags.F8;

      raw.flags = flags;
      raw.saveVersion = 1;
      return raw;
    },
  },
  {
    from: 1,
    to: 2,
    run(raw) {
      // v1 的档没有 readChapters（T7 才加）。当成空数组补上——
      // 缺这个键会让记忆册一读档就崩，而且是最容易被玩家撞见的那种崩。
      raw.readChapters = Array.isArray(raw.readChapters) ? raw.readChapters : [];
      raw.saveVersion = 2;
      return raw;
    },
  },
];

/** 把任意版本的原始对象升到 SAVE_VERSION；版本比当前新时返回 null */
function migrate(raw: Record<string, unknown>): Record<string, unknown> | null {
  let cur = raw;
  let version = typeof cur.saveVersion === 'number' ? cur.saveVersion : 0;

  if (version > SAVE_VERSION) return null;

  while (version < SAVE_VERSION) {
    const m = MIGRATIONS.find((x) => x.from === version);
    // 没有对应迁移说明档来自一个我们不认识的版本，宁可当坏档也不要读出半截状态
    if (!m) return null;
    cur = m.run(cur);
    version = m.to;
  }
  return cur;
}

/* ------------------------------------------------------------------ *
 * 4. 服务
 * ------------------------------------------------------------------ */

export interface SaveService {
  /** 只读四个槽，按时间倒序 */
  list(): SaveSummary[];
  /** 读档；坏档 / 版本过新 / 空槽都是 null */
  read(slot: SlotId): RuntimeState | null;
  /** 存档；写失败（配额满）返回 false，不抛 */
  write(slot: SlotId, state: RuntimeState, preview?: string): boolean;
  remove(slot: SlotId): void;
  has(slot: SlotId): boolean;
}

export function createSaveService(injected?: SaveStorage): SaveService {
  const storage: SaveStorage = injected ?? pickStorage();

  function readRaw(slot: SlotId): Record<string, unknown> | null {
    let text: string | null;
    try {
      text = storage.getItem(SLOT_KEYS[slot]);
    } catch {
      return null;
    }
    if (!text) return null;

    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') throw new Error('不是对象');
      return parsed as Record<string, unknown>;
    } catch {
      // 坏档：清掉，别让它每帧都解析失败一次
      console.warn(`[存档] 槽 ${slot} 的内容不是合法 JSON，已清除`);
      try {
        storage.removeItem(SLOT_KEYS[slot]);
      } catch {
        /* 清不掉也认了 */
      }
      return null;
    }
  }

  /**
   * 存档 → 内存状态。**逐键白名单**，不是整体展开。
   *
   * 展开的写法有个致命后果：档里带了什么，state 里就有什么。
   * 玩家手改出 `F5:3`，读回来还留着，下次存盘又写回去，"派生值不入档"被绕过；
   * 更糟的是 `F7:'shout'` 这种非法枚举——结局判定写的是 `F7 !== 'silent'`，
   * 一个拼错的值就能让玩家白拿 E1/E4，把结局门禁整个绕过去。
   * 所以这里只认表里列出的键与值，其余一律丢弃（派生值连键都不存在）。
   */
  function toState(raw: Record<string, unknown>): RuntimeState {
    const base = createInitialState();
    const src = asFlags(raw.flags);

    const bool = (v: unknown): boolean => v === true;
    // 0/1 位：容忍旧档把 true 写成 1
    const bit = (v: unknown): number => (v === 1 || v === true ? 1 : 0);
    const enumOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T, field: string): T => {
      if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
      if (v !== undefined) console.warn(`[存档] 字段 ${field} 的值 ${describeRaw(v)} 不在允许范围，已回落 ${fallback}`);
      return fallback;
    };

    const flags: Flags = {
      F1: bool(src.F1),
      F2: bool(src.F2),
      F3: enumOf<'light' | 'stone' | 'hand'>(src.F3, F3_VALUES, base.flags.F3, 'F3'),
      F4a: bit(src.F4a),
      F4b: bit(src.F4b),
      F6: enumOf<'keep' | 'sell' | 'idle'>(src.F6, F6_VALUES, base.flags.F6, 'F6'),
      F7: enumOf<'say' | 'write' | 'silent'>(src.F7, F7_VALUES, base.flags.F7, 'F7'),
      F8a: bit(src.F8a),
      F8b: bit(src.F8b),
    };

    // 读出后再夹一遍：手改过的档可能塞进 7
    const items = strArray(raw.items);
    return {
      saveVersion: SAVE_VERSION,
      chapterId: (raw.chapterId as ChapterId) ?? base.chapterId,
      nodeId: typeof raw.nodeId === 'string' ? raw.nodeId : '',
      flags,
      marks: (raw.marks as MoodMark) ?? {},
      items,
      unlockedCards: strArray(raw.unlockedCards),
      readNodes: strArray(raw.readNodes),
      history: Array.isArray(raw.history) ? (raw.history as DialogueRecord[]) : [],
      playSeconds: typeof raw.playSeconds === 'number' && raw.playSeconds >= 0 ? raw.playSeconds : 0,
      /*
       * 结局两字段是 T9-2 加的可选字段：老存档里没有它们是**正常情况**，不是坏档。
       * 所以这里只做"有就带上、没有就算了"，绝不为它抛错（施工图 §1.4 的兼容规则）。
       */
      ending: typeof raw.ending === 'string' ? (raw.ending as EndingId) : undefined,
      unlockedEndings: Array.isArray(raw.unlockedEndings)
        ? (raw.unlockedEndings.filter((x) => typeof x === 'string') as EndingId[])
        : [],
      // 同样只认字符串：手改档里塞个数字进来，记忆册拿它去 indexOf 会全部 miss
      readChapters: strArray(raw.readChapters) as ChapterId[],
      // T8：解谜进度。老档没有这个字段是正常的，补空对象即可（等同于"一题没做"）。
      // 只留 number 值：手改档里塞字符串会让下一步的 === 比较永远不成立，进度锁死。
      puzzles: readPuzzles(raw.puzzles),
    };
  }

  return {
    list() {
      const out: SaveSummary[] = [];
      for (const slot of ALL_SLOTS) {
        const raw = readRaw(slot);
        if (!raw) continue;
        out.push({
          slot,
          savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0,
          chapterId: (raw.chapterId as ChapterId) ?? 'prologue',
          nodeId: typeof raw.nodeId === 'string' ? raw.nodeId : '',
          playSeconds: typeof raw.playSeconds === 'number' ? raw.playSeconds : 0,
          preview: typeof raw.preview === 'string' ? raw.preview : '',
          // 与 toState() 同口径：先按 strArray 过滤再取长度。
          // 手改档里塞了数字也不该让统计行显示"物证 25 / 24"。
          itemsCount: strArray(raw.items).length,
          cardsCount: strArray(raw.unlockedCards).length,
          saveVersion: typeof raw.saveVersion === 'number' ? raw.saveVersion : 0,
        });
      }
      return out.sort((a, b) => b.savedAt - a.savedAt);
    },

    read(slot) {
      const raw = readRaw(slot);
      if (!raw) return null;

      const version = typeof raw.saveVersion === 'number' ? raw.saveVersion : 0;
      if (version > SAVE_VERSION) {
        // 来自更新版本：不删档、不读，让玩家自己决定要不要覆盖
        console.warn(`[存档] 槽 ${slot} 来自更新版本 v${version}，当前只支持到 v${SAVE_VERSION}，跳过`);
        return null;
      }

      const migrated = migrate(raw);
      if (!migrated) {
        console.warn(`[存档] 槽 ${slot} 无法迁移（v${version}），已跳过`);
        return null;
      }
      return toState(migrated);
    },

    write(slot, state, preview = '') {
      const snapshot: SaveSnapshot = {
        saveVersion: SAVE_VERSION,
        savedAt: Date.now(),
        chapterId: state.chapterId,
        nodeId: state.nodeId,
        playSeconds: Math.round(state.playSeconds),
        flags: { ...state.flags },
        marks: { ...state.marks },
        items: [...state.items],
        unlockedCards: [...state.unlockedCards],
        readNodes: [...state.readNodes],
        // 只留最近 200 条：存档是摘要，不是全量 log
        history: state.history.slice(-HISTORY_LIMIT),
        // 结局两字段没有就不写（undefined 会被 JSON.stringify 丢掉，老档形状不变）
        ending: state.ending,
        unlockedEndings: state.unlockedEndings,
        // 复制一份：存档存的是"那一刻"，不能跟着之后 state 的 push 一起变
        readChapters: [...state.readChapters],
        // 同上：解谜进度也要复制，玩家在中途退出，收集进度不能丢
        puzzles: { ...state.puzzles },
        preview,
      };
      try {
        storage.setItem(SLOT_KEYS[slot], JSON.stringify(snapshot));
        return true;
      } catch {
        // 配额满（一张 5MB 的 localStorage 塞满历史对话）——告诉调用方，别抛给玩家
        console.warn(`[存档] 写入槽 ${slot} 失败，可能是存储空间已满`);
        return false;
      }
    },

    remove(slot) {
      try {
        storage.removeItem(SLOT_KEYS[slot]);
      } catch {
        /* 忽略 */
      }
    },

    has(slot) {
      return readRaw(slot) !== null;
    },
  };
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * 解谜进度白名单读取（T8）。
 *
 * 只留"字符串键 + 有限数字值"：手改档里塞 `"p1": "3"` 或 `NaN` 会让游戏里
 * `state.puzzles.p1 === 5` 永远不成立，玩家卡在解谜里且没有任何报错——
 * 宁可视作没做（值丢掉），也不要带着坏值进游戏。
 */
function readPuzzles(v: unknown): Record<string, number> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'number' && Number.isFinite(val)) out[k] = val;
  }
  return out;
}

/**
 * 存档列表里那一句预览。
 *
 * 取 history 的最后一条——它存的是玩家**实际读到的那一份**（变体命中后的文本），
 * 所以预览句和屏幕上看到的字是同一句，不是"兜底文本"。
 * 只取首行：多行对话在列表里排不下，而且首行通常就是这一屏的主句。
 */
export function buildPreview(state: RuntimeState, maxLen = 24): string {
  const last = state.history[state.history.length - 1];
  if (!last) return '';
  const first = (last.text.split('\n')[0] ?? '').trim();
  if (first.length <= maxLen) return first;
  return `${first.slice(0, maxLen)}…`;
}
