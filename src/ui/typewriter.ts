/**
 * 打字机的"时间账本"——纯逻辑，不碰 DOM。
 *
 * 为什么把时间算在这里而不是在 DOM 里 setTimeout：
 * 1) 能单测。给定文本与语速，问"第 200ms 时露出几个字"，答案必须是确定的；
 *    用 setTimeout 就只能测"等一会儿大概齐"，那不叫测试。
 * 2) 标点停顿是"多等一会儿"，不是"拆成两段动画"。算成一条时间轴之后，
 *    "跳到这一行末尾""立刻显示全文"都只是把游标挪到某个时间点，不会打架。
 * 3) 掉帧时不会累积误差：所有显示时刻都是绝对时间，掉 10 帧只是少画几帧，
 *    多露出来的字会在下一帧一次补齐，不会越拖越慢。
 *
 * 单位统一用毫秒（相对"这一屏开始显示"的时刻）。
 */

/** 四档语速。`instant` 是"瞬显"，不是"很快"。 */
export type SpeedPreset = '1x' | '1.5x' | '2x' | 'instant';

export const SPEED_PRESETS: readonly SpeedPreset[] = ['1x', '1.5x', '2x', 'instant'];

/** 语速倍率。`instant` 用 Infinity 表示——乘以它之后每个字的间隔都是 0。 */
export const SPEED_FACTORS: Record<SpeedPreset, number> = {
  '1x': 1,
  '1.5x': 1.5,
  '2x': 2,
  instant: Infinity,
};

/** 语速在存档/设置里的中文名（界面用，别把 '1x' 直接显示给玩家） */
export const SPEED_LABELS: Record<SpeedPreset, string> = {
  '1x': '正常',
  '1.5x': '稍快',
  '2x': '快',
  instant: '瞬显',
};

const COMMA_PAUSE = new Set(['，', '、', '：', '；']);
const STOP_PAUSE = new Set(['。', '？', '！', '…', '—']);

export interface TypewriterOptions {
  /** 每秒字数（1x 档）。默认 40。 */
  cps?: number;
  /** 语速档。默认 '1x'。 */
  speed?: SpeedPreset;
  /** 逗号类停顿，默认 80ms */
  commaPauseMs?: number;
  /** 句末类停顿，默认 160ms */
  stopPauseMs?: number;
}

/** 一行在某一时刻的样子 */
export interface LineSnapshot {
  text: string;
  /** 这一行已经露出来的字数（0..text.length，按字符计） */
  visible: number;
}

export class Typewriter {
  /** 每行的字符数组（按码点切，不会把 emoji/生僻字劈成两半） */
  private readonly chars: string[][];
  /** 每行首字在全局时间轴上的下标 */
  private readonly lineStart: number[];
  /** 每个字的显示时刻（绝对毫秒） */
  private readonly times: number[];
  private readonly total: number;

  private elapsed = 0;

  constructor(lines: readonly string[], opts: TypewriterOptions = {}) {
    const cps = opts.cps ?? 40;
    const factor = SPEED_FACTORS[opts.speed ?? '1x'];
    const comma = opts.commaPauseMs ?? 80;
    const stop = opts.stopPauseMs ?? 160;

    // 每个字的间隔。instant 时是 0；cps<=0 时兜底成"一个字都不等"，避免除零
    const interval = factor === Infinity || cps <= 0 ? 0 : 1000 / cps / factor;
    // 瞬显时不加标点停顿：否则 duration 会变成 160ms，"这一屏立刻完"就不成立了
    const instant = interval === 0;

    this.chars = lines.map((line) => Array.from(line));
    this.lineStart = [];
    this.times = [];

    let t = 0;
    for (const [lineIndex, chars] of this.chars.entries()) {
      this.lineStart[lineIndex] = this.times.length;
      for (const ch of chars) {
        this.times.push(instant ? 0 : t);
        t += interval;
        if (instant) continue;
        if (COMMA_PAUSE.has(ch)) t += comma;
        else if (STOP_PAUSE.has(ch)) t += stop;
      }
    }
    this.total = this.times.length;
  }

  get lineCount(): number {
    return this.chars.length;
  }

  get totalChars(): number {
    return this.total;
  }

  /** 时间轴总长（最后一个字显示出来的时刻）。空文本为 0 */
  get duration(): number {
    return this.total === 0 ? 0 : (this.times[this.total - 1] ?? 0);
  }

  /** 把时钟拨到 `ms`（绝对时间，从这一屏开始算）。只增不减。 */
  seek(ms: number): void {
    if (ms > this.elapsed) this.elapsed = ms;
  }

  /** 直接跳到结束 */
  finishAll(): void {
    this.elapsed = Math.max(this.elapsed, this.duration);
  }

  /**
   * 跳过"当前正在打的那一行"：把时钟拨到这一行最后一个字的时刻。
   * 注意不是整屏结束——这是 Ctrl / 长按的语义（跳一句，不是跳一屏）。
   */
  finishLine(): void {
    const index = this.lineAt(this.revealed());
    const start = this.lineStart[index] ?? 0;
    const end = start + (this.chars[index]?.length ?? 0) - 1;
    const at = this.times[Math.max(start, end)] ?? 0;
    if (at > this.elapsed) this.elapsed = at;
  }

  /** 现在露出来多少字 */
  revealed(): number {
    return this.revealedAt(this.elapsed);
  }

  /** 已经显示完整屏了吗 */
  get complete(): boolean {
    return this.revealed() >= this.total;
  }

  /** 每个字"在 times 里 <= ms 的个数"——二分，2000 行也就 11 次比较 */
  revealedAt(ms: number): number {
    if (this.total === 0) return 0;
    let lo = 0;
    let hi = this.total;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.times[mid] ?? 0) <= ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** 当前时刻的每一行快照（只读，给渲染用） */
  snapshot(): LineSnapshot[] {
    let left = this.revealed();
    const out: LineSnapshot[] = [];
    for (const chars of this.chars) {
      const visible = Math.min(chars.length, left);
      out.push({ text: chars.join(''), visible });
      left -= visible;
    }
    return out;
  }

  /** 露出 `count` 个字时，这 5 个字落在第几行（用于 finishLine） */
  private lineAt(count: number): number {
    if (this.chars.length === 0) return 0;
    // 已露出的最后一个字所在的行；一个字都没露出时算第一行
    const pos = Math.max(0, count - 1);
    for (let i = this.chars.length - 1; i >= 0; i -= 1) {
      if ((this.lineStart[i] ?? 0) <= pos) return i;
    }
    return 0;
  }
}
