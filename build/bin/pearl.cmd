@echo off
rem Abre pastas e arquivos no Pearl Code: "pearl ." abre a pasta atual. Volta na hora, sem prender o terminal.
setlocal
set ELECTRON_RUN_AS_NODE=
set ELECTRON_NO_ATTACH_CONSOLE=1
start "" "%~dp0..\..\Pearl Code.exe" %*
