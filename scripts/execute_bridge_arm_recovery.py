#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
直接连接数据库，备份并恢复“桥臂熔断跳闸”规则链的节点/边数据。

执行前会自动：
1. 连接 192.168.1.200:2881/azh_admin_cloud
2. 查询当前节点/边数量
3. 创建备份表
4. 执行恢复 SQL
5. 验证恢复结果
"""
import os
import re
import sys
from datetime import datetime
from pathlib import Path

import pymysql

# 数据库连接配置
DB_HOST = "192.168.1.200"
DB_PORT = 2881
DB_USER = "root@sys"
DB_PASSWORD = "root"
DB_NAME = "azh_admin_cloud"

# 需要恢复的链 ID
CHAIN_IDS = [
    2072149913495490561,
    2072151493166845953,
    2072154491259539458,
    2072155507602313218,
    2072156064467472385,
    2072156682712076289,
    2072157146836979714,
    2072157890843594753,
    2072158863884374018,
    2072160117775749122,
]

# 恢复 SQL 文件（由 generate_bridge_arm_recovery.py 生成）
RECOVERY_SQL_FILE = Path(r"D:\work-space\znyw\zc-gitlab\znyw-rule-editor-web\scripts\bridge_arm_recovery_20260702_160952.sql")


def connect():
    return pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        database=DB_NAME,
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        ssl_disabled=True,  # 禁用 SSL，适配 OceanBase
    )


def get_current_counts(conn):
    """查询当前数据库中各链的节点/边数量。"""
    with conn.cursor() as cur:
        placeholders = ",".join(["%s"] * len(CHAIN_IDS))

        cur.execute(
            f"""
            SELECT chain_id, COUNT(*) AS cnt
            FROM center_rule_node
            WHERE chain_id IN ({placeholders})
            GROUP BY chain_id
            """,
            CHAIN_IDS,
        )
        node_counts = {row["chain_id"]: row["cnt"] for row in cur.fetchall()}

        cur.execute(
            f"""
            SELECT chain_id, COUNT(*) AS cnt
            FROM center_rule_edge
            WHERE chain_id IN ({placeholders})
            GROUP BY chain_id
            """,
            CHAIN_IDS,
        )
        edge_counts = {row["chain_id"]: row["cnt"] for row in cur.fetchall()}

        return node_counts, edge_counts


def backup_current(conn):
    """备份当前数据到带时间戳的表。"""
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    node_bak = f"center_rule_node_bak_bridge_{timestamp}"
    edge_bak = f"center_rule_edge_bak_bridge_{timestamp}"

    placeholders = ",".join(["%s"] * len(CHAIN_IDS))

    with conn.cursor() as cur:
        print(f"正在备份当前数据到 {node_bak}, {edge_bak} ...")
        cur.execute(f"DROP TABLE IF EXISTS {node_bak}")
        cur.execute(f"DROP TABLE IF EXISTS {edge_bak}")
        cur.execute(
            f"""
            CREATE TABLE {node_bak} AS
            SELECT * FROM center_rule_node WHERE chain_id IN ({placeholders})
            """,
            CHAIN_IDS,
        )
        cur.execute(
            f"""
            CREATE TABLE {edge_bak} AS
            SELECT * FROM center_rule_edge WHERE chain_id IN ({placeholders})
            """,
            CHAIN_IDS,
        )
    conn.commit()
    print(f"备份完成：{node_bak} ({cur.rowcount} 行), {edge_bak} ({cur.rowcount} 行)")
    return node_bak, edge_bak


def execute_recovery_sql(conn, sql_file):
    """读取恢复 SQL 文件并执行（只执行 DELETE 和 INSERT）。"""
    if not sql_file.exists():
        print(f"找不到恢复 SQL 文件: {sql_file}")
        sys.exit(1)

    with open(sql_file, "r", encoding="utf-8") as f:
        content = f.read()

    # 拆分语句：按 ; 分割，过滤掉注释和空行
    raw_statements = content.split(";")
    statements = []
    for stmt in raw_statements:
        stmt = stmt.strip()
        if not stmt:
            continue
        # 去掉行内注释
        lines = []
        for line in stmt.split("\n"):
            line = line.strip()
            if line.startswith("--") or line.startswith("/*") or line.startswith("*/"):
                continue
            if line:
                lines.append(line)
        cleaned = "\n".join(lines).strip()
        if cleaned and (cleaned.upper().startswith("DELETE") or cleaned.upper().startswith("INSERT")):
            statements.append(cleaned)

    with conn.cursor() as cur:
        total = len(statements)
        for idx, stmt in enumerate(statements, 1):
            print(f"[{idx}/{total}] 执行: {stmt[:80]}...")
            cur.execute(stmt)
    conn.commit()
    print(f"恢复 SQL 执行完成，共 {total} 条语句")


def verify(conn):
    """验证恢复后的节点/边数量。"""
    placeholders = ",".join(["%s"] * len(CHAIN_IDS))
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT n.chain_id,
                   COUNT(DISTINCT n.id) AS node_count,
                   COUNT(DISTINCT e.id) AS edge_count
            FROM center_rule_node n
            LEFT JOIN center_rule_edge e
                   ON n.chain_id = e.chain_id
            WHERE n.chain_id IN ({placeholders})
            GROUP BY n.chain_id
            """,
            CHAIN_IDS,
        )
        rows = cur.fetchall()
        print("\n恢复后校验结果：")
        print(f"{'chain_id':<22} {'nodes':>8} {'edges':>8}")
        for row in rows:
            print(f"{row['chain_id']:<22} {row['node_count']:>8} {row['edge_count']:>8}")


def main():
    print("=" * 60)
    print("桥臂熔断跳闸规则链自动恢复")
    print("=" * 60)

    conn = None
    try:
        print(f"\n连接数据库 {DB_HOST}:{DB_PORT}/{DB_NAME} ...")
        conn = connect()
        print("连接成功")

        # 1. 查看当前数量
        print("\n当前数据库节点/边数量：")
        node_counts, edge_counts = get_current_counts(conn)
        print(f"{'chain_id':<22} {'nodes':>8} {'edges':>8}")
        for cid in CHAIN_IDS:
            print(f"{cid:<22} {node_counts.get(cid, 0):>8} {edge_counts.get(cid, 0):>8}")

        # 2. 备份
        node_bak, edge_bak = backup_current(conn)

        # 3. 执行恢复
        print(f"\n开始执行恢复 SQL: {RECOVERY_SQL_FILE}")
        execute_recovery_sql(conn, RECOVERY_SQL_FILE)

        # 4. 验证
        verify(conn)

        print("\n恢复完成，请刷新前端页面验证规则链是否完整。")

    except Exception as e:
        print(f"\n执行出错: {e}")
        if conn:
            conn.rollback()
            print("已回滚事务")
        raise
    finally:
        if conn:
            conn.close()


if __name__ == "__main__":
    main()
