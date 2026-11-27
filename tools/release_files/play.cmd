@echo off
rem ============================================================
rem  Tian Ye Li De Xiao Bai Hua - local launcher (Windows)
rem  Double-click this file to start the game.
rem ============================================================
chcp 65001 >nul
cd /d "%~dp0"
setlocal

echo.
echo   The Small White Flowers in the Fields
echo   -------------------------------
echo   Starting the local server. A browser window will open.
echo   Keep this window open while playing.
echo   Close it (or press Ctrl+C) to quit.
echo.

where python >nul 2>nul
if %errorlevel%==0 (
  echo   [using Python]
  python server.py %*
  goto :end
)

where py >nul 2>nul
if %errorlevel%==0 (
  echo   [using Python launcher]
  py -3 server.py %*
  goto :end
)

where node >nul 2>nul
if %errorlevel%==0 (
  echo   [using Node.js]
  node server.mjs %*
  goto :end
)

echo.
echo   Neither Python nor Node.js was found on this computer.
echo.
echo   Please install ONE of these, then double-click this file again:
echo     - Python 3   https://www.python.org/downloads/   (tick "Add to PATH")
echo     - Node.js    https://nodejs.org/
echo.
echo   Or ask the person who gave you this folder for a web link instead.
echo.
pause

:end
endlocal
