@echo off
cd /d "%~dp0"
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\today-popup.lnk"
taskkill /IM today-popup.exe /F >nul 2>&1
echo 지웠습니다.
pause
