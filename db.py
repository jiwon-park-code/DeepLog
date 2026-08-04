# flood-sys/db.py
import os
import pymysql
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

DB_CONFIG = dict(
    host=os.environ["DB_HOST"],
    port=int(os.environ["DB_PORT"]),
    user=os.environ["DB_USER"],
    password=os.environ["DB_PASSWORD"],
    database=os.environ["DB_NAME"],
)


def get_connection():
    return pymysql.connect(**DB_CONFIG)


# ml_split 테이블은 spatial_split.py(공간 분할 파이프라인)와
# scripts/load_csv_to_mysql.py(CSV seed) 양쪽에서 동일한 형태로 채워지므로
# 스키마와 컬럼 매핑을 여기 한 곳에만 정의해 둔다.
ML_SPLIT_SCHEMA = """
    CREATE TABLE ml_split (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        x_coord DOUBLE NOT NULL,
        y_coord DOUBLE NOT NULL,
        dem FLOAT NOT NULL,
        slope FLOAT NOT NULL,
        aspect FLOAT NOT NULL,
        imperv FLOAT NOT NULL,
        dist_waterway FLOAT NOT NULL,
        rainfall FLOAT NOT NULL,
        is_flooded TINYINT NOT NULL,
        emd_cd VARCHAR(20),
        col_adm_se VARCHAR(20),
        emd_nm VARCHAR(100),
        sgg_oid VARCHAR(20),
        spatial_block_id VARCHAR(30),
        split ENUM('train', 'val', 'test') NOT NULL,
        INDEX idx_split (split)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
"""

ML_SPLIT_SRC_COLS = [
    "x_coord", "y_coord", "dem", "slope", "aspect", "imperv", "dist_waterway",
    "rainfall", "is_flooded", "EMD_CD", "COL_ADM_SE", "EMD_NM", "SGG_OID", "spatial_block_id",
]
ML_SPLIT_DB_COLS = [
    "x_coord", "y_coord", "dem", "slope", "aspect", "imperv", "dist_waterway",
    "rainfall", "is_flooded", "emd_cd", "col_adm_se", "emd_nm", "sgg_oid", "spatial_block_id", "split",
]


def recreate_ml_split_table(conn):
    with conn.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS ml_split")
        cur.execute(ML_SPLIT_SCHEMA)
    conn.commit()


def insert_ml_split(conn, df, split_name):
    """df는 ML_SPLIT_SRC_COLS 컬럼을 모두 포함해야 한다."""
    insert_sql = f"INSERT INTO ml_split ({', '.join(ML_SPLIT_DB_COLS)}) VALUES ({', '.join(['%s'] * len(ML_SPLIT_DB_COLS))})"
    rows = [row + [split_name] for row in df[ML_SPLIT_SRC_COLS].values.tolist()]
    with conn.cursor() as cur:
        cur.executemany(insert_sql, rows)
    conn.commit()
