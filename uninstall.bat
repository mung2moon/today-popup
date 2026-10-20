@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "Unregister-ScheduledTask -TaskName 'today-popup' -Confirm:$false -ErrorAction SilentlyContinue"
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\today-popup.lnk" >nul 2>&1
taskkill /IM today-popup.exe /F >nul 2>&1
echo 지웠습니다.
pause
