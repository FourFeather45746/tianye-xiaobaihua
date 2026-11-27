/**
 * 资源清单索引。
 *
 * 设计约束：
 * - 代码里**不出现任何图片路径字面量**，一律经本模块解析（任务书 §8 反模式）。
 * - 本模块属于 core/，不得 import phaser —— 它是纯数据访问，可在 Node 下单测。
 * - manifest 是"人写的数据"，因此这里做一次结构校验：错就当场抛，并指出是哪一条。
 *   （T2 会再加一层 AJV schema 做构建期门禁；运行时这层仍然保留，因为它给的是
 *   带场景 id 的可读错误，AJV 给的是 JSON Pointer。）
 */

import type { AssetManifest, Hotspot, PortraitEntry, SceneEntry } from './types';

/** 视差层默认格式。美术改用 webp/avif 时只改 manifest 的 meta.layerFormat。 */
export const DEFAULT_LAYER_FORMAT = 'png';

/** 视差层固定 4 层，顺序与绘制顺序一致（far 最远）。 */
export const LAYER_SLOTS = ['far', 'mid', 'near', 'fg'] as const;

export interface AssetRegistry {
  readonly manifest: AssetManifest;
  readonly assetRoot: string;
  readonly sceneIds: readonly string[];
  readonly characterIds: readonly string[];

  scene(sceneId: string): SceneEntry | undefined;
  hotspots(sceneId: string): readonly Hotspot[];
  /** 视差层 key（如 `s12_far`）→ 可用 URL */
  layerUrl(layerKey: string): string;
  portrait(characterId: string): PortraitEntry | undefined;
  /** 表情 key 未命中时回落到 front，避免缺图导致黑屏 */
  portraitUrl(characterId: string, expr?: string): string;
  uiUrl(key: string): string;
  /** 物证图标：key 与 `items.json` 的 `icon` 逐字一致；miss 返回空串 */
  iconUrl(key: string): string;
  /**
   * 音频资源（T11）：`kind` 决定走 `bgm` 还是 `amb` 目录。
   * miss 返回空串并记 unresolved，与 `iconUrl` 同一套约定。
   */
  audioUrl(kind: 'bgm' | 'amb', key: string): string;
  /** 预加载用：去重后的全部资源 URL */
  allUrls(): string[];
  /** 被代码引用了但 manifest 里不存在的 key（开发期提示用） */
  unresolvedKeys(): readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(`[manifest] ${message}`);
}

