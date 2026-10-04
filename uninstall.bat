@echo off
cd /d "%~dp0"
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\today-popup.lnk"
echo 지웠습니다.
pause
