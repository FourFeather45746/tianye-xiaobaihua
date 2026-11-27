@echo off
REM ---------------------------------------------------------------------------
REM  Local playtest server - double click friendly wrapper.
REM  All the real work is in tools\serve.ps1 (Unicode paths, no cmd code page
REM  problems). -File passes the path through the Unicode API, so the Chinese
REM  folder name survives.
REM
REM  Usage:
REM      tools\serve.cmd                  start on 5198
REM      tools\serve.cmd 5200             start on another port
REM      tools\serve.cmd stop             stop 5198
REM      tools\serve.cmd 5200 stop        stop a server on another port
REM ---------------------------------------------------------------------------
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" %*
pause
