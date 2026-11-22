"""
DB·예측 엔진 점검 스크립트 — 결과를 복사해서 Claude에게 보내주세요.
    cd flood-sys/dashboard
    python check_db.py
(비밀번호 등 접속 정보는 출력하지 않습니다)
"""
import os, sys, json, urllib.request
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

print("=" * 50)
print("1) MySQL 접속")
try:
    from db import get_connection, DB_CONFIG
    conn = get_connection()
    print(f"   OK  host={DB_CONFIG['host']} db={DB_CONFIG['database']}")
except Exception as e:
    print("   실패:", type(e).__name__, e)
    sys.exit(1)

cur = conn.cursor()
cur.execute("SHOW TABLES")
tables = [r[0] for r in cur.fetchall()]
print("\n2) 테이블과 행 수")
for t in tables:
    cur.execute(f"SELECT COUNT(*) FROM `{t}`")
    print(f"   {t:<25} {cur.fetchone()[0]:>12,}")

print("\n3) grid_features (api.py가 읽는 테이블)")
if "grid_features" not in tables:
    print("   없음 → api.py 실행 불가. 다른 테이블 이름으로 되어 있는지 위 목록 확인 필요")
else:
    cur.execute("SELECT MIN(x_coord), MAX(x_coord), MIN(y_coord), MAX(y_coord) FROM grid_features")
    x0, x1, y0, y1 = cur.fetchone()
    try:
        from pyproj import Transformer
        tr = Transformer.from_crs("epsg:5186", "epsg:4326", always_xy=True)
        lng0, lat0 = tr.transform(x0, y0); lng1, lat1 = tr.transform(x1, y1)
        print(f"   위도 {lat0:.4f} ~ {lat1:.4f}, 경도 {lng0:.4f} ~ {lng1:.4f}")
    except Exception as e:
        print("   좌표 변환 실패:", e)
    cur.execute("SHOW COLUMNS FROM grid_features")
    print("   컬럼:", ", ".join(r[0] for r in cur.fetchall()))
conn.close()

print("\n4) 예측 서버 (http://127.0.0.1:3000)")
def call(body):
    req = urllib.request.Request("http://127.0.0.1:3000/predict", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=120).read())
B = dict(min_lat=37.29, max_lat=37.37, min_lng=127.03, max_lng=127.13)
import time
for i in range(36):  # api.py가 격자를 다 읽을 때까지 최대 3분 대기
    try:
        urllib.request.urlopen("http://127.0.0.1:3000/docs", timeout=3); break
    except Exception:
        time.sleep(5)
try:
    for r in (80, 92, 108, 126, 148):
        a = call(dict(rainfall=r, threshold=0.5, max_cells=1, **B))["total_count"]
        h = call(dict(rainfall=r, threshold=0.8, max_cells=1, **B))["total_count"]
        print(f"   {r:>3}mm  50%이상 {a:>9,}격자 ({a*100/1e6:6.2f}km²)   80%이상 {h:>9,}격자")
except Exception as e:
    print("   연결 안 됨 — api.py를 켠 상태에서 다시 실행하면 단계 기준값을 맞출 수 있어요.", type(e).__name__)
print("=" * 50)
