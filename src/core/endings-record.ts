/**
 * 跨周目的结局记录（T10）。
 *
 * 为什么需要它：存档里的 `unlockedEndings` 只表示"**这一档**走过哪些结局"。
 * 玩家通关后不存档、直接开新档，那份记录就没了——图鉴会空空如也。
 * 所以另立一个全局键，与四个存档槽平行，只增不减。
 *
 * 这一层只碰 storage，不认识 Phaser / DOM；坏数据一律当空，绝不抛错——
 * 结局记录坏掉不该让游戏起不来。
 */

import type { EndingId } from './types';

/** localStorage 里的键名。带版本号，将来结构变了可以升 v2 而不污染老键 */
export const ENDINGS_RECORD_KEY = 'tianye.endings.v1';

interface EndingsRecord {
  unlocked: EndingId[];
}

type ReadOnlyStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * 读出全局记录。
 *
 * - storage 不可用（无痕模式 / 被策略禁掉）→ 空数组；
 * - JSON 坏了、字段类型不对 → 空数组（不抛，也不清键：留着下次还能救）；
 * - 数组里混了非字符串 → 逐项过滤掉。
 */
export function readEndingsRecord(storage?: ReadOnlyStorage): EndingId[] {
  if (!storage) return [];
  let raw: string | null = null;
  try {
    raw = storage.getItem(ENDINGS_RECORD_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('[结局记录] 解析失败，按空处理');
    return [];
  }
  if (!parsed || typeof parsed !== 'object') return [];

  const list = (parsed as { unlocked?: unknown }).unlocked;
  if (!Array.isArray(list)) return [];
  return list.filter((x): x is EndingId => typeof x === 'string');
}

/**
 * 把若干结局并入记录，返回并入后的完整列表（去重、保持"先来的在前"）。
 *
 * 写失败（配额满 / 无痕模式）静默返回合并结果：这一局的图鉴照样能显示，
 * 只是下次开机会丢——比打断玩家去报错好。
 */
export function mergeEndingsRecord(storage: WritableStorage | undefined, ids: readonly EndingId[]): EndingId[] {
  const current = readEndingsRecord(storage);
  const merged = [...new Set([...current, ...ids])];
  if (!storage) return merged;
  if (merged.length === current.length && merged.every((id, i) => id === current[i])) return merged;
  try {
    const record: EndingsRecord = { unlocked: merged };
    storage.setItem(ENDINGS_RECORD_KEY, JSON.stringify(record));
  } catch {
    console.warn('[结局记录] 写入失败，可能是存储空间已满');
  }
  return merged;
}

/** 记下一个结局（最常见的调用点：结局卡出现时） */
export function recordEnding(storage: WritableStorage | undefined, id: EndingId): EndingId[] {
  return mergeEndingsRecord(storage, [id]);
}
