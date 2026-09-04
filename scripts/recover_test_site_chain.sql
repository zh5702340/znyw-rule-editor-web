-- ============================================================
-- 规则链节点恢复脚本：从历史执行快照恢复缺失节点/边
-- 适用场景：保存规则链后部分节点丢失（常见于前端保存时传了部分数据）
-- 恢复来源：center_rule_chain_execute_history.nodes_json / edges_json
-- 备份文件：znyw-rule-editor-web/scripts/nodeid_backup/backup_1782710093.sql
-- 注意事项：
--   1. 本脚本只恢复节点/边，不修改 center_rule_chain 主表
--   2. 执行前请先在业务低峰期备份相关表
--   3. 恢复后需在前端刷新规则链并人工核对画布
-- ============================================================

-- ---------------------------------------------------
-- 第 1 步：定位需要恢复的链（按规则名称模糊匹配）
-- ---------------------------------------------------
SET @target_rule_name = '测试-站点';

SELECT id AS chain_id,
       rule_code,
       rule_name,
       chain_type,
       line_code_path,
       sub_code_path,
       status,
       create_time,
       update_time
FROM center_rule_chain
WHERE del_flag = '0'
  AND (rule_name LIKE CONCAT('%', @target_rule_name, '%')
       OR rule_code LIKE CONCAT('%', @target_rule_name, '%'))
ORDER BY update_time DESC
LIMIT 10;

-- 从上一步结果中复制出正确的 chain_id，填到下面
-- SET @chain_id = 1234567890123456789;

-- ============================================================
-- 如果已经确认 chain_id，可删除上面的模糊查询，只执行下方脚本
-- ============================================================

-- ---------------------------------------------------
-- 第 2 步：查看该链当前节点/边统计与最近更新时间
-- ---------------------------------------------------
SELECT '当前节点数' AS item, COUNT(*) AS cnt
FROM center_rule_node
WHERE chain_id = @chain_id
UNION ALL
SELECT '当前边数', COUNT(*)
FROM center_rule_edge
WHERE chain_id = @chain_id;

-- 当前节点列表
SELECT id,
       node_id,
       node_type,
       node_name,
       sort,
       is_root_cause,
       is_power_failure_cause,
       is_start,
       create_time,
       update_time
FROM center_rule_node
WHERE chain_id = @chain_id
ORDER BY sort, id;

-- 当前边列表
SELECT id,
       source_node_id,
       target_node_id,
       label
FROM center_rule_edge
WHERE chain_id = @chain_id
ORDER BY id;

-- ---------------------------------------------------
-- 第 3 步：查找孤儿边（边引用的节点在节点表中不存在）
-- ---------------------------------------------------
SELECT e.id,
       e.source_node_id,
       e.target_node_id,
       e.label,
       CASE WHEN ns.id IS NULL THEN '源节点缺失' END AS source_missing,
       CASE WHEN nt.id IS NULL THEN '目标节点缺失' END AS target_missing
FROM center_rule_edge e
LEFT JOIN center_rule_node ns
       ON e.chain_id = ns.chain_id AND e.source_node_id = ns.node_id
LEFT JOIN center_rule_node nt
       ON e.chain_id = nt.chain_id AND e.target_node_id = nt.node_id
WHERE e.chain_id = @chain_id
  AND (ns.id IS NULL OR nt.id IS NULL);

-- ---------------------------------------------------
-- 第 4 步：查看执行历史快照（按时间倒序）
-- ---------------------------------------------------
SELECT id,
       chain_id,
       rule_code,
       rule_name,
       final_result,
       execute_time,
       JSON_LENGTH(nodes_json) AS node_count,
       JSON_LENGTH(edges_json) AS edge_count,
       LEFT(nodes_json, 200) AS nodes_json_preview
FROM center_rule_chain_execute_history
WHERE chain_id = @chain_id
  AND nodes_json IS NOT NULL
ORDER BY execute_time DESC
LIMIT 10;

-- 最近一次快照里包含的所有节点名称
SELECT h.id AS history_id,
       h.execute_time,
       jt.node_id,
       jt.node_name,
       jt.node_type
FROM center_rule_chain_execute_history h,
     JSON_TABLE(h.nodes_json, '$[*]' COLUMNS (
         node_id VARCHAR(64) PATH '$.nodeId',
         node_type VARCHAR(32) PATH '$.nodeType',
         node_name VARCHAR(200) PATH '$.nodeName'
     )) AS jt
WHERE h.chain_id = @chain_id
  AND h.nodes_json IS NOT NULL
  AND h.execute_time = (
      SELECT MAX(execute_time)
      FROM center_rule_chain_execute_history
      WHERE chain_id = @chain_id AND nodes_json IS NOT NULL
  )
