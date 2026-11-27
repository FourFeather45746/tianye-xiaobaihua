/**
 * 角色名录的唯一 import 点。
 *
 * core/ 里不允许出现路径字面量，"哪个文件是名录"这件事必须留在家门口：
 * 换目录、换格式、将来改成从服务端拉，只改这一个文件。validate.ts 走 fs 自己读，
 * 因为它在 node 里跑（没有 Vite 的 import 能力），但两边调的是同一个 createRoster。
 */

import raw from '../data/characters.json';
import { createRoster } from './core/characters';

/** 角色名录：谁存在、谁有立绘、别名怎么归一 */
export const ROSTER = createRoster(raw);
