/**
 * 数据 bug 专用错误。
 *
 * 为什么单开一个类而不是直接 throw new Error：
 * 运行时遇到"剧本数据写错了"和"程序自己写错了"是两件事。前者要能告诉编剧
 * 「哪个文件、哪个节点、哪个字段」，后者要给开发者看堆栈。混在同一个 Error 里，
 * 上层就没法区分该弹"数据有问题，请联系制作组"还是该弹"游戏崩了"。
 *
 * 约定：凡是本文件之外的地方看到 `ScriptDataError`，都意味着**该改数据，不该改代码**。
 */
export class ScriptDataError extends Error {
  /** 出错节点的 id，能定位就一定带上 */
  readonly nodeId?: string;
  /** 数据来源（文件名或"运行时注入"），日志里用来区分是哪个来源写坏的 */
  readonly source?: string;
  /** 出错的字段路径，如 `choices[1].set.F5` */
  readonly field?: string;

  constructor(
    message: string,
    ctx: { nodeId?: string; source?: string; field?: string; cause?: unknown } = {},
  ) {
    // 把定位信息拼进 message 本身：console 里一行就能看懂，不必展开对象
    const where = [
      ctx.source ? `来源 ${ctx.source}` : '',
      ctx.nodeId ? `节点 ${ctx.nodeId}` : '',
      ctx.field ? `字段 ${ctx.field}` : '',
    ].filter(Boolean);
    super(where.length ? `[剧本数据] ${message}（${where.join(' · ')}）` : `[剧本数据] ${message}`);
    this.name = 'ScriptDataError';
    this.nodeId = ctx.nodeId;
    this.source = ctx.source;
    this.field = ctx.field;
    if (ctx.cause !== undefined) this.cause = ctx.cause;
  }
}

/** 类型收窄用：`catch (e)` 里判一下，避免到处写 instanceof */
export function isScriptDataError(e: unknown): e is ScriptDataError {
  return e instanceof ScriptDataError;
}
