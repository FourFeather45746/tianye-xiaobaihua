/**
 * 结局判定（T9-1）。
 *
 * 唯一真源是 handoff/第七章施工图_归.md §6.3。这里不解释、不"优化"顺序：
 * E5 必须先判（它是最具体的那一格），其余按 F6（地怎么处置）× F7（真相怎么说）
 * 两两组合。判定只读 state，不写 state；写标记是另一个函数的事。
 *
 * 本文件是纯逻辑：不 import data、不 import Phaser/DOM、不取时间、不用随机。
 */
import { ScriptDataError } from './errors';
import { derive } from './state';
import type { EndingId, EndingMeta, RuntimeState } from './types';

/**
 * 判定结局。
 *
 * 六格决策表（施工图 §6.3）：
 * - F6=keep：F7≠silent → E1 春信；F7=silent → E3 守碑
 * - F6=sell/idle：F7≠silent → E4 还债；F7=silent → E2 荒地
 * - 覆盖规则：E5 麦浪（物证 24/24 且 F5=3 且 F3=light 且 F7=say）优先于以上全部
 */
export function resolveEnding(s: RuntimeState): EndingId {
  const { F5 } = derive(s);
  const { F3, F6, F7 } = s.flags;
  if (F5 === 3 && s.items.length === 24 && F3 === 'light' && F7 === 'say') return 'E5';
  if (F6 === 'keep') return F7 === 'silent' ? 'E3' : 'E1';
  return F7 === 'silent' ? 'E2' : 'E4';
}

/**
 * 结局表 → Record，方便按 id 查；同时校验 id 唯一。
 *
 * JSON 里存数组、core 收 Record——与 cards.json / unlockCards 同一套惯例
 * （`state.ts` 的 `indexItems` 也是这么写的）。没有这一步，接线的人会自己
 * 手写 fromEntries，写漏一个键，结局卡就在玩家通关那一刻才炸。
 */
export function indexEndings(list: readonly EndingMeta[]): Record<string, EndingMeta> {
  const out: Record<string, EndingMeta> = {};
  for (const e of list) {
    if (out[e.id]) {
      throw new ScriptDataError(`结局 id 重复：${e.id}——同一个结局写了两遍`, {
        source: 'endings',
        field: 'id',
      });
    }
    out[e.id] = e;
  }
  return out;
}

/**
 * 取一条结局元数据。
 *
 * 两个错误都要抛：表里没这条（数据漏了）、表里这条的 id 与查的不是同一个
 * （表写串了）。两者都会让结局卡显示成别人的名字，而且只在玩家通关那一刻
 * 才暴露——所以宁可在这里炸。
 */
export function endingMeta(
  id: EndingId,
  table: Record<string, EndingMeta>,
): EndingMeta {
  const meta = table[id];
  if (!meta) {
    throw new ScriptDataError(`endings 表里没有 ${id}——data/endings.json 少了一条`, {
      source: 'endings',
      field: id,
    });
  }
  if (meta.id !== id) {
    throw new ScriptDataError(`endings 表里 ${id} 的 id 写成了 ${meta.id}`, {
      source: 'endings',
      field: id,
    });
  }
  return meta;
}

/**
 * 把这一局的走向归档成情感标记 M15–M19，供结局演出与二周目文本变体读取。
 *
 * **M15–M19 是派生值，每次都无条件刷新**：二周目读档时存档里带着上一轮的
 * 归档位，如果"只补不覆盖"，玩家这一轮改了 F6 / F3，结局演出却还在读旧值——
 * 结局照播、卡面正常、测试全绿，只有盯着文案的人才看得出来。
 * M01–M14 是玩家一路选出来的，spread 原样带过，不碰。
 *
 * 返回新 state，不改入参。
 */
export function applyEndingMarks(state: RuntimeState): RuntimeState {
  const { F5, F8 } = derive(state);
  return {
    ...state,
    marks: {
      ...state.marks,
      M15: state.flags.F6,
      M16: F5 === 3 ? 'planted' : 'notPlanted',
      M17: F8 >= 1 ? 'together' : 'alone',
      M18: state.flags.F3,
      M19: state.flags.F7,
    },
  };
}
