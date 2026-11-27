#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
音频任务包生成器（T11 · 2026-11-23）

和 `handoff/出图任务清单.json` 是同一套工序：
    我改本文件里的表 → 跑一次 → 生成提示词文件 + 更新清单 → DS 投豆包 → 入库 → 我验收。

产出：
    art/豆包任务/音频/BGM/<NN>_<key>/提示词.txt
    art/豆包任务/音频/环境音/<NN>_<key>/提示词.txt
    handoff/音频任务清单.json

**不要手改生成出来的提示词文件**——改了下一跑就被覆盖。
要改风格就改本文件的表，然后重跑。
"""
from __future__ import annotations

import io
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TASK_ROOT = os.path.join(ROOT, 'art', '豆包任务', '音频')
OUT_ROOT = os.path.join(ROOT, 'art', 'out', 'audio')
LIST_PATH = os.path.join(ROOT, 'handoff', '音频任务清单.json')

# =====================================================================
# 全局口径：每条提示词都会带上这几行
# =====================================================================

NO_VOICE = (
    '**没有人声**：不要唱、不要吟诵、不要"啊""呜"式人声哼唱、'
    '不要任何说话声或朗读声'
)

BGM_NO_GO = (
    '**不要**：鼓组、电子 dance 节拍、合成器 lead、流行编曲、钢琴跑动、'
    '明显的旋律钩子或 catchy hook、过亮的混响、过重的压缩、渐强到爆'
)

BGM_LOUDNESS = (
    '响度：平均响度与全批其他曲目保持一致，峰值不超过 -1 dBFS；'
    '开头与结尾自然收束，不要突然掐断、不要爆音'
)

BGM_TIMBRE = (
    '录音质感：单声道窄幅感偏宽但不发散，保留乐器本体的木头味与呼吸感，'
    '混响自然不夸张，低频不轰，动态不要压平'
)

# =====================================================================
# 曲目表
#   id / key / title / 组内序号 / 批次 / 时长 / 编制 / 色彩 / 速度 / 提示词正文
# =====================================================================

BGM = [
    dict(
        id='A01', key='bgm_title', title='标题界面', no=1, batch=1, dur='60',
        inst='古琴单音（散音，不揉弦）+ 弦乐泛音（很薄，只做底）+ 一点点风声的质感',
        palette='素白、极淡青；空、凉、还没开始',
        tempo='极慢，约 48 BPM',
        prompt=(
            '中国北方乡村题材的叙事配乐，用于一部长篇回忆录作品的标题画面。'
            '古琴散音单音，每一下之间留很长的空；上面浮一层极薄的弦乐泛音，'
            '像远处有人在听。偶尔一缕风声质感从边缘过。'
            '情绪是「还没有开始」——安静、悬着、有点凉，但不恐怖。'
            '不要旋律钩子，让人不会记住任何一个乐句；它只是铺在标题下面。'
        ),
    ),
    dict(
        id='A02', key='bgm_prologue', title='序章 · 空屋', no=2, batch=2, dur='55',
        inst='钢琴单音（左手低八度，偶尔右手一个音）+ 室内空气感（极薄的底噪与房间混响）',
        palette='素白、极淡青；一个人、空、凉了',
        tempo='很慢，约 52 BPM',
        prompt=(
            '一个人回到空屋的场景配乐。钢琴极简织体：左手低八度偶尔落一个单音，'
            '右手偶尔一个高音，两只手都不成旋律，只是「有人在屋里」的重量。'
            '底下垫一层室内空气感——空房间的那种微弱回响与远处的风声。'
            '情绪是「回来了，但屋里没人」——空，但不悲；凉，但不惨。'
        ),
    ),
    dict(
        id='A03', key='bgm_ch01', title='第一章 · 欢', no=3, batch=1, dur='75',
        inst='竹笛 + 扬琴 + 木吉他（轻扫，只在每小节头一下）',
        palette='暖绿 + 土黄；柔暖春光，白天，干活',
        tempo='舒缓，约 66 BPM',
        prompt=(
            '1985 年华北平原的麦地场景配乐。三月的麦子刚过脚踝，'
            '一家人在垄沟里拔草、拧草绳、挑水。'
            '竹笛吹一条很土、很平的长乐句；扬琴点几个稀疏的音；'
            '木吉他轻轻扫拍，只在每小节头一下。'
            '情绪是「日子很平淡」——暖、亮、有活儿干，但不热闹、不抒情、'
            '一点都不像回忆里的滤镜。刻意保留粗朴的乡村感。'
        ),
    ),
    dict(
        id='A04', key='bgm_ch02', title='第二章 · 默', no=4, batch=2, dur='70',
        inst='二胡 + 拨弦低音提琴 + 一层几乎听不见的持续音（像晒烫的空气）',
        palette='焦褐 + 干黄 + 灰白；压抑、缺水、热',
        tempo='慢，约 54 BPM',
        prompt=(
            '1990 年华北平原大旱的场景配乐。那年春天雨一直不来，'
            '地硬得像铁，一担一担的水挑进地里，人弓着腰站不直。'
            '二胡拉一条压得很低、几乎不转调的乐句；低音提琴拨弦，'
            '一根弦一根弦地响；底下压一层几乎听不见的持续音，像晒烫的空气本身在响。'
            '情绪是「闷」——不是悲伤，是缺氧、是热、是使不上劲。'
            '不要悲壮的弦乐，不要煽情的上行音阶。'
        ),
    ),
    dict(
        id='A05', key='bgm_ch03', title='第三章 · 遗', no=5, batch=2, dur='65',
        inst='箫（低音区、气息重）+ 玻璃质音色（瓷杯／玻璃器皿轻敲）+ 很长的空间混响',
        palette='冷灰 + 墨；几乎没有暖色',
        tempo='很慢，约 46 BPM',
        prompt=(
            '一段关于「不知道是谁」的身世回忆。箫在低音区吹，气息重、'
            '音与音之间留白很长；偶尔有一声玻璃质感的轻敲（像瓷杯碰到桌沿），'
            '带很长的空间混响，人声般的回声但不真有人声。'
            '情绪是「远」——事情隔了很多年，谁也说不清。'
            '冷，几乎没有暖色，不要抒情，不要和解感。'
        ),
    ),
    dict(
        id='A06', key='bgm_ch04', title='第四章 · 罪', no=7, batch=2, dur='70',
        inst='板胡（不规则、随时停）+ 低音持续音 + 木质敲击（干、短、不成节奏）',
        palette='焦褐 + 灰白；夜、紧、无节拍',
        tempo='没有稳定速度，板胡每次进来都像突然想起一句',
        prompt=(
            '1990 年初春那一夜的场景配乐。玉米茬在风里响，地上一层白霜。'
            '板胡断断续续地拉，每一句都突然停下、隔很久又冒出来一句，'
            '不构成旋律；底下是一层低音持续音，像风穿过空地；'
            '偶尔有干硬的木质敲击，不成拍子。'
            '情绪是「有一件事被压住了」——紧，但不许有高潮、不许有解决。'
            '不要鼓，不要心跳式的节奏，不要任何预告性的上行。'
        ),
    ),
    dict(
        id='A07', key='bgm_ch05', title='第五章 · 离', no=8, batch=2, dur='65',
        inst='钢琴（单音、短促、断续）+ 极薄的合成器垫底 + 电子脉冲（逐渐变密）',
        palette='冷蓝 + 暖灯对比；公路、夜、快',
        tempo='中速起步，约 88 BPM；电子脉冲逐段变密',
        prompt=(
            '2018 年中秋前夜，十一岁的孩子坐妈妈的车回家。'
            '钢琴断续地弹单音，像在数数；底下垫一层薄得几乎没有的合成器长音；'
            '一个电子脉冲从很远的地方开始，隔几小节密一点。'
            '情绪是「车在往前开，回家的路很短」——冷蓝的夜、仪表盘的暖光、'
            '小孩子以为这只是一次普通的回家。'
            '不要合成器主旋律，不要赛博感，不要灾难片式的鼓。'
        ),
    ),
    dict(
        id='A08', key='bgm_ch06', title='第六章 · 梦', no=9, batch=2, dur='70',
        inst='竖琴 + 弦乐泛音（多把，散开）+ 很长的混响 + 一点风声',
        palette='素白 + 极淡青；失重、梦、土坡',
        tempo='极慢，约 44 BPM',
        prompt=(
            '梦里的土坡。一个满身尘土的孩子领着人往上走。'
            '竖琴拨出很轻、很散的和弦，音与音之间拖得很长；'
            '几把弦乐在远处拉高位置的泛音，彼此对不上；'
            '混响很长，像空间突然变大；风从很远的地方过来。'
            '情绪是「不太确定这是真的」——不恐怖，是轻微的失重。'
            '不要旋律线，不要「梦境」那种合成器 pad 墙。'
        ),
    ),
    dict(
        id='A09', key='bgm_ch07', title='第七章 · 归', no=10, batch=1, dur='60',
        inst='古琴单音（很轻、很慢）+ 箫（只在最后一句出现，几乎听不见）',
        palette='素白、极淡青；坟边、克制、一朵小白花',
        tempo='极慢，约 42 BPM',
        prompt=(
            '坟边的白花开得跟那年一样。两个人站在田边的小土堆旁。'
            '古琴很轻很慢地落单音，音与音之间是大段的静；'
            '最后一小节箫进来，几乎听不见，然后停。'
            '情绪是「克制」——不悲恸、不和解、不解释。'
            '留白比音符多。这段音乐要在读者已经哭过之后才进来，它只是陪着。'
        ),
    ),
    dict(
        id='A10', key='bgm_e1', title='结局 E1 · 春信', no=11, batch=1, dur='70',
        inst='钢琴（单音 + 偶尔一个三和弦）+ 木吉他（轻扫）+ 竹笛（很远）',
        palette='暖绿回来了一点；立了块无字的石头，地重新种上荠菜',
        tempo='舒缓，约 62 BPM',
        prompt=(
            '结局「春信」：立了块无字的石头，地重新种上荠菜。'
            '钢琴单音为主，偶尔一个干净的三和弦；木吉他轻轻扫拍；'
            '远处有一支竹笛，很远、很薄，像村口那边有人在忙活。'
            '情绪是「重新开始，但不是什么大团圆」——踏实、有点亮、很轻。'
            '不要阳光灿烂的励志感，不要大调高潮。'
        ),
    ),
    dict(
        id='A11', key='bgm_e2', title='结局 E2 · 荒地', no=12, batch=2, dur='60',
        inst='钢琴（单音、很稀、留白极大）+ 一层风声',
        palette='冷灰；地转了手，荠菜被拔干净，人再没回来',
        tempo='极慢，约 46 BPM',
        prompt=(
            '结局「荒地」：地转了手，荠菜被拔干净，人再没回来。'
            '钢琴极稀的单音，每一下之间是很长的空白；'
            '底下只有一层空旷的风。琴声越来越轻，最后剩下风。'
            '情绪是「空掉」——不是悲，是被清空了。'
            '不要下行音阶式的煽情，不要渐弱到消失的套路化处理。'
        ),
    ),
    dict(
        id='A12', key='bgm_e3', title='结局 E3 · 守碑', no=13, batch=2, dur='65',
        inst='二胡（长弓、无颤音）+ 极低音持续音（不出旋律）',
        palette='焦褐 + 灰白；什么都知道，什么也没说',
        tempo='几乎静止，约 40 BPM',
        prompt=(
            '结局「守碑」：什么都知道，什么也没说，留在村里守着那个土堆。'
            '二胡用长弓拉一条几乎不动的音，没有颤音、没有装饰音；'
            '底下垫一层极低的持续音。整段音乐像一个人站着不动。'
            '情绪是「守着」——不说、不哭、不走。'
            '不要泣音，不要滑音，不要任何倾诉式的乐句。'
        ),
    ),
    dict(
        id='A13', key='bgm_e4', title='结局 E4 · 还债', no=14, batch=2, dur='70',
        inst='弦乐三件（中提琴 + 大提琴 + 一把小提琴）+ 极轻的定音鼓（无鼓组）',
        palette='冷蓝转暖灯；写进县志，两座坟并排，然后离开村子',
        tempo='中慢，约 58 BPM',
        prompt=(
            '结局「还债」：四十年前的事写进了县志，两座坟并排，然后离开村子。'
            '三件弦乐（两把大提琴式的中低音 + 一把小提琴）走一条平稳的、'
            '几乎像进行曲但不强调拍子的长线；底下有一记很轻的低音鼓，'
            '不连打，只是标记段落。'
            '情绪是「了结」——事情办完了，人要走了。不悲不喜。'
            '不要英雄主义的铜管，不要宗教式的渐强。'
        ),
    ),
    dict(
        id='A14', key='bgm_e5', title='结局 E5 · 麦浪（隐藏）', no=15, batch=2, dur='75',
        inst='麦浪沙沙声（前景，很实）+ 单簧管（很远、很薄）+ 无节拍',
        palette='素白 + 极淡青；麦浪盖过一切',
        tempo='没有节拍；单簧管只在两处出现',
        prompt=(
            '隐藏结局「麦浪」：他没找到儿子，也不知道自己撞死的是谁。'
            '前景是麦浪被风翻过的沙沙声，很实、很近；'
            '极远的地方有一支单簧管，只出现两次，一次在开头一次在结尾，几乎听不清。'
            '中间全是麦浪。'
            '情绪是「被盖住」——真相在麦浪底下，人找不到。'
            '不要做成恐怖片，不要低音轰鸣，不要心跳。'
        ),
    ),
]

AMB = [
    dict(
        id='B01', key='amb_wheat', title='麦浪沙沙', no=1, batch=1, dur='60',
        inst='风吹过成熟麦子的沙沙声，疏密自然起伏，无音乐',
        palette='户外、白天或黄昏、开阔',
        prompt=(
            '风吹过一整片成熟麦子的声音。沙沙声连续不断，'
            '但强弱要自然起伏——风一阵一阵来，麦子跟着一阵一阵地翻。'
            '要有轻微的「哗——」的流动感，不是均匀的噪声。'
            '远处可以有一点极淡的空旷底噪。'
            '不要音乐，不要人声，不要虫鸣，不要鸟叫。'
        ),
    ),
    dict(
        id='B02', key='amb_wind', title='旷野的风', no=2, batch=2, dur='60',
        inst='开阔平原上的风，低频呼啸带间隙，无音乐',
        palette='空旷、冷、没有遮挡物',
        prompt=(
            '开阔的华北平原上刮风的声音。风的低频从远处压过来，'
            '中间有明显的「间隙」——一阵强、一阵弱，弱的时候几乎安静。'
            '偶尔带一点点哨音（气流过缝隙），但不要尖锐。'
            '不要麦子沙沙，不要雨，不要任何音乐或人声。'
        ),
    ),
    dict(
        id='B03', key='amb_rain', title='雨落在土上', no=3, batch=2, dur='60',
        inst='雨落在干土与瓦上的声音，疏密变化，无音乐',
        palette='阴、凉、连续',
        prompt=(
            '雨落在干土上和瓦片上的声音。疏密要变化——'
            '有一段密，有一段稀（风把雨吹斜了），有一段几乎只剩屋檐的滴答。'
            '底下是雨打在地面上的连续沙沙，不是白噪音。'
            '不要音乐，不要雷声，不要人声。'
        ),
    ),
    dict(
        id='B04', key='amb_insect', title='夏日蝉鸣', no=4, batch=2, dur='60',
        inst='夏日连续的蝉鸣（起伏不规律）+ 极轻的风，无音乐',
        palette='热、白天、北方村庄的夏天',
        prompt=(
            '北方村庄夏天的蝉鸣。蝉声连续、密，但要有不规则的起伏——'
            '有的蝉近、有的远，有的停一段再起。不要整齐的「咔咔咔」节拍。'
            '底下有一点极轻的风声。'
            '不要音乐，不要人声，不要蛙声，不要鸟叫。'
        ),
    ),
    dict(
        id='B05', key='amb_car', title='老车车内外', no=5, batch=2, dur='45',
        inst='老式小轿车引擎 + 路面噪音 + 车内闷响，无音乐',
        palette='2018、夜、公路',
        prompt=(
            '一辆老式小轿车在夜里的公路上行驶。'
            '有引擎的低频轰鸣（有点旧、有点抖），'
            '有轮胎压过路面的连续沙沙，有车身随路面起伏的轻微颠簸声，'
            '以及车内那种闷、外面声音被隔了一层的感觉。'
            '引擎音不要干净、不要现代、不要运动轿车的涡轮啸叫。'
            '不要音乐，不要人声，不要喇叭，不要碰撞声。'
        ),
    ),
    dict(
        id='B06', key='amb_soil', title='踩干土路', no=6, batch=2, dur='40',
        inst='连续踩在干硬土路上的脚步声 + 空旷回响，无音乐',
        palette='旱、空路、独自走',
        prompt=(
            '一个人连续走在干硬土路上的脚步声。每一步都有土的碎响，'
            '不重、有点脆，鞋底陷下去再抬起来。'
            '脚步之间有短暂的安静，脚步声带一点空旷的回响。'
            '不要音乐，不要人声，不要风声。'
        ),
    ),
]

# =====================================================================
# 提示词模板
# =====================================================================

BGM_TEMPLATE = """================================================================
【豆包出音频任务 {id} · {key} / {total}】{id} · {title}
================================================================
▍你要做的事（严格按顺序执行）

  1) 按下面「规格」部分的说明生成**一段**音乐。只要一段，不要多个方案、不要多个版本。
  2) 把生成结果**保存成本地文件**：
     路径：{out_path}
     文件名：{key}.mp3
     格式：MP3，44.1 kHz，立体声，约 {dur} 秒
  3) 完成后只回复一行：
     `已保存：{out_path}`
     · 若你的环境不能写本地文件：把音频作为附件返回，附件名必须是 {key}.mp3。

