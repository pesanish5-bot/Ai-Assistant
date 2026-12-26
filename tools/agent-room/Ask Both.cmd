@echo off
title Ask both: Claude and Astra
chcp 65001 >nul
node "%~dp0debate.cjs" %*
if errorlevel 1 pause
