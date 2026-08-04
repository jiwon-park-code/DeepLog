import os

import pandas as pd
import numpy as np
import lightgbm as lgb
from sklearn.metrics import classification_report, roc_auc_score, recall_score, accuracy_score, confusion_matrix
from lightgbm import early_stopping, log_evaluation
import joblib

from db import get_connection

# =====================================================================
# [설정 및 데이터 경로 정의]
# =====================================================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_SAVE_PATH = os.path.join(BASE_DIR, "suji_lgb_model.pkl")  # api.py가 그대로 읽어가는 경로

print("📖 [Step 1] 공간 격리 분할 완료된 Clean 데이터셋 MySQL(ml_split) 조회 중...")
conn = get_connection()
try:
    train_df = pd.read_sql("SELECT * FROM ml_split WHERE split = 'train'", conn)
    val_df = pd.read_sql("SELECT * FROM ml_split WHERE split = 'val'", conn)
    test_df = pd.read_sql("SELECT * FROM ml_split WHERE split = 'test'", conn)
finally:
    conn.close()

if len(train_df) == 0 or len(val_df) == 0 or len(test_df) == 0:
    raise RuntimeError("❌ ml_split 테이블이 비어 있습니다. 공간 분할 파이프라인(spatial_split.py)을 먼저 실행해 주세요.")

print(f"📊 학습셋 크기: {len(train_df):,}개 | 검증셋 크기: {len(val_df):,}개 | 테스트셋 크기: {len(test_df):,}개")

# =====================================================================
# ⚙️ [Step 2] 학습용 Feature 및 Target 분리
# =====================================================================
# api.py의 예측 인풋 규격과 100% 일치시킵니다.
FEATURES = ['dem', 'slope', 'aspect', 'imperv', 'dist_waterway', 'rainfall']
TARGET = 'is_flooded'

X_train = train_df[FEATURES]
y_train = train_df[TARGET]

X_val = val_df[FEATURES]
y_val = val_df[TARGET]

X_test = test_df[FEATURES]
y_test = test_df[TARGET]

# =====================================================================
# 🚨 [Step 3] 학습 데이터셋 기반 최적의 수학적 가중치 계산 (scale_pos_weight)
# =====================================================================
# 비침수 격자 수 / 침수 격자 수
num_neg = (y_train == 0).sum()
num_pos = (y_train == 1).sum()
calculated_scale_weight = num_neg / num_pos

print("\n⚖️ [Step 3] 실제 학습용 데이터 기준 클래스 비율 확인:")
print(f" • 비침수 격자(0): {num_neg:,}개 | 침수 격자(1): {num_pos:,}개")
print(f" ➔ 수학적으로 유도된 침수 패널티 가중치(scale_pos_weight): {calculated_scale_weight:.2f}")

# =====================================================================
# 🤖 [Step 4] LightGBM 모델 하이퍼파라미터 정의 및 조율
# =====================================================================
print("\n🤖 [Step 4] 공간 무결성 수호형 LightGBM 분류기 모델 빌드 중...")

# 극심한 불균형 및 오버헤드 붕괴를 제어하기 위한 수동 파라미터 조율
lgb_params = {
    'objective': 'binary',
    'metric': 'auc',
    'boosting_type': 'gbdt',
    'learning_rate': 0.05,
    'n_estimators': 1500,               # Early stopping이 끊어줄 수 있는 충분한 트리 개수
    'scale_pos_weight': calculated_scale_weight, # 정교하게 계산된 패널티 가중치 투입!
    'max_depth': 6,                     # 공간 데이터 과적합 방지를 위해 제한적 트리 깊이 설정
    'num_leaves': 31,                   # 2^max_depth 미만으로 리프 조율하여 정교함 확보
    'min_data_in_leaf': 100,            # 도엽 경계 Sliver격자 과적합 방어
    'feature_fraction': 0.8,            # 변수 무작위 추출을 통한 오버피팅 예방
    'random_state': 42,
    'n_jobs': -1                        # 가용 CPU 올코어 사용 고속화
}

model = lgb.LGBMClassifier(**lgb_params)

# =====================================================================
# ⚡ [Step 5] 조기 종료(Early Stopping) 기반 정밀 지도 학습 시작
# =====================================================================
print("🚀 [Step 5] 시공간 격리 교차 검증 및 학습 시작...")

# 훈련 및 검증 데이터 동시 바인딩하여 훈련 시작
model.fit(
    X_train, y_train,
    eval_set=[(X_val, y_val)],
    eval_metric='auc',
    callbacks=[
        early_stopping(stopping_rounds=50, verbose=True), # 50에폭 동안 Val AUC가 안 오르면 즉시 멈춤
        log_evaluation(period=50)                         # 50번 학습 마다 스코어 기록 출력
    ]
)

print("✅ 모델 학습 완벽 완료!")

# =====================================================================
# 🎯 [Step 6] "공간 격리된" 진짜 가혹한 최종 테스트셋 평가 (Generalization Power)
# =====================================================================
print("\n🎯 [Step 6] 한 번도 가본 적 없는 독립 공간(Test Set) 기준 최종 성적 검증 중...")

# 1. 예측 확률 및 클래스 연산
test_preds_proba = model.predict_proba(X_test)[:, 1]
test_preds = (test_preds_proba >= 0.5).astype(int)

# 2. 핵심 지표 계산
test_auc = roc_auc_score(y_test, test_preds_proba)
test_recall = recall_score(y_test, test_preds)
test_accuracy = accuracy_score(y_test, test_preds)

print("\n================== [ 최종 평가 성적표 (Test Set) ] ==================")
print(f" • 실제 가본 적 없는 동네에서의 침수 탐지 성공 정확도(Accuracy): {test_accuracy*100:.2f}%")
print(f" • [가장 핵심] 실제 침수 위험지를 놓치지 않는 재현율(Recall)  : {test_recall*100:.2f}%")
print(f" • 모델의 종합적인 판별 신뢰 정확도 (ROC-AUC Score)           : {test_auc:.4f}")
print("=====================================================================")

print("\n📋 상세 분류 리포트:")
print(classification_report(y_test, test_preds, target_names=["비침수", "침수"]))

print("🧱 오차 행렬(Confusion Matrix):")
tn, fp, fn, tp = confusion_matrix(y_test, test_preds).ravel()
print(f"  - 진짜 안 침수된 곳 맞춤 (TN): {tn:,}개")
print(f"  - 침수 안 되었는데 예측함 (FP): {fp:,}개 (소량의 과대 예측은 방재 관점에서 안전)")
print(f"  - ★ 침수 지역을 놓쳐버림 (FN): {fn:,}개 (여기가 무조건 극소로 줄어야 합니다!)")
print(f"  - ★ 침수 지역 정밀 포착 (TP) : {tp:,}개")

# =====================================================================
# 💾 [Step 7] 신규 AI 바이너리 모델 파일 저장
# =====================================================================
print(f"\n💾 [Step 7] 서빙용 API가 즉각 읽어갈 수 있도록 모델 저장 중...")
joblib.dump(model, MODEL_SAVE_PATH)
print(f"🎉 [대성공] 신규 공간 격리 학습 완료된 가중치 모델이 저장되었습니다: {MODEL_SAVE_PATH}")