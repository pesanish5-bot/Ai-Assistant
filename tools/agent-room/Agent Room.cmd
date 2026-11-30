@echo off
title Ultron Agent Room
node "%~dp0room.cjs" %*
if errorlevel 1 pause
