@echo off
chcp 65001 >nul
cd /d "%~dp0"
title REPDIMAR - Puente del lector NFC

echo ============================================
echo   REPDIMAR - Puente del lector (ACR122U)
echo ============================================
echo.
echo IMPORTANTE (pagina publicada / otros PCs):
echo  - Este puente NO usa puerto COM.
echo  - Debe correr EN ESTE computador (local).
echo  - Deja ESTA ventana ABIERTA mientras uses NFC.
echo  - Luego abre la pagina NFC publicada en Chrome/Edge.
echo.
echo Archivos necesarios en esta misma carpeta:
echo   iniciar-lector.bat
echo   lector-puente.js
echo   lector-puente.ps1
echo.

if not exist "%~dp0lector-puente.js" (
  echo [ERROR] Falta lector-puente.js en esta carpeta.
  pause
  exit /b 1
)
if not exist "%~dp0lector-puente.ps1" (
  echo [ERROR] Falta lector-puente.ps1 en esta carpeta.
  pause
  exit /b 1
)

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
echo Si Windows pregunta por red, elige "Permitir".
echo.
node lector-puente.js
echo.
echo El puente se detuvo. Si hubo error:
echo  1. Enchufa el ACR122U y espera a que Windows lo instale
echo  2. Cierra apps que usen el lector (ACS, NXP, etc.)
echo  3. Abre la pagina NFC en Chrome o Edge
echo  4. Vuelve a ejecutar este archivo
echo  5. NO uses "Conectar lector" por COM si falla el puerto:
echo     con el puente activo solo acerca la tarjeta
echo.
pause
