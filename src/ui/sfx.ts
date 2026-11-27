/**
 * UI 层的音效出口（T-1）。
 *
 * 为什么要有这么一层：UI 不许 import core，而音效服务住在 `core/audio.ts`。
 * 所以每个 view 只认一个 `(key: SfxName) => void` 回调，
 * 由 `boot.ts` / `app.ts` 接到 `audio.sfx()` 上。
 *
 * 八个键就是施工图里的八个触发点，**不要新增**——
 * 音效是程序化合成，规格全在 `data/audio.json` 的 `sfx` 段。
 */
export type SfxName =
  | 'ui_click'
  | 'ui_open'
  | 'ui_close'
  | 'ui_page'
  | 'ui_seal'
  | 'ui_item'
  | 'ui_save'
  | 'ui_choice';

export type SfxPlayer = (key: SfxName) => void;

/** 不接音效时的默认值：所有调用点写 `opts.onSfx?.()`，这里只是给需要兜底的地方用 */
export const noSfx: SfxPlayer = () => {};