ORDER BY jt.node_id;

-- ---------------------------------------------------
-- 第 5 步（可选、谨慎）：全量从历史快照恢复节点和边
-- 说明：会用“最近一条有 nodes_json 的历史记录”替换该链当前所有节点/边。
--       如果你只想补充缺失节点，不要执行这一步，跳到第 6 步。
-- ---------------------------------------------------
-- 请先确认下面子查询返回的节点数、边数是你期望的完整数据：
-- SELECT JSON_LENGTH(nodes_json), JSON_LENGTH(edges_json)
-- FROM center_rule_chain_execute_history
-- WHERE chain_id = @chain_id AND nodes_json IS NOT NULL
-- ORDER BY execute_time DESC LIMIT 1;

-- 确认无误后，取消注释并执行以下事务：
/*
START TRANSACTION;

-- 5.1 删除当前链的节点和边
DELETE FROM center_rule_node WHERE chain_id = @chain_id;
DELETE FROM center_rule_edge WHERE chain_id = @chain_id;

-- 5.2 从历史快照恢复节点（生成新的雪花主键）
INSERT INTO center_rule_node (
    chain_id, node_id, node_type, node_name, description,
    config_json, pos_x, pos_y, sort,
    is_root_cause, is_power_failure_cause, is_start, handle_suggestion
)
SELECT
    @chain_id,
    jt.node_id,
    jt.node_type,
    jt.node_name,
    jt.description,
    jt.config_json,
    jt.pos_x,
    jt.pos_y,
    jt.sort,
    jt.is_root_cause,
    jt.is_power_failure_cause,
    jt.is_start,
    jt.handle_suggestion
FROM (
    SELECT nodes_json
    FROM center_rule_chain_execute_history
    WHERE chain_id = @chain_id AND nodes_json IS NOT NULL
    ORDER BY execute_time DESC
    LIMIT 1
) h,
JSON_TABLE(h.nodes_json, '$[*]' COLUMNS (
    node_id VARCHAR(64) PATH '$.nodeId',
    node_type VARCHAR(32) PATH '$.nodeType',
    node_name VARCHAR(200) PATH '$.nodeName',
    description VARCHAR(500) PATH '$.description',
    config_json JSON PATH '$.configJson',
    pos_x DOUBLE PATH '$.posX',
    pos_y DOUBLE PATH '$.posY',
    sort INT PATH '$.sort',
    is_root_cause TINYINT PATH '$.isRootCause',
    is_power_failure_cause TINYINT PATH '$.isPowerFailureCause',
    is_start TINYINT PATH '$.isStart',
    handle_suggestion VARCHAR(1000) PATH '$.handleSuggestion'
)) AS jt;

-- 5.3 从历史快照恢复边
INSERT INTO center_rule_edge (
    chain_id, source_node_id, target_node_id, label
)
SELECT
    @chain_id,
    jt.source_node_id,
    jt.target_node_id,
    jt.label
FROM (
    SELECT edges_json
    FROM center_rule_chain_execute_history
    WHERE chain_id = @chain_id AND edges_json IS NOT NULL
    ORDER BY execute_time DESC
    LIMIT 1
) h,
JSON_TABLE(h.edges_json, '$[*]' COLUMNS (
    source_node_id VARCHAR(64) PATH '$.sourceNodeId',
    target_node_id VARCHAR(64) PATH '$.targetNodeId',
    label VARCHAR(100) PATH '$.label'
)) AS jt;

COMMIT;
*/

-- ---------------------------------------------------
-- 第 6 步（推荐）：仅补充缺失节点，保留当前已有节点和边
-- 说明：如果你只想恢复截图里“丢失的前面几条规则”，执行这一步即可。
-- ---------------------------------------------------
-- 6.1 先确认缺失的 node_id
SELECT DISTINCT missing_node_id
FROM (
    SELECT e.source_node_id AS missing_node_id
    FROM center_rule_edge e
    LEFT JOIN center_rule_node n
           ON e.chain_id = n.chain_id AND e.source_node_id = n.node_id
    WHERE e.chain_id = @chain_id AND n.id IS NULL
    UNION
    SELECT e.target_node_id
    FROM center_rule_edge e
    LEFT JOIN center_rule_node n
           ON e.chain_id = n.chain_id AND e.target_node_id = n.node_id
    WHERE e.chain_id = @chain_id AND n.id IS NULL
) t;

-- 6.2 确认缺失节点在最近历史快照中的信息
SELECT jt.node_id,
       jt.node_name,
       jt.node_type,
       h.execute_time
FROM center_rule_chain_execute_history h,
     JSON_TABLE(h.nodes_json, '$[*]' COLUMNS (
         node_id VARCHAR(64) PATH '$.nodeId',
         node_name VARCHAR(200) PATH '$.nodeName',
         node_type VARCHAR(32) PATH '$.nodeType'
     )) AS jt
