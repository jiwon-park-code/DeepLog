# 수지구 침수 위험 예측 시스템

용인시 수지구를 10m 격자로 나누고, 지형 특성과 강우량을 입력받아 격자별 침수 확률을
예측하는 시스템입니다. LightGBM 모델을 FastAPI로 서빙하고, 지도 위에 위험 격자를
실시간으로 표시합니다.

**사용 기술** · Python · FastAPI · LightGBM · MySQL · GeoPandas · pandas · NumPy · pyproj · 네이버 지도 API

---

## 이 프로젝트에서 가장 신경 쓴 것: 공간 데이터 누수 차단

지형 데이터는 인접 격자끼리 값이 거의 같습니다. 그래서 격자를 무작위로 train/test로
나누면 **바로 옆 격자가 학습셋과 테스트셋에 동시에 들어가고**, 모델은 사실상 답을 미리
본 상태로 평가받게 됩니다. 처음 만든 모델(`train_baseline.py`)이 검증셋에서 99%에
가까운 점수를 낸 것도 이 때문이었습니다.

이를 해결하기 위해 **공간 블록 단위 분할**을 적용했습니다.

1. 행정구역 SHP로 수지구 경계 바깥 격자를 잘라냄 (`GeoPandas` 공간 조인)
2. 좌표를 3000m × 2250m 블록으로 묶어 `spatial_block_id` 부여
3. `StratifiedGroupKFold`로 **블록이 통째로** train / val / test 중 한 곳에만 들어가도록 분할

결과적으로 테스트셋은 모델이 한 번도 본 적 없는 지역이 됩니다. `compare_models.py`를
실행하면 무작위 분할 모델(A)과 공간 격리 모델(B)을 동일한 독립 테스트셋에서 비교한
표가 출력됩니다.

그 밖에 다룬 문제:

- **클래스 불균형** — 침수 격자가 극소수라 `scale_pos_weight`를 비침수/침수 비율로
  계산해 적용. 방재 목적상 미탐(FN)이 오탐(FP)보다 훨씬 치명적이라 Recall을 주요
  지표로 삼았습니다.
- **추론 지연** — 지형 피처는 고정이고 요청마다 바뀌는 값은 강우량 하나뿐입니다.
  강우량별 전체 격자 예측 결과를 LRU 캐시(최대 40개)에 저장해, 지도를 확대·이동할 때는
  모델 추론 없이 NumPy 마스크 연산만 수행합니다. 서버 기동 시 기본값 100mm를
  백그라운드로 미리 예측해 첫 요청 대기도 없앴습니다.
- **좌표계** — 원본은 EPSG:5186(중부원점), 지도는 WGS84라 `pyproj`로 전체 격자를
  기동 시 한 번만 변환해 NumPy 배열로 캐싱합니다.

---

## 구조

```
flood-sys/
├── api.py                       # FastAPI 예측 서버 (+ 정적 프론트 서빙)
├── db.py                        # MySQL 커넥션 · ml_split 스키마 정의
├── scripts/
│   └── load_csv_to_mysql.py     # ① 원본 CSV -> MySQL 적재
├── spatial_split.py             # ② 경계 클리핑 + 공간 블록 분할 -> ml_split
├── train_baseline.py            # ③ 베이스라인 (무작위 분할, 비교용)
├── train_model.py               # ④ 공간 격리 학습 -> suji_lgb_model.pkl
├── compare_models.py            # ⑤ 두 모델 독립 테스트셋 성능 비교
├── public/index.html            # 지도 프론트엔드
├── boundary/                    # 행정구역 SHP (경기도 읍면동)
└── suji_lgb_model.pkl           # 서빙용 학습 완료 모델
```

### 피처

| 컬럼 | 설명 |
| --- | --- |
| `dem` | 표고 |
| `slope` | 경사도 |
| `aspect` | 사면 방향 |
| `imperv` | 불투수면 비율 |
| `dist_waterway` | 하천까지의 거리 |
| `rainfall` | 강우량 (mm) — 유일한 가변 입력 |

타깃은 `is_flooded` (침수 여부 0/1)입니다.

---

## 실행 방법

### 1. 환경 준비

```bash
pip install -r requirements.txt
cp .env.example .env   # Windows: copy .env.example .env
```

`.env`에 MySQL 접속 정보를 채웁니다.

```
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=본인_비밀번호
DB_NAME=flood_sys
```

### 2. 데이터 적재 및 학습 (선택)

학습된 `suji_lgb_model.pkl`이 저장소에 포함되어 있어, 예측 서버만 띄울 거라면
이 단계는 건너뛰어도 됩니다. 원본 CSV는 용량 문제로 커밋하지 않았습니다.

```bash
python scripts/load_csv_to_mysql.py   # CSV -> MySQL
python spatial_split.py               # 공간 블록 분할
python train_model.py                 # 모델 학습
python compare_models.py              # 성능 비교표 출력
```

### 3. 서버 실행

```bash
python api.py
```

`http://127.0.0.1:3000` 에서 지도 화면이 열립니다.

---

## API

### `POST /predict`

```json
{
  "rainfall": 100.0,
  "threshold": 0.5,
  "min_lat": 37.30, "max_lat": 37.36,
  "min_lng": 127.05, "max_lng": 127.15,
  "max_cells": 3000
}
```

응답은 임계값을 넘은 격자 중 확률 상위 `max_cells`개입니다.

```json
{
  "status": "success",
  "total_count": 4821,
  "count": 3000,
  "results": [{ "lat": 37.3241, "lng": 127.0982, "proba": 0.9312 }]
}
```

`total_count`는 조건을 만족하는 전체 격자 수, `count`는 실제 반환된 수입니다.
상위 k개 선별에는 전체 정렬 대신 `np.argpartition`을 사용합니다.

---

## 데이터 출처

- 행정구역 경계 : 국가공간정보포털 연속지적도 (`LSMD_ADM_SECT_UMD`)
- 지형 피처 : 국토지리정보원 수치표고모델 기반 가공
