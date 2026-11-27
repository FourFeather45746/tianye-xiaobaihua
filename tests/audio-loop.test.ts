/**
 * BGM 必须循环播放（2026-11-25 新增）。
 *
 * 这条测试是被一个真 bug 逼出来的：
 *
 *   玩家反馈「BGM 没有循环播放，放完一遍就停了」。
 *
 * 根因在 `src/core/audio.ts` 的 `armLoop`：
 * 自叠循环的守卫写成了 `if (!other || other.key !== slot.key) return;`，
 * 意思是"另一个槽必须正在放同一首"。
 * 可另一个槽放的是**上一首**——淡出结束后它的 key 被清成 `undefined`。
 * 于是这个条件**永远成立**，自叠从来没有触发过一次，曲放完就停。
 *
 * 为什么用假 Audio / 假 AudioContext 测：
 * 真正的 WebAudio 图在 node 里建不起来（`new Audio()` 也不存在）。
 * 这里把两个全局换掉，只测一件事——**循环窗口打开时，另一个槽到底有没有被叫起来**。
 * 这件事用耳朵听要等一整首曲子的长度，用测试只要几毫秒。
 */
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createAudioService, type AudioConfig } from '../src/core/audio';

/* ------------------------------------------------------------------ *
 * 假 Audio
 * ------------------------------------------------------------------ */

interface FakeAudio {
  src: string;
  currentTime: number;
  duration: number;
  paused: boolean;
  preload: string;
  crossOrigin: string;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, fn: () => void): void;
  emit(type: string): void;
}

const instances: FakeAudio[] = [];

class FakeAudioImpl implements FakeAudio {
  src = '';
  currentTime = 0;
  duration = 0;
  paused = true;
  preload = '';
  crossOrigin = '';
  private readonly listeners = new Map<string, Array<() => void>>();

  constructor() {
    instances.push(this);
  }

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  addEventListener(type: string, fn: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  emit(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
}

/* ------------------------------------------------------------------ *
 * 假 AudioContext
 * ------------------------------------------------------------------ */

function makeFakeContext() {
  const param = () => ({
    value: 0,
    setValueAtTime(v: number) {
      this.value = v;
    },
    linearRampToValueAtTime(v: number) {
      this.value = v;
    },
    setTargetAtTime(v: number) {
      this.value = v;
    },
    cancelScheduledValues() {},
  });
  return {
    currentTime: 0,
    state: 'running' as const,
    destination: { connect() {} },
    createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
}

const CONFIG: AudioConfig = {
  mix: {
    master: 1,
    bgm: 0.55,
    amb: 0.4,
    sfx: 0.7,
    crossfadeSec: 1.5,
    endingCrossfadeSec: 2.5,
    loopCrossfadeSec: 4,
  },
  titleBgm: 'bgm_title',
  chapterBgm: { ch01: 'bgm_ch01' },
  endingBgm: {},
  chapterAmbient: {},
  sfx: {},
};

const DURATION = 100; // 假曲子 100 秒

/** 取 BGM 的两个槽（ensureContext 先建 BGM 再建环境音，所以前两个是 BGM 的） */
function bgmSlots(): [FakeAudio, FakeAudio] {
  const [a, b] = instances;
  if (!a || !b) throw new Error('BGM 槽位没建起来');
  return [a, b];
}

describe('BGM 循环', () => {
  const originalAudio = (globalThis as Record<string, unknown>).Audio;

  beforeEach(() => {
    instances.length = 0;
    (globalThis as Record<string, unknown>).Audio = FakeAudioImpl;
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).Audio = originalAudio;
  });

  it('播到曲尾前 4 秒时，另一个槽从 0 重新起播（自叠）', () => {
    const service = createAudioService({
      resolve: (_kind, key) => `/assets/audio/bgm/${key}.mp3`,
      config: CONFIG,
      createContext: () => makeFakeContext() as unknown as AudioContext,
    });

    service.playBgm('bgm_ch01');
    // ensureContext 先建 BGM 的两个槽、再建环境音的两个槽，所以前两个是 BGM 的
    expect(instances.length).toBeGreaterThanOrEqual(2);
    const [a, b] = bgmSlots();
    // 正在播的那个：元数据到了，时长 100 秒
    const playing = a.paused ? b : a;
    const idle = a.paused ? a : b;
    playing.duration = DURATION;
    playing.currentTime = DURATION - 2; // 进入最后 4 秒窗口

    expect(playing.paused).toBe(false);
    expect(idle.paused).toBe(true);

    // 触发 timeupdate → armLoop 里的处理器应该叫起另一个槽
    playing.emit('timeupdate');

    expect(idle.paused).toBe(false); // 另一个槽开始放了
    expect(idle.currentTime).toBe(0); // 从头开始，同一首
    expect(idle.src).toBe(playing.src); // 同一首曲子
  });

  it('第二圈还能再循环（不是只循环一次）', () => {
    const service = createAudioService({
      resolve: (_kind, key) => `/assets/audio/bgm/${key}.mp3`,
      config: CONFIG,
      createContext: () => makeFakeContext() as unknown as AudioContext,
    });

    service.playBgm('bgm_ch01');
    const [a, b] = bgmSlots();
    const first = a.paused ? b : a;
    const second = a.paused ? a : b;

    // 第一圈
    first.duration = DURATION;
    first.currentTime = DURATION - 2;
    first.emit('timeupdate');
    expect(second.paused).toBe(false);

    // 第二圈：现在轮到 second 播，它的搭档 first 必须还能被再次叫起来
    second.duration = DURATION;
    second.currentTime = DURATION - 2;
    second.emit('timeupdate');

    expect(first.paused).toBe(false);
    expect(first.currentTime).toBe(0);
    expect(first.src).toBe(second.src);
  });

  it('不在循环窗口里就不动（曲子刚开始时不触发）', () => {
    const service = createAudioService({
      resolve: (_kind, key) => `/assets/audio/bgm/${key}.mp3`,
      config: CONFIG,
      createContext: () => makeFakeContext() as unknown as AudioContext,
    });

    service.playBgm('bgm_ch01');
    const [a, b] = bgmSlots();
    const playing = a.paused ? b : a;
    const idle = a.paused ? a : b;

    playing.duration = DURATION;
    playing.currentTime = 10; // 离结尾还远
    playing.emit('timeupdate');

    expect(idle.paused).toBe(true);
    expect(idle.currentTime).toBe(0);
  });

  it('素材缺席时安静降级，不抛错', () => {
    const service = createAudioService({
      resolve: () => '',
      config: CONFIG,
      createContext: () => makeFakeContext() as unknown as AudioContext,
    });
    expect(() => service.playBgm('bgm_ch01')).not.toThrow();
  });
});
