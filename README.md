# 田野里的小白花

> 一个关于华北平原上一个家的小说。
> 你从 2026 年春天回到村里，在六个不同的年份之间来回走，最后决定自己记住什么。

2D 分支叙事 AVG · 网页 / 桌面 / 手机通用 · **v0.1.0**

![标题界面](screenshots/title.jpg)

![游戏画面](screenshots/gameplay.jpg)

---

## 怎么玩

### 网页版（最快）

**https://fourfeather45746.github.io/tianye-xiaobaihua/**

打开就能玩，不用下载、不用装任何东西，手机电脑都行。存档存在你自己浏览器里。

备用入口：https://k50f465bzylfr.space.mcode.cn

### 下载离线版

到 [Releases](https://github.com/FourFeather45746/tianye-xiaobaihua/releases) 下载 **田野里的小白花 v0.1.0 游戏本体**（文件名 `tianye-xiaobaihua_v0.1.0_2026-11-26.zip`）：

1. 解压到一个**固定位置的文件夹**（后面更新还要覆盖它）；
2. **Windows**：双击 `play.cmd` ｜ **macOS / Linux**：终端里 `bash play.sh`；
3. 浏览器自动打开游戏。

包里带了零依赖的本地服务器（Python 版和 Node 版各一份，启动器自己挑一个能用的），**玩家不用装任何东西**。

> ⚠️ 不要直接双击 `index.html` —— 浏览器会用 `file://` 加载，ES 模块被 CORS 拦掉，结果是白屏。这不是 bug，是浏览器规矩。

### 更新

拿到新版时，把新包的文件**覆盖**到旧文件夹，然后刷新页面即可。只要端口不变（8123），你的存档原地不动。

---

## 这是个什么规模的游戏

| | |
|---|---|
| 剧本节点 | **571** 屏 |
| 决策点 | **14** 个（共 **41** 个选项） |
| 结局 | **4** 个，全部可解锁 |
| 物证 | **24** 件（记忆册里逐件翻看） |
| 真相卡 | **6** 张 |
| 场景 | **29** 个，每个 **4** 层视差 |
| 立绘 | **12** 个角色 |
| 音频 | **20** 条 |
| 正文 | **15,436** 字 |

**内容**：序章 + 全七章 —— 1985 欢 / 1990 默 / 1969 遗 / 1990 罪 / 2018 离 / 2026 梦 / 2026 归。

**时间线**：1985 → 1990 → 1969 → 1990 → 2018 → 2026 → 2026。你不是从前往后走，而是在六个年份之间来回走，最后决定自己记住什么。

---

## 一点特点

- **水墨写意 + 剪影**。脸是深色平涂，五官只用留白暗示；描边一律淡墨细线。底纹是宣纸（`#F2EFE6`），低饱和的传统色。
- **文本与立绘全部是 DOM**，一个都没画进 Canvas。背景视差和粒子交给 Phaser，其余都是原生 DOM —— 所以文字永远清晰、可选中、可读屏。
- **没有配音，没有字幕，没有 TTS**。全部声音是环境音与音乐。**静音、或者把所有音频文件删光，照样 100% 能通关。**
- **四种结局都能到**，但不是靠"随便点点"解锁 —— 要集齐物证、走对选择链。
- **浏览器存档**：进度存在 localStorage，更新版本不会丢档。

---

## 开发

### 环境

- Node.js **≥ 22.13**（pnpm 11 的要求；开发时用 v24）
- pnpm **11**（`pnpm-workspace.yaml` 里用 `allowBuilds` 显式授权 esbuild 的 postinstall）

```bash
pnpm install
```

### 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 开发服务器（5199） |
| `pnpm build` | 类型检查 + 构建到 `dist/` |
| `pnpm test` | 回归测试（Vitest） |
| `pnpm validate` | 剧本数据校验（节点结构 / 配额 / 物证引用 / 真相卡） |
| `pnpm typecheck` | 只跑 `tsc --noEmit` |
| `python tools/release.py --bump patch --notes "改了什么"` | 一键发版：改版本号 → 校验 → 回归 → 类型检查 → 构建 → 拼包 → 压 zip → 校验值 → 更新 CHANGELOG |

### 目录结构

```
src/
  core/       纯逻辑层：剧本播放器、状态机、存档、校验、事件总线
  game/       Phaser 接入层：场景/视差/粒子
  ui/         DOM 界面层：对话框、立绘、选择面板、记忆册、章节卡
data/         剧本与素材清单（JSON）—— 全部内容都在这，改文本不用碰代码
public/       场景图层 / 立绘 / 音频 / UI 素材
tests/        回归测试
tools/        校验器、发版脚本、本地服务器、打包脚本
screenshots/  README 用的图
```

---

## 这个项目自己的规矩

这四条是硬红线，改代码前请先看。

### 文本红线

- 单行 ≤ **40 字**；一个节点 ≤ **4 行 / 120 字**（记忆类节点 ≤ 2 行 / 60 字）
- **不解释情绪，不解释因果**。写"母亲趿着鞋跟在后面"，不写"母亲显得很不安"
- 大哥世平台词最多一两个字；父亲全程没有台词

### 农事红线

- 地点是**华北平原**
- **三月是冬小麦的返青期** —— 三月不能种冬小麦
- 荠菜贴地皮，三月中旬抽薹开白花

### 音频红线

- 无人声、无字幕、无 TTS、无歌词
- **静音 / 删光音频 100% 可通关**

### 技术红线

- 场景的 `update()` 里**不许写规则**；规则只在 core 层
- core 层**不许出现路径字面量**，资源一律经 `core/registry.ts` 解析
- **一个字都不许画进 Canvas**
- 不用 `any`
- 解谜不得写进 F 变量 / M 标记 / 物证（那是叙事系统，不是谜题系统）

---

## 报 bug

在 [Issues](https://github.com/FourFeather45746/tianye-xiaobaihua/issues) 提，有现成模板。

**报 bug 请一定写上这两样**：

1. **版本号** —— 标题界面右下角那一行，比如 `v0.1.0 · 2026-11-26`
2. **你玩到哪一章** —— 标题界面「继续」下面会显示上次在哪

这两样能省掉一轮来回问答。

---

## 发版

版本号的**唯一真源**是 `src/version.ts`，别处不许各写各的。发版跑一条命令：

```bash
python tools/release.py --bump patch --notes "这次修了什么"
```

它会自动做完：改版本号 → 数据校验 → 回归测试 → 类型检查 → 构建 → 拼包（游戏 + 启动脚本 + 玩家说明）→ 压 zip → 生成 SHA-256 校验值 → 更新 `CHANGELOG.md`。

**校验、测试、类型检查三关不过就不许出包。**

---

## 致谢与许可

- 美术：全部手绘与生成，水墨写意风格
- 引擎：[Phaser 3](https://phaser.io/) ｜ 构建：[Vite](https://vite.dev/) ｜ 测试：[Vitest](https://vitest.dev/)
- 剧本与设计由作者完成

**许可**：本项目保留所有权利，详见 [LICENSE](LICENSE)。

> 仓库只包含游戏本体与实现代码。**原著文本与内部工作文档不在仓库里**，它们留在了作者自己的机器上。

---

<div align="center">

*荠菜花开的时候。*

</div>

---

## English

**Tianye zhi de Xiaobaihua** (A Little White Flower in the Fields) is a 2D branching-narrative AVG set in the North China Plain. You return to a village in the spring of 2026 and move back and forth across six different years, deciding at the end what you choose to remember.

- **Scale**: 571 script nodes, 14 decisions (41 choices), 4 endings, 24 collectible items, 29 parallax scenes, 12 characters, 15,436 characters of prose.
- **Stack**: Phaser 3 + TypeScript + Vite. All text and character art is DOM — nothing is drawn into the canvas. No voice acting, no subtitles; the game is fully completable with all audio removed.
- **Play it**: [the web build](https://fourfeather45746.github.io/tianye-xiaobaihua/) (backup: https://k50f465bzylfr.space.mcode.cn), or download the offline build from [Releases](https://github.com/FourFeather45746/tianye-xiaobaihua/releases).
- **Report a bug**: please include the version line shown in the bottom-right of the title screen.

Artwork style: ink-wash and silhouette, rice-paper ground, muted traditional colors.

All rights reserved — see [LICENSE](LICENSE).
