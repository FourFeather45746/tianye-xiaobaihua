import { describe, expect, it } from 'vitest';
import {
  computeTargetGains,
  createAudioService,
  dbfsToGain,
  inLoopWindow,
  type AudioConfig,
} from '../src/core/audio';

/**
 * 音频服务的可测面：真正建不起来的 AudioContext 在 jsdom 里没有，
 * 所以这里只测三件用耳朵最难发现的事——
 *   ① 增益是哪个数乘哪个数；
 *   ② 自叠窗口的边界（差一秒就是两个声音叠在一起）；
 *   ③ 素材缺席时是否安静降级（而不是抛错把整局游戏带下去）。
 */
const MIX: AudioConfig['mix'] = {
  master: 1,
  bgm: 0.55,
  amb: 0.4,
  sfx: 0.7,
  crossfadeSec: 1.5,
  endingCrossfadeSec: 2.5,
  loopCrossfadeSec: 4,
};

const CONFIG: AudioConfig = {
  mix: MIX,
  titleBgm: 'bgm_title',
  chapterBgm: { prologue: 'bgm_prologue', ch01: 'bgm_ch01' },
  endingBgm: { E1: 'bgm_e1' },
  chapterAmbient: { prologue: { key: 'amb_wind', gain: 0.3 } },
  sfx: {
    ui_click: {
      kind: 'dualTone',
      freqs: [880, 1320],
      gains: [0.5, 0.5],
      attackMs: 10,
      decayMs: 90,
      peakDbfs: -14,
    },
  },
};

describe('增益换算', () => {
  it('dBFS → 线性，与施工图 §9.2 的对照表一致', () => {
    expect(dbfsToGain(-10)).toBeCloseTo(0.3162, 3);
    expect(dbfsToGain(-14)).toBeCloseTo(0.1995, 3);
    expect(dbfsToGain(0)).toBe(1);
  });

  it('三档音量各自乘 mix，且被夹在 0–1', () => {
    const g = computeTargetGains(MIX, { master: 1, bgm: 1, amb: 1, sfx: 1 });
    expect(g.master).toBeCloseTo(1);
    expect(g.bgm).toBeCloseTo(0.55);
    expect(g.amb).toBeCloseTo(0.4);
    expect(g.sfx).toBeCloseTo(0.7);

    const half = computeTargetGains(MIX, { master: 0.5, bgm: 2, amb: -1, sfx: 0.5 });
    expect(half.master).toBeCloseTo(0.5);
    expect(half.bgm).toBeCloseTo(0.55); // 2 被夹到 1
    expect(half.amb).toBe(0); // 负数夹到 0
    expect(half.sfx).toBeCloseTo(0.35);
  });

  it('非法音量（NaN）当 0 处理，不要静默变成 NaN 传进 gain', () => {
    const g = computeTargetGains(MIX, { master: Number.NaN, bgm: 1, amb: 1, sfx: 1 });
    expect(g.master).toBe(0);
  });
});

describe('自叠循环窗口', () => {
  it('只有真的进到 duration − window 才算', () => {
    expect(inLoopWindow(55, 60, 4)).toBe(false);
    expect(inLoopWindow(56, 60, 4)).toBe(true);
    expect(inLoopWindow(59.9, 60, 4)).toBe(true);
  });

  it('元数据还没到时 duration 是 NaN —— 不能触发（否则会无限起播）', () => {
    expect(inLoopWindow(1, Number.NaN, 4)).toBe(false);
    expect(inLoopWindow(1, 0, 4)).toBe(false);
  });

  it('窗口比曲子还长时不叠（那会变成两层从头一起响）', () => {
    expect(inLoopWindow(35, 40, 40)).toBe(false);
  });
});

describe('素材缺席时静默降级', () => {
  it('没有 WebAudio 的环境不解锁、不抛错', () => {
    const audio = createAudioService({
      resolve: () => '',
      config: CONFIG,
      createContext: () => null,
    });
    expect(() => audio.unlock()).not.toThrow();
    expect(audio.unlocked).toBe(false);
    expect(() => audio.playBgm('bgm_prologue')).not.toThrow();
    expect(() => audio.sfx('ui_click')).not.toThrow();
    expect(audio.currentBgm).toBeUndefined();
    audio.dispose();
  });
});
