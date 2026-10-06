@echo off
cd /d "%~dp0"
rem 배포용 exe 를 만들고, 로그인할 때와 잠금을 풀 때마다 켜지게 작업 스케줄러에 등록한다
rem (이미 떠 있으면 위젯이 바로 스스로 종료하므로, 밤사이 꺼져도 잠금을 풀면 다시 뜬다)
call npm install --silent
call npm run tauri build -- --no-bundle
if errorlevel 1 ( echo 빌드 실패 & pause & exit /b 1 )
powershell -NoProfile -Command "$exe='%~dp0src-tauri\target\release\today-popup.exe'; $u=$env:USERDOMAIN+'\'+$env:USERNAME; $c=Get-CimClass -Namespace root/Microsoft/Windows/TaskScheduler -ClassName MSFT_TaskSessionStateChangeTrigger; $unlock=New-CimInstance -CimClass $c -ClientOnly -Property @{StateChange=8;UserId=$u;Enabled=$true}; Register-ScheduledTask -TaskName 'today-popup' -Action (New-ScheduledTaskAction -Execute $exe -WorkingDirectory '%~dp0') -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $u),$unlock -Settings (New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0 -StartWhenAvailable) -Principal (New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Limited) -Force | Out-Null; Start-ScheduledTask -TaskName 'today-popup'"
rem 예전 방식(시작프로그램 바로가기)은 지운다
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\today-popup.lnk" >nul 2>&1
echo 설치했습니다. 로그인할 때와 잠금을 풀 때마다 켜집니다.
pause
