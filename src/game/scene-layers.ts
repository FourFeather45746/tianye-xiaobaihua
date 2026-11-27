/**
 * 四层背景的"数据表"：视差系数、呼吸节奏、焦点、深度、转场。
 *
 * 为什么单独一个文件：这些数字是**美术规格**，不是某段代码的实现细节。
 * T6 规格 §2.2 明确要求"集中定义在一个常量表里，不要散落"——
 * 散落之后，调一个数字要翻三个文件，而且很容易调歪一半。
 *
 * 本文件不 import Phaser，纯数据 + 纯函数，方便单测。
 */

export type LayerSlot = 'far' | 'mid' | 'near' | 'fg';

/** manifest 里 layers 数组的顺序就是由远到近 */
export const LAYER_ORDER: readonly LayerSlot[] = ['far', 'mid', 'near', 'fg'];

/** 视差系数：镜头横移 1px 时这一层位移多少（spec §2.2） */
export const PARALLAX: Readonly<Record<LayerSlot, number>> = {
  far: 0.15,
  mid: 0.4,
  near: 0.85,
  fg: 1.35,
};

/** 呼吸：极慢的正弦位移，相位互相错开，幅度小到"几乎察觉不到，但画面是活的" */
export interface BreathSpec {
  /** 一个完整周期多少毫秒 */
  readonly periodMs: number;
  /** 最大位移（px @1920 宽），实际按视口宽度等比缩放 */
  readonly amplitude: number;
  /** 初相位（0–1），四层错开用 */
  readonly phase: number;
}

export const BREATH: Readonly<Record<LayerSlot, BreathSpec>> = {
  far: { periodMs: 14000, amplitude: 4, phase: 0 },
  mid: { periodMs: 11000, amplitude: 8, phase: 0.27 },
  near: { periodMs: 8000, amplitude: 12, phase: 0.58 },
  fg: { periodMs: 6000, amplitude: 16, phase: 0.81 },
};

/** 深度（spec §2.3）：数字大在前 */
export const LAYER_DEPTH: Readonly<Record<LayerSlot, number>> = {
  far: 10,
  mid: 20,
  near: 30,
  fg: 40,
};

export const DEPTH_PAPER = 0;
/**
 * 热点交互区（T8）：盖在四层视差之上、光柱之下。
 *
 * 为什么在 fg(40) 之上：近景遮挡物不该挡住玩家的点击——热点标的是"画面里那个位置有东西"，
 * 玩家看见图上的东西就想点，点不到才是 bug。
 * 为什么在光柱(50)之下：光柱是照明，不是可交互物；它压住热点区只会让点击更"实"。
 */
export const DEPTH_HOTSPOT = 45;
export const DEPTH_BEAM = 50;
export const DEPTH_DUST = 55;
/** 转场蒙版要压在所有东西之上，但低于 DOM 层（canvas 内部最大） */
export const DEPTH_TRANSITION = 90;

/** 每场景的横向焦点：cover 裁切时按它对齐，默认居中 */
const FOCUS_X: Readonly<Record<string, number>> = {
  s19_empty_house_night: 0.52,
  s20_village_entrance: 0.58,
  s21_dream_ridge: 0.55,
  s22_dream_blood: 0.56,
};

export function focusXOf(sceneId: string): number {
  return FOCUS_X[sceneId] ?? 0.5;
}

/** 竖屏阈值：≤700px 宽按"整幅铺满宽度、上下纸色补边"处理（spec §6） */
export const PORTRAIT_MAX_WIDTH = 700;

export function isPortraitViewport(width: number): boolean {
  return width <= PORTRAIT_MAX_WIDTH;
}

export interface LayerLayout {
  /** 贴图缩放 */
  readonly scale: number;
  /** 贴图左上角坐标（原点在左上） */
  readonly x: number;
  readonly y: number;
  readonly mode: 'cover' | 'contain';
}

/**
 * 计算一层的摆放。
 *
 * - 横屏：cover（等比放大填满，多的裁掉），横向按 focusX 对齐而不是居中
 *   —— cover 居中会把主体裁掉，而本作主体常常不在正中（门偏左、老树偏右）。
 * - 竖屏：contain（按宽度铺满），上下留纸色，不裁掉任何构图（spec §6）。
 */
