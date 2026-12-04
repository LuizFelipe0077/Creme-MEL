@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Instale Node.js 24 LTS para iniciar a plataforma.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci
  if errorlevel 1 goto :falhou
)
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto :falhou
)
node scripts\iniciar.mjs
if errorlevel 1 goto :falhou
exit /b 0
:falhou
echo Consulte o README.md para conferir a instalacao.
pause
exit /b 1

