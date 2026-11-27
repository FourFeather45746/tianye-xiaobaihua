#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""音频素材自检（T11）。

为什么自己写：本机没有 ffprobe / ffmpeg / mutagen / soundfile / pydub，
只有 numpy。所以这里纯 Python 手写 MPEG 音频帧头解析——不依赖任何外部二进制。

用法：
    python tools/_check_audio.py                 # 查 art/out/audio/ 下全部素材
    python tools/_check_audio.py --dir <目录>    # 指定目录
    python tools/_check_audio.py --strict        # 有不合格项就 exit 1
    python tools/_check_audio.py --list          # 列出应有素材与目标时长

判据（与 handoff/T11-音频施工图.md §15.3 一致）：
    采样率 44100 Hz ｜ 立体声 ｜ 比特率 ≥ 64 kbps ｜ 时长与目标相差 ≤ 10 秒
    损坏帧比例 ≤ 1% ｜ 文件 ≥ 20 KB

不检查峰值（--1 dBFS）：那需要真正的解码器，这里做不到，交人耳判。
"""
from __future__ import annotations

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DIR = os.path.join(ROOT, "art", "out", "audio")
TASK_FILE = os.path.join(ROOT, "handoff", "音频任务清单.json")

SAMPLE_RATE = 44100
MIN_BITRATE_KBPS = 64
DURATION_TOLERANCE = 10.0
MAX_CORRUPT_RATIO = 0.01
MIN_FILE_BYTES = 20 * 1024

# ---------------------------------------------------------------- MPEG 常量表

BITRATES = {
    # (version_id, layer_id) -> [kbps 索引表]
    (3, 3): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, -1],  # MPEG1 L1
    (3, 2): [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, -1],      # MPEG1 L2
    (3, 1): [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, -1],      # MPEG1 L3
    (2, 3): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, -1],  # MPEG2 L1
    (2, 2): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, -1],           # MPEG2 L2/L3
    (0, 3): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, -1],  # MPEG2.5 L1
    (0, 2): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, -1],           # MPEG2.5 L2/L3
}

SAMPLE_RATES = {
    3: [44100, 48000, 32000, -1],  # MPEG1
    2: [22050, 24000, 16000, -1],  # MPEG2
    0: [11025, 12000, 8000, -1],   # MPEG2.5
}

CHANNEL_MODES = {0: "stereo", 1: "joint-stereo", 2: "dual-channel", 3: "mono"}

VERSION_NAMES = {3: "MPEG1", 2: "MPEG2", 0: "MPEG2.5"}


class FrameError(Exception):
    """帧头不合法。"""


class MpegFrame:
    __slots__ = ("version_id", "layer_id", "bitrate", "sample_rate",
                 "channels", "frame_size", "samples", "padding", "channel_mode")

    def __init__(self, version_id, layer_id, bitrate, sample_rate,
                 channels, frame_size, samples, padding, channel_mode):
        self.version_id = version_id
        self.layer_id = layer_id
        self.bitrate = bitrate            # kbps
        self.sample_rate = sample_rate    # Hz
        self.channels = channels
        self.frame_size = frame_size      # bytes
        self.samples = samples            # 每帧采样数
        self.padding = padding
        self.channel_mode = channel_mode

    @property
    def duration(self) -> float:
        return self.samples / float(self.sample_rate)


def parse_header(buf: bytes, pos: int) -> MpegFrame:
    """解析 pos 处的 4 字节帧头。不合法就抛 FrameError。"""
    if pos + 4 > len(buf):
        raise FrameError("越过文件尾")
    b0, b1, b2, b3 = buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]

    if b0 != 0xFF or (b1 & 0xE0) != 0xE0:
        raise FrameError("无帧同步字")

    version_id = (b1 >> 3) & 0x03       # 0=MPEG2.5, 2=MPEG2, 3=MPEG1
    layer_id = (b1 >> 1) & 0x03        # 1=Layer III, 2=Layer II, 3=Layer I
    if version_id == 1:
        raise FrameError("保留的版本号")
    if layer_id == 0:
        raise FrameError("保留的层号")

    bitrate_idx = (b2 >> 4) & 0x0F
    sr_idx = (b2 >> 2) & 0x03
    padding = (b2 >> 1) & 0x01
    channel_mode = (b3 >> 6) & 0x03

    bitrate_table = BITRATES.get((version_id, layer_id))
    if bitrate_table is None:
        raise FrameError("不支持的版本/层组合")
    bitrate = bitrate_table[bitrate_idx]
    if bitrate <= 0:
        raise FrameError("比特率索引无效（free 或 bad）")

    sample_rate = SAMPLE_RATES[version_id][sr_idx]
    if sample_rate <= 0:
        raise FrameError("采样率索引无效")

    channels = 1 if channel_mode == 3 else 2

    # 每帧采样数
    if layer_id == 3:            # Layer I
        samples = 384
    elif layer_id == 2:          # Layer II
        samples = 1152 if version_id == 3 else 576
    else:                        # Layer III
        samples = 1152 if version_id == 3 else 576

    # 帧长（字节）
    if layer_id == 3:
        frame_size = (12 * bitrate * 1000 // sample_rate + padding) * 4
    else:
        coef = 144 if version_id == 3 else 72
        frame_size = coef * bitrate * 1000 // sample_rate + padding

    if frame_size < 4:
        raise FrameError("帧长异常")

    return MpegFrame(version_id, layer_id, bitrate, sample_rate, channels,
                     frame_size, samples, padding, CHANNEL_MODES[channel_mode])


def skip_id3v2(buf: bytes) -> int:
    """返回 ID3v2 标签之后的偏移；没有标签就返回 0。"""
    if len(buf) < 10 or buf[0:3] != b"ID3":
        return 0
    size = ((buf[6] & 0x7F) << 21) | ((buf[7] & 0x7F) << 14) | \
           ((buf[8] & 0x7F) << 7) | (buf[9] & 0x7F)
    total = 10 + size
    if buf[5] & 0x10:  # 带 footer
        total += 10
    return min(total, len(buf))


def find_xing(buf: bytes, first: MpegFrame, pos: int):
    """VBR 文件的头帧里带 Xing/Info 表。找它的帧数与字节数。"""
    # Xing 偏移：MPEG1 单声道 21 / 其他 36；MPEG2/2.5 单声道 13 / 其他 21
    if first.version_id == 3:
        offset = 21 if first.channels == 1 else 36
    else:
        offset = 13 if first.channels == 1 else 21
    tag_pos = pos + 4 + offset
    if tag_pos + 12 > len(buf):
        return None
    tag = buf[tag_pos:tag_pos + 4]
    if tag not in (b"Xing", b"Info"):
        return None
    flags = int.from_bytes(buf[tag_pos + 4:tag_pos + 8], "big")
    cursor = tag_pos + 8
    frames = None
    byte_count = None
    if flags & 0x01:
        frames = int.from_bytes(buf[cursor:cursor + 4], "big")
        cursor += 4
    if flags & 0x02:
        byte_count = int.from_bytes(buf[cursor:cursor + 4], "big")
    return {"tag": tag.decode("ascii"), "frames": frames, "bytes": byte_count}


def analyze(path: str):
    """解析一个 mp3，返回 (info, problems)。"""
    problems = []
    info = {}

    try:
        with open(path, "rb") as fh:
            buf = fh.read()
    except OSError as exc:
        return {"file": os.path.basename(path), "error": str(exc)}, ["读不出来：" + str(exc)]

    size = len(buf)
    info["file"] = os.path.basename(path)
    info["bytes"] = size
    info["id3v2"] = skip_id3v2(buf) > 0
    info["id3v1"] = size >= 128 and buf[-128:-125] == b"TAG"

    if size < MIN_FILE_BYTES:
        problems.append("文件过小（%d 字节 < %d），疑似损坏或空文件" % (size, MIN_FILE_BYTES))

    start = skip_id3v2(buf)

    # 找第一帧
    pos = start
    first = None
    scan_limit = min(size, start + 65536)
    while pos < scan_limit:
        try:
            first = parse_header(buf, pos)
            break
        except FrameError:
            pos += 1
    if first is None:
        return info, ["找不到合法的 MPEG 帧头（文件可能不是 MP3，或已损坏）"]

    info["version"] = VERSION_NAMES[first.version_id]
    info["layer"] = "Layer %s" % first.layer_id
    info["bitrate"] = first.bitrate
    info["sample_rate"] = first.sample_rate
    info["channels"] = first.channels
    info["channel_mode"] = first.channel_mode

    xing = find_xing(buf, first, pos)
    if xing:
        info["vbr"] = xing["tag"]
        if xing["frames"]:
            info["duration"] = xing["frames"] * first.samples / float(first.sample_rate)

    # 顺序走帧
    total_samples = 0
    frame_count = 0
    corrupt = 0
    cursor = pos
    while cursor + 4 <= size:
        try:
            frame = parse_header(buf, cursor)
        except FrameError:
            # 试着重新同步：往后找下一个同步字
            nxt = cursor + 1
            while nxt + 4 <= size:
                if buf[nxt] == 0xFF and (buf[nxt + 1] & 0xE0) == 0xE0:
                    try:
                        parse_header(buf, nxt)
                        break
                    except FrameError:
                        pass
                nxt += 1
            else:
                corrupt += 1
                break
            corrupt += 1
            cursor = nxt
            continue
        total_samples += frame.samples
        frame_count += 1
        cursor += frame.frame_size

    info["frames"] = frame_count
    info["corrupt"] = corrupt
    if "duration" not in info:
        info["duration"] = total_samples / float(first.sample_rate)

    # 判据
    if first.sample_rate != SAMPLE_RATE:
        problems.append("采样率 %d Hz，不是 %d" % (first.sample_rate, SAMPLE_RATE))
    if first.channels != 2:
        problems.append("不是立体声（%s）" % first.channel_mode)
    if first.bitrate < MIN_BITRATE_KBPS:
        problems.append("比特率 %d kbps < %d" % (first.bitrate, MIN_BITRATE_KBPS))
    if frame_count > 0:
        ratio = corrupt / float(frame_count)
        info["corrupt_ratio"] = ratio
        if ratio > MAX_CORRUPT_RATIO:
            problems.append("损坏帧比例 %.2f%% > %.0f%%" % (ratio * 100, MAX_CORRUPT_RATIO * 100))
    if info["duration"] <= 0:
        problems.append("时长为 0，音频是空的")

    return info, problems


def load_targets():
    """从任务清单读出 key → 目标时长（秒）。"""
    targets = {}
    if not os.path.isfile(TASK_FILE):
        return targets
    try:
        with open(TASK_FILE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return targets
    for task in data.get("tasks", []):
        key = task.get("key")
        dur = task.get("duration")
        if not key or dur is None:
            continue
        try:
            targets[key] = float(dur)
        except (TypeError, ValueError):
            continue
    return targets


def collect_files(base_dir):
    """返回 [(key, kind, 绝对路径)]，按 kind + key 排序。"""
    found = []
    for kind in ("bgm", "amb"):
        sub = os.path.join(base_dir, kind)
        if not os.path.isdir(sub):
            continue
        for name in sorted(os.listdir(sub)):
            if not name.lower().endswith(".mp3"):
                continue
            found.append((os.path.splitext(name)[0], kind, os.path.join(sub, name)))
    return found


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    strict = "--strict" in sys.argv
    list_only = "--list" in sys.argv
    base_dir = args[0] if args else DEFAULT_DIR

    targets = load_targets()

    if list_only:
        print("应有素材（来自 handoff/音频任务清单.json）：")
        for key, dur in sorted(targets.items()):
            print("  %-16s %5.0fs" % (key, dur))
        print("共 %d 条" % len(targets))
        return 0

    if not os.path.isdir(base_dir):
        print("目录不存在：%s" % base_dir)
        print("（素材应先由豆包产出到 art/out/audio/{bgm,amb}/<key>.mp3）")
        return 2

    files = collect_files(base_dir)
    if not files:
        print("目录下没有 mp3：%s" % base_dir)
        print("（素材应先由豆包产出到 art/out/audio/{bgm,amb}/<key>.mp3）")
        return 2

    print("查 %s，共 %d 个文件\n" % (base_dir, len(files)))

    ok_count = 0
    fail_keys = []
    missing = []

    for key, kind, path in files:
        info, problems = analyze(path)

        target = targets.get(key)
        if target is not None:
            actual = info.get("duration", 0.0)
            diff = actual - target
            if abs(diff) > DURATION_TOLERANCE:
                problems.append("时长 %.1fs，目标 %.0fs，差 %+.1fs（容差 ±%.0fs）"
                                % (actual, target, diff, DURATION_TOLERANCE))

        label = "%-16s %-4s" % (key, kind)
        if "error" in info:
            print("%s ✗  %s" % (label, info["error"]))
            fail_keys.append(key)
            continue

        detail = "%6.1fs  %dHz  %s  %dkbps  %.0fKB%s" % (
            info.get("duration", 0.0),
            info.get("sample_rate", 0),
            info.get("channel_mode", "?"),
            info.get("bitrate", 0),
            info.get("bytes", 0) / 1024.0,
            "  " + info["vbr"] if info.get("vbr") else "",
        )
        if problems:
            print("%s ✗  %s" % (label, detail))
            for p in problems:
                print("%s      · %s" % (" " * len(label), p))
            fail_keys.append(key)
        else:
            print("%s ✓  %s" % (label, detail))
            ok_count += 1

    # 清单里有、但文件不在的
    present = {k for k, _, _ in files}
    for key in sorted(targets):
        if key not in present:
            missing.append(key)

    print("\n—— 汇总 ——")
    print("合格 %d / %d" % (ok_count, len(files)))
    if fail_keys:
        print("不合格 %d 条：%s" % (len(fail_keys), " ".join(fail_keys)))
    if missing:
        print("未产出 %d 条：%s" % (len(missing), " ".join(missing)))

    if fail_keys or missing:
        return 1 if strict else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