WHERE h.chain_id = @chain_id
  AND h.nodes_json IS NOT NULL
  AND jt.node_id IN (
      SELECT DISTINCT missing_node_id
      FROM (
          SELECT e.source_node_id AS missing_node_id
          FROM center_rule_edge e
          LEFT JOIN center_rule_node n
                 ON e.chain_id = n.chain_id AND e.source_node_id = n.node_id
          WHERE e.chain_id = @chain_id AND n.id IS NULL
          UNION
          SELECT e.target_node_id
          FROM center_rule_edge e
          LEFT JOIN center_rule_node n
                 ON e.chain_id = n.chain_id AND e.target_node_id = n.node_id
          WHERE e.chain_id = @chain_id AND n.id IS NULL
      ) t
  )
ORDER BY h.execute_time DESC;

-- 6.3 插入缺失节点（取消注释后执行）
/*
INSERT INTO center_rule_node (
    chain_id, node_id, node_type, node_name, description,
    config_json, pos_x, pos_y, sort,
    is_root_cause, is_power_failure_cause, is_start, handle_suggestion
)
SELECT
    @chain_id,
    jt.node_id,
    jt.node_type,
    jt.node_name,
    jt.description,
    jt.config_json,
    jt.pos_x,
    jt.pos_y,
    jt.sort,
    jt.is_root_cause,
    jt.is_power_failure_cause,
    jt.is_start,
    jt.handle_suggestion
FROM (
    SELECT nodes_json, execute_time,
           ROW_NUMBER() OVER (ORDER BY execute_time DESC) AS rn
    FROM center_rule_chain_execute_history
    WHERE chain_id = @chain_id AND nodes_json IS NOT NULL
) h,
JSON_TABLE(h.nodes_json, '$[*]' COLUMNS (
    node_id VARCHAR(64) PATH '$.nodeId',
    node_type VARCHAR(32) PATH '$.nodeType',
    node_name VARCHAR(200) PATH '$.nodeName',
    description VARCHAR(500) PATH '$.description',
    config_json JSON PATH '$.configJson',
    pos_x DOUBLE PATH '$.posX',
    pos_y DOUBLE PATH '$.posY',
    sort INT PATH '$.sort',
    is_root_cause TINYINT PATH '$.isRootCause',
    is_power_failure_cause TINYINT PATH '$.isPowerFailureCause',
    is_start TINYINT PATH '$.isStart',
    handle_suggestion VARCHAR(1000) PATH '$.handleSuggestion'
)) AS jt
WHERE h.rn = 1
  AND jt.node_id IN (
      SELECT DISTINCT missing_node_id
      FROM (
          SELECT e.source_node_id AS missing_node_id
          FROM center_rule_edge e
          LEFT JOIN center_rule_node n
                 ON e.chain_id = n.chain_id AND e.source_node_id = n.node_id
          WHERE e.chain_id = @chain_id AND n.id IS NULL
          UNION
          SELECT e.target_node_id
          FROM center_rule_edge e
          LEFT JOIN center_rule_node n
                 ON e.chain_id = n.chain_id AND e.target_node_id = n.node_id
          WHERE e.chain_id = @chain_id AND n.id IS NULL
      ) t
  )
ON DUPLICATE KEY UPDATE
    node_type = VALUES(node_type),
    node_name = VALUES(node_name),
    description = VALUES(description),
    config_json = VALUES(config_json),
    pos_x = VALUES(pos_x),
    pos_y = VALUES(pos_y),
    sort = VALUES(sort),
    is_root_cause = VALUES(is_root_cause),
    is_power_failure_cause = VALUES(is_power_failure_cause),
    is_start = VALUES(is_start),
    handle_suggestion = VALUES(handle_suggestion);
*/

-- ---------------------------------------------------
-- 第 7 步：恢复后校验
-- ---------------------------------------------------
SELECT '恢复后节点数' AS item, COUNT(*) AS cnt
FROM center_rule_node
WHERE chain_id = @chain_id
UNION ALL
SELECT '恢复后边数', COUNT(*)
FROM center_rule_edge
WHERE chain_id = @chain_id
UNION ALL
SELECT '孤儿边数', COUNT(*)
FROM center_rule_edge e
LEFT JOIN center_rule_node ns
       ON e.chain_id = ns.chain_id AND e.source_node_id = ns.node_id
LEFT JOIN center_rule_node nt
       ON e.chain_id = nt.chain_id AND e.target_node_id = nt.node_id
WHERE e.chain_id = @chain_id
  AND (ns.id IS NULL OR nt.id IS NULL);
