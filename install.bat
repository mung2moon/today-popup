@echo off
cd /d "%~dp0"
rem 시작프로그램 폴더에 today.vbs 바로가기를 만든다
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\today-popup.lnk'); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0today.vbs\"'; $s.WorkingDirectory='%~dp0'; $s.Save()"
echo 설치했습니다. 다음 로그인부터 뜹니다.
pause
