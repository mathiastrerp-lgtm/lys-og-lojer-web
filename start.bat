@echo off
rem Dobbeltklik paa denne fil for at starte hjemmesiden paa din egen computer.
cd /d "%~dp0"
title Lys og Lojer
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js er ikke installeret. Hent versionen "LTS" paa https://nodejs.org og proev igen.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Foerste gang: henter det, hjemmesiden skal bruge. Det tager et minut eller to.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Noget gik galt. Send teksten ovenfor til den, der hjaelper dig.
    pause
    exit /b 1
  )
)
echo.
echo Hjemmesiden starter paa http://localhost:3000
echo Administration: http://localhost:3000/admin  (adgangskode: admin)
echo Luk dette vindue for at stoppe hjemmesiden.
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000"
call npm run dev
pause
