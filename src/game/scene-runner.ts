/**
 * 世界层（Phaser）。
 *
 * 边界（任务书 §5-T6 / §8）：本层**只画**背景、视差、粒子与镜头运动，
 * 不渲染任何文本与立绘，不持有任何游戏状态。规则一律在 core/ 里的 `scene-layers.ts`。
 *
 * T6 起这里接真图层：按 `manifest.scenes[id].layers` 取 far/mid/near/fg 四张 WebP，
 * 用 cover（横屏）/ contain（竖屏）摆放，按视差系数做呼吸与进场推镜，
 * 并在 s21 补手电光柱与浮尘、在 s22 补那一小块地的极缓明暗。
 */

import Phaser from 'phaser';
import { attachFx, type DustProfile, type WorldFx } from './fx';
import type { AssetRegistry } from '../core/registry';
import type { Hotspot } from '../core/types';
import {
  BEAM,
  BEAM_ALPHA_PERIOD_MS,
  BEAM_ALPHA_SWING,
  BEAM_ANGLE_DEG,
  BEAM_ANGLE_PERIOD_MS,
  BEAM_BASE_ALPHA,
  BEAM_COLOR,
  BLOOD_MID_ALPHA_MIN,
  BLOOD_MID_ALPHA_PERIOD_MS,
  DEPTH_BEAM,
  DEPTH_HOTSPOT,
  DEPTH_PAPER,
  DREAM_FG_ALPHA,
  DEPTH_TRANSITION,
  LAYER_DEPTH,
  LAYER_ORDER,
  PARALLAX,
  PUSH_IN_MS,
  PUSH_IN_ZOOM,
  breathOffset,
  focusXOf,
  layoutFor,
  transitionFor,
  type LayerLayout,
  type LayerSlot,
} from './scene-layers';

export const WORLD_SCENE_KEY = 'world';

/** 设计基线 v1.1 §1.5：基准纸色（2026 素白 #EDEAE0） */
const PAPER_HEX = 0xedeae0;
const PAPER_TEXTURE_KEY = 't1-paper';
const BEAM_TEXTURE_KEY = 't6-beam';
const TEXTURE_SIZE = 256;
const BEAM_TEX_WIDTH = 256;
const BEAM_TEX_HEIGHT = 512;
/** 光锥贴图里底部的半宽（px），用来反推 scaleX */
const BEAM_TEX_HALF = 108;

/** s21：梦里的土坡 —— 唯一有手电光柱与浮尘的场景 */
const SCENE_BEAM = 's21_dream_ridge';
/** s22：那一夜 —— 只有 mid 层的极缓明暗 */
const SCENE_BLOOD = 's22_dream_blood';

