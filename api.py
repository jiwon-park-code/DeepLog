# flood-sys/api.py
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import pandas as pd
import numpy as np
import joblib
import os
from collections import OrderedDict
from pyproj import Transformer

from db import get_connection

app = FastAPI(title="수지구 침수 예측 AI 엔진")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, 'suji_lgb_model.pkl')
FEATURE_COLS = ['dem', 'slope', 'aspect', 'imperv', 'dist_waterway']


def load_grid_features() -> pd.DataFrame:
    conn = get_connection()
    try:
        query = "SELECT x_coord, y_coord, dem, slope, aspect, imperv, dist_waterway FROM grid_features"
        return pd.read_sql(query, conn)
    finally:
        conn.close()


print("📖 [AI Engine] 모델 로딩 및 MySQL 격자 데이터셋 조회 중...")
model = joblib.load(MODEL_PATH)
df_base = load_grid_features()

proj_transformer = Transformer.from_crs("epsg:5186", "epsg:4326", always_xy=True)
print("🌍 [AI Engine] 격자 데이터 위경도 변환 중...")
lons, lats = proj_transformer.transform(df_base['x_coord'].values, df_base['y_coord'].values)

# 💡 [최적화 1] numpy 배열로 미리 뽑아둠 → 요청마다 pandas 오버헤드 없음
LAT = np.asarray(lats, dtype=np.float64)
LNG = np.asarray(lons, dtype=np.float64)
X_BASE = df_base[FEATURE_COLS].to_numpy(dtype=np.float32)
N = len(LAT)
print(f"✅ [AI Engine] 좌표 캐싱 완료 ({N:,}개 격자). 예측 준비 완료.")

# 💡 [최적화 2 - 핵심] 강우량별 전체 격자 예측 결과 캐시.
# 지형 피처는 고정이고 요청마다 변하는 건 rainfall 하나뿐이므로,
# 같은 강우량이면 predict_proba를 다시 돌릴 필요가 전혀 없음.
# → 줌/이동할 때마다 모델 추론 0회, 순수 numpy 필터만 수행 (수 ms).
# 캐시 1개당 약 3.5MB(float32)라 메모리 부담 없음.
_proba_cache: "OrderedDict[float, np.ndarray]" = OrderedDict()
_CACHE_MAX = 40

def get_proba(rainfall: float) -> np.ndarray:
    key = round(float(rainfall), 1)
    if key in _proba_cache:
        _proba_cache.move_to_end(key)
        return _proba_cache[key]

    print(f"🧠 [AI Engine] 강우량 {key}mm 전체 격자 예측 (최초 1회, 이후 캐시)...")
    X = pd.DataFrame(X_BASE, columns=FEATURE_COLS)
    X['rainfall'] = key
    proba = model.predict_proba(X)[:, 1].astype(np.float32)

    _proba_cache[key] = proba
    if len(_proba_cache) > _CACHE_MAX:
        _proba_cache.popitem(last=False)  # LRU 제거
    return proba


# 💡 서버 시작 직후 기본 강우량(100mm)을 백그라운드에서 미리 예측해 캐시에 적재.
# → 사용자가 처음 버튼을 눌렀을 때의 1~2초 대기도 제거.
import threading, time as _time

def _warmup():
    t0 = _time.time()
    get_proba(100.0)
    print(f"🔥 [AI Engine] 워밍업 완료 (100mm, {_time.time()-t0:.1f}초)")

threading.Thread(target=_warmup, daemon=True).start()


class PredictRequest(BaseModel):
    rainfall: float
    threshold: float = 0.5
    min_lat: float = 37.30
    max_lat: float = 37.36
    min_lng: float = 127.05
    max_lng: float = 127.15
    # 프론트로 보낼 최대 격자 수.
    # ⚠️ 기본값을 800으로 낮춰둠: 구버전(Rectangle 방식) index.html이 캐시로 남아있어도
    # 3000개를 받아 렉이 걸리는 사고를 방지. 신버전 프론트는 명시적으로 3000을 보냄.
    max_cells: int = 800


@app.post("/predict")
def predict_flooding(req: PredictRequest):
    try:
        proba = get_proba(req.rainfall)

        # 💡 [최적화 3] bbox + 임계값 필터를 numpy 마스크 한 번에 처리
        mask = (
            (LAT >= req.min_lat) & (LAT <= req.max_lat) &
            (LNG >= req.min_lng) & (LNG <= req.max_lng) &
            (proba >= req.threshold)
        )
        idx = np.flatnonzero(mask)
        total_risk_count = int(idx.size)

        if total_risk_count == 0:
            return {"status": "success", "total_count": 0, "count": 0, "results": []}

        # 💡 [최적화 4] 전체 정렬 대신 argpartition으로 상위 k개만 선별 (O(n))
        k = min(req.max_cells, total_risk_count)
        if total_risk_count > k:
            top = np.argpartition(proba[idx], -k)[-k:]
            idx = idx[top]

        # 💡 [최적화 5] iterrows 제거 → 벡터화된 리스트 생성
        results = [
            {"lat": round(float(la), 6), "lng": round(float(ln), 6), "proba": round(float(p), 4)}
            for la, ln, p in zip(LAT[idx], LNG[idx], proba[idx])
        ]

        return {
            "status": "success",
            "total_count": total_risk_count,
            "count": len(results),
            "results": results,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


if os.path.exists(os.path.join(BASE_DIR, 'public')):
    app.mount("/", StaticFiles(directory=os.path.join(BASE_DIR, 'public'), html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=3000)