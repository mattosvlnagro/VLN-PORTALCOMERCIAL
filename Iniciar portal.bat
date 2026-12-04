@echo off
rem Abre o Portal Comercial WK a partir DESTA pasta (local, fora do OneDrive)
cd /d "%~dp0"
title Portal Comercial WK - %cd%
echo.
echo Pasta do projeto: %cd%
echo.
if not exist "node_modules\leaflet" (
  echo Instalando dependencias...
  call npm install
)
call npm run dev
pause
