@echo off
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
echo [python 목록] > pyinfo.txt
py -0p >> pyinfo.txt 2>&1
where python >> pyinfo.txt 2>&1
set PY=
for %%V in (3.10 3.11 3.12 3.13 3.9) do (
  if not defined PY ( py -%%V -c "import pymysql, fastapi, lightgbm" >nul 2>&1 && set "PY=py -%%V" )
)
if not defined PY ( python -c "import pymysql, fastapi, lightgbm" >nul 2>&1 && set "PY=python" )
echo 선택된 파이썬: %PY% >> pyinfo.txt
if not defined PY ( echo 필요한 패키지가 깔린 파이썬을 못 찾음 >> pyinfo.txt & type pyinfo.txt & pause & exit /b )
cd ..
start "flood-sys AI engine" cmd /k %PY% api.py
cd dashboard
echo DB와 AI 엔진을 점검하는 중입니다. 최대 3분...
%PY% check_db.py > check_result.txt 2>&1
type pyinfo.txt
type check_result.txt
pause
