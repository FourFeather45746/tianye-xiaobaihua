/**
 * 世界层表现特效。
 *
 * 职责边界：这里只做"镜头级"的廉价反馈（抖动、闪白、浮尘），
 * 不参与任何游戏规则判定。所有方法在系统开启"减少动效"时自动降级为空操作，
 * 调用方不需要写 if。
 *
 * T6 里 `dust()` 从空实现变成「按场景 profile 生成」：
 * 只有 s21 有 profile（那束光柱里才有浮尘），其余场景传 null 即什么都不做。
 *
 * 浮尘的运动（审阅 C-02）：缓慢下沉 + **正弦横向漂移（每粒一个随机相位）**，
 * 并且**约束在光锥内**——出锥即回收。约束与回收都按"到光轴的横向距离"判定，
 * 半宽随轴向位置线性插值（出光口窄、落地宽）。
 */

import Phaser from 'phaser';
import { DEPTH_DUST, DUST_COLOR, DUST_COUNT } from './scene-layers';

/** 浮尘的发射区：一个多边形（光锥）内的随机点 */
export interface DustProfile {
  /** 视口坐标下的多边形顶点，逆时针或顺时针都行 */
  readonly points: readonly (readonly number[])[];
  /** 粒子数上限，默认 130（spec §4：80–140） */
  readonly count?: number;
  /** 光轴：出光口与落地点的中心 */
  readonly mouth: readonly [number, number];
  readonly floor: readonly [number, number];
  /** 光锥在这两端的全宽（不是半宽） */
  readonly mouthWidth: number;
  readonly floorWidth: number;
}

export interface WorldFx {
  /** 镜头抖动。px 是相对视口宽度的比例（0.004 ≈ 1080p 下 8px） */
  shake(px?: number, ms?: number): void;
  /** 闪白（默认纸色而非纯白，避免刺眼） */
  flash(alpha?: number, ms?: number): void;
  /** 浮尘：只在有 profile 的场景里生成，重复调用会先清掉上一批 */
  dust(profile: DustProfile | null): void;
}

const PAPER_RGB: readonly [number, number, number] = [246, 242, 231];
const DUST_TEXTURE_KEY = 't6-dust-dot';

/** 出锥余量：贴图边缘 alpha 已接近 0，贴着边的粒子本来也看不见 */
const CONE_MARGIN = 1.15;
/** 横向漂移的振幅（占该处半宽的比例）与周期 */
const DRIFT_AMP = 0.55;
const DRIFT_PERIOD_MS = 5200;

function wantsReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 4×4 的柔光点：粒子贴图不需要更精细，放大后靠 alpha 融合 */
function ensureDustTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(DUST_TEXTURE_KEY)) return;
  const texture = scene.textures.createCanvas(DUST_TEXTURE_KEY, 4, 4);
  if (!texture) return;
  const ctx = texture.context;
  const gradient = ctx.createRadialGradient(2, 2, 0, 2, 2, 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 4);
  texture.refresh();
}

