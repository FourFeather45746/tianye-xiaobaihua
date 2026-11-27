#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《田野里的小白花》· 一键发版

干什么用的：
    这个游戏以后要发给别人，还要能改、能修 bug。这条脚本把「改代码 → 出新包」
    这件事变成**一条命令**，不靠记性。

用法：
    python tools\\release.py                    构建 + 打包（版本号不变）
    python tools\\release.py --bump patch       版本号 +0.0.1 再打包
    python tools\\release.py --bump minor       版本号 +0.1.0 再打包
    python tools\\release.py --notes "修了什么"  把这次的改动写进 README 和更新记录
    python tools\\release.py --skip-tests       跳过校验与测试（不建议）

产物：
    release\\田野里的小白花_v<版本>\\        解压后的目录（可直接给别人）
    release\\田野里的小白花_v<版本>_<日期>.zip   打包好的压缩包
    CHANGELOG.md                              更新记录（自动追加）

规矩：
    · 版本号的**唯一真源**是 src/version.ts，这个脚本只改那一个文件。
    · 打包前一定跑 validate + test —— 发出去的包不能带回归。
    · index.html 不缓存、带哈希的资源长缓存：玩家刷新一下就能拿到新版。
"""

import argparse
import datetime
import os
import re
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION_FILE = os.path.join(ROOT, 'src', 'version.ts')
DIST = os.path.join(ROOT, 'dist')
RELEASE = os.path.join(ROOT, 'release')
TEMPLATES = os.path.join(ROOT, 'tools', 'release_files')
CHANGELOG = os.path.join(ROOT, 'CHANGELOG.md')
PKG_TITLE = '田野里的小白花'

# 已经压过的格式再压一遍只是浪费时间
STORE_EXT = {'.webp', '.png', '.jpg', '.jpeg', '.mp3', '.ogg', '.zip'}


def log(msg):
    print(msg, flush=True)


def fail(msg, code=1):
    print('\n[发版失败] ' + msg, flush=True)
    sys.exit(code)


# ------------------------------------------------------------------ #
# 版本号
# ------------------------------------------------------------------ #

def read_version():
    src = open(VERSION_FILE, encoding='utf-8').read()
    m = re.search(r"APP_VERSION\s*=\s*'([^']+)'", src)
    d = re.search(r"BUILD_DATE\s*=\s*'([^']+)'", src)
    if not m:
        fail('src/version.ts 里找不到 APP_VERSION')
    return m.group(1), (d.group(1) if d else ''), src


def bump_version(cur, kind):
    parts = [int(x) for x in cur.split('.')]
    while len(parts) < 3:
        parts.append(0)
    major, minor, patch = parts[0], parts[1], parts[2]
    if kind == 'major':
        major, minor, patch = major + 1, 0, 0
    elif kind == 'minor':
        minor, patch = minor + 1, 0
    elif kind == 'patch':
        patch += 1
    return '%d.%d.%d' % (major, minor, patch)


def write_version(version, date):
    src = open(VERSION_FILE, encoding='utf-8').read()
    src = re.sub(r"(APP_VERSION\s*=\s*')[^']+(')", r"\g<1>" + version + r"\g<2>", src, count=1)
    src = re.sub(r"(BUILD_DATE\s*=\s*')[^']+(')", r"\g<1>" + date + r"\g<2>", src, count=1)
    open(VERSION_FILE, 'w', encoding='utf-8', newline='\n').write(src)


# ------------------------------------------------------------------ #
# 跑外部命令
# ------------------------------------------------------------------ #

def run(cmd, label):
    log('· %s ...' % label)
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True,
                       encoding='utf-8', errors='replace', shell=False)
    tail = (r.stdout or '').strip().split('\n')[-6:]
    if r.returncode != 0:
        log((r.stdout or '')[-2500:])
        log((r.stderr or '')[-1500:])
        fail('%s 失败（退出码 %d）' % (label, r.returncode))
    for line in tail:
        if line.strip():
            log('    ' + line.strip())


def npx_cmd():
    """Windows 上 npx 是 npx.cmd；subprocess 不带 shell 时必须给全名。"""
    if os.name == 'nt':
        for c in (r'C:\Program Files\nodejs\npx.cmd',
                  os.path.join(os.environ.get('ProgramFiles(x86)', ''), 'nodejs', 'npx.cmd')):
            if os.path.exists(c):
                return c
    return 'npx'


# ------------------------------------------------------------------ #
# 打包
# ------------------------------------------------------------------ #

def human_size(n):
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return '%.1f %s' % (n, unit)
        n /= 1024.0


def dir_size(path):
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            total += os.path.getsize(os.path.join(root, f))
    return total


def stage_package(version, date, notes):
    """把 dist/ 和启动脚本拼成一个能直接发人的目录。"""
    pkg_dir = os.path.join(RELEASE, '%s_v%s' % (PKG_TITLE, version))
    if os.path.isdir(pkg_dir):
        shutil.rmtree(pkg_dir)
    os.makedirs(pkg_dir, exist_ok=True)

    # 1) 游戏本体
    if not os.path.isdir(DIST):
        fail('dist/ 不存在 —— 先构建')
    for name in os.listdir(DIST):
        s = os.path.join(DIST, name)
        d = os.path.join(pkg_dir, name)
        if os.path.isdir(s):
            shutil.copytree(s, d)
        else:
            shutil.copy2(s, d)

    # 2) 启动脚本
    for name in ('server.py', 'server.mjs', 'play.cmd', 'play.sh'):
        src = os.path.join(TEMPLATES, name)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(pkg_dir, name))

    # 3) 说明
    tpl = os.path.join(TEMPLATES, 'README.txt.tpl')
    tpl_text = open(tpl, encoding='utf-8').read()

    def render(size_text):
        return (tpl_text
                .replace('{{VERSION}}', 'v' + version)
                .replace('{{DATE}}', date)
                .replace('{{SIZE}}', size_text)
                .replace('{{NOTES}}', notes if notes else '（这一版没有特别说明）'))

    # 体量要包含 README 本身，但 README 里又要写体量 —— 写两遍：第一遍占位，
    # 量出真实体积，第二遍把真实体积写进去（差值只有几 KB，不值得为它绕弯）。
    readme_path = os.path.join(pkg_dir, 'README.txt')
    # BOM：Windows 记事本靠它认 UTF-8
    with open(readme_path, 'w', encoding='utf-8-sig', newline='\r\n') as f:
        f.write(render('0 B'))
    for _ in range(2):
        size_text = human_size(dir_size(pkg_dir))
        with open(readme_path, 'w', encoding='utf-8-sig', newline='\r\n') as f:
            f.write(render(size_text))

    return pkg_dir


def make_zip(pkg_dir, version, date):
    zip_path = os.path.join(RELEASE, '%s_v%s_%s.zip' % (PKG_TITLE, version, date))
    if os.path.exists(zip_path):
        os.remove(zip_path)
    parent = os.path.dirname(pkg_dir)
    base = os.path.basename(pkg_dir)
    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as z:
        for root, _dirs, files in os.walk(pkg_dir):
            for f in files:
                full = os.path.join(root, f)
                rel = os.path.join(base, os.path.relpath(full, pkg_dir))
                ext = os.path.splitext(f)[1].lower()
                method = zipfile.ZIP_STORED if ext in STORE_EXT else zipfile.ZIP_DEFLATED
                z.write(full, rel.replace('\\', '/'), compress_type=method)
    return zip_path


def write_checksum(zip_path):
    """给 zip 配一个校验值文件。

    为什么要有：网盘、聊天软件（微信/QQ）传大文件时常把 zip **改坏**，
    玩家拿到的是一个坏包，却只会说"打不开"。有个校验值，双方一比就知道
    是包坏了还是机器的问题。
    """
    import hashlib
    h = hashlib.sha256()
    with open(zip_path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    digest = h.hexdigest()
    side = zip_path + '.sha256'
    with open(side, 'w', encoding='utf-8', newline='\n') as f:
        f.write('%s  %s\n' % (digest, os.path.basename(zip_path)))
    return side, digest


def update_changelog(version, date, notes):
    """在 CHANGELOG.md 顶部插一条。文件没有就新建。

    同版本重跑（改了说明、或只是重新打包）**替换**原来那条，
    不追加 —— 否则每次发版都会多出一条一模一样的记录。
    """
    header = '# 更新记录\n\n'
    entry = '## v%s · %s\n\n%s\n\n' % (version, date, notes if notes else '（未填写）')
    if os.path.exists(CHANGELOG):
        old = open(CHANGELOG, encoding='utf-8').read()
        if old.startswith('# 更新记录'):
            body = old[len('# 更新记录'):].lstrip('\n')
        else:
            body = old
    else:
        body = ''

    # 按 "## " 标题把正文拆成条目块，整块剔除同版本的旧条目
    blocks = re.split(r'(?m)^(?=## )', body)
    kept = [b for b in blocks if not re.match(r'## v%s\b' % re.escape(version), b.strip())]
    rest = ''.join(kept).strip('\n')

    with open(CHANGELOG, 'w', encoding='utf-8', newline='\n') as f:
        f.write(header + entry + (rest + '\n' if rest else ''))


# ------------------------------------------------------------------ #

def main():
    ap = argparse.ArgumentParser(description='《田野里的小白花》一键发版')
    ap.add_argument('--bump', choices=['patch', 'minor', 'major'], default='',
                    help='打包前递增版本号')
    ap.add_argument('--notes', default='', help='这一版改了什么（会写进 README 与更新记录）')
    ap.add_argument('--skip-tests', action='store_true', help='跳过校验与测试（不建议）')
    args = ap.parse_args()

    today = datetime.date.today().isoformat()
    version, _old_date, _src = read_version()

    if args.bump:
        version = bump_version(version, args.bump)
        write_version(version, today)
        log('版本号 → v%s' % version)
    else:
        write_version(version, today)
        log('版本号 v%s（不变）' % version)

    log('')
    if not args.skip_tests:
        run([npx_cmd(), 'tsx', 'tools/validate.ts'], '数据校验')
        run([npx_cmd(), 'vitest', 'run'], '回归测试')
        run([npx_cmd(), 'tsc', '--noEmit'], '类型检查')
    else:
        log('· 跳过校验与测试（--skip-tests）')

    run([npx_cmd(), 'vite', 'build'], '构建')

    log('')
    pkg_dir = stage_package(version, today, args.notes)
    zip_path = make_zip(pkg_dir, version, today)
    side_path, digest = write_checksum(zip_path)
    update_changelog(version, today, args.notes)

    log('')
    log('=' * 56)
    log('  发版完成')
    log('  版本   v%s  (%s)' % (version, today))
    log('  目录   %s' % os.path.relpath(pkg_dir, ROOT))
    log('  压缩包 %s  (%s)' % (os.path.relpath(zip_path, ROOT), human_size(os.path.getsize(zip_path))))
    log('  校验值 %s' % os.path.relpath(side_path, ROOT))
    log('         sha256 %s' % digest)
    log('  更新记录 CHANGELOG.md')
    log('=' * 56)
    log('')
    log('下一步：把那个 zip 发给别人（连同 .sha256 校验值文件一起发更稳）。')
    log('      或用 tools\\serve.cmd 起本地试玩。')
    log('如果发了公网地址，记得把新包重新部署一次（旧的地址不会自己更新）。')


if __name__ == '__main__':
    main()
