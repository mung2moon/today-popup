@echo off
cd /d "%~dp0"
rem 배포용 exe 를 만들고 시작프로그램에 바로가기를 둔다
call npm install --silent
call npm run tauri build
if errorlevel 1 ( echo 빌드 실패 & pause & exit /b 1 )
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\today-popup.lnk'); $s.TargetPath='%~dp0src-tauri\target\release\today-popup.exe'; $s.WorkingDirectory='%~dp0'; $s.Save()"
echo 설치했습니다. 다음 로그인부터 뜹니다.
pause