▍产出硬指标

  · 必须是**音乐**（不是音效、不是语音、不是环境声）
  · {no_voice}
  · 编制：{inst}
  · 色彩：{palette}
  · 速度：{tempo}
  · 时长 {dur} 秒（±10 秒可接受；太短或太长都要重投）
  · {bgm_no_go}
  · {bgm_timbre}
  · {bgm_loudness}

▍音乐提示词（原文照此执行）

{prompt}

▍生成后自检（不合格就重投）

  [ ] 真的是一段音乐（不是语音、不是单声效、不是环境声）
  [ ] 通篇没有任何人声（唱 / 哼 / 说话 / 朗读都没有）
  [ ] 编制与上面一致（没有多出鼓组、电子元素、钢琴跑动）
  [ ] 时长在 {dur} 秒上下 ±10 秒
  [ ] 结尾自然收束，没有突然掐断、没有爆音
  [ ] 整体响度与其他曲目一致，峰值不超过 -1 dBFS
"""

AMB_TEMPLATE = """================================================================
【豆包出音频任务 {id} · {key} / {total}】{id} · {title}
================================================================
▍你要做的事（严格按顺序执行）

  1) 按下面「规格」部分的说明生成**一段环境音**。只要一段，不要多个方案。
  2) 把生成结果**保存成本地文件**：
     路径：{out_path}
     文件名：{key}.mp3
     格式：MP3，44.1 kHz，立体声，约 {dur} 秒
  3) 完成后只回复一行：
     `已保存：{out_path}`
     · 若你的环境不能写本地文件：把音频作为附件返回，附件名必须是 {key}.mp3。

