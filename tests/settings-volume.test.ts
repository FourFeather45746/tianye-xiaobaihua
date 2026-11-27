import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOLUMES,
  SETTINGS_KEY,
  readVolumes,
  writeSpeed,
  writeVolumes,
} from '../src/ui/settings-view';

/**
 * 音量持久化的四个坑，全在"同一把钥匙"上：
 *   ① 老存档只有 speed，缺字段必须回落缺省（否则更新完游戏没声）；
 *   ② `writeSpeed` 与 `writeVolumes` 落同一个 key，谁覆盖谁就丢对方；
 *   ③ 手改过的档塞进 `0.37` 这种值，要当没写过；
 *   ④ 存储抛错（无痕模式 / 配额满）不能把调用方带崩。
 */
function makeStorage(seed?: Record<string, string>) {
  const box = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (key: string): string | null => box.get(key) ?? null,
    setItem: (key: string, value: string): void => void box.set(key, value),
    dump: (): Record<string, string> => Object.fromEntries(box),
  };
}

describe('音量持久化（T11-7）', () => {
  it('什么都没存过 → 全是缺省（正常 / 正常 / 正常 / 不静音）', () => {
    expect(readVolumes(makeStorage())).toEqual(DEFAULT_VOLUMES);
  });

  it('老存档只有 speed → 音量回落缺省，语速照旧读出来', () => {
    const storage = makeStorage({ [SETTINGS_KEY]: JSON.stringify({ speed: '2x' }) });
    expect(readVolumes(storage)).toEqual(DEFAULT_VOLUMES);
  });

  it('写音量不会把语速冲掉（合并写，不是覆盖）', () => {
    const storage = makeStorage({ [SETTINGS_KEY]: JSON.stringify({ speed: '2x' }) });
    writeVolumes(storage, { bgm: 0.5, amb: 0, sfx: 1, muted: true });
    const saved = JSON.parse(storage.dump()[SETTINGS_KEY] ?? '{}');
    expect(saved.speed).toBe('2x');
    expect(saved.volBgm).toBe(0.5);
    expect(saved.volAmb).toBe(0);
    expect(saved.muted).toBe(true);
  });

  it('写语速不会把音量冲掉', () => {
    const storage = makeStorage();
    writeVolumes(storage, { bgm: 0, amb: 0.5, sfx: 0.5, muted: false });
    writeSpeed(storage, 'instant');
    const volumes = readVolumes(storage);
    expect(volumes).toEqual({ bgm: 0, amb: 0.5, sfx: 0.5, muted: false });
  });

  it('非法档位（0.37）与坏 JSON 都当没写过，不崩', () => {
    const bogus = makeStorage({
      [SETTINGS_KEY]: JSON.stringify({ volBgm: 0.37, volAmb: 'loud', muted: 'yes' }),
    });
    expect(readVolumes(bogus)).toEqual(DEFAULT_VOLUMES);

    const broken = makeStorage({ [SETTINGS_KEY]: '{ not json' });
    expect(readVolumes(broken)).toEqual(DEFAULT_VOLUMES);
  });

  it('存储不可用（无痕 / 配额满）时读写都不抛', () => {
    const hostile = {
      getItem: (): string => {
        throw new Error('denied');
      },
      setItem: (): void => {
        throw new Error('quota');
      },
    };
    expect(() => readVolumes(hostile)).not.toThrow();
    expect(readVolumes(hostile)).toEqual(DEFAULT_VOLUMES);
    expect(() => writeVolumes(hostile, DEFAULT_VOLUMES)).not.toThrow();
  });
});
