@echo off
title Solari Rocket.Chat 1-Click Updater
echo ====================================================
echo   SOLARI ROCKET.CHAT 1-CLICK DOCKER UPDATER
echo ====================================================
cd /d "C:\Users\zapan\.gemini\antigravity\brain\a05ef12b-7516-4261-9b6f-cbfaa5df86bd\scratch\rocketchat-docker"
echo Pulling latest Rocket.Chat image...
docker compose pull rocketchat
if errorlevel 1 (
  echo Pull failed!
  pause
  exit /b 1
)
echo Recreating Rocket.Chat container (MongoDB untouched)...
docker compose up -d --no-deps rocketchat
echo Done! Verifying https://chat.solaristaffing.net/api/info ...
timeout /t 15 /nobreak >nul
powershell -NoProfile -Command "(Invoke-RestMethod https://chat.solaristaffing.net/api/info).version"
pause