▍产出硬指标

  · 必须是**环境音／自然声**（不是音乐、不是语音、不是合成音效包）
  · {no_voice}
  · 构成：{inst}
  · 色彩：{palette}
  · 时长 {dur} 秒（±10 秒可接受）
  · **不要**背景音乐、不要旋律、不要节拍、不要音效包式的干净切片
  · 动态要自然：允许有疏密强弱的变化，不要是一条均匀的底噪
  · 不要爆音、不要突然掐断、不要循环点的「咔」声

▍提示词（原文照此执行）

{prompt}

▍生成后自检（不合格就重投）

  [ ] 真的是环境音（没有音乐、没有旋律、没有节拍）
  [ ] 没有任何人声
  [ ] 时长在 {dur} 秒上下 ±10 秒
  [ ] 疏密强弱有自然变化，不是均匀底噪
  [ ] 结尾没有突然掐断、没有爆音
"""


def build_tasks() -> list[dict]:
    tasks: list[dict] = []
    bgm_total = len(BGM)
    amb_total = len(AMB)

    for item in BGM:
        # 目录序号 = id 的数字部分（A06 → 06_bgm_ch04），保证 id / 目录 / 顺序三者对齐
        no = int(item['id'][1:])
        rel_dir = os.path.join('art', '豆包任务', '音频', 'BGM', f"{no:02d}_{item['key']}")
        out_rel = os.path.join('art', 'out', 'audio', 'bgm', f"{item['key']}.mp3")
        prompt_file = os.path.join(rel_dir, '提示词.txt')
        body = BGM_TEMPLATE.format(
            id=item['id'], key=item['key'], title=item['title'], total=bgm_total,
            out_path=os.path.join(ROOT, out_rel).replace('/', '\\'),
            dur=item['dur'], no_voice=NO_VOICE, inst=item['inst'],
            palette=item['palette'], tempo=item['tempo'],
            bgm_no_go=BGM_NO_GO, bgm_timbre=BGM_TIMBRE, bgm_loudness=BGM_LOUDNESS,
            prompt=item['prompt'],
        )
        tasks.append(dict(
            id=item['id'], group='BGM', kind='bgm', title=item['title'],
            key=item['key'], folder=rel_dir, promptFile=prompt_file, dir=rel_dir,
            output=out_rel.replace('\\', '/'), fmt='MP3 44.1kHz 立体声',
            duration=item['dur'], batch=item['batch'], deps=[], status='待出',
            content=body,
        ))

    for item in AMB:
        no = int(item['id'][1:])
        rel_dir = os.path.join('art', '豆包任务', '音频', '环境音', f"{no:02d}_{item['key']}")
        out_rel = os.path.join('art', 'out', 'audio', 'amb', f"{item['key']}.mp3")
        prompt_file = os.path.join(rel_dir, '提示词.txt')
        body = AMB_TEMPLATE.format(
            id=item['id'], key=item['key'], title=item['title'], total=amb_total,
            out_path=os.path.join(ROOT, out_rel).replace('/', '\\'),
            dur=item['dur'], no_voice=NO_VOICE, inst=item['inst'],
            palette=item['palette'], prompt=item['prompt'],
        )
        tasks.append(dict(
            id=item['id'], group='环境音', kind='amb', title=item['title'],
            key=item['key'], folder=rel_dir, promptFile=prompt_file, dir=rel_dir,
            output=out_rel.replace('\\', '/'), fmt='MP3 44.1kHz 立体声',
            duration=item['dur'], batch=item['batch'], deps=[], status='待出',
            content=body,
        ))

    return tasks


def main() -> None:
    tasks = build_tasks()

    for t in tasks:
        folder = os.path.join(ROOT, t['folder'])
        os.makedirs(folder, exist_ok=True)
        with io.open(os.path.join(folder, '提示词.txt'), 'w', encoding='utf-8', newline='\n') as fh:
            fh.write(t['content'])
        out_dir = os.path.dirname(os.path.join(ROOT, t['output']))
        os.makedirs(out_dir, exist_ok=True)

    public_tasks = []
    for t in tasks:
        item = {k: v for k, v in t.items() if k != 'content'}
        public_tasks.append(item)

    manifest = {
        '_comment': (
            '音频任务清单 · T11 · 2026-11-23。给 DS 用：'
            '按 batch 顺序，把 promptFile 的正文投给豆包，把音频存到 output 指定的路径，'
            '然后跑 tools/_ingest_doubao_out.py audio 入库。'
            '批次 1 是管线验证批（5 条，覆盖五种不同类型），验收通过后再做批次 2。'
            '本清单的 key 与 data/manifest.json 的 audio 段逐字一致，UI 层零映射表。'
        ),
        'refDir': None,
        'outputRoot': 'art/out/audio',
        'ingestCommand': 'python tools/_ingest_doubao_out.py audio',
        'batches': {
            '1': '管线验证批（5 条）：bgm_title / bgm_ch01 / bgm_ch07 / bgm_e1 / amb_wheat',
            '2': '批量批（15 条）：其余全部',
        },
        'tasks': public_tasks,
    }

    with io.open(LIST_PATH, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')

    print(f'✓ 提示词文件 {len(tasks)} 份 → art/豆包任务/音频/')
    print(f'✓ 清单 → handoff/音频任务清单.json（{len(tasks)} 条）')
    b1 = sum(1 for t in tasks if t['batch'] == 1)
    print(f'  批次 1（先做）：{b1} 条 ｜ 批次 2：{len(tasks) - b1} 条')


if __name__ == '__main__':
    main()
