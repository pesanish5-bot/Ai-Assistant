@echo off
title Ultron Agent Wall
node "%~dp0room.cjs" --shared-board --wall
if errorlevel 1 (
  echo The tmux wall could not open. Opening the plain room instead.
  node "%~dp0room.cjs" --shared-board
  if errorlevel 1 pause
)