function readHotspots(sceneId: string, raw: unknown): Hotspot[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) fail(`场景 ${sceneId} 的 hotspots 必须是数组`);

  return raw.map((entry, index) => {
    const at = `场景 ${sceneId} 的 hotspots[${index}]`;
    if (!isRecord(entry)) fail(`${at} 不是对象`);
    const { id, x, y, w, h, label, nodeId, itemId } = entry;
    if (typeof id !== 'string' || id.length === 0) fail(`${at} 缺少 id`);
    if (typeof nodeId !== 'string' || nodeId.length === 0) fail(`${at} 缺少 nodeId`);
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      const value = entry[key];
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${at}.${key} 必须是数字`);
      if (value < 0 || value > 1) fail(`${at}.${key} 必须归一化到 0–1（当前 ${String(value)}）`);
    }
    const hotspot: Hotspot = {
      id,
      x: x as number,
      y: y as number,
      w: w as number,
      h: h as number,
      label: typeof label === 'string' ? label : '',
      nodeId,
    };
    if (typeof itemId === 'string' && itemId.length > 0) hotspot.itemId = itemId;
    return hotspot;
  });
}

function readScenes(raw: unknown): Record<string, SceneEntry> {
  if (!isRecord(raw)) fail('缺少 scenes 对象');
  const scenes: Record<string, SceneEntry> = {};

  for (const [sceneId, value] of Object.entries(raw)) {
    if (!isRecord(value)) fail(`场景 ${sceneId} 不是对象`);
    const layers = value.layers;
    if (!Array.isArray(layers) || layers.length === 0) fail(`场景 ${sceneId} 缺少 layers`);
    if (layers.some((layer) => typeof layer !== 'string' || layer.length === 0)) {
      fail(`场景 ${sceneId} 的 layers 含有非字符串项`);
    }
    if (layers.length !== LAYER_SLOTS.length) {
      // 不抛错：美术可能先只交 2 层。但要明确提示，否则视差会静默少一层。
      console.warn(
        `[manifest] 场景 ${sceneId} 有 ${layers.length} 层，期望 ${LAYER_SLOTS.length} 层（far/mid/near/fg）`,
      );
    }
    scenes[sceneId] = {
      layers: layers as string[],
      hotspots: readHotspots(sceneId, value.hotspots),
    };
  }
  return scenes;
}

function readPortraits(raw: unknown): Record<string, PortraitEntry> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) fail('portraits 必须是对象');
  const portraits: Record<string, PortraitEntry> = {};

  for (const [characterId, value] of Object.entries(raw)) {
    if (!isRecord(value)) fail(`立绘 ${characterId} 不是对象`);
    if (typeof value.front !== 'string' || value.front.length === 0) {
      fail(`立绘 ${characterId} 缺少 front`);
    }
    const exprs: Record<string, string> = {};
    if (isRecord(value.exprs)) {
      for (const [expr, path] of Object.entries(value.exprs)) {
        if (typeof path === 'string' && path.length > 0) exprs[expr] = path;
      }
    }
    const portrait: PortraitEntry = { front: value.front, exprs };
    if (typeof value.back === 'string' && value.back.length > 0) portrait.back = value.back;
    portraits[characterId] = portrait;
  }
  return portraits;
}

function readUi(raw: unknown): Record<string, string> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) fail('ui 必须是对象');
  const ui: Record<string, string> = {};
  for (const [key, path] of Object.entries(raw)) {
    if (typeof path !== 'string' || path.length === 0) fail(`ui.${key} 必须是路径字符串`);
    ui[key] = path;
  }
  return ui;
}

/**
 * 物证图标段。key 与 `data/items.json` 的 `icon` 字段逐字一致，
 * 所以 UI 侧零映射表——不要在别处再建一张对照表。
 */
function readIcons(raw: unknown): Record<string, string> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) fail('icons 必须是对象');
  const icons: Record<string, string> = {};
  for (const [key, path] of Object.entries(raw)) {
    if (typeof path !== 'string' || path.length === 0) fail(`icons.${key} 必须是路径字符串`);
    icons[key] = path;
  }
  return icons;
}

/**
 * 音频段（T11）。key 与 `data/audio.json` 逐字一致，所以 UI 层零映射表。
 * 素材还没到位时 key 照样登记（路径先写死），缺文件在运行时时由出现方降级。
 */
function readAudio(raw: unknown): { bgm: Record<string, string>; amb: Record<string, string> } {
  const empty = { bgm: {}, amb: {} };
  if (raw === undefined) return empty;
  if (!isRecord(raw)) fail('audio 必须是对象');
  const read = (name: 'bgm' | 'amb'): Record<string, string> => {
    const group = raw[name];
    if (group === undefined) return {};
    if (!isRecord(group)) fail(`audio.${name} 必须是对象`);
    const out: Record<string, string> = {};
    for (const [key, path] of Object.entries(group)) {
      if (typeof path !== 'string' || path.length === 0) {
        fail(`audio.${name}.${key} 必须是路径字符串`);
      }
      out[key] = path;
    }
    return out;
  };
  return { bgm: read('bgm'), amb: read('amb') };
}

/**
 * @param raw         `import manifest from '../../data/manifest.json'` 的原始值
 * @param assetRoot   资源根，形如 `https://cdn/` 或 `./assets/`；末尾斜杠会被补齐
 */
export function createRegistry(raw: unknown, assetRoot: string): AssetRegistry {
  if (!isRecord(raw)) fail('manifest 根节点必须是对象');

  const layerFormat =
    isRecord(raw.meta) && typeof raw.meta.layerFormat === 'string'
      ? raw.meta.layerFormat
      : DEFAULT_LAYER_FORMAT;
  const manifest: AssetManifest = {
    scenes: readScenes(raw.scenes),
    portraits: readPortraits(raw.portraits),
    ui: readUi(raw.ui),
    icons: readIcons(raw.icons),
    audio: readAudio(raw.audio),
  };
  if (isRecord(raw.meta)) manifest.meta = { layerFormat };

  const root = assetRoot.endsWith('/') ? assetRoot : `${assetRoot}/`;
  const unresolved = new Set<string>();

  const markUnresolved = (key: string): void => {
    if (unresolved.has(key)) return;
    unresolved.add(key);
    console.warn(`[manifest] 未找到资源 key：${key}`);
  };

  const layerUrl = (layerKey: string): string =>
    `${root}scenes/${layerKey}.${layerFormat}`;

  const portraitUrl = (characterId: string, expr?: string): string => {
    const portrait = manifest.portraits[characterId];
    if (!portrait) {
      markUnresolved(`portraits.${characterId}`);
      return '';
    }
    // back 在 manifest 里是一个独立字段，不在 exprs 里——T5.1 之前这里直接查 exprs，
    // 于是 facing:'back' 永远拿到 front，而且不会报错（"背面图已入库却用不上"就是这么发生的）。
    const path =
      expr === 'back' && portrait.back
        ? portrait.back
        : ((expr ? portrait.exprs[expr] : undefined) ?? portrait.front);
    return `${root}${path}`;
  };

  const uiUrl = (key: string): string => {
    const path = manifest.ui[key];
    if (!path) {
      markUnresolved(`ui.${key}`);
      return '';
    }
    return `${root}${path}`;
  };

  /**
   * 物证图标。miss 时返回空串而不是抛错——一个图标缺失不该让整本记忆册打不开；
   * 与 uiUrl 同一套约定（空串 + markUnresolved）。
   */
  const iconUrl = (key: string): string => {
    const path = manifest.icons[key];
    if (!path) {
      markUnresolved(`icons.${key}`);
      return '';
    }
    return `${root}${path}`;
  };

  const audioUrl = (kind: 'bgm' | 'amb', key: string): string => {
    const path = manifest.audio?.[kind]?.[key];
    if (!path) {
      markUnresolved(`audio.${kind}.${key}`);
      return '';
    }
    return `${root}${path}`;
  };

  const allUrls = (): string[] => {
    const urls = new Set<string>();
    for (const entry of Object.values(manifest.scenes)) {
      for (const layer of entry.layers) urls.add(layerUrl(layer));
    }
    for (const portrait of Object.values(manifest.portraits)) {
      for (const path of Object.values(portrait.exprs)) urls.add(`${root}${path}`);
      urls.add(`${root}${portrait.front}`);
      if (portrait.back) urls.add(`${root}${portrait.back}`);
    }
    for (const path of Object.values(manifest.ui)) urls.add(`${root}${path}`);
    // 24 张 256×256 图标合计约 268 KB，相对场景图层是小数目；
    // 物证页是玩家会反复翻的界面，预加载后点开零延迟。
    for (const path of Object.values(manifest.icons)) urls.add(`${root}${path}`);
    return [...urls];
  };

  return {
    manifest,
    assetRoot: root,
    sceneIds: Object.keys(manifest.scenes),
    characterIds: Object.keys(manifest.portraits),
    scene: (sceneId) => manifest.scenes[sceneId],
    hotspots: (sceneId) => manifest.scenes[sceneId]?.hotspots ?? [],
    layerUrl,
    portrait: (characterId) => manifest.portraits[characterId],
    portraitUrl,
    uiUrl,
    iconUrl,
    audioUrl,
    allUrls,
    unresolvedKeys: () => [...unresolved],
  };
}