export function attachFx(scene: Phaser.Scene): WorldFx {
  let dustEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  let dustTick: ((time: number) => void) | null = null;
  /** 每粒的漂移相位与基准偏移：粒子对象是池化复用的，所以按对象记 */
  const phases = new WeakMap<Phaser.GameObjects.Particles.Particle, { phase: number; born: number }>();

  const clearDust = (): void => {
    if (dustTick) {
      scene.events.off(Phaser.Scenes.Events.UPDATE, dustTick);
      dustTick = null;
    }
    if (!dustEmitter) return;
    dustEmitter.stop();
    dustEmitter.destroy();
    dustEmitter = null;
  };

  return {
    shake(px = 0.004, ms = 160): void {
      if (wantsReducedMotion()) return;
      scene.cameras.main.shake(ms, px);
    },

    flash(alpha = 0.22, ms = 240): void {
      if (wantsReducedMotion()) return;
      // 用一张纸色蒙版淡出，而不是 Camera.flash：后者不支持透明度，
      // 而本作需要"极轻的一下"而不是闪屏。
      const cam = scene.cameras.main;
      const [r, g, b] = PAPER_RGB;
      const veil = scene.add
        .rectangle(0, 0, cam.width, cam.height, (r << 16) | (g << 8) | b)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(9999);
      veil.setAlpha(alpha);
      scene.tweens.add({
        targets: veil,
        alpha: 0,
        duration: ms,
        ease: Phaser.Math.Easing.Quadratic.Out,
        onComplete: () => veil.destroy(),
      });
    },

    dust(profile: DustProfile | null): void {
      clearDust();
      // 减少动效 / 没有 profile（绝大多数场景）：什么都不画。
      // 夜里没有近距离光源，本就不该有可见浮尘（spec §4）。
      if (!profile || wantsReducedMotion()) return;
      if (profile.points.length < 3) return;

      ensureDustTexture(scene);
      const polygon = new Phaser.Geom.Polygon(profile.points.map(([x, y]) => new Phaser.Geom.Point(x, y)));
      const count = Math.min(140, Math.max(80, profile.count ?? DUST_COUNT));

      const [mx, my] = profile.mouth;
      const [fx2, fy2] = profile.floor;
      const axisX = fx2 - mx;
      const axisY = fy2 - my;
      const axisLenSq = axisX * axisX + axisY * axisY || 1;

      dustEmitter = scene.add.particles(0, 0, DUST_TEXTURE_KEY, {
        // 数量换算成发射频率：一次点亮，之后按 lifespan 自然消亡
        quantity: Math.max(1, Math.round(count / 40)),
        frequency: 120,
        // 别让"同时在场"超过 count：不设上限时会一直发到 lifespan 堆满，实测涨到 178
        maxAliveParticles: count,
        lifespan: { min: 5200, max: 8600 },
        // 只给下沉速度；横向由下面的 tick 用正弦接管
        speedY: { min: 9, max: 30 },
        scale: { start: 0.75, end: 0.4 },
        // 审阅 V-03：0.22 在 1080p 上几乎看不见，抬到 0.34（上限仍是"很淡"）
        alpha: { start: 0.34, end: 0 },
        tint: DUST_COLOR,
        blendMode: Phaser.BlendModes.ADD,
        emitZone: { type: 'random', source: polygon, quantity: 1 },
      });
      dustEmitter.setDepth(DEPTH_DUST);

      dustTick = (time: number): void => {
        const emitter = dustEmitter;
        if (!emitter) return;
        emitter.forEachAlive((particle: Phaser.GameObjects.Particles.Particle) => {
          // 光轴参数 t：0 = 出光口，1 = 落地
          const relX = particle.x - mx;
          const relY = particle.y - my;
          const t = Phaser.Math.Clamp((relX * axisX + relY * axisY) / axisLenSq, 0, 1.2);
          const centerX = mx + axisX * t;
          const halfWidth = ((profile.mouthWidth + (profile.floorWidth - profile.mouthWidth) * t) / 2) * CONE_MARGIN;

          let state = phases.get(particle);
          if (!state) {
            state = { phase: Math.random() * Math.PI * 2, born: time };
            phases.set(particle, state);
          }

          // 正弦横向漂移：每粒一个相位，摆幅是该处半宽的 55%
          const drift = Math.sin((time - state.born) / DRIFT_PERIOD_MS * Math.PI * 2 + state.phase) * halfWidth * DRIFT_AMP;
          const targetX = centerX + drift;
          particle.x = Phaser.Math.Clamp(targetX, centerX - halfWidth, centerX + halfWidth);

          // 滑出锥外（被 clamp 到底也不行时）或者沉到落地线以下：回收，等下一次发射
          if (Math.abs(particle.x - centerX) > halfWidth || particle.y > fy2 + 12) {
            particle.life = 0;
            phases.delete(particle);
          }
        }, emitter);
      };
      scene.events.on(Phaser.Scenes.Events.UPDATE, dustTick);
    },
  };
}
