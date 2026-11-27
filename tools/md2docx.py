#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
md2docx.py — 将 Markdown 计划文档转换为排版规范的 DOCX（中文商务报告风格）。
用途：《田野里的小白花》2D 叙事游戏开发计划 的 Word 交付版本。

用法：
    python md2docx.py <input.md> <output.docx>

设计要点（对齐 docx skill 的 CJK 排版规范）：
- 正文 宋体 / 10.5pt（五号），标题 微软雅黑 / 加粗（CJK 无真斜体，避免 italic）
- eastAsia 字体通过 rFonts 显式设置；正文首行缩进 2 字符（firstLineChars=200）
- 表格：表头底纹 + 细边框 + 表头跨页重复 + 按内容分配列宽
- 代码块：单元格表格 + 灰底 + 等宽字体
- 支持 **加粗**、`等宽`、引用块、有序/无序列表、水平分隔线
"""

import re
import sys
import unicodedata

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

# ---------------------------------------------------------------- 设计令牌
BODY_EA = "宋体"
HEAD_EA = "微软雅黑"
MONO = "Consolas"
LATIN = "Calibri"

INK = RGBColor(0x1A, 0x1A, 0x1A)
MUTED = RGBColor(0x5A, 0x55, 0x4C)
ACCENT = RGBColor(0x9E, 0x3B, 0x2E)   # 朱红点缀
RULE = "B9B3A6"
HEAD_FILL = "EDE8DC"
CODE_FILL = "F4F2ED"
ZEBRA_FILL = "FAF8F3"

BODY_PT = 10.5
TABLE_PT = 8.5
CODE_PT = 9.0

# 封面副标题。默认是开发计划的口径；任务书类文档用第三个命令行参数覆盖。
DOC_SUBTITLE = "2D 剧情叙事游戏 · 开发与排期基线"


def dwidth(text: str) -> int:
    """显示宽度：CJK 记 2，其余记 1。"""
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in text)


def set_run_fonts(run, latin=LATIN, ea=BODY_EA):
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.insert(0, rfonts)
    rfonts.set(qn("w:ascii"), latin)
    rfonts.set(qn("w:hAnsi"), latin)
    rfonts.set(qn("w:eastAsia"), ea)
    rfonts.set(qn("w:cs"), latin)


def set_para_props(paragraph, first_line_chars=None, line=1.35, space_after=4,
                   space_before=0, keep_next=False):
    ppr = paragraph._p.get_or_add_pPr()
    spacing = ppr.find(qn("w:spacing"))
    if spacing is None:
        spacing = OxmlElement("w:spacing")
        ppr.append(spacing)
    spacing.set(qn("w:line"), str(int(line * 240)))
    spacing.set(qn("w:lineRule"), "auto")
    spacing.set(qn("w:after"), str(int(space_after * 20)))
    spacing.set(qn("w:before"), str(int(space_before * 20)))
    if first_line_chars is not None:
        ind = OxmlElement("w:ind")
        ind.set(qn("w:firstLineChars"), str(first_line_chars))
        ppr.append(ind)
    if keep_next:
        kn = OxmlElement("w:keepNext")
        ppr.append(kn)
    # CJK 自动间距 + 禁则
    for tag in ("w:autoSpaceDE", "w:autoSpaceDN", "w:kinsoku", "w:overflowPunct"):
        el = OxmlElement(tag)
        el.set(qn("w:val"), "true")
        ppr.append(el)


def shade(el, fill):
    """给单元格 / 段落加底纹。"""
    pr = el.get_or_add_tcPr() if el.tag.endswith("}tc") else el.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    pr.append(shd)


def table_borders(table, color=RULE, sz=4):
    tbl_pr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), str(sz))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)
        borders.append(el)
    tbl_pr.append(borders)


def cell_margins(table, top=40, bottom=40, left=80, right=80):
    tbl_pr = table._tbl.tblPr
    mar = OxmlElement("w:tblCellMar")
    for tag, val in (("top", top), ("left", left), ("bottom", bottom), ("right", right)):
        el = OxmlElement(f"w:{tag}")
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tbl_pr.append(mar)


def repeat_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr_pr.append(el)


def bottom_rule(paragraph, color=RULE, sz=6):
    ppr = paragraph._p.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(sz))
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)
    borders.append(bottom)
    ppr.append(borders)


def add_field(paragraph, instr):
    r1 = paragraph.add_run()
    fc = OxmlElement("w:fldChar")
    fc.set(qn("w:fldCharType"), "begin")
    r1._element.append(fc)
    r2 = paragraph.add_run()
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = instr
    r2._element.append(it)
    r3 = paragraph.add_run()
    fs = OxmlElement("w:fldChar")
    fs.set(qn("w:fldCharType"), "separate")
    r3._element.append(fs)
    r4 = paragraph.add_run("在 Word 中按 F9 更新")
    set_run_fonts(r4)
    r4.font.size = Pt(9)
    r4.font.color.rgb = MUTED
    r5 = paragraph.add_run()
    fe = OxmlElement("w:fldChar")
    fe.set(qn("w:fldCharType"), "end")
    r5._element.append(fe)


INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|\*[^*\n]+\*)")


def add_inline(paragraph, text, size=BODY_PT, color=INK, bold=False, ea=BODY_EA):
    """解析 **加粗**、`等宽`、*强调*，写入 runs。CJK 无真斜体，强调以灰度呈现。"""
    for piece in INLINE.split(text):
        if not piece:
            continue
        if piece.startswith("**") and piece.endswith("**") and len(piece) > 4:
            run = paragraph.add_run(piece[2:-2])
            set_run_fonts(run, ea=ea)
            run.bold = True
            run.font.size = Pt(size)
            run.font.color.rgb = color if color is not None else INK
        elif piece.startswith("`") and piece.endswith("`") and len(piece) > 2:
            run = paragraph.add_run(piece[1:-1])
            set_run_fonts(run, latin=MONO, ea=MONO)
            run.font.size = Pt(size - 0.5)
            run.font.color.rgb = RGBColor(0x3A, 0x35, 0x2C)
        elif piece.startswith("*") and piece.endswith("*") and len(piece) > 2:
            run = paragraph.add_run(piece[1:-1])
            set_run_fonts(run, ea=ea)
            run.font.size = Pt(size)
            run.font.color.rgb = MUTED
        else:
            run = paragraph.add_run(piece)
            set_run_fonts(run, ea=ea)
            run.bold = bold
            run.font.size = Pt(size)
            if color is not None:
                run.font.color.rgb = color
    return paragraph


def strip_md(text):
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    text = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    return text.strip()


def split_row(line):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [c.strip() for c in line.split("|")]


def is_sep_row(cells):
    return all(re.fullmatch(r":?-{2,}:?", c.replace(" ", "")) for c in cells if c != "")


def build_table(doc, rows, widths):
    cols = max(len(r) for r in rows)
    table = doc.add_table(rows=0, cols=cols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    table_borders(table)
    cell_margins(table)

    total = sum(widths)
    usable = 25.7  # cm (A4 横向可用宽)

    for ri, row_cells in enumerate(rows):
        row = table.add_row()
        if ri == 0:
            repeat_header(row)
        for ci in range(cols):
            cell = row.cells[ci]
            cell.width = Cm(widths[ci] / total * usable)
            text = row_cells[ci] if ci < len(row_cells) else ""
            para = cell.paragraphs[0]
            set_para_props(para, line=1.2, space_after=1, space_before=1)
            add_inline(para, text, size=TABLE_PT,
                       color=INK if ri == 0 else RGBColor(0x33, 0x30, 0x2B),
                       bold=(ri == 0))
            if ri == 0:
                shade(cell._tc, HEAD_FILL)
            elif ri % 2 == 0:
                shade(cell._tc, ZEBRA_FILL)
            tc_pr = cell._tc.get_or_add_tcPr()
            va = OxmlElement("w:vAlign")
            va.set(qn("w:val"), "center" if ri == 0 else "top")
            tc_pr.append(va)
    return table


def col_widths(rows):
    cols = max(len(r) for r in rows)
    weights = []
    for ci in range(cols):
        w = 0
        for row in rows:
            if ci < len(row):
                w = max(w, min(dwidth(strip_md(row[ci])), 60))
        weights.append(max(w, 6))
    return weights


# ---------------------------------------------------------------- 主转换
def convert(md_path, docx_path):
    with open(md_path, "r", encoding="utf-8") as fh:
        lines = fh.read().split("\n")

    doc = Document()

    # 页面：A4 横向
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width, sec.page_height = Cm(29.7), Cm(21.0)
    sec.left_margin = sec.right_margin = Cm(2.0)
    sec.top_margin = Cm(1.8)
    sec.bottom_margin = Cm(1.6)

    normal = doc.styles["Normal"]
    normal.font.name = LATIN
    normal.font.size = Pt(BODY_PT)
    normal.font.color.rgb = INK
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), BODY_EA)
    normal.paragraph_format.space_after = Pt(4)
    normal.paragraph_format.line_spacing = 1.35

    # 页眉 / 页脚
    hp = sec.header.paragraphs[0]
    hp.text = ""
    add_inline(hp, "《田野里的小白花》2D 剧情叙事游戏 · 可执行开发计划　|　v1.0",
               size=8.5, color=MUTED)
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    bottom_rule(hp)

    fp = sec.footer.paragraphs[0]
    fp.text = ""
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = fp.add_run("第 ")
    set_run_fonts(r)
    r.font.size = Pt(8.5)
    r.font.color.rgb = MUTED
    add_field(fp, " PAGE ")
    r2 = fp.add_run(" 页")
    set_run_fonts(r2)
    r2.font.size = Pt(8.5)
    r2.font.color.rgb = MUTED

    heading_spec = {
        1: (16, True, ACCENT, 14, 6),
        2: (13.5, True, INK, 12, 4),
        3: (11.5, True, INK, 9, 3),
        4: (10.5, True, MUTED, 7, 2),
    }
    for lvl, (size, bold, color, before, after) in heading_spec.items():
        st = doc.styles[f"Heading {lvl}"]
        st.font.name = HEAD_EA
        st.font.size = Pt(size)
        st.font.bold = bold
        st.font.color.rgb = color
        st.element.rPr.rFonts.set(qn("w:eastAsia"), HEAD_EA)
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(after)
        st.paragraph_format.keep_with_next = True

    i = 0
    n = len(lines)
    code_mode = False
    code_buf = []
    first_h1_done = False

    while i < n:
        line = lines[i]
        stripped = line.strip()

        # 代码块
        if stripped.startswith("```"):
            if code_mode:
                tbl = doc.add_table(rows=1, cols=1)
                tbl.autofit = True
                cell = tbl.cell(0, 0)
                shade(cell._tc, CODE_FILL)
                tbl_pr = tbl._tbl.tblPr
                borders = OxmlElement("w:tblBorders")
                for edge in ("top", "left", "bottom", "right"):
                    el = OxmlElement(f"w:{edge}")
                    el.set(qn("w:val"), "single")
                    el.set(qn("w:sz"), "4")
                    el.set(qn("w:color"), "D8D3C6")
                    borders.append(el)
                tbl_pr.append(borders)
                first = True
                for cl in code_buf:
                    p = cell.paragraphs[0] if first else cell.add_paragraph()
                    first = False
                    set_para_props(p, line=1.15, space_after=0)
                    run = p.add_run(cl if cl else " ")
                    set_run_fonts(run, latin=MONO, ea=MONO)
                    run.font.size = Pt(CODE_PT)
                    run.font.color.rgb = RGBColor(0x3A, 0x35, 0x2C)
                doc.add_paragraph()
                code_mode, code_buf = False, []
            else:
                code_mode, code_buf = True, []
            i += 1
            continue

        if code_mode:
            code_buf.append(line)
            i += 1
            continue

        # 表格
        if stripped.startswith("|") and i + 1 < n and lines[i + 1].strip().startswith("|"):
            rows = [split_row(stripped)]
            j = i + 1
            while j < n and lines[j].strip().startswith("|"):
                cells = split_row(lines[j].strip())
                if not is_sep_row(cells):
                    rows.append(cells)
                j += 1
            build_table(doc, rows, col_widths(rows))
            doc.add_paragraph()
            i = j
            continue

        # 标题
        m = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if m:
            lvl = len(m.group(1))
            text = strip_md(m.group(2))
            if lvl == 1 and not first_h1_done:
                p = doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                set_para_props(p, line=1.25, space_after=6, space_before=0)
                add_inline(p, text, size=22, color=INK, bold=True, ea=HEAD_EA)
                sub = doc.add_paragraph()
                sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
                set_para_props(sub, line=1.2, space_after=14)
                add_inline(sub, DOC_SUBTITLE, size=11,
                           color=MUTED, ea=HEAD_EA)
                first_h1_done = True
                i += 1
                # 目录
                toc_h = doc.add_paragraph()
                set_para_props(toc_h, line=1.2, space_before=6, space_after=6)
                add_inline(toc_h, "目录", size=14, color=ACCENT, bold=True, ea=HEAD_EA)
                toc_p = doc.add_paragraph()
                set_para_props(toc_p, line=1.3, space_after=6)
                add_field(toc_p, ' TOC \\o "1-3" \\h \\z \\u ')
                doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
                continue
            p = doc.add_paragraph(style=f"Heading {min(lvl, 4)}")
            add_inline(p, text, size=heading_spec[min(lvl, 4)][0],
                       color=heading_spec[min(lvl, 4)][2], bold=True, ea=HEAD_EA)
            if lvl == 1:
                bottom_rule(p)
            i += 1
            continue

        # 水平分隔线
        if re.fullmatch(r"-{3,}", stripped):
            p = doc.add_paragraph()
            set_para_props(p, line=1.0, space_after=6)
            bottom_rule(p)
            i += 1
            continue

        # 引用块
        if stripped.startswith(">"):
            p = doc.add_paragraph()
            set_para_props(p, line=1.3, space_after=4)
            ppr = p._p.get_or_add_pPr()
            ind = OxmlElement("w:ind")
            ind.set(qn("w:left"), "340")
            ppr.append(ind)
            add_inline(p, stripped.lstrip("> ").strip(), size=9.5, color=MUTED)
            i += 1
            continue

        # 列表
        m = re.match(r"^(\s*)([-*])\s+(.*)$", line)
        if m:
            indent = len(m.group(1))
            text = m.group(3).strip()
            p = doc.add_paragraph(style="List Bullet")
            set_para_props(p, line=1.3, space_after=2)
            ppr = p._p.get_or_add_pPr()
            ind = OxmlElement("w:ind")
            ind.set(qn("w:left"), str(340 + indent * 200))
            ind.set(qn("w:hanging"), "200")
            ppr.append(ind)
            add_inline(p, text, size=BODY_PT)
            i += 1
            continue

        m = re.match(r"^(\s*)(\d+)\.\s+(.*)$", line)
        if m:
            indent = len(m.group(1))
            text = m.group(3).strip()
            p = doc.add_paragraph()
            set_para_props(p, line=1.3, space_after=2)
            ppr = p._p.get_or_add_pPr()
            ind = OxmlElement("w:ind")
            ind.set(qn("w:left"), str(400 + indent * 200))
            ind.set(qn("w:hanging"), "260")
            ppr.append(ind)
            add_inline(p, f"{m.group(2)}. {text}", size=BODY_PT)
            i += 1
            continue

        # 空行
        if not stripped:
            i += 1
            continue

        # 正文
        p = doc.add_paragraph()
        set_para_props(p, first_line_chars=200, line=1.4, space_after=5)
        add_inline(p, stripped, size=BODY_PT)
        i += 1

    doc.save(docx_path)
    print(f"OK -> {docx_path}")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        print("usage: md2docx.py <input.md> <output.docx> [subtitle]")
        sys.exit(1)
    if len(sys.argv) == 4:
        DOC_SUBTITLE = sys.argv[3]
    convert(sys.argv[1], sys.argv[2])
