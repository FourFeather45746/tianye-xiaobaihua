/**
 * 入口。
 *
 * 三件事：起世界层（Phaser）、装界面层（DOM）、把两者接起来。
 * 规则一律在 core/；这里只做"壳"，所以它短。
 *
 * 界面代码走动态 import：主包（Phaser 之外的部分）只留一个壳，
 * 界面与数据的 chunk 等它们真被用到时再下载。首屏要的是"门开了，屋里没人"，
 * 不是把所有代码都塞进一个文件里。
 */

import Phaser from 'phaser';
import './ui/theme.css';
import './ui/game.css';
import './ui/title.css';
import manifest from '../data/manifest.json';
import { createRegistry, type AssetRegistry } from './core/registry';
import { WorldScene } from './game/scene-runner';

/** 资源根必须在运行时注入，core/ 才能保持与构建工具无关（也便于单测）。 */
const ASSET_ROOT = `${import.meta.env.BASE_URL}assets/`;

const registry = createRegistry(manifest, ASSET_ROOT);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'world',
  backgroundColor: '#edeae0',
  banner: false,
  audio: { noAudio: true }, // 音频在 T5 之后单独接，先关掉避免无谓的 AudioContext
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.NO_CENTER,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  render: {
    antialias: true,
    pixelArt: false,
    roundPixels: false,
    powerPreference: 'low-power',
  },
  scene: [WorldScene],
});

/** 启动失败时，与其让玩家对着空屋子发呆，不如直说 */
function showFatal(message: string): void {
  const host = document.querySelector<HTMLElement>('#ui');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'fatal';
  el.setAttribute('role', 'alert');
  el.textContent = message;
  host.append(el);
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);

  // 开发期调试剧本（?dev=script）走另一条路：它自己装播放器，不装正式界面
  if (import.meta.env.DEV && params.has('dev')) {
    const { installDevScript } = await import('./dev/dev-script');
    await installDevScript(registry);
    return;
  }

  // 正式流程：先立标题（App 外壳），玩家点了"开始/继续/读档"才装一局
  const { startApp } = await import('./app');
  const app = await startApp({ registry, game });

  if (import.meta.env.DEV) {
    (globalThis as { __GAME__?: unknown }).__GAME__ = app;
    (globalThis as { __TIANYE_APP__?: unknown }).__TIANYE_APP__ = app;
  }
}

void boot().catch((error: unknown) => {
  console.error('[启动] 失败：', error);
  showFatal(
    error instanceof Error ? `开场没能起来：${error.message}` : '开场没能起来，请刷新页面再试一次。',
  );
});

console.info(
  `[启动] manifest 就绪：${registry.sceneIds.length} 个场景 / ${registry.characterIds.length} 个立绘 / ` +
    `${Object.keys(registry.manifest.ui).length} 张 UI 图 · 资源根 ${registry.assetRoot}`,
);

declare global {
  interface Window {
    /** 开发期调试句柄（生产构建不挂） */
    __TIANYE__?: { game: Phaser.Game; registry: AssetRegistry };
  }
}

if (import.meta.env.DEV) {
  window.__TIANYE__ = { game, registry };
}
