@echo off
rem Abre o painel com dois cliques. Procura um Python 3.8 ou mais novo e deixa a janela aberta em caso de erro.
setlocal
chcp 65001 >nul
title Painel do Musegotchi
cd /d "%~dp0"
set "PY="
set "TESTE=import sys; sys.exit(sys.version_info < (3, 8))"
py -3 -c "%TESTE%" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "%TESTE%" >nul 2>nul && set "PY=python"
if not defined PY goto sem_python
%PY% -I -B -X utf8 servidor.py %*
if errorlevel 1 goto falhou
goto fim

:sem_python
echo Não encontrei o Python 3.8 ou mais novo neste computador.
echo.
echo 1. Baixe em https://www.python.org/downloads/
echo 2. Na instalação, marque "Add python.exe to PATH".
echo 3. Abra este arquivo de novo.
echo.
pause
exit /b 1

:falhou
echo.
echo O painel não abriu. Leia a mensagem acima.
echo.
pause
exit /b 1

:fim
endlocal
