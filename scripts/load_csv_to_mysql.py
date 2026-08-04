"""
CSV -> MySQL seed 스크립트.

flood-sys 프로젝트가 원래 CSV로 들고 있던 데이터셋들을 MySQL(flood_sys DB)에
재현 가능하게 적재한다. 원본 CSV 파일들은 .gitignore로 저장소에는 커밋하지
않으므로, 이 스크립트가 "CSV -> DB" 적재 과정의 유일한 기록이자 재현 수단이다.

사용법:
    python scripts/load_csv_to_mysql.py

전제조건:
    - 프로젝트 루트에 .env (DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME) 존재
    - 프로젝트 루트에 원본 CSV 5개가 존재
      (suji_ml_features.csv, suji_ml_ready_perfect.csv,
       suji_ml_train_clean.csv, suji_ml_val_clean.csv, suji_ml_test_clean.csv)
"""
import os
import sys
import time

import pandas as pd
import pymysql

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)

from db import DB_CONFIG, get_connection, recreate_ml_split_table, insert_ml_split  # noqa: E402

CHUNK_SIZE = 20_000


def ensure_database():
    conn = pymysql.connect(host=DB_CONFIG["host"], port=DB_CONFIG["port"], user=DB_CONFIG["user"], password=DB_CONFIG["password"])
    try:
        with conn.cursor() as cur:
            cur.execute(f"CREATE DATABASE IF NOT EXISTS `{DB_CONFIG['database']}` CHARACTER SET utf8mb4")
        conn.commit()
    finally:
        conn.close()


def load_grid_features(conn):
    csv_path = os.path.join(BASE_DIR, "suji_ml_features.csv")
    print(f"[grid_features] {csv_path} 적재 중...")

    with conn.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS grid_features")
        cur.execute(
            """
            CREATE TABLE grid_features (
                id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
                x_coord DOUBLE NOT NULL,
                y_coord DOUBLE NOT NULL,
                dem FLOAT NOT NULL,
                slope FLOAT NOT NULL,
                aspect FLOAT NOT NULL,
                imperv FLOAT NOT NULL,
                dist_waterway FLOAT NOT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """
        )
    conn.commit()

    cols = ["x_coord", "y_coord", "dem", "slope", "aspect", "imperv", "dist_waterway"]
    insert_sql = f"INSERT INTO grid_features ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})"

    total = 0
    t0 = time.time()
    with conn.cursor() as cur:
        for chunk in pd.read_csv(csv_path, chunksize=CHUNK_SIZE):
            cur.executemany(insert_sql, chunk[cols].values.tolist())
            total += len(chunk)
    conn.commit()
    print(f"[grid_features] 완료: {total:,}행 ({time.time() - t0:.1f}s)")


def load_ml_ready_perfect(conn):
    csv_path = os.path.join(BASE_DIR, "suji_ml_ready_perfect.csv")
    print(f"[ml_ready_perfect] {csv_path} 적재 중... (수백만 행, 시간이 걸릴 수 있음)")

    with conn.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS ml_ready_perfect")
        cur.execute(
            """
            CREATE TABLE ml_ready_perfect (
                id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
                x_coord DOUBLE NOT NULL,
                y_coord DOUBLE NOT NULL,
                dem FLOAT NOT NULL,
                slope FLOAT NOT NULL,
                aspect FLOAT NOT NULL,
                imperv FLOAT NOT NULL,
                dist_waterway FLOAT NOT NULL,
                rainfall FLOAT NOT NULL,
                is_flooded TINYINT NOT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """
        )
    conn.commit()

    cols = ["x_coord", "y_coord", "dem", "slope", "aspect", "imperv", "dist_waterway", "rainfall", "is_flooded"]
    insert_sql = f"INSERT INTO ml_ready_perfect ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})"

    total = 0
    t0 = time.time()
    with conn.cursor() as cur:
        for chunk in pd.read_csv(csv_path, chunksize=CHUNK_SIZE):
            cur.executemany(insert_sql, chunk[cols].values.tolist())
            total += len(chunk)
            conn.commit()
    print(f"[ml_ready_perfect] 완료: {total:,}행 ({time.time() - t0:.1f}s)")


def load_ml_split(conn):
    print("[ml_split] train/val/test clean 데이터셋 적재 중...")
    recreate_ml_split_table(conn)

    splits = {
        "train": os.path.join(BASE_DIR, "suji_ml_train_clean.csv"),
        "val": os.path.join(BASE_DIR, "suji_ml_val_clean.csv"),
        "test": os.path.join(BASE_DIR, "suji_ml_test_clean.csv"),
    }

    total = 0
    t0 = time.time()
    for split_name, csv_path in splits.items():
        for chunk in pd.read_csv(csv_path, chunksize=CHUNK_SIZE):
            insert_ml_split(conn, chunk, split_name)
            total += len(chunk)
        print(f"  - {split_name} 적재 완료")
    print(f"[ml_split] 완료: {total:,}행 ({time.time() - t0:.1f}s)")


def main():
    ensure_database()
    conn = get_connection()
    try:
        load_grid_features(conn)
        load_ml_ready_perfect(conn)
        load_ml_split(conn)
    finally:
        conn.close()
    print("\n모든 데이터셋이 MySQL로 적재되었습니다.")


if __name__ == "__main__":
    main()
