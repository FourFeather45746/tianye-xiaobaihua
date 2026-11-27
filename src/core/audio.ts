/**
 * 音频管理器（T11-5）
 *
 * 三条边界，写死在这里，改之前先想清楚：
 *   1. **不 import phaser** —— core 层既有规矩，音频不进引擎；
 *   2. **不读盘、不拼路径** —— URL 一律由调用方（registry.audioUrl）给；
 *   3. **不 import 任何 UI 模块** —— 谁想响谁自己调。
 *
 * 为什么用 `HTMLAudioElement` 而不是 `decodeAudioData`：14 首全解码约 317 MB，
 * 移动端直接崩。代价是交叉淡化要靠 `MediaElementAudioSourceNode` + `GainNode`，
 * 而且 `createMediaElementSource()` 对同一个元素**只能调一次**，
 * 所以每个槽位的元素与 source node 都是**一次建好、之后只换 src**。
 */

export type AudioKind = 'bgm' | 'amb';

export type SfxKey =
  | 'ui_click'
  | 'ui_open'
  | 'ui_close'
  | 'ui_page'
  | 'ui_seal'
  | 'ui_item'
  | 'ui_save'
  | 'ui_choice';

export interface AudioVolumes {
  master: number;
  bgm: number;
  amb: number;
  sfx: number;
}

/** `data/audio.json` 里运行时真正用到的部分（形状归 schema 管，这里不重复校验） */
export interface AudioConfig {
  mix: {
    master: number;
    bgm: number;
    amb: number;
    sfx: number;
    crossfadeSec: number;
    endingCrossfadeSec: number;
    loopCrossfadeSec: number;
  };
  titleBgm?: string;
  chapterBgm: Record<string, string>;
  endingBgm: Record<string, string>;
  chapterAmbient: Record<string, { key: string; gain: number; loop?: boolean }>;
  sfx: Record<string, SfxSpec>;
}

export interface SfxSpec {
  kind: 'tone' | 'dualTone' | 'chord' | 'noise' | 'mix';
  freq?: number;
  freqs?: number[];
  gains?: number[];
  toneFreq?: number;
  toneGain?: number;
  noise?: boolean;
  highpass?: number;
  noiseMs?: number;
  attackMs?: number;
  decayMs?: number;
  staggerMs?: number;
  tailMs?: number;
  peakDbfs: number;
}

export interface AudioService {
  /** 首次用户手势后调用：建/恢复 AudioContext */
  unlock(): void;
  /** 切 BGM；同 key 重复调用不重启，只把增益拉回目标 */
  playBgm(key: string, opts?: { fadeSec?: number }): void;
  stopBgm(fadeSec?: number): void;
  /** 环境音：同 key 只改增益，换 key 淡出旧的、淡入新的 */
  setAmbient(key: string, gain: number): void;
  stopAmbientAll(fadeSec?: number): void;
  applyVolumes(volumes: AudioVolumes): void;
  sfx(key: SfxKey): void;
  readonly unlocked: boolean;
  readonly currentBgm: string | undefined;
  readonly currentAmbient: string | undefined;
  dispose(): void;
}

export interface AudioDeps {
  /** 音频 URL 解析（通常来自 `registry.audioUrl`）；返回空串表示这条素材缺席 */
  resolve: (kind: AudioKind, key: string) => string;
  config: AudioConfig;
  /** 注入 AudioContext 工厂，测试/降级用；返回 null 表示这个环境没有 WebAudio */
  createContext?: () => AudioContext | null;
}

const DEFAULT_VOLUMES: AudioVolumes = { master: 1, bgm: 1, amb: 1, sfx: 1 };

/** 同一条音效 80 ms 内重复触发就忽略——快速连点时不要叠 5 个 click */
const SFX_THROTTLE_MS = 80;

/** dBFS → 线性峰值；−10 → 0.3162 */
export function dbfsToGain(dbfs: number): number {
  return Math.pow(10, dbfs / 20);
}

/**
 * 三个轨道的目标增益（不含单条素材自己的增益）。
 *
 * 拆成纯函数是为了能测：真正的音频图在 jsdom 里建不起来，
 * 但"哪个数乘哪个数"出错，恰恰是最难靠耳朵发现的那类 bug。
 */
export function computeTargetGains(
  mix: AudioConfig['mix'],
  volumes: AudioVolumes,
): { master: number; bgm: number; amb: number; sfx: number } {
  const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  const master = clamp01(volumes.master);
  return {
    master: master * mix.master,
    bgm: clamp01(volumes.bgm) * mix.bgm,
    amb: clamp01(volumes.amb) * mix.amb,
    sfx: clamp01(volumes.sfx) * mix.sfx,
  };
}