export function layoutFor(
  viewportWidth: number,
  viewportHeight: number,
  nativeWidth = 1920,
  nativeHeight = 1080,
  focusX = 0.5,
): LayerLayout {
  const coverScale = Math.max(viewportWidth / nativeWidth, viewportHeight / nativeHeight);
  const containScale = Math.min(viewportWidth / nativeWidth, viewportHeight / nativeHeight);
  const scale = isPortraitViewport(viewportWidth) ? containScale : coverScale;

  const drawnWidth = nativeWidth * scale;
  const drawnHeight = nativeHeight * scale;

  // 横向：多出来的部分按 focusX 分配（0 = 全留左边，1 = 全留右边）
  const overflowX = Math.max(0, drawnWidth - viewportWidth);
  const x = -overflowX * clamp01(focusX);
  // 纵向：cover 时居中；contain 时也居中（上下补纸色）
  const y = (viewportHeight - drawnHeight) / 2;

  return { scale, x, y, mode: isPortraitViewport(viewportWidth) ? 'contain' : 'cover' };
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

/** 一层在某一时刻的呼吸位移（px） */
export function breathOffset(slot: LayerSlot, elapsedMs: number, viewportWidth: number): number {
  const spec = BREATH[slot];
  const scale = viewportWidth / 1920;
  const angle = ((elapsedMs / spec.periodMs) + spec.phase) * Math.PI * 2;
  return Math.sin(angle) * spec.amplitude * scale;
}

export type TransitionKind = 'none' | 'flash' | 'black' | 'dawn';

export interface TransitionSpec {
  readonly kind: TransitionKind;
  /** 蒙版持续时间（ms）；dawn 时是"亮起来"的时长 */
  readonly ms?: number;
  /** flash 的峰值透明度 */
  readonly alpha?: number;
  /** dawn：新背景从多少 alpha 开始爬升 */
  readonly fromAlpha?: number;
}

const NO_TRANSITION: TransitionSpec = { kind: 'none' };

/**
 * 章节连续性转场（spec §2.4）。
 *
 * 只登记"需要特效"的切换，其余一律 none —— 默认什么都不发生，
 * 比默认闪一下更安全（闪多了像廉价 PPT）。
 */
const TRANSITIONS: Readonly<Record<string, TransitionSpec>> = {
  's19_empty_house_night->s20_village_entrance': { kind: 'flash', ms: 240, alpha: 0.18 },
  's20_village_entrance->s21_dream_ridge': { kind: 'black', ms: 360 },
  's21_dream_ridge->s22_dream_blood': NO_TRANSITION,
  's22_dream_blood->s23_uncle_old_house': { kind: 'black', ms: 400 },
  's23_uncle_old_house->s25_empty_house_dawn': { kind: 'dawn', ms: 500, fromAlpha: 0.6 },
  's25_empty_house_dawn->s26_village': { kind: 'flash', ms: 300, alpha: 0.22 },
};

export function transitionFor(from: string, to: string): TransitionSpec {
  return TRANSITIONS[`${from}->${to}`] ?? NO_TRANSITION;
}

/** s21 手电光柱的几何（spec §3.1），全部按视口比例给 */
export interface BeamGeometry {
  /** 出光口中心（相对视口） */
  readonly mouthX: number;
  readonly mouthY: number;
  /** 出光口宽度（相对视口宽） */
  readonly mouthWidth: number;
  /** 落地处中心与宽度 */
  readonly floorX: number;
  readonly floorY: number;
  readonly floorWidth: number;
}

export const BEAM: BeamGeometry = {
  mouthX: 0.74,
  mouthY: -0.08,
  mouthWidth: 0.16,
  floorX: 0.3,
  floorY: 1.02,
  floorWidth: 0.34,
};

export const BEAM_COLOR = 0xf0e6d2;
export const BEAM_BASE_ALPHA = 0.2;
export const BEAM_ALPHA_SWING = 0.03;
export const BEAM_ALPHA_PERIOD_MS = 4200;
export const BEAM_ANGLE_DEG = 1.2;
export const BEAM_ANGLE_PERIOD_MS = 9000;

export const DUST_COLOR = 0xf4ebd8;
/** 浮尘粒数（spec §4：80–140；审阅 V-03 从 110 提到 130） */
export const DUST_COUNT = 130;

/**
 * s21 的 fg 是一整圈亮白雾，压在新近黑的远景上会跳（审阅 V-01）。
 * 不重出图，运行时降 alpha：白雾退成"远处一点潮气"，不抢光柱。
 */
export const DREAM_FG_ALPHA = 0.62;

/** s22 那一小块地：mid 层 alpha 0.88↔1.00，周期 4.5s（spec §5） */
export const BLOOD_MID_ALPHA_MIN = 0.88;
export const BLOOD_MID_ALPHA_PERIOD_MS = 4500;

/** 进场推镜（spec §2.2） */
export const PUSH_IN_MS = 1200;
export const PUSH_IN_ZOOM = 1.04;
