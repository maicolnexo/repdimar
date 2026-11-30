@echo off
chcp 65001 >nul
cd /d "%~dp0"
title REPDIMAR - Puente del lector NFC

echo ============================================
echo   REPDIMAR - Puente del lector (ACR122U)
echo ============================================
echo.
echo Este puente usa Windows (Smart Card), no necesita
echo puerto COM Virtual. Ideal en otros computadores.
echo.
echo Deja ESTA ventana abierta mientras uses NFC.html
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js en este PC.
  echo.
  echo Instala Node.js LTS desde https://nodejs.org
  echo Luego vuelve a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)

echo Node detectado. Iniciando puente en http://127.0.0.1:8791 ...
echo Si el antivirus bloquea, permite node.exe / PowerShell.
echo.
node lector-puente.js
echo.
echo El puente se detuvo. Si hubo error de puerto o lector:
echo  1. Enchufa el ACR122U y espera a que Windows lo instale
echo  2. Cierra apps que usen el lector (ACS, NXP, etc.)
echo  3. Abre nfc.html en Chrome o Edge
echo  4. Vuelve a ejecutar este archivo
echo.
pause