/** 是否已经进入自叠循环的交叉窗口 */
export function inLoopWindow(currentTime: number, duration: number, windowSec: number): boolean {
  if (!Number.isFinite(duration) || duration <= 0) return false;
  if (!(windowSec > 0) || windowSec >= duration) return false;
  return currentTime >= duration - windowSec;
}

interface Slot {
  el: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  key: string | undefined;
  loopWindow: number;
  onTimeUpdate: () => void;
  onLoadedMetadata: () => void;
}

export function createAudioService(deps: AudioDeps): AudioService {
  const { config } = deps;
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let bgmGain: GainNode | null = null;
  let ambGain: GainNode | null = null;
  let sfxGain: GainNode | null = null;

  let volumes: AudioVolumes = DEFAULT_VOLUMES;
  const mix = config.mix;

  /** 两条轨各两个槽：A 在播时 B 准备下一句，自叠与交叉淡化都靠这一对 */
  const bgmSlots: Slot[] = [];
  const ambSlots: Slot[] = [];
  let bgmIndex = 0;
  let ambIndex = 0;
  let bgmKey: string | undefined;
  let ambKey: string | undefined;
  let disposed = false;

  const lastSfxAt = new Map<string, number>();

  const now = (): number => (ctx ? ctx.currentTime : 0);

  function makeCtx(): AudioContext | null {
    if (deps.createContext) return deps.createContext();
    const Ctor =
      typeof globalThis.AudioContext === 'function'
        ? globalThis.AudioContext
        : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return typeof Ctor === 'function' ? new Ctor() : null;
  }

  function buildSlot(bus: GainNode): Slot {
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    // 音量一律走 gain node：元素自身的 volume 在接上 source node 之后就不起作用了
    const source = ctx!.createMediaElementSource(el);
    const gain = ctx!.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(bus);

    const slot: Slot = {
      el,
      source,
      gain,
      key: undefined,
      loopWindow: mix.loopCrossfadeSec,
      onTimeUpdate: () => {},
      onLoadedMetadata: () => {},
    };
    el.addEventListener('timeupdate', () => slot.onTimeUpdate());
    el.addEventListener('loadedmetadata', () => slot.onLoadedMetadata());
    return slot;
  }

  function ensureContext(): boolean {
    if (disposed) return false;
    if (ctx) return true;
    ctx = makeCtx();
    if (!ctx) return false;
    masterGain = ctx.createGain();
    bgmGain = ctx.createGain();
    ambGain = ctx.createGain();
    sfxGain = ctx.createGain();
    bgmGain.connect(masterGain);
    ambGain.connect(masterGain);
    sfxGain.connect(masterGain);
    masterGain.connect(ctx.destination);
    applyGains();

    bgmSlots.length = 0;
    ambSlots.length = 0;
    bgmSlots.push(buildSlot(bgmGain), buildSlot(bgmGain));
    ambSlots.push(buildSlot(ambGain), buildSlot(ambGain));
    return true;
  }

  function applyGains(): void {
    if (!ctx) return;
    const targets = computeTargetGains(mix, volumes);
    const t = now();
    masterGain?.gain.setTargetAtTime(targets.master, t, 0.05);
    bgmGain?.gain.setTargetAtTime(targets.bgm, t, 0.05);
    ambGain?.gain.setTargetAtTime(targets.amb, t, 0.05);
    sfxGain?.gain.setTargetAtTime(targets.sfx, t, 0.05);
  }

  /** 线性淡入 / 淡出：先取消已排的自动化，再从当前值开始，避免两段曲线打架 */
  function rampTo(gain: GainNode, target: number, seconds: number): void {
    if (!ctx) return;
    const t = now();
    const current = gain.gain.value;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(current, t);
    if (seconds <= 0) {
      gain.gain.setValueAtTime(target, t);
      return;
    }
    gain.gain.linearRampToValueAtTime(target, t + seconds);
  }

  /**
   * 自叠循环：播到 `duration − window` 时，另一个槽从 0 起播**同一首**，两边交叉淡入淡出。
   *
   * 为什么不用 `el.loop = true`：那是在曲尾硬接，接缝处"啪"一声。
   * 这里让同一首的两个副本在最后 4 秒里交叠，接缝听不出来（D-35 的"自叠交叉 4 秒窗"）。
   *
   * 2026-11-25 修（真 bug：BGM 放一遍就停，从不循环）：
   * 原来这里的守卫是 `if (!other || other.key !== slot.key) return;`——
   * 意思是"另一个槽必须正在放同一首"。可另一个槽放的是**上一首**
   * （淡出结束后 key 被清成 undefined），所以这个条件永远成立，
   * **自叠从来没有触发过一次**，曲放完就停。
   *
   * 现在改成"另一个槽必须空着"，并由循环自己去认领它（把 key 交给它）。
   * 认领之后要重新 arm 一次：新槽接管了播放，它也得能继续循环下去。
   */
  function armLoop(slot: Slot, bus: { slots: Slot[]; index: () => number; setIndex: (i: number) => void }): void {
    slot.onLoadedMetadata = () => {};
    slot.onTimeUpdate = () => {
      if (disposed || slot.key === undefined) return;
      const { el } = slot;
      if (!inLoopWindow(el.currentTime, el.duration, slot.loopWindow)) return;
      const other = bus.slots[1 - bus.index()];
      if (!other) return;
      // 另一个槽还占着（正在淡出的上一首、或刚被新曲接管）→ 不抢
      if (other.key !== undefined) return;
      // 认领它：同一首、从头放
      other.key = slot.key;
      if (other.el.src !== el.src) other.el.src = el.src;
      other.el.currentTime = 0;
      armLoop(other, bus); // 新槽也得起循环，否则只能循环一次
      void other.el.play().catch(() => {});
      rampTo(other.gain, 1, slot.loopWindow);
      rampTo(slot.gain, 0, slot.loopWindow);
      bus.setIndex(1 - bus.index());
      // 本槽正在淡出、马上就放完，把位置让出来——不然下一次循环找不到空槽
      slot.key = undefined;
    };
  }

  const bgmBus = {
    slots: bgmSlots,
    index: () => bgmIndex,
    setIndex: (i: number) => {
      bgmIndex = i;
    },
  };
  const ambBus = {
    slots: ambSlots,
    index: () => ambIndex,
    setIndex: (i: number) => {
      ambIndex = i;
    },
  };

  function playOn(slots: Slot[], url: string, key: string, fadeSec: number, bus: typeof bgmBus): Slot {
    const next = slots[1 - bus.index()];
    const current = slots[bus.index()];
    if (!next) throw new Error('音频槽位未初始化');
    next.key = key;
    next.el.src = url;
    next.el.currentTime = 0;
    armLoop(next, bus);
    void next.el.play().catch(() => {});
    rampTo(next.gain, 1, fadeSec);
    if (current) {
      rampTo(current.gain, 0, fadeSec);
      const old = current;
      setTimeout(() => {
        if (old.key === key) return; // 又切回来了，别把正在响的停掉
        old.el.pause();
        old.key = undefined;
      }, fadeSec * 1000 + 60);
    }
    bus.setIndex(1 - bus.index());
    return next;
  }

  return {
    unlock(): void {
      if (!ensureContext() || !ctx) return;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    },

    playBgm(key: string, opts?: { fadeSec?: number }): void {
      if (disposed || !ensureContext() || !ctx) return;
      const url = deps.resolve('bgm', key);
      if (!url) return; // 素材缺席：静默降级，宁可没声音也不炸
      const fade = opts?.fadeSec ?? mix.crossfadeSec;
      const active = bgmSlots[bgmIndex];
      if (bgmKey === key && active?.key === key) {
        rampTo(active.gain, 1, fade); // 幂等：不重启
        return;
      }
      playOn(bgmSlots, url, key, fade, bgmBus);
      bgmKey = key;
    },

    stopBgm(fadeSec?: number): void {
      if (!ctx) return;
      const fade = fadeSec ?? mix.crossfadeSec;
      for (const slot of bgmSlots) {
        if (slot.key === undefined) continue;
        rampTo(slot.gain, 0, fade);
        const el = slot.el;
        setTimeout(() => el.pause(), fade * 1000 + 60);
        slot.key = undefined;
      }
      bgmKey = undefined;
    },

    setAmbient(key: string, gain: number): void {
      if (disposed || !ensureContext() || !ctx) return;
      const url = deps.resolve('amb', key);
      if (!url) return;
      const active = ambSlots[ambIndex];
      if (ambKey === key && active?.key === key) {
        rampTo(active.gain, gain, mix.crossfadeSec);
        return;
      }
      const slot = playOn(ambSlots, url, key, mix.crossfadeSec, ambBus);
      rampTo(slot.gain, gain, mix.crossfadeSec);
      ambKey = key;
    },

    stopAmbientAll(fadeSec?: number): void {
      if (!ctx) return;
      const fade = fadeSec ?? mix.crossfadeSec;
      for (const slot of ambSlots) {
        if (slot.key === undefined) continue;
        rampTo(slot.gain, 0, fade);
        const el = slot.el;
        setTimeout(() => el.pause(), fade * 1000 + 60);
        slot.key = undefined;
      }
      ambKey = undefined;
    },

    applyVolumes(next: AudioVolumes): void {
      volumes = next;
      applyGains();
    },

    sfx(key: SfxKey): void {
      if (disposed || !ensureContext() || !ctx || !sfxGain) return;
      const spec = config.sfx[key];
      if (!spec) return;
      const t = now();
      const last = lastSfxAt.get(key);
      if (last !== undefined && t - last < SFX_THROTTLE_MS / 1000) return;
      lastSfxAt.set(key, t);
      synthSfx(ctx, sfxGain, spec, t);
    },

    get unlocked(): boolean {
      return ctx !== null && ctx.state !== 'closed';
    },

    get currentBgm(): string | undefined {
      return bgmKey;
    },

    get currentAmbient(): string | undefined {
      return ambKey;
    },

    dispose(): void {
      disposed = true;
      for (const slot of [...bgmSlots, ...ambSlots]) {
        slot.el.pause();
        slot.el.src = '';
        try {
          slot.source.disconnect();
          slot.gain.disconnect();
        } catch {
          // 已经断了，无所谓
        }
      }
      bgmSlots.length = 0;
      ambSlots.length = 0;
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}

/* ------------------------------------------------------------------ *
 * 程序化音效（§9）
 * ------------------------------------------------------------------ */

let noiseBuffer: AudioBuffer | null = null;

function getNoise(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
}

function envelope(gain: GainNode, t0: number, peak: number, attackMs: number, decayMs: number): void {
  const attack = Math.max(attackMs, 1) / 1000;
  const decay = Math.max(decayMs, 1) / 1000;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + attack);
  // 指数衰减永远到不了 0，用 0.0001 收尾
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}

function tone(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  peak: number,
  attackMs: number,
  decayMs: number,
  startAt: number,
): OscillatorNode {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startAt);
  envelope(gain, startAt, peak, attackMs, decayMs);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(startAt);
  osc.stop(startAt + (attackMs + decayMs) / 1000 + 0.05);
  return osc;
}

