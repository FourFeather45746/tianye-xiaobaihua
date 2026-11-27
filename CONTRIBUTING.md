# 贡献指南

## 先读这两条

1. **内容都在 `data/` 里。** 改剧本、选项、物证、场景引用 —— 一律改 JSON，不用碰代码。
2. **有四条硬红线**，动之前先看 [README 的「这个项目自己的规矩」](README.md#这个项目自己的规矩)。它们不是建议，是会卡验收的东西。

## 环境

- Node.js ≥ 20
- pnpm **11**（`pnpm-workspace.yaml` 用的是 pnpm 11 的 `allowBuilds`）

```bash
pnpm install
```

## 提交前必须全绿

```bash
pnpm run validate     # 剧本数据校验
pnpm run test         # 回归测试
pnpm run typecheck    # 类型检查
pnpm run build        # 构建
```

四关都过再提 PR。`pnpm run validate` 会在节点结构、引用完整性、叙事配额、物证链接上做门禁 —— 它红了说明数据错了，别去改校验器。

## 提交信息

用中文，一句话说清改了什么。比如：

```
- 罪章去掉角色名牌，改第三人称客观镜头
- 修：章节过渡时新章 BGM 比合册卡早 600ms 响起
- 加：2026 梦的 QTE 入口改成两屏
```

## 代码里的几处硬约定

- 场景的 `update()` 里**不许写规则** —— 规则只在 `core/` 层
- `core/` 层**不许出现路径字面量** —— 资源一律经 `core/registry.ts` 解析
- **一个字都不许画进 Canvas** —— 文本与立绘全部 DOM
- **不用 `any`**
- 解谜不得写进 F 变量 / M 标记 / 物证

## 新增回归测试

改了行为就要补测试。测试放在 `tests/`，命名和被测模块对齐（`tests/audio-loop.test.ts` 测 `core/audio.ts`）。

写不动的测试就明说，别删测试来让它变绿。

## 版本号

**只改 `src/version.ts`**，别处不许各写各的。发版跑：

```bash
python tools/release.py --bump patch --notes "这次修了什么"
```

## 美术素材

场景是 **4 层视差**（far / mid / near / fg），每层一张 webp；立绘按 `角色id/表情.webp` 组织，回落到 `front.webp`。资源清单在 `data/manifest.json`，新增资源要在那里登记，否则校验会报"未找到资源 key"。
