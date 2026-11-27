/**
 * 立绘层：一块 DOM，两张脸。
 *
 * 为什么在 DOM 而不是 Phaser 里：立绘要跟着对话层一起做淡入淡出、跟随滚动、被记忆册盖住，
 * 这些都是 CSS 的强项；放进 canvas 还要自己同步缩放与层级（T1 已拍板立绘走 DOM）。
 *
 * 这个组件的职责边界很窄：给它一个节点，它决定这一屏显示哪张图、还有谁站在旁边。
 * 位置、大小、层级全交给 theme.css 的 --portrait-* 变量，组件里不写任何尺寸。
 *
 * T5.1 之后一个节点最多能出三张脸（主立绘 + 两个在场者），所以结构是：
 *   .portrait-layer
 *     .portrait-present   ← 在场者，压暗、略小、靠另一侧
 *     img.portrait--main  ← 说话的人，居中
 */

import { pickMainPortrait, pickPresent, type PortraitPick, type PresentPick } from '../core/portrait';
import type { CharacterRoster } from '../core/characters';
import type { PortraitMoodsFile, ScriptNode } from '../core/types';

export interface PortraitViewOptions {
  /** 挂载点，通常是 #ui */
  parent: HTMLElement;
  moods: PortraitMoodsFile;
  /**
   * 角色名录。present 里允许写剪影人物（名录里有、没有立绘），
   * 所以"这个人存在吗"必须查名录、不能查立绘表。
   */
  roster: CharacterRoster;
  /** 角色 + 表情键 → 图片 URL。由 registry.portraitUrl 提供，组件不认识路径 */
  urlOf: (role: string, slot: string) => string;
  /** 缺图/warn 的出口，默认 console.warn */
  onWarn?: (message: string) => void;
}

export interface PortraitView {
  readonly el: HTMLElement;
  /** 当前显示的主立绘（调试与探针用） */
  readonly current: PortraitPick | null;
  /** 当前站在旁边的（调试与探针用） */
  readonly present: readonly PresentPick[];
  /** 换到某个节点的立绘；noPortrait / 无 speaker 会清空主立绘。返回本次的主立绘 */
  show(node: ScriptNode): PortraitPick | undefined;
  /** 淡出并清空（切场景、进记忆册时用） */
  clear(): void;
  destroy(): void;
}

/** 缺图只提示一次：同一张脸 404 几十次会把控制台刷满，反而看不见真正的问题 */
type WarnKey = string;

