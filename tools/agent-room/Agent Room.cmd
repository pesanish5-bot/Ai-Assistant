@echo off
title Bakshi Agent Room
node "%~dp0room.cjs" %*
if errorlevel 1 pause
