/**
 * endings-record.ts 的单测（T10-2）。
 *
 * 这一层的价值全在"坏环境里不许崩"：无痕模式读不到、配额满写不进、
 * 手改档塞了乱数据——三种情况都不该让玩家看不到图鉴。
 */
import { describe, expect, it } from 'vitest';
import {
  ENDINGS_RECORD_KEY,
  mergeEndingsRecord,
  readEndingsRecord,
  recordEnding,
} from '../src/core/endings-record';
import { MemoryStorage } from '../src/core/save';
import type { EndingId } from '../src/core/types';

function fresh() {
  const storage = new MemoryStorage();
  return { storage };
}

describe('读记录', () => {
  it('没写过时是空数组', () => {
    const { storage } = fresh();
    expect(readEndingsRecord(storage)).toEqual([]);
  });

  it('storage 不可用时返回空数组，不抛', () => {
    expect(readEndingsRecord(undefined)).toEqual([]);
    const broken = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(readEndingsRecord(broken)).toEqual([]);
  });

  it('JSON 坏了按空处理，且不清键（留着下次还能救）', () => {
    const { storage } = fresh();
    storage.setItem(ENDINGS_RECORD_KEY, '{ 这不是 JSON');
    expect(readEndingsRecord(storage)).toEqual([]);
    expect(storage.getItem(ENDINGS_RECORD_KEY)).toBe('{ 这不是 JSON');
  });

  it('unlocked 里混了非字符串，逐项过滤', () => {
    const { storage } = fresh();
    storage.setItem(ENDINGS_RECORD_KEY, JSON.stringify({ unlocked: ['E1', 2, null, 'E5'] }));
    expect(readEndingsRecord(storage)).toEqual(['E1', 'E5']);
  });

  it('unlocked 不是数组时返回空', () => {
    const { storage } = fresh();
    storage.setItem(ENDINGS_RECORD_KEY, JSON.stringify({ unlocked: 'E1' }));
    expect(readEndingsRecord(storage)).toEqual([]);
  });
});

describe('写记录', () => {
  it('recordEnding 之后能读回来', () => {
    const { storage } = fresh();
    expect(recordEnding(storage, 'E2')).toEqual(['E2']);
    expect(readEndingsRecord(storage)).toEqual(['E2']);
  });

  it('只增不减，且保持先来的在前', () => {
    const { storage } = fresh();
    recordEnding(storage, 'E2');
    recordEnding(storage, 'E5');
    recordEnding(storage, 'E2');
    expect(readEndingsRecord(storage)).toEqual(['E2', 'E5']);
  });

  it('merge 一次性并入多个，自动去重', () => {
    const { storage } = fresh();
    recordEnding(storage, 'E1');
    const merged = mergeEndingsRecord(storage, ['E1', 'E3', 'E4'] as EndingId[]);
    expect(merged).toEqual(['E1', 'E3', 'E4']);
    expect(readEndingsRecord(storage)).toEqual(['E1', 'E3', 'E4']);
  });

  it('写失败（配额满）仍然返回合并结果，不抛', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(recordEnding(storage, 'E4')).toEqual(['E4']);
  });

  it('storage 为空时只在内存里合并（这一局图鉴照样能开）', () => {
    expect(mergeEndingsRecord(undefined, ['E2', 'E2'])).toEqual(['E2']);
  });
});
