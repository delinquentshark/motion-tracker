@echo off
title Motion Tracker
cd /d "%~dp0"
set "RUN="
node --version >nul 2>&1 && set "RUN=node server.js open"
if not defined RUN py -3 --version >nul 2>&1 && set "RUN=py -3 server.py open"
if not defined RUN python --version >nul 2>&1 && set "RUN=python server.py open"
if not defined RUN (
  echo Motion Tracker needs Node.js or Python to run on localhost, and neither was found.
  echo Install Node.js from https://nodejs.org and open this file again.
  pause
  exit /b 1
)
%RUN%
pause
