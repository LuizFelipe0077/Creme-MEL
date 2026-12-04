@echo off
setlocal
cd /d "%~dp0"
if exist "dist\Creme-e-Mel.html" goto :abrir
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Instale o Node.js 24 LTS para iniciar o cardapio.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci
  if errorlevel 1 goto :falhou
)
if not exist "dist\Creme-e-Mel.html" (
  call npm.cmd run build
  if errorlevel 1 goto :falhou
)
:abrir
start "" "%~dp0dist\Creme-e-Mel.html"
exit /b 0

:falhou
echo Nao foi possivel iniciar. Consulte o README.md nesta pasta.
pause
exit /b 1