/** 程序化宣纸纹理（沿用 T1，接入真美术后仍留作最底层材质） */
function ensurePaperTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(PAPER_TEXTURE_KEY)) return;

  const texture = scene.textures.createCanvas(PAPER_TEXTURE_KEY, TEXTURE_SIZE, TEXTURE_SIZE);
  if (!texture) throw new Error('[T6] 无法创建宣纸纹理（canvas 不可用？）');

  const ctx = texture.context;
  ctx.fillStyle = '#edeae0';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  for (let i = 0; i < 9000; i += 1) {
    const x = Math.random() * TEXTURE_SIZE;
    const y = Math.random() * TEXTURE_SIZE;
    const isDark = Math.random() > 0.3;
    ctx.fillStyle = isDark
      ? `rgba(96, 82, 58, ${(0.015 + Math.random() * 0.03).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.02 + Math.random() * 0.05).toFixed(3)})`;
    ctx.fillRect(x, y, 1, 1);
  }

  for (let i = 0; i < 26; i += 1) {
    const y = Math.random() * TEXTURE_SIZE;
    ctx.strokeStyle = `rgba(96, 82, 58, ${(0.012 + Math.random() * 0.02).toFixed(3)})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(TEXTURE_SIZE * 0.3, y + 1.5, TEXTURE_SIZE * 0.7, y - 1.5, TEXTURE_SIZE, y);
    ctx.stroke();
  }

  texture.refresh();
}

/**
 * 程序化生成手电光柱贴图：竖向的锥形，顶点在上、底边在下。
 *
 * 不用外部图片有两个原因：0 额度，而且它必须是"软边"——
 * 硬边的光锥在低饱和水墨里会像贴了一张塑料片。
 */
function ensureBeamTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(BEAM_TEXTURE_KEY)) return;
  const texture = scene.textures.createCanvas(BEAM_TEXTURE_KEY, BEAM_TEX_WIDTH, BEAM_TEX_HEIGHT);
  if (!texture) return;

  const ctx = texture.context;
  const cx = BEAM_TEX_WIDTH / 2;
  ctx.clearRect(0, 0, BEAM_TEX_WIDTH, BEAM_TEX_HEIGHT);

  // 一次成形：先按锥形画一条横向渐变（中间亮、两侧透明），
  // 再用 destination-in 沿轴向压暗。分条画会留下横纹，一眼就是"做坏了"。
  const half = BEAM_TEX_HALF;
  // 审阅 V-02：最亮段收窄到中间约 16%，两侧拉出长尾巴——
  // 原来是"中间一路亮到边"，看着像贴了张塑料片。
  const lateral = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  lateral.addColorStop(0, 'rgba(240,230,210,0)');
  lateral.addColorStop(0.3, 'rgba(240,230,210,0.22)');
  lateral.addColorStop(0.42, 'rgba(240,230,210,0.72)');
  lateral.addColorStop(0.5, 'rgba(240,230,210,1)');
  lateral.addColorStop(0.58, 'rgba(240,230,210,0.72)');
  lateral.addColorStop(0.7, 'rgba(240,230,210,0.22)');
  lateral.addColorStop(1, 'rgba(240,230,210,0)');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - 3, 0);
  ctx.lineTo(cx + 3, 0);
  ctx.lineTo(cx + half, BEAM_TEX_HEIGHT);
  ctx.lineTo(cx - half, BEAM_TEX_HEIGHT);
  ctx.closePath();
  ctx.fillStyle = lateral;
  ctx.fill();

  const axial = ctx.createLinearGradient(0, 0, 0, BEAM_TEX_HEIGHT);
  axial.addColorStop(0, 'rgba(255,255,255,1)');
  // 越远越淡，但别淡太狠：0.62 比原来的 0.45 缓一档（审阅 V-02）
  axial.addColorStop(1, 'rgba(255,255,255,0.62)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = axial;
  ctx.fillRect(0, 0, BEAM_TEX_WIDTH, BEAM_TEX_HEIGHT);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';

  texture.refresh();
}

export class WorldScene extends Phaser.Scene {
  private paper?: Phaser.GameObjects.TileSprite;
  private fxHandle?: WorldFx;
  private registryRef?: AssetRegistry;

  private currentSceneId = '';
  /** 每次构建递增：异步加载回来时用它判断"这一批还作数吗" */
  private buildToken = 0;
  private building = false;

  private readonly layers = new Map<LayerSlot, Phaser.GameObjects.Image>();
  private readonly layouts = new Map<LayerSlot, LayerLayout>();
  private readonly layerBaseY = new Map<LayerSlot, number>();

  private beam?: Phaser.GameObjects.Image;
  private beamMask?: Phaser.GameObjects.Graphics;
  private veil?: Phaser.GameObjects.Rectangle;
  /** 换场重试计数：上一批加载迟迟不结束时用它封顶，别无限等 */
  private retryCount = 0;

  /**
   * 热点（T8）：透明交互区，坐标是整幅画面的归一化值。
   *
   * 挂静态层（depth 45）而不是某一层视差图上——热点标的是"画面上那个位置有东西"，
   * 不跟着层位移跑，否则玩家点的是 A 处、命中的是 B 处。
   */
  private hotspotZones: Phaser.GameObjects.Zone[] = [];
  /** 当前节点是否开放热点：只有 `node.hotspots === true` 才响应点击 */
  private hotspotsEnabled = false;
  private hotspotHandler?: (hotspot: Hotspot) => void;

  constructor() {
    super({ key: WORLD_SCENE_KEY });
  }

  get sceneId(): string {
    return this.currentSceneId;
  }

  /**
   * 热点点击回调（T8-3）。由 boot 注入：点中后把 `nodeId` 交给剧本播放器。
   *
   * 世界层不 import core，所以这里只传 Hotspot，不传 state。
   */
  setHotspotHandler(handler: (hotspot: Hotspot) => void): void {
    this.hotspotHandler = handler;
  }

  /**
   * 开关热点（T8-3 §3.2 第 3 条）：只有当前节点标了 `hotspots: true` 才可点。
   *
   * 关掉时同时收起悬停提示——否则玩家在普通对话里能看到"这里能点"的暗示却点不动。
   */
  setHotspotsEnabled(enabled: boolean): void {
    if (this.hotspotsEnabled === enabled) return;
    this.hotspotsEnabled = enabled;
    if (!enabled) this.emitHotspotHover(undefined);
  }

  /** 悬停提示走 DOM：水墨写意的界面里，Phaser 里的文字描边会显得脏 */
  private emitHotspotHover(hotspot: Hotspot | undefined, x = 0, y = 0): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('tianye:hotspot', {
        detail: hotspot ? { label: hotspot.label, x, y } : undefined,
      }),
    );
  }

  /**
   * 按当前场景的 hotspots 建透明交互区（T8-3 §3.2）。
   *
   * 坐标是 0–1 的画面比例，16:9 与 9:16 共用一套；不写两套坐标。
   */
  private buildHotspots(sceneId: string): void {
    for (const zone of this.hotspotZones) zone.destroy();
    this.hotspotZones = [];

    const list = this.registryRef?.hotspots(sceneId) ?? [];
    if (list.length === 0) return;

    const width = this.scale.width;
    const height = this.scale.height;

    for (const hotspot of list) {
      const zone = this.add
        .zone(hotspot.x * width, hotspot.y * height, hotspot.w * width, hotspot.h * height)
        .setOrigin(0, 0)
        .setDepth(DEPTH_HOTSPOT)
        .setInteractive({ useHandCursor: false });

      zone.on('pointerover', () => {
        if (!this.hotspotsEnabled) return;
        this.emitHotspotHover(hotspot, hotspot.x * width, hotspot.y * height);
      });
      zone.on('pointerout', () => this.emitHotspotHover(undefined));
      zone.on('pointerdown', () => {
        if (!this.hotspotsEnabled) return;
        this.hotspotHandler?.(hotspot);
      });

      this.hotspotZones.push(zone);
    }
  }

  /** 由启动流程注入：世界层只从这里取 URL，自己不拼路径 */
  useRegistry(registry: AssetRegistry): void {
    this.registryRef = registry;
  }

  /** 供 UI 层调用的镜头特效入口 */
  get fx(): WorldFx {
    if (!this.fxHandle) throw new Error('[T6] WorldScene 尚未创建，fx 不可用');
    return this.fxHandle;
  }

  create(): void {
    this.cameras.main.setBackgroundColor(PAPER_HEX);
    ensurePaperTexture(this);
    ensureBeamTexture(this);

    this.paper = this.add
      .tileSprite(0, 0, this.scale.width, this.scale.height, PAPER_TEXTURE_KEY)
      .setOrigin(0, 0)
      .setDepth(DEPTH_PAPER);

    this.fxHandle = attachFx(this);

    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
  }

  /**
   * 换场：转场特效 → 加载并替换四层。
   *
   * 故意做成 fire-and-forget：UI 层不应该 await 一次图片加载
   * （那会把对话框卡住）。中途再换场时靠 `buildToken` 丢弃过期结果。
   */
  setScene(sceneId: string): void {
    if (!sceneId || sceneId === this.currentSceneId) return;

    const from = this.currentSceneId;
    const spec = transitionFor(from, sceneId);

    this.currentSceneId = sceneId;
    this.closeBeam();

    const paint = (): void => {
      void this.loadAndBuild(sceneId, spec.fromAlpha);
    };

    if (spec.kind === 'black' || spec.kind === 'dawn') {
      this.fadeVeil(1, spec.ms ?? 360, paint);
    } else {
      if (spec.kind === 'flash') this.fx.flash(spec.alpha ?? 0.18, spec.ms ?? 240);
      paint();
    }
  }

  override update(time: number): void {
    // 呼吸位移：每层一个极慢的正弦，相位错开（spec §2.2）
    const width = this.scale.width;
    for (const slot of LAYER_ORDER) {
      const image = this.layers.get(slot);
      const baseY = this.layerBaseY.get(slot);
      if (!image || baseY === undefined) continue;
      image.y = baseY + breathOffset(slot, time, width);
    }

    // s22：mid 层的极缓明暗（0.88↔1.00），像"那一小块地在呼吸"
    const mid = this.layers.get('mid');
    if (mid) {
      if (this.currentSceneId === SCENE_BLOOD) {
        const phase = (time / BLOOD_MID_ALPHA_PERIOD_MS) * Math.PI * 2;
        const span = 1 - BLOOD_MID_ALPHA_MIN;
        mid.setAlpha(BLOOD_MID_ALPHA_MIN + (Math.sin(phase) * 0.5 + 0.5) * span);
      } else if (mid.alpha !== 1) {
        mid.setAlpha(1);
      }
    }

    if (this.beam && this.currentSceneId === SCENE_BEAM) {
      const alphaPhase = (time / BEAM_ALPHA_PERIOD_MS) * Math.PI * 2;
      this.beam.setAlpha(BEAM_BASE_ALPHA + Math.sin(alphaPhase) * BEAM_ALPHA_SWING);
      const anglePhase = (time / BEAM_ANGLE_PERIOD_MS) * Math.PI * 2;
      const baseRotation = this.beam.getData('baseRotation') as number | undefined;
      if (baseRotation !== undefined) {
        this.beam.setRotation(baseRotation + Phaser.Math.DegToRad(BEAM_ANGLE_DEG) * Math.sin(anglePhase));
      }
    }
  }

  private handleResize = (): void => {
    this.paper?.setSize(this.scale.width, this.scale.height);
    this.layoutLayers();
    this.layoutBeam();
  };

  private handleShutdown = (): void => {
    this.scale.off('resize', this.handleResize, this);
  };

  private fadeVeil(target: number, ms: number, onMid: () => void): void {
    const width = this.scale.width;
    const height = this.scale.height;
    if (!this.veil) {
      this.veil = this.add
        .rectangle(0, 0, width, height, 0x000000)
        .setOrigin(0, 0)
        .setDepth(DEPTH_TRANSITION)
        .setAlpha(0);
    }
    this.veil.setSize(width, height);

    if (Math.abs(this.veil.alpha - target) < 0.01) {
      onMid();
      return;
    }

    this.tweens.killTweensOf(this.veil);
    this.tweens.add({
      targets: this.veil,
      alpha: target,
      duration: Math.max(60, ms / 2),
      ease: Phaser.Math.Easing.Quadratic.Out,
      onComplete: () => {
        onMid();
        if (target === 1) this.fadeVeil(0, ms, () => {});
      },
    });
  }

  private async loadAndBuild(sceneId: string, fromAlpha?: number): Promise<void> {
    const registry = this.registryRef;
    if (!registry) {
      console.warn('[T6] 世界层没有拿到资源表，背景保持纸色');
      return;
    }
    const entry = registry.scene(sceneId);
    if (!entry) {
      console.warn(`[T6] manifest 里没有场景 ${sceneId}`);
      return;
    }
    if (this.building) {
      // 上一批还在加载：等它结束再重试。但重试要有上限——
      // 无限重试会让"换场卡住"变成一声不吭的死循环（审阅 C-01）。
      this.retryCount += 1;
      if (this.retryCount > 20) {
        console.warn(`[T6] 上一批加载一直没结束，放弃 ${sceneId}`);
        this.retryCount = 0;
        return;
      }
      this.time.delayedCall(120, () => void this.loadAndBuild(sceneId, fromAlpha));
      return;
    }

    const token = ++this.buildToken;
    this.building = true;
    this.retryCount = 0;
    try {
      await this.ensureTextures(entry.layers);
      if (token !== this.buildToken) return;
      this.buildLayers(sceneId, fromAlpha);
    } finally {
      this.building = false;
    }
  }

  /**
   * 把这一场景缺的图层贴图加载进来。
   *
   * 三个坑必须一起堵（审阅 C-01）：
   * ① COMPLETE 是 loader 的**全局**事件，若调用时 loader 正在跑，我们等的可能是
   *    别的批次 → 提前放行 → 缺层被静默跳过；
   * ② loader 忙时 `start()` 不新起一批 → COMPLETE 永不到来 → Promise 悬空 →
   *    `building` 卡 true，之后每次换场都在重试分支里出不来；
   * ③ 错误监听在成功路径上不摘 → 每换一次场泄漏一个。
   *
   * 所以：超时兜底 + 一次 settle + 无论哪条路都把监听摘干净 + 复核点名缺了谁。
   */
  private ensureTextures(layerKeys: readonly string[]): Promise<void> {
    const registry = this.registryRef;
    if (!registry) return Promise.resolve();
    const missing = layerKeys.filter((key) => key && !this.textures.exists(key));
    if (missing.length === 0) return Promise.resolve();

    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const onError = (file: Phaser.Loader.File): void => {
        console.warn(`[T6] 图层加载失败：${file.key}（${file.src}）`);
      };

      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        this.load.off(Phaser.Loader.Events.COMPLETE, finish);
        this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
        // 复核：到底哪个 key 没到位，要点名，不能靠猜
        const lost = missing.filter((key) => !this.textures.exists(key));
        if (lost.length > 0) console.warn(`[T6] 图层缺失：${lost.join('、')}`);
        resolve();
      };

      // 兜底：8 秒还没好就放行。宁可少一层，也不要卡死。
      timer = setTimeout(() => {
        console.warn('[T6] 图层加载超时，按当前已有贴图继续');
        finish();
      }, 8000);

      for (const key of missing) this.load.image(key, registry.layerUrl(key));
      this.load.once(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
      this.load.once(Phaser.Loader.Events.COMPLETE, finish);
      this.load.start();
    });
  }

  private buildLayers(sceneId: string, fromAlpha?: number): void {
    for (const [, image] of this.layers) image.destroy();
    this.layers.clear();
    this.layouts.clear();
    this.layerBaseY.clear();

    const registry = this.registryRef;
    const entry = registry?.scene(sceneId);
    if (!entry) return;

    LAYER_ORDER.forEach((slot, index) => {
      const key = entry.layers[index];
      if (!key || !this.textures.exists(key)) return;
      const image = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(LAYER_DEPTH[slot]);
      if (fromAlpha !== undefined) image.setAlpha(fromAlpha);
      this.layers.set(slot, image);
    });

    // s21 那圈亮白雾压一压（审阅 V-01）：图不重出，运行时降 alpha
    if (sceneId === SCENE_BEAM) {
      const fog = this.layers.get('fg');
      if (fog && fromAlpha === undefined) fog.setAlpha(DREAM_FG_ALPHA);
    }

    this.layoutLayers();
    this.buildHotspots(sceneId);
    this.rebuildBeam(sceneId);
    this.fx.dust(this.dustProfileFor(sceneId));
    this.runPushIn();

    if (fromAlpha !== undefined) {
      // dawn：黑场之后从 0.6 爬到 1.0，"天开始亮了"（spec §2.4）
      this.tweens.add({
        targets: [...this.layers.values()],
        alpha: 1,
        duration: 1200,
        ease: Phaser.Math.Easing.Sine.Out,
      });
    }
  }

  private layoutLayers(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const focusX = focusXOf(this.currentSceneId);

    for (const slot of LAYER_ORDER) {
      const image = this.layers.get(slot);
      if (!image) continue;
      const layout = layoutFor(width, height, image.width, image.height, focusX);
      this.layouts.set(slot, layout);
      image.setScale(layout.scale);
      image.setPosition(layout.x, layout.y);
      this.layerBaseY.set(slot, layout.y);
    }
  }

  /** 进场推镜（spec §2.2）：1.00 → 1.04，fg 位移比 far 明显，Sine.easeOut 不弹跳 */
  private runPushIn(): void {
    const cam = this.cameras.main;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      cam.setZoom(1);
      return;
    }
    cam.setZoom(1);
    this.tweens.add({
      targets: cam,
      zoom: PUSH_IN_ZOOM,
      duration: PUSH_IN_MS,
      ease: Phaser.Math.Easing.Sine.Out,
    });

    // 差速位移：近的层在同一段时间里走得更远
    for (const slot of LAYER_ORDER) {
      const image = this.layers.get(slot);
      const layout = this.layouts.get(slot);
      if (!image || !layout) continue;
      const drift = PARALLAX[slot] * 10;
      this.tweens.add({
        targets: image,
        x: layout.x - drift,
        duration: PUSH_IN_MS,
        ease: Phaser.Math.Easing.Sine.Out,
      });
    }
  }

  private dustProfileFor(sceneId: string): DustProfile | null {
    if (sceneId !== SCENE_BEAM) return null;
    // 和光锥一样按"画面矩形"算：竖屏 contain 时补边上不该有浮尘
    const rect = this.layerRect();
    const mouthHalf = (BEAM.mouthWidth * rect.w) / 2;
    const floorHalf = (BEAM.floorWidth * rect.w) / 2;
    const mouthX = rect.x0 + BEAM.mouthX * rect.w;
    const mouthY = rect.y0 + BEAM.mouthY * rect.h;
    const floorX = rect.x0 + BEAM.floorX * rect.w;
    const floorY = rect.y0 + BEAM.floorY * rect.h;
    // 光锥内缩一点，让浮尘不贴着边缘（边缘处 alpha 已经接近 0）
    const shrink = 0.82;
    return {
      points: [
        [mouthX - mouthHalf * shrink, mouthY],
        [mouthX + mouthHalf * shrink, mouthY],
        [floorX + floorHalf * shrink, floorY],
        [floorX - floorHalf * shrink, floorY],
      ],
      mouth: [mouthX, mouthY],
      floor: [floorX, floorY],
      mouthWidth: BEAM.mouthWidth * rect.w,
      floorWidth: BEAM.floorWidth * rect.w,
    };
  }

  private rebuildBeam(sceneId: string): void {
    this.closeBeam();
    if (sceneId !== SCENE_BEAM || !this.textures.exists(BEAM_TEXTURE_KEY)) return;

    this.beam = this.add
      .image(0, 0, BEAM_TEXTURE_KEY)
      .setOrigin(0.5, 0)
      .setDepth(DEPTH_BEAM)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(BEAM_COLOR)
      .setAlpha(BEAM_BASE_ALPHA);
    this.layoutBeam();
  }

  /**
   * 画面实际占用的矩形（相机坐标系）。
   *
   * 横屏 cover 时它等于视口；竖屏 contain 时它比视口小、上下留纸色边。
   * 光锥、浮尘都要按这个矩形算，否则竖屏下光束会画到纸色补边上——
   * 那一片是没有"画面"的，出现光就是穿帮。
   */
  private layerRect(): { x0: number; y0: number; w: number; h: number } {
    const layout = this.layouts.get('far');
    const far = this.layers.get('far');
    if (!layout || !far) {
      return { x0: 0, y0: 0, w: this.scale.width, h: this.scale.height };
    }
    const w = far.width * layout.scale;
    const h = far.height * layout.scale;
    // 图层的 origin 是 (0,0)，layout.x/y 是左上角，不是中心
    return { x0: layout.x, y0: layout.y, w, h };
  }

  /** 把光锥从出光口摆到落地处：位置、旋转、长度都按"画面矩形"算 */
  private layoutBeam(): void {
    const beam = this.beam;
    if (!beam) return;
    const rect = this.layerRect();

    const mouthX = rect.x0 + BEAM.mouthX * rect.w;
    const mouthY = rect.y0 + BEAM.mouthY * rect.h;
    const floorX = rect.x0 + BEAM.floorX * rect.w;
    const floorY = rect.y0 + BEAM.floorY * rect.h;

    const dx = floorX - mouthX;
    const dy = floorY - mouthY;
    const length = Math.hypot(dx, dy);

    beam.setPosition(mouthX, mouthY);
    const rotation = Math.atan2(dy, dx) - Math.PI / 2;
    beam.setRotation(rotation);
    beam.setData('baseRotation', rotation);
    beam.setScale((BEAM.floorWidth * rect.w) / (BEAM_TEX_HALF * 2), length / BEAM_TEX_HEIGHT);
    // 用常量本身，而不是 DEPTH_DUST - 5：数值一样，但语义上它是"光柱层"，
    // 不是"浮尘下面五格"。以后有人调 DEPTH_DUST，光柱不该跟着掉到浮尘后面（审阅 C-04 附注）。
    beam.setDepth(DEPTH_BEAM);

    // 竖屏 contain 时画面只占中间一条，光锥必须裁在这条里，
    // 否则会有光斜着爬到上下纸色补边上——那一片没有画面。
    if (!this.beamMask) {
      this.beamMask = this.make.graphics({ x: 0, y: 0 }, false);
    }
    this.beamMask.clear();
    this.beamMask.fillStyle(0xffffff, 1);
    this.beamMask.fillRect(rect.x0, rect.y0, rect.w, rect.h);
    beam.setMask(this.beamMask.createGeometryMask());
  }

  private closeBeam(): void {
    if (!this.beam) return;
    this.beam.destroy();
    this.beam = undefined;
    this.fxHandle?.dust(null);
  }
}