export function createPortraitView(opts: PortraitViewOptions): PortraitView {
  const warn = opts.onWarn ?? ((message: string) => console.warn(message));
  const fallbackSlot = opts.moods.fallback ?? 'front';

  const el = document.createElement('div');
  el.className = 'portrait-layer';

  // 在场者容器：可能 0–2 张，整组一起压暗缩小，所以套一层而不是逐张加滤镜
  const presentEl = document.createElement('div');
  presentEl.className = 'portrait-present';
  presentEl.setAttribute('aria-hidden', 'true');

  const img = document.createElement('img');
  img.className = 'portrait portrait--main';
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  // 立绘是叙事的一部分，读屏器读的是台词；这里不重复朗读人物名
  img.setAttribute('aria-hidden', 'true');

  el.append(presentEl, img);
  opts.parent.append(el);

  const warned = new Set<WarnKey>();
  let current: PortraitPick | null = null;
  let presentPicks: PresentPick[] = [];
  /** 防止"慢图后到"覆盖新节点：每次 show 自增，回调里对不上就丢弃 */
  let token = 0;

  const warnOnce = (key: WarnKey, message: string): void => {
    if (warned.has(key)) return;
    warned.add(key);
    warn(message);
  };

  const syncVisibility = (): void => {
    const hasMain = img.getAttribute('src') !== null && img.dataset.hidden !== 'true';
    const hasPresent = presentEl.childElementCount > 0;
    el.classList.toggle('is-visible', hasMain || hasPresent);
  };

  const hideMain = (): void => {
    img.removeAttribute('src');
    img.dataset.hidden = 'true';
    delete img.dataset.role;
    delete img.dataset.slot;
    delete img.dataset.source;
  };

  const paint = (pick: PortraitPick, useToken: number): void => {
    const url = opts.urlOf(pick.role, pick.slot);
    if (!url) {
      warnOnce(`missing:${pick.role}`, `[立绘] 角色 ${pick.role} 在 manifest 里没有条目`);
      hideMain();
      syncVisibility();
      return;
    }

    // manifest 里没有 back 字段时，registry 会安静地给 front 的 URL——这时"背面"其实没生效。
    // 只在 view 这一层能看出来（它同时知道要的槽位和拿到的 URL），所以在这里补一次提示，
    // 否则 5 张背面图缺着，facing:'back' 会一直是"看起来能用、其实全是正面"。
    if (pick.slot === 'back' && url === opts.urlOf(pick.role, fallbackSlot)) {
      warnOnce(
        `noback:${pick.role}`,
        `[立绘] ${pick.role} 没有背面图，facing:'back' 回落到 ${fallbackSlot}`,
      );
      img.dataset.role = pick.role;
      img.dataset.slot = fallbackSlot;
      img.dataset.source = 'fallback';
      delete img.dataset.hidden;
      img.classList.add('is-fallback');
      img.src = url;
      img.alt = '';
      current = { ...pick, slot: fallbackSlot, source: 'fallback' };
      return;
    }

    img.dataset.role = pick.role;
    img.dataset.slot = pick.slot;
    img.dataset.source = pick.source;
    delete img.dataset.hidden;
    img.classList.remove('is-fallback');
    img.src = url;
    img.alt = '';

    img.onerror = (): void => {
      if (useToken !== token) return;
      // 缺图不许崩：回落到 front，只提示一次
      if (pick.slot !== fallbackSlot) {
        warnOnce(
          `fallback:${pick.role}/${pick.slot}`,
          `[立绘] ${pick.role} 缺少 ${pick.slot}.webp，回落到 ${fallbackSlot}`,
        );
        img.classList.add('is-fallback');
        img.dataset.slot = fallbackSlot;
        img.dataset.source = 'fallback';
        current = { ...pick, slot: fallbackSlot, source: 'fallback' };
        img.src = opts.urlOf(pick.role, fallbackSlot);
        return;
      }
      warnOnce(
        `missing:${pick.role}/${fallbackSlot}`,
        `[立绘] ${pick.role}/${fallbackSlot}.webp 也取不到，这一屏不出立绘（不阻断剧情）`,
      );
      hideMain();
      syncVisibility();
    };
  };

  /** 在场者：整组重建。最多两张，重建成本可以忽略 */
  const paintPresent = (picks: PresentPick[], useToken: number): void => {
    presentEl.replaceChildren();
    presentPicks = picks;

    for (const pick of picks) {
      const node = document.createElement('img');
      node.className = 'portrait portrait--present';
      node.alt = '';
      node.decoding = 'async';
      node.draggable = false;
      node.dataset.role = pick.role;
      node.dataset.slot = pick.slot;
      node.dataset.source = pick.source;
      node.dataset.index = String(pick.index);
      node.onerror = (): void => {
        if (useToken !== token) return;
        // 缺图沿用主立绘的规矩：回落 front，还不行就撤掉这张（少一个人，剧情不受影响）
        if (pick.slot !== fallbackSlot) {
          warnOnce(
            `fallback:${pick.role}/${pick.slot}`,
            `[立绘] ${pick.role} 缺少 ${pick.slot}.webp，回落到 ${fallbackSlot}`,
          );
          node.dataset.slot = fallbackSlot;
          node.dataset.source = 'present-fallback';
          if (useToken === token) node.src = opts.urlOf(pick.role, fallbackSlot);
          return;
        }
        warnOnce(
          `missing:${pick.role}/${fallbackSlot}`,
          `[立绘] 在场者 ${pick.role} 取不到任何一帧，这一屏少画他（剧情不受影响）`,
        );
        node.remove();
        syncVisibility();
      };
      node.src = opts.urlOf(pick.role, pick.slot);
      presentEl.append(node);
    }
  };

  const clear = (): void => {
    token += 1;
    current = null;
    presentPicks = [];
    el.classList.remove('is-visible');
    img.removeAttribute('src');
    img.dataset.hidden = 'true';
    delete img.dataset.role;
    delete img.dataset.slot;
    delete img.dataset.source;
    presentEl.replaceChildren();
  };

  const show = (node: ScriptNode): PortraitPick | undefined => {
    token += 1;
    const useToken = token;

    const main = pickMainPortrait(node, opts.moods);
    const present = pickPresent(node, opts.moods, opts.roster);

    // 跳过是有原因的，别让它静默。四种原因必须说成四种话：
    //   "名字写错了"和"这个人是剪影"看起来都是"画面里少个人"，但作者要做的下一步完全不同。
    for (const skip of present.skipped) {
      const who = skip.name ?? skip.role;
      let message: string;
      switch (skip.reason) {
        case 'no-portrait':
          // 这是正确写法，不是错误：剪影人物只有背景层，立绘层本来就不该画
          // 不写人称：「姥姥姥爷」是一个人还是两个人，代码不知道，也不该猜
          message = `[立绘] ${who} 没有立绘，只在背景层——这一屏不画`;
          break;
        case 'unknown-role':
          message = `[立绘] ${node.id} present[${skip.index}] "${skip.role}" 不是已知角色——名字写错了？`;
          break;
        case 'same-as-speaker':
          message = `[立绘] ${node.id} present[${skip.index}] "${who}" 就是本节点的说话人，不用再写进 present`;
          break;
        default:
          message = `[立绘] ${node.id} present[${skip.index}] "${who}" 超过一屏两个在场者的上限，不画`;
          break;
      }
      warnOnce(`present:${node.id}:${skip.index}:${skip.reason}`, message);
    }

    paintPresent(present.picks, useToken);

    if (!main) {
      // noPortrait 或没有可画的人：主立绘撤掉，但在场者仍然留着
      current = null;
      hideMain();
      syncVisibility();
      return undefined;
    }

    // 同一帧不重设 src：重设会让浏览器重新解码，连续两个节点同表情时会闪一下白
    const unchanged =
      current?.role === main.role &&
      current?.slot === main.slot &&
      img.getAttribute('src') !== null &&
      img.dataset.hidden !== 'true';
    current = main;
    if (!unchanged) paint(main, useToken);
    syncVisibility();
    return main;
  };

  const destroy = (): void => {
    clear();
    el.remove();
  };

  return {
    el,
    get current() {
      return current;
    },
    get present() {
      return presentPicks;
    },
    show,
    clear,
    destroy,
  };
}
