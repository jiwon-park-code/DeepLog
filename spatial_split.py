import pandas as pd
import numpy as np
import geopandas as gpd
from sklearn.model_selection import StratifiedGroupKFold
import os

from db import get_connection, recreate_ml_split_table, insert_ml_split

# =====================================================================
# [설정 및 데이터 경로 정의]
# =====================================================================
SHP_PATH = 'boundary/LSMD_ADM_SECT_UMD_41_202607.shp'

# 수지구 10자리 법정동 코드 -> 8자리 SHP 표준 코드 매핑
SUJI_LAW_CODES = [
    "41465000", "41465101", "41465102", "41465103",
    "41465104", "41465105", "41465106", "41465107"
]

print("📖 [Step 1] 346만 행 대용량 데이터셋 MySQL(ml_ready_perfect) 조회 중...")
conn = get_connection()
try:
    df_base = pd.read_sql("SELECT x_coord, y_coord, dem, slope, aspect, imperv, dist_waterway, rainfall, is_flooded FROM ml_ready_perfect", conn)
finally:
    conn.close()
print(f"✅ 원천 데이터 로드 완료. 격자수: {len(df_base):,}개")

# =====================================================================
# 🛠️ [Step 2] 경기도 SHP 파일 로드 및 수지구 법정동 코드 필터링
# =====================================================================
print("\n🌍 [Step 2] 행정구역 경계 SHP 파일 로드 및 수지구 코드 필터링 중...")
if not os.path.exists(SHP_PATH):
    raise FileNotFoundError(f"❌ SHP 파일을 찾을 수 없습니다. 경로를 확인해주세요: {SHP_PATH}")

shp_df = gpd.read_file(SHP_PATH)

code_col = None
for col in shp_df.columns:
    if col.upper() in ['EMD_CD', 'EMD_CODE', 'BJD_CD', 'ADM_CD', 'EMD_CD_STR']:
        code_col = col
        break

if code_col is None:
    possible_cols = [c for c in shp_df.columns if 'CD' in c.upper() or 'CODE' in c.upper()]
    if possible_cols:
        code_col = possible_cols[0]
        print(f"⚠️ [Warning] 표준 EMD_CD 컬럼을 찾지 못해 대체 컬럼 '{code_col}'을 탐색하여 사용합니다.")
    else:
        raise KeyError("❌ SHP 파일 내에서 행정구역 코드를 나타내는 컬럼(EMD_CD 등)을 찾을 수 없습니다.")

shp_df[code_col] = shp_df[code_col].astype(str)
suji_poly = shp_df[shp_df[code_col].isin(SUJI_LAW_CODES)].copy()

if len(suji_poly) == 0:
    raise ValueError("❌ 수지구 법정동 코드와 매칭되는 행정구역 폴리곤이 SHP 내에 존재하지 않습니다.")

print(f"✅ 수지구 하위 8개 법정동 폴리곤 필터 완료. (매칭된 구역 수: {len(suji_poly)}개)")

if suji_poly.crs is None or suji_poly.crs.to_string().lower() != 'epsg:5186':
    print(f"🔄 SHP 파일 좌표계가 EPSG:5186이 아닙니다. 자동으로 KGD2002/Central Belt(EPSG:5186)로 재투영합니다.")
    suji_poly = suji_poly.to_crs("epsg:5186")

# =====================================================================
# ✂️ [Step 3] 수지구 경계선 안쪽 격자만 고속 공간 필터링 (Clipping)
# =====================================================================
print("\n✂️ [Step 3] GeoPandas Spatial Index 기반 수지구 내부 격자 슬라이싱 중...")
gdf_grids = gpd.GeoDataFrame(
    df_base, 
    geometry=gpd.points_from_xy(df_base['x_coord'], df_base['y_coord']), 
    crs="epsg:5186"
)

df_clipped = gpd.sjoin(gdf_grids, suji_poly, how="inner", predicate="within")
df_clipped = df_clipped.drop(columns=['geometry', 'index_right'])
print(f"✅ 수지구 외곽 오염 격자 제거 완료. (정제 전: {len(df_base):,}개 -> 정제 후: {len(df_clipped):,}개)")

# =====================================================================
# 🌍 [Step 4] 다이어트된 격자에 대해서만 수학적 도엽 ID(spatial_block_id) 부여
# =====================================================================
BLOCK_WIDTH = 3000.0   
BLOCK_HEIGHT = 2250.0  

print("\n🧱 [Step 4] 정제된 격자 대상 좌표 기반 수학적 도엽(Block) 인덱싱 수행 중...")
df_clipped['block_col'] = np.floor(df_clipped['x_coord'] / BLOCK_WIDTH).astype(int)
df_clipped['block_row'] = np.floor(df_clipped['y_coord'] / BLOCK_HEIGHT).astype(int)
df_clipped['spatial_block_id'] = df_clipped['block_col'].astype(str) + "_" + df_clipped['block_row'].astype(str)
df_clipped.drop(columns=['block_col', 'block_row'], inplace=True)

