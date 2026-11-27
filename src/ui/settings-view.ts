/**
 * 设置（目前只有语速）。
 *
 * 语速存在 localStorage，不进 `RuntimeState`：存档记的是"你走到了哪儿、做过什么选择"，
 * 语速是"你用什么姿势看这个故事"，读档换一台设备也不该被带回 1x。
 * （T8 做存档槽 UI 时如果要求语速跟着存档走，那要动 core 的 RuntimeState——
 *   那是另一件事，不该由这一层悄悄加字段。）
 */
import { SPEED_FACTORS, SPEED_LABELS, SPEED_PRESETS, type SpeedPreset } from './typewriter';

export const SETTINGS_KEY = 'tianye.settings.v1';

export interface SettingsAction {
  label: string;
  onClick: () => void;
  /**
   * 禁用条件。用函数是因为"现在能不能存档"取决于外壳此刻有没有一局在跑，
   * 而设置面板是长命的（标题态就建好了）——写死布尔值会在进游戏后仍然是灰的。
   */
  disabled?: boolean | (() => boolean);
  /** 禁用时的悬停说明（例：现在不能存档） */
  disabledHint?: string;
}

export interface SettingsSection {
  title: string;
  actions: SettingsAction[];
}

export interface SettingsViewOptions {
  buttonHost: HTMLElement;
  panelHost: HTMLElement;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  initial?: SpeedPreset;
  onChange?: (speed: SpeedPreset) => void;
  /** 音量变化（含静音开关）。不传就只是不通知，界面照常可调 */
  onVolumeChange?: (volumes: GameVolumes) => void;
  /**
   * 额外分区（T10：存档 / 读档）。
   * **不传时输出与旧版完全一致**——老测试和只有语速的用法都不受影响。
   */
  sections?: SettingsSection[];
  /** 音效出口（T-1） */
  onSfx?: (key: 'ui_open' | 'ui_close') => void;
}

interface StoredSettings {
  speed?: string;
  volBgm?: number;
  volAmb?: number;
  volSfx?: number;
  muted?: boolean;
}

/** 音量只在 0 / .5 / 1 三档里选，不做滑杆——视觉小说里没人愿意为了听清去拖条 */
export const VOLUME_STEPS = [1, 0.5, 0] as const;
export type VolumeStep = (typeof VOLUME_STEPS)[number];

export const VOLUME_LABELS: Record<string, string> = {
  '1': '正常',
  '0.5': '轻',
  '0': '关',
};

export interface GameVolumes {
  bgm: VolumeStep;
  amb: VolumeStep;
  sfx: VolumeStep;
  muted: boolean;
}

export const DEFAULT_VOLUMES: GameVolumes = { bgm: 1, amb: 1, sfx: 1, muted: false };

function toStep(value: unknown): VolumeStep | undefined {
  return typeof value === 'number' && (VOLUME_STEPS as readonly number[]).includes(value)
    ? (value as VolumeStep)
    : undefined;
}

/**
 * 读音量。
 *
 * 老存档里**没有这些字段**（T11 之前只存 speed），缺字段一律用缺省值，
 * 不要因为读到一份旧设置就把声音设成 0——那会变成"更新完游戏没声了"这种最难报的 bug。
 */
export function readVolumes(storage?: Pick<Storage, 'getItem'>): GameVolumes {
  if (!storage) return { ...DEFAULT_VOLUMES };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_VOLUMES };
    const parsed = JSON.parse(raw) as StoredSettings;
    return {
      bgm: toStep(parsed.volBgm) ?? DEFAULT_VOLUMES.bgm,
      amb: toStep(parsed.volAmb) ?? DEFAULT_VOLUMES.amb,
      sfx: toStep(parsed.volSfx) ?? DEFAULT_VOLUMES.sfx,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_VOLUMES.muted,
    };
  } catch {
    return { ...DEFAULT_VOLUMES };
  }
}


function isSpeed(value: unknown): value is SpeedPreset {
  return typeof value === 'string' && (SPEED_PRESETS as readonly string[]).includes(value);
}

export class SettingsView {
  readonly button: HTMLButtonElement;
  readonly el: HTMLDivElement;
  private readonly buttons: HTMLButtonElement[] = [];
  /** 额外分区的按钮：打开面板时按 `disabled()` 重新算一次可用性 */
  private readonly actionButtons: { btn: HTMLButtonElement; action: SettingsAction }[] = [];
  private current: SpeedPreset;
  private volumes: GameVolumes;
  private readonly volumeButtons: { btn: HTMLButtonElement; key: 'bgm' | 'amb' | 'sfx' }[] = [];
  private readonly muteButton: HTMLButtonElement;

  constructor(private readonly opts: SettingsViewOptions) {
    const doc = opts.buttonHost.ownerDocument;
    this.current = opts.initial ?? readSpeed(opts.storage) ?? '1x';
    this.volumes = readVolumes(opts.storage);

    this.button = doc.createElement('button');
    this.button.type = 'button';
    this.button.className = 'settings-open';
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.setAttribute('aria-label', '设置');
    this.button.textContent = '设置';

    this.el = doc.createElement('div');
    this.el.className = 'settings';
    this.el.dataset.state = 'hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', '设置');

    const sheet = doc.createElement('div');
    sheet.className = 'settings__sheet';

    const title = doc.createElement('h2');
    title.className = 'settings__title';
    title.textContent = '语速';

    const list = doc.createElement('div');
    list.className = 'settings__speed';

    for (const preset of SPEED_PRESETS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'settings__speedbtn';
      btn.dataset.speed = preset;
      btn.textContent = SPEED_LABELS[preset];
      btn.setAttribute('aria-pressed', String(preset === this.current));
      btn.addEventListener('click', () => this.set(preset));
      list.append(btn);
      this.buttons.push(btn);
    }

    const hint = doc.createElement('p');
    hint.className = 'settings__hint u-mute';
    hint.textContent = '瞬显只影响以后的台词；已经显示完的不会退回。';

    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'settings__close';
    close.textContent = '收起';
    close.addEventListener('click', () => this.close());

    sheet.append(title, list);

    // 音量：三行 × 三档 + 一个总开关。
    // 分成三条而不是一条总音量，是因为"音乐太吵但我要听脚步"是真实需求。
    const volTitle = doc.createElement('h2');
    volTitle.className = 'settings__title';
    volTitle.textContent = '音量';

    const volBox = doc.createElement('div');
    volBox.className = 'settings__volumes';

    const ROWS: { key: 'bgm' | 'amb' | 'sfx'; label: string }[] = [
      { key: 'bgm', label: '音乐' },
      { key: 'amb', label: '环境' },
      { key: 'sfx', label: '音效' },
    ];
    for (const row of ROWS) {
      const line = doc.createElement('div');
      line.className = 'settings__volume';
      line.dataset.kind = row.key;

      const name = doc.createElement('span');
      name.className = 'settings__volumename';
      name.textContent = row.label;

      const steps = doc.createElement('div');
      steps.className = 'settings__volumesteps';
      for (const step of VOLUME_STEPS) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'settings__volumebtn';
        btn.dataset.step = String(step);
        btn.textContent = VOLUME_LABELS[String(step)] ?? String(step);
        btn.setAttribute('aria-pressed', String(this.volumes[row.key] === step));
        btn.addEventListener('click', () => this.setVolume(row.key, step));
        steps.append(btn);
        this.volumeButtons.push({ btn, key: row.key });
      }

