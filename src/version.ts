/**
 * 版本号 —— **唯一真源**。
 *
 * 为什么要有它：这个游戏以后是要发给别人的。玩家报 bug 的时候，
 * 第一句该问的是「你玩的哪个版本」；发新版的时候，要能一眼看出
 * 「这个包是第几版、什么时候打的」。
 *
 * 规矩：
 *   - **只在这里改版本号**，别处不许各写各的。
 *   - `python tools/release.py --bump patch` 会自动改这个文件并同步 CHANGELOG.md。
 *   - 标题页右下角会显示这一行（玩家和测试者都能看到）。
 *   - 存档不存版本号：存档槽的 key 是固定的，**更新后老存档必须还在**
 *     （存档迁移由 src/core/save.ts 负责，与这里无关）。
 */
export const APP_VERSION = '0.1.0';

/** 打包日期（YYYY-MM-DD）。发版脚本写。 */
export const BUILD_DATE = '2026-11-26';

/** 标题页显示的一行：v0.1.0 · 2026-11-25 */
export const VERSION_LABEL = `v${APP_VERSION} · ${BUILD_DATE}`;
