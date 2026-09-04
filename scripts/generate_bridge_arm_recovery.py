#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从 Navicat 备份 SQL 中提取“桥臂熔断跳闸”前缀的规则链节点/边数据，
生成可直接在数据库执行的恢复 SQL（先删除当前节点边，再插入备份数据）。

用法：
    python znyw-rule-editor-web/scripts/generate_bridge_arm_recovery.py

输出：
    znyw-rule-editor-web/scripts/bridge_arm_recovery_YYYYMMDD_HHMMSS.sql
"""
import os
import re
import sys
from datetime import datetime
from pathlib import Path

# 备份 SQL 目录
BACKUP_DIR = Path(r"D:\user-dir\爱则慧\sql-files\local-release\line9\0701-2")

# 输出目录（放在项目 scripts 下）
OUTPUT_DIR = Path(__file__).parent

CHAIN_FILE = BACKUP_DIR / "center_rule_chain.sql"
NODE_FILE = BACKUP_DIR / "center_rule_node.sql"
EDGE_FILE = BACKUP_DIR / "center_rule_edge.sql"


def extract_chain_ids_and_names():
    """提取规则名称前缀为“桥臂熔断跳闸”的链 ID 和名称。"""
    chain_map = {}
    if not CHAIN_FILE.exists():
        print(f"找不到文件: {CHAIN_FILE}")
        sys.exit(1)
    with open(CHAIN_FILE, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line.startswith("INSERT INTO `center_rule_chain`"):
                continue
            if "桥臂熔断跳闸" not in line:
                continue
            # 解析 VALUES (id, 'rule_name', 'rule_code', ...)
            m = re.search(r"VALUES\s*\((\d+),\s*'([^']+)'", line)
            if m:
                cid = m.group(1)
                name = m.group(2)
                chain_map[cid] = name
    return chain_map


def extract_inserts_for_chain_ids(sql_file, chain_ids):
    """从 SQL 文件中提取包含指定 chain_id 的 INSERT 语句。"""
    inserts = {cid: [] for cid in chain_ids}
    if not sql_file.exists():
        print(f"找不到文件: {sql_file}")
        sys.exit(1)

    with open(sql_file, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line.startswith("INSERT INTO"):
                continue
            for cid in chain_ids:
                # chain_id 是 INSERT 中的第二个字段，用模式 , chain_id, 或 (chain_id, 匹配
                if re.search(rf"[,(]\s*{cid}\s*,", line):
                    inserts[cid].append(line)
                    break
    return inserts


def main():
    print("正在分析备份 SQL...")
    chain_map = extract_chain_ids_and_names()
    if not chain_map:
        print("未找到“桥臂熔断跳闸”前缀的规则链")
        sys.exit(0)

    print(f"找到 {len(chain_map)} 条规则链")
    chain_ids = list(chain_map.keys())

    node_inserts = extract_inserts_for_chain_ids(NODE_FILE, chain_ids)
    edge_inserts = extract_inserts_for_chain_ids(EDGE_FILE, chain_ids)

    # 统计每个链的节点/边数量
    print("\n备份中各链节点/边数量：")
    print(f"{'chain_id':<22} {'nodes':>8} {'edges':>8}  rule_name")
    for cid in chain_ids:
        print(f"{cid:<22} {len(node_inserts[cid]):>8} {len(edge_inserts[cid]):>8}  {chain_map[cid][:60]}")

    # 生成恢复 SQL
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    output_file = OUTPUT_DIR / f"bridge_arm_recovery_{timestamp}.sql"

    lines = []
    lines.append("-- ============================================================")
    lines.append("-- 桥臂熔断跳闸规则链恢复脚本")
    lines.append(f"-- 生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    lines.append(f"-- 来源备份: {BACKUP_DIR}")
    lines.append("-- 恢复范围: 规则名称前缀为“桥臂熔断跳闸”的所有规则链")
    lines.append("-- 恢复内容: center_rule_node / center_rule_edge")
    lines.append("-- 注意: 不会修改 center_rule_chain 主表")
    lines.append("-- ============================================================")
    lines.append("")
    lines.append("SET NAMES utf8mb4;")
    lines.append("SET FOREIGN_KEY_CHECKS = 0;")
    lines.append("")

    # 备份当前数据（可选，建议用户执行前自己再备份一次）
    lines.append("-- ---------------------------------------------------")
    lines.append("-- 第 0 步：备份当前受影响数据（建议先手动备份再执行）")
    lines.append("-- ---------------------------------------------------")
    lines.append("-- CREATE TABLE center_rule_node_bak_bridge AS")
    lines.append(f"-- SELECT * FROM center_rule_node WHERE chain_id IN ({','.join(chain_ids)});")
    lines.append("-- CREATE TABLE center_rule_edge_bak_bridge AS")
    lines.append(f"-- SELECT * FROM center_rule_edge WHERE chain_id IN ({','.join(chain_ids)});")
    lines.append("")

    # 删除当前数据
    lines.append("-- ---------------------------------------------------")
    lines.append("-- 第 1 步：删除当前数据库中这些链的节点和边")
    lines.append("-- ---------------------------------------------------")
    lines.append(f"DELETE FROM center_rule_node WHERE chain_id IN ({','.join(chain_ids)});")
    lines.append(f"DELETE FROM center_rule_edge WHERE chain_id IN ({','.join(chain_ids)});")
    lines.append("")

    # 插入备份节点
    lines.append("-- ---------------------------------------------------")
    lines.append("-- 第 2 步：插入备份节点")
    lines.append("-- ---------------------------------------------------")
    for cid in chain_ids:
        lines.append(f"-- 链 {cid}: {chain_map[cid]}")
        for insert in node_inserts[cid]:
            lines.append(insert)
        lines.append("")

    # 插入备份边
    lines.append("-- ---------------------------------------------------")
    lines.append("-- 第 3 步：插入备份边")
    lines.append("-- ---------------------------------------------------")
    for cid in chain_ids:
        lines.append(f"-- 链 {cid}: {chain_map[cid]}")
        for insert in edge_inserts[cid]:
            lines.append(insert)
        lines.append("")

    # 校验
    lines.append("-- ---------------------------------------------------")
    lines.append("-- 第 4 步：恢复后校验")
    lines.append("-- ---------------------------------------------------")
    lines.append(f"SELECT chain_id, COUNT(*) AS node_count FROM center_rule_node WHERE chain_id IN ({','.join(chain_ids)}) GROUP BY chain_id;")
    lines.append(f"SELECT chain_id, COUNT(*) AS edge_count FROM center_rule_edge WHERE chain_id IN ({','.join(chain_ids)}) GROUP BY chain_id;")
    lines.append("")
    lines.append("SET FOREIGN_KEY_CHECKS = 1;")

    with open(output_file, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"\n恢复脚本已生成: {output_file}")
    print(f"共恢复 {len(chain_ids)} 条规则链，{sum(len(v) for v in node_inserts.values())} 个节点，{sum(len(v) for v in edge_inserts.values())} 条边")


if __name__ == "__main__":
    main()
