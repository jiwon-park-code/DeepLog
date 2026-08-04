# flood-sys/train_baseline.py

import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, confusion_matrix, roc_auc_score, average_precision_score
import lightgbm as lgb
import os
import joblib  # 💡 [추가] 모델 세이브를 위한 라이브러리

from db import get_connection

# 1. 완벽하게 정제된 데이터셋 로드 (MySQL: ml_ready_perfect)
print("📖 최종 정제 데이터셋 MySQL 조회 중... (346만 행이라 시간이 좀 걸릴 수 있음)")
conn = get_connection()
try:
    df = pd.read_sql("SELECT * FROM ml_ready_perfect", conn)
finally:
    conn.close()

# 2. 피처(X)와 타겟(Y) 정의
features = ['dem', 'slope', 'aspect', 'imperv', 'dist_waterway', 'rainfall']
target = 'is_flooded'

X = df[features]
y = df[target]

# 3. 데이터 분할 (훈련셋 80%, 검증셋 20%)
print("✂️ 훈련/테스트 데이터셋 분할 중...")
X_train, X_val, y_train, y_val = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

# 4. 클래스 불균형 방어벽 (scale_pos_weight 계산)
neg_count = (y_train == 0).sum()
pos_count = (y_train == 1).sum()
scale_weight = neg_count / pos_count
print(f"⚖️ 불균형 극복을 위한 가중치(scale_pos_weight) 계산값: {scale_weight:.2f}")

# 5. LightGBM 모델 정의 및 학습
print("🚀 LightGBM 침수 예측 모델 학습 시작... (약 1~2분 소요)")
model = lgb.LGBMClassifier(
    n_estimators=300,
    learning_rate=0.05,
    max_depth=7,
    num_leaves=63,
    scale_pos_weight=scale_weight,  # 클래스 불균형 완벽 방어!
    random_state=42,
    n_jobs=-1  # 모든 CPU 코어 동원해서 초고속 연산
)

model.fit(
    X_train, y_train,
    eval_set=[(X_val, y_val)],
    callbacks=[lgb.early_stopping(stopping_rounds=20, verbose=True)]
)

# 6. 모델 평가 및 성능 검증
print("\n🎯 모델 평가 진행 중...")
y_pred = model.predict(X_val)
y_pred_proba = model.predict_proba(X_val)[:, 1]

print("\n================ [ 모델 성능 성적표 ] ================")
print(classification_report(y_val, y_pred, target_names=['안전(0)', '침수(1)']))

roc_auc = roc_auc_score(y_val, y_pred_proba)
pr_auc = average_precision_score(y_val, y_pred_proba)
print(f"📈 ROC-AUC Score: {roc_auc:.4f} (1에 가까울수록 완벽)")
print(f"📊 PR-AUC Score (불균형 데이터 핵심 지표): {pr_auc:.4f}")
print("====================================================")

# 7. 변수 중요도 (Feature Importance) 출력
print("\n🌳 각 피처별 중요도 (Feature Importance):")
importance = pd.DataFrame({
    'Feature': features,
    'Importance': model.feature_importances_
}).sort_values(by='Importance', ascending=False)
print(importance)

# ==============================================================================
# 🚨 [중요 리스크 통제] 8. 학습된 고성능 AI 모델을 하드디스크에 영구 저장하기
# 베이스라인 모델은 별도 파일로 저장한다.
# 서빙용 모델(suji_lgb_model.pkl)은 train_model.py가 만든 공간 격리 학습 결과다.
model_save_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'suji_lgb_model_baseline.pkl')
joblib.dump(model, model_save_path)
print(f"\n💾 [저장 완료] 학습된 모델이 현재 폴더에 완벽히 세이브되었습니다:\n   📦 {os.path.abspath(model_save_path)}")
# ==============================================================================