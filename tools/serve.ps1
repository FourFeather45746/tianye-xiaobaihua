# ---------------------------------------------------------------------------
# 试玩服务器（脱离会话运行）
#
# 为什么不用 npx vite preview 直接跑：那个进程绑在会话的后台任务上，
# 到 1 小时上限会被整个回收 —— 玩家正玩着服务器就没了。
# 这个脚本把它拉成独立进程，会话结束它还在。
#
# 用法：
#     powershell -File tools\serve.ps1                  起 5198
#     powershell -File tools\serve.ps1 5200             起别的端口
#     powershell -File tools\serve.ps1 5198 stop        停 5198
#     powershell -File tools\serve.ps1 stop             停 5198（默认端口）
#
# 也可以双击 tools\serve.cmd（它只是转发到这里）。
#
# 在脚本 / 工具里调用时要注意：子进程会继承调用方的 stdout 句柄，
# 调用方如果等管道结束就会挂住。要在自动化里安全调用，用这一层包一层：
#     Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','tools\serve.ps1','5198' -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $logErr
# 或者直接双击 serve.cmd。
#
# 【本文件必须存成 UTF-8 with BOM】
# PowerShell 5.1 的 -File 入口：没有 BOM 就按 ANSI(GBK) 解码，
# 中文注释会解出反引号（续行符），后面的行被吞进注释里，
# 症状是 "[ref] cannot be applied to a variable that does not exist"。
# 用别的编辑器改这个文件后，先确认 BOM 还在（首字节 EF BB BF）。
# ---------------------------------------------------------------------------
param(
    [Parameter(Position = 0)] [string] $Port = '5198',
    [Parameter(Position = 1)] [string] $Action = 'start'
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $root 'art\preview-server.log'

function Stop-Port([string] $p) {
    $conns = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        Write-Output ("port {0} was busy (pid {1}) - stopping it." -f $p, $c.OwningProcess)
        Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    }
}

if ($Action -eq 'stop') {
    Stop-Port $Port
    Write-Output ("port {0} stopped." -f $Port)
    exit 0
}

# 端口换算成数字，非法就直接报错
$num = 0
if (-not [int]::TryParse($Port, [ref] $num)) {
    Write-Error ("not a valid port: {0}" -f $Port)
    exit 2
}

Set-Location $root
Stop-Port $Port
New-Item -ItemType Directory -Force -Path (Join-Path $root 'art') | Out-Null

Write-Output ("starting preview server: http://127.0.0.1:{0}/" -f $Port)
Write-Output "this session ending will NOT stop the server."
Write-Output ("stop it with:  tools\serve.cmd {0} stop" -f $Port)
Write-Output ""

# 独立进程：Start-Process 不继承当前会话的句柄，父进程退出它也继续跑。
# 直接启动，不要绕 cmd /c —— 整条命令被引号包住时，
# cmd 里的 > 重定向不生效（会被当成字面量），命令实际跑不起来。
#
# 优先用「本地 node + 项目里的 vite 入口」：不依赖 PATH，
# powershell -File 的 PATH 跟交互式会话可能不一样。
# 退路才是 npx.cmd。
$nodeExe = $null
foreach ($cand in @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
)) {
    if ($cand -and (Test-Path $cand)) { $nodeExe = $cand; break }
}
if (-not $nodeExe) { $nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source }

$viteEntry = Join-Path $root 'node_modules\vite\bin\vite.js'
if ($nodeExe -and (Test-Path $viteEntry)) {
    Start-Process -FilePath $nodeExe `
        -ArgumentList $viteEntry, 'preview', '--port', $Port, '--strictPort', '--host', '127.0.0.1' `
        -WorkingDirectory $root `
        -WindowStyle Hidden `
        -RedirectStandardOutput $log `
        -RedirectStandardError "$log.err"
} else {
    $npm = (Get-Command npx.cmd -ErrorAction SilentlyContinue).Source
    if (-not $npm) {
        foreach ($cand in @(
            (Join-Path $env:ProgramFiles 'nodejs\npx.cmd'),
            (Join-Path ${env:ProgramFiles(x86)} 'nodejs\npx.cmd'),
            (Join-Path $env:LOCALAPPDATA 'npm\npx.cmd')
        )) {
            if ($cand -and (Test-Path $cand)) { $npm = $cand; break }
        }
    }
    if (-not $npm) { Write-Error 'no node.exe / npx.cmd found'; exit 2 }
    Start-Process -FilePath $npm `
        -ArgumentList 'vite', 'preview', '--port', $Port, '--strictPort', '--host', '127.0.0.1' `
        -WorkingDirectory $root `
        -WindowStyle Hidden `
        -RedirectStandardOutput $log `
        -RedirectStandardError "$log.err"
}

# 冷启动要等一会儿：轮询到能应答为止，最多 30 秒
$ok = $false
for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 2
    try {
        $r = Invoke-WebRequest -Uri ("http://127.0.0.1:{0}/" -f $Port) -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch {
        # 还没起来，继续等
    }
}

if ($ok) {
    Write-Output ("HTTP 200  http://127.0.0.1:{0}/" -f $Port)
} else {
    Write-Output ("the server did not answer within 30s - check {0}" -f $log)
}
Write-Output ("log: {0}" -f $log)
exit 0
