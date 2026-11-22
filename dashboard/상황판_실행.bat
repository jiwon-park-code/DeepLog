@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PY=
for %%V in (3.10 3.11 3.12 3.13) do (
  if not defined PY ( py -%%V -c "import pymysql, fastapi, lightgbm" >nul 2>&1 && set "PY=py -%%V" )
)
if not defined PY set PY=python
cd ..
start "AI 침수 예측 엔진 (포트 3000)" cmd /k %PY% api.py
cd dashboard
echo AI 엔진이 격자를 읽는 동안 20초 기다립니다...
timeout /t 20 /nobreak >nul
start "상황판 (포트 5500)" cmd /k %PY% serve.py
