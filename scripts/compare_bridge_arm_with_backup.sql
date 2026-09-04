-- ============================================================
-- 桥臂熔断跳闸规则链：备份 vs 当前数据库 对比脚本
-- 用途：先确认当前数据库中这些链的节点/边数量，再决定是否执行恢复
-- ============================================================

SET NAMES utf8mb4;

-- 备份中的链 ID（来自 0701-2 备份）
SET @bridge_chain_ids = '2072149913495490561,2072151493166845953,2072154491259539458,2072155507602313218,2072156064467472385,2072156682712076289,2072157146836979714,2072157890843594753,2072158863884374018,2072160117775749122';

-- 方式：用临时表存放链 ID，方便 JOIN
DROP TEMPORARY TABLE IF EXISTS tmp_bridge_chain_ids;
CREATE TEMPORARY TABLE tmp_bridge_chain_ids (
    chain_id BIGINT PRIMARY KEY
);
INSERT INTO tmp_bridge_chain_ids VALUES
(2072149913495490561),
(2072151493166845953),
(2072154491259539458),
(2072155507602313218),
(2072156064467472385),
(2072156682712076289),
(2072157146836979714),
(2072157890843594753),
(2072158863884374018),
(2072160117775749122);

-- ---------------------------------------------------
-- 第 1 步：查看这些规则链在当前数据库中的基本信息
-- ---------------------------------------------------
SELECT c.id AS chain_id,
       c.rule_code,
       c.rule_name,
       c.chain_type,
       c.status,
       c.update_time
FROM center_rule_chain c
WHERE c.id IN (SELECT chain_id FROM tmp_bridge_chain_ids)
ORDER BY c.rule_code;

-- ---------------------------------------------------
-- 第 2 步：统计当前数据库中的节点数和边数
-- ---------------------------------------------------
SELECT t.chain_id,
       c.rule_code,
       c.rule_name,
       (SELECT COUNT(*) FROM center_rule_node n WHERE n.chain_id = t.chain_id) AS current_nodes,
       (SELECT COUNT(*) FROM center_rule_edge e WHERE e.chain_id = t.chain_id) AS current_edges
FROM tmp_bridge_chain_ids t
LEFT JOIN center_rule_chain c ON t.chain_id = c.id
ORDER BY c.rule_code;

-- ---------------------------------------------------
-- 第 3 步：显示备份中的期望数量（来自 0701-2 备份文件统计）
-- ---------------------------------------------------
-- 备份统计结果：
--   每条链期望 15 个节点、14 条边
--   若 current_nodes < 15 或 current_edges < 14，说明该链数据已丢失

-- ---------------------------------------------------
-- 第 4 步：查看当前孤儿边（边引用的节点不存在）
-- ---------------------------------------------------
SELECT e.chain_id,
       COUNT(*) AS orphan_edge_count
FROM center_rule_edge e
LEFT JOIN center_rule_node ns
       ON e.chain_id = ns.chain_id AND e.source_node_id = ns.node_id
LEFT JOIN center_rule_node nt
       ON e.chain_id = nt.chain_id AND e.target_node_id = nt.node_id
WHERE e.chain_id IN (SELECT chain_id FROM tmp_bridge_chain_ids)
  AND (ns.id IS NULL OR nt.id IS NULL)
GROUP BY e.chain_id
ORDER BY e.chain_id;

-- ---------------------------------------------------
-- 第 5 步：查看当前节点缺失明细（哪些 node_id 在边中存在但在节点表中缺失）
-- ---------------------------------------------------
SELECT DISTINCT e.chain_id,
       e.source_node_id AS missing_node_id,
       'source' AS missing_from
FROM center_rule_edge e
LEFT JOIN center_rule_node n
       ON e.chain_id = n.chain_id AND e.source_node_id = n.node_id
WHERE e.chain_id IN (SELECT chain_id FROM tmp_bridge_chain_ids)
  AND n.id IS NULL
UNION
SELECT DISTINCT e.chain_id,
       e.target_node_id,
       'target'
FROM center_rule_edge e
LEFT JOIN center_rule_node n
       ON e.chain_id = n.chain_id AND e.target_node_id = n.node_id
WHERE e.chain_id IN (SELECT chain_id FROM tmp_bridge_chain_ids)
  AND n.id IS NULL
ORDER BY chain_id, missing_node_id;

DROP TEMPORARY TABLE IF EXISTS tmp_bridge_chain_ids;