function noise(
  ctx: AudioContext,
  dest: AudioNode,
  peak: number,
  attackMs: number,
  decayMs: number,
  startAt: number,
  highpass?: number,
): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  src.loop = true;
  const gain = ctx.createGain();
  let node: AudioNode = gain;
  if (highpass && highpass > 0) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(highpass, startAt);
    gain.connect(filter);
    node = filter;
  }
  src.connect(gain);
  envelope(gain, startAt, peak, attackMs, decayMs);
  node.connect(dest);
  src.start(startAt);
  src.stop(startAt + (attackMs + decayMs) / 1000 + 0.05);
}

function synthSfx(ctx: AudioContext, dest: AudioNode, spec: SfxSpec, t0: number): void {
  const peak = dbfsToGain(spec.peakDbfs);
  const attack = spec.attackMs ?? 10;
  const decay = spec.decayMs ?? 120;

  switch (spec.kind) {
    case 'tone':
      tone(ctx, dest, spec.freq ?? 660, peak, attack, decay, t0);
      return;
    case 'dualTone': {
      const freqs = spec.freqs ?? [880, 1320];
      const gains = spec.gains ?? freqs.map(() => 1 / freqs.length);
      freqs.forEach((f, i) => tone(ctx, dest, f, peak * (gains[i] ?? 0), attack, decay, t0));
      return;
    }
    case 'chord': {
      const freqs = spec.freqs ?? [1046.5, 1318.5, 1568];
      const stagger = (spec.staggerMs ?? 70) / 1000;
      const tail = (spec.tailMs ?? 1200) / 1000;
      // 错开进入才是"拾起"的感觉；同时响是和弦
      freqs.forEach((f, i) => tone(ctx, dest, f, peak, attack, decay + tail * 1000, t0 + i * stagger));
      return;
    }
    case 'noise':
      noise(ctx, dest, peak, attack, decay, t0, spec.highpass);
      return;
    case 'mix': {
      // 噪声与正弦分层，各有自己的包络——共用一个 gain 会变成一声闷响
      if (spec.noise !== false) {
        const noiseDecay = spec.noiseMs ?? decay;
        noise(ctx, dest, peak, attack, noiseDecay, t0, spec.highpass);
      }
      if (spec.toneFreq) {
        tone(ctx, dest, spec.toneFreq, peak * (spec.toneGain ?? 1), 5, decay, t0);
      }
      return;
    }
    default:
      return;
  }
}