      line.append(name, steps);
      volBox.append(line);
    }

    this.muteButton = doc.createElement('button');
    this.muteButton.type = 'button';
    this.muteButton.className = 'settings__mute';
    this.muteButton.setAttribute('aria-pressed', String(this.volumes.muted));
    this.muteButton.textContent = this.volumes.muted ? '取消静音' : '全部静音';
    this.muteButton.addEventListener('click', () => this.toggleMuted());

    sheet.append(volTitle, volBox, this.muteButton);

    // 额外分区按传入顺序追加在语速之后、提示之前。
    // 不传 sections 时这一段整个不执行，DOM 与旧版逐字节一致。
    for (const section of opts.sections ?? []) {
      const sectionTitle = doc.createElement('h2');
      sectionTitle.className = 'settings__title';
      sectionTitle.textContent = section.title;

      const actions = doc.createElement('div');
      actions.className = 'settings__actions';

      for (const action of section.actions) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'settings__action';
        btn.textContent = action.label;
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          action.onClick();
        });
        actions.append(btn);
        this.actionButtons.push({ btn, action });
      }

      sheet.append(sectionTitle, actions);
    }

    sheet.append(hint, close);
    this.el.append(sheet);

    this.button.addEventListener('click', () => {
      this.button.dispatchEvent(new CustomEvent('settings:toggle', { bubbles: true }));
    });

    opts.buttonHost.append(this.button);
    opts.panelHost.append(this.el);
  }

  get speed(): SpeedPreset {
    return this.current;
  }

  /** 语速倍率，给需要自己算时间的地方用 */
  get factor(): number {
    return SPEED_FACTORS[this.current];
  }

  get isOpen(): boolean {
    return this.el.dataset.state === 'shown';
  }

  open(): void {
    this.opts.onSfx?.('ui_open');
    this.el.dataset.state = 'shown';
    this.button.setAttribute('aria-expanded', 'true');
    this.refreshActions();
  }

  /** 每次打开都重算：标题态不能存档、进游戏后就能，不能一灰到底 */
  private refreshActions(): void {
    for (const { btn, action } of this.actionButtons) {
      const off = typeof action.disabled === 'function' ? action.disabled() : action.disabled === true;
      btn.disabled = off;
      btn.title = off ? (action.disabledHint ?? '') : '';
    }
  }

  close(): void {
    if (this.isOpen) this.opts.onSfx?.('ui_close');
    this.el.dataset.state = 'hidden';
    this.button.setAttribute('aria-expanded', 'false');
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  set(speed: SpeedPreset): void {
    this.current = speed;
    for (const btn of this.buttons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.speed === speed));
    }
    writeSpeed(this.opts.storage, speed);
    this.opts.onChange?.(speed);
  }

  get volume(): GameVolumes {
    return { ...this.volumes };
  }

  setVolume(key: 'bgm' | 'amb' | 'sfx', step: VolumeStep): void {
    this.volumes = { ...this.volumes, [key]: step };
    this.syncVolumeUi();
    this.commitVolumes();
  }

  toggleMuted(): void {
    this.volumes = { ...this.volumes, muted: !this.volumes.muted };
    this.syncVolumeUi();
    this.commitVolumes();
  }

  private syncVolumeUi(): void {
    for (const { btn, key } of this.volumeButtons) {
      btn.setAttribute('aria-pressed', String(this.volumes[key] === Number(btn.dataset.step)));
    }
    this.muteButton.setAttribute('aria-pressed', String(this.volumes.muted));
    this.muteButton.textContent = this.volumes.muted ? '取消静音' : '全部静音';
  }

  private commitVolumes(): void {
    writeVolumes(this.opts.storage, this.volumes);
    this.opts.onVolumeChange?.({ ...this.volumes });
  }

  destroy(): void {
    this.button.remove();
    this.el.remove();
  }
}

export function readSpeed(storage?: Pick<Storage, 'getItem'>): SpeedPreset | undefined {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as StoredSettings;
    return isSpeed(parsed.speed) ? parsed.speed : undefined;
  } catch {
    return undefined;
  }
}

export function writeSpeed(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  speed: SpeedPreset,
): void {
  patchSettings(storage, { speed });
}

/**
 * 合并写，不是覆盖。
 *
 * `writeSpeed` 与 `writeVolumes` 都落同一个 key，谁后写谁把对方抹掉——
 * 用 patch 语义（先读旧值再合并）就不会出现"调完音量语速被重置"。
 */
function patchSettings(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  patch: Partial<StoredSettings>,
): void {
  if (!storage) return;
  try {
    let current: StoredSettings = {};
    try {
      const raw = storage.getItem(SETTINGS_KEY);
      if (raw) current = JSON.parse(raw) as StoredSettings;
    } catch {
      current = {};
    }
    storage.setItem(SETTINGS_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // 隐私模式 / 配额满：设置存不住不影响玩，不打扰玩家
  }
}

export function writeVolumes(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  volumes: GameVolumes,
): void {
  patchSettings(storage, {
    volBgm: volumes.bgm,
    volAmb: volumes.amb,
    volSfx: volumes.sfx,
    muted: volumes.muted,
  });
}

/** 浏览器里的 localStorage，拿不到就返回 undefined（服务端渲染、无痕模式） */
export function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