# =====================================================================
# 🚨 [Step 5] 리스크 방어: 조각난 극소 경계 블록 및 무양성 블록 검증
# =====================================================================
print("\n📊 [Step 5] 생성된 공간 블록(도엽)별 침수(Y=1) 분포 통계 분석 중...")
block_stats = df_clipped.groupby('spatial_block_id').agg(
    total_grids=('is_flooded', 'count'),
    flooded_grids=('is_flooded', 'sum')
).reset_index()

block_stats['flooded_ratio(%)'] = (block_stats['flooded_grids'] / block_stats['total_grids']) * 100
print(block_stats.to_string(index=False))

MIN_GRID_LIMIT = 500
invalid_blocks = block_stats[
    (block_stats['total_grids'] < MIN_GRID_LIMIT) | 
    (block_stats['flooded_grids'] == 0)
]['spatial_block_id'].tolist()

if invalid_blocks:
    print(f"\n⚠️ [예외 탐지] 데이터 무결성 기준을 만족하지 못하는 극소/무양성 블록 탐지: {invalid_blocks}")
    print("👉 검증 데이터 편향 방지를 위해 해당 블록을 3분할 연산 대상에서 자동으로 제외합니다.")
    df_clean_split = df_clipped[~df_clipped['spatial_block_id'].isin(invalid_blocks)].copy()
else:
    df_clean_split = df_clipped.copy()

# =====================================================================
# ✂  [Step 6] Stratified Group K-Fold 공간 격리 분할 (동적 스케일 조율 적용)
# =====================================================================
print("\n✂️ [Step 6] 공간적 데이터 누수가 제어된 독립적 3분할 수행 중...")

# 수지구 마스킹으로 인해 살아남은 진짜 고위험 공간 그룹의 개수를 파악합니다.
unique_groups = df_clean_split['spatial_block_id'].nunique()
print(f"🎯 [Split Engine] 유효한 고위험 독립 공간 그룹 수: {unique_groups}개")

# ⚠️ [성능 수호 엔진 핵심] 남은 그룹 수에 맞춰 폴드 수를 동적으로 다운스케일링합니다.
# 그룹이 4개인 경우, 4-Fold를 통해 Test셋에 1개 그룹 배정, 남은 3개 그룹 중 3-Fold를 통해 Val셋에 1개 그룹 배정
n_splits_test = min(10, unique_groups)
n_splits_val = min(9, unique_groups - 1)

print(f"🔄 [Split Engine] 최적화된 동적 폴드 설정 적용 (1차 Test 분할: {n_splits_test}-Fold, 2차 Val 분할: {n_splits_val}-Fold)")

# 1차 분리 (Train_Val 과 Test 분리)
sgkf = StratifiedGroupKFold(n_splits=n_splits_test)
for train_val_idx, test_idx in sgkf.split(df_clean_split, df_clean_split['is_flooded'], groups=df_clean_split['spatial_block_id']):
    train_val_df = df_clean_split.iloc[train_val_idx].copy()
    test_df = df_clean_split.iloc[test_idx].copy()
    break

# 2차 분리 (Train과 Val 분리)
sgkf_val = StratifiedGroupKFold(n_splits=n_splits_val)
for train_idx, val_idx in sgkf_val.split(train_val_df, train_val_df['is_flooded'], groups=train_val_df['spatial_block_id']):
    train_df = train_val_df.iloc[train_idx].copy()
    val_df = train_val_df.iloc[val_idx].copy()
    break

# =====================================================================
# [최종 저장 및 완료 성적표]
# =====================================================================
print("\n==================== [ 최종 공간 분할 성적표 ] ====================")
print(f"📦 Train Set (공간 독립) : {len(train_df):,}개 격자행 | 침수 격자 수: {train_df['is_flooded'].sum():,}개 | 블록 수: {train_df['spatial_block_id'].nunique()}개")
print(f"📦 Val Set (공간 독립)   : {len(val_df):,}개 격자행 | 침수 격자 수: {val_df['is_flooded'].sum():,}개 | 블록 수: {val_df['spatial_block_id'].nunique()}개")
print(f"📦 Test Set (공간 독립)  : {len(test_df):,}개 격자행 | 침수 격자 수: {test_df['is_flooded'].sum():,}개 | 블록 수: {test_df['spatial_block_id'].nunique()}개")
print("====================================================================")

print("\n💾 [최종 저장] 분할 결과를 MySQL(ml_split) 테이블에 적재 중...")
conn = get_connection()
try:
    recreate_ml_split_table(conn)
    insert_ml_split(conn, train_df, 'train')
    insert_ml_split(conn, val_df, 'val')
    insert_ml_split(conn, test_df, 'test')
finally:
    conn.close()

print("\n🎉 [대성공] 법정동 마스킹 및 동적 폴드 층화 공간 분리가 MySQL(ml_split)에 안전하게 저장되었습니다!")