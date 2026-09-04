#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
修复 center_rule_node 表中重复的 node_id（规则链「复制粘贴」历史 bug 遗留的脏数据）。

【背景】
  规则链编辑器(znyw-rule-editor-web/src/views/RuleEditor.vue) 的「复制粘贴」曾直接继承
  源节点 nodeId，导致同一规则链内多个节点共享同一个 node_id。
  - 编辑时：X6 用 cell.id 连线，nodeId 重复看不出来，所以「保存前正常」；
  - 保存时：边被转成 source_node_id/target_node_id（取 node_id），重复 nodeId 把多条不同的
    边压缩成相同的 source/target；
  - 刷新加载：前端 loadChain 用 node_id 建立 nodeMap，重复 node_id 后插入的覆盖先插入的，
    大量节点在 nodeMap 中丢失、所有引用该 node_id 的边全部连到同一个节点 ——
    表现为「刷新后连线走向错乱、部分连线消失」。

  该前端 bug 已修复：addNode 改用 genNodeId（时间戳+自增+随机），粘贴时重新生成唯一 nodeId。
  本脚本用于修复数据库里【已有的】重复 node_id 脏数据。

【修复策略：坐标邻近重分配（尽量保留连线）】
  对每个重复的 node_id：
    1) 保留按主键 id 最小的一个节点不动，其余节点分配新的唯一 node_id
       （格式：原node_id + '__dedup_' + 主键id）；
    2) 对引用了该重复 node_id 的边，按「另一端节点坐标最近」原则，重新指回具体的某个节点
       （用户画图时边通常连空间邻近的节点，因此能最大程度还原原始连线）。
  修复后所有 node_id 唯一，loadChain 的 nodeMap 不再冲突；连线被还原到坐标最邻近的节点。
  个别极端交叉连线可能需在编辑器里人工核对，但绝大多数能自动还原。

【用法】
  python fix_duplicate_nodeid.py                                  # dry-run，只打印，不写库
  python fix_duplicate_nodeid.py --apply                          # 实际写库（事务 + 备份）
  python fix_duplicate_nodeid.py --chain 2071421739446775810      # 只看/只修指定链
  python fix_duplicate_nodeid.py --chain 2071421739446775810 --apply

【依赖】 pymysql  (pip install pymysql)
"""
import argparse
import json
import math
import os
import time
from collections import Counter, defaultdict

import pymysql

DB = dict(host='192.168.1.200', port=2881, user='root@sys', password='root',
          database='azh_admin_cloud', charset='utf8mb4')


def plan_chain(cur, cid):
    """计算一条链的去重计划。
    返回 (node_updates, edge_updates, dup_node_ids):
      node_updates: [(node_db_id, old_node_id, new_node_id)]
      edge_updates: [(edge_db_id, old_src, old_tgt, new_src, new_tgt)]
    """
    cur.execute('SELECT id, node_id, pos_x, pos_y FROM center_rule_node WHERE chain_id=%s ORDER BY id', (cid,))
    nodes = cur.fetchall()
    cur.execute('SELECT id, source_node_id, target_node_id FROM center_rule_edge WHERE chain_id=%s ORDER BY id', (cid,))
    edges = cur.fetchall()

    node_by_id = {n['id']: n for n in nodes}
    nid2dbids = defaultdict(list)
    for n in nodes:
        nid2dbids[n['node_id']].append(n['id'])
    dupids = {k for k, v in Counter([n['node_id'] for n in nodes]).items() if v > 1}
    if not dupids:
        return [], [], dupids

    # 1) 为每个节点分配最终 node_id（首个保留，其余去重）
    final = {}
    seen = set()
    for n in nodes:  # 已按 id 升序
        if n['node_id'] not in seen:
            seen.add(n['node_id'])
            final[n['id']] = n['node_id']
        else:
            final[n['id']] = f"{n['node_id']}__dedup_{n['id']}"

    def pos(d):
        p = node_by_id[d]
        return (p['pos_x'] or 0, p['pos_y'] or 0)

    def dist(a, b):
        return math.hypot(a[0] - b[0], a[1] - b[1])

    def centroid(ds):
        if not ds:
            return (0, 0)
        xs = [node_by_id[d]['pos_x'] or 0 for d in ds]
        ys = [node_by_id[d]['pos_y'] or 0 for d in ds]
        return (sum(xs) / len(ds), sum(ys) / len(ds))

    node_updates = [(n['id'], n['node_id'], final[n['id']])
                    for n in nodes if final[n['id']] != n['node_id']]

    # 2) 对引用重复 node_id 的边，按坐标邻近重新指向具体节点
    edge_updates = []
    for e in edges:
        s_c = nid2dbids.get(e['source_node_id'], [])
        t_c = nid2dbids.get(e['target_node_id'], [])
        if not s_c or not t_c:
            continue  # 悬空边，跳过（后端 isValidEdge 也会丢弃）
        # 仅当某一端命中重复 node_id 才需要重算；否则保持原值
        if e['source_node_id'] not in dupids and e['target_node_id'] not in dupids:
            continue
        s_d = s_c[0] if len(s_c) == 1 else min(s_c, key=lambda d: dist(pos(d), centroid(t_c)))
        t_d = t_c[0] if len(t_c) == 1 else min(t_c, key=lambda d: dist(pos(d), centroid(s_c)))
        new_s, new_t = final[s_d], final[t_d]
        if new_s != e['source_node_id'] or new_t != e['target_node_id']:
            edge_updates.append((e['id'], e['source_node_id'], e['target_node_id'], new_s, new_t))

    return node_updates, edge_updates, dupids


def main():
    ap = argparse.ArgumentParser(description='修复规则链重复 node_id（坐标邻近重分配，保留连线）')
    ap.add_argument('--apply', action='store_true', help='实际写库（默认仅 dry-run）')
    ap.add_argument('--chain', type=str, default=None, help='只处理指定 chain_id')
    args = ap.parse_args()

    conn = pymysql.connect(**DB)
    cur = conn.cursor(pymysql.cursors.DictCursor)

    where, params = 'del_flag=0', ()
    if args.chain:
        where += ' AND id=%s'
        params = (args.chain,)
    cur.execute(f'SELECT id FROM center_rule_chain WHERE {where}', params)
    chains = cur.fetchall()

    plans = {}  # cid -> (node_updates, edge_updates)
    for ch in chains:
        nu, eu, dupids = plan_chain(cur, ch['id'])
        if dupids:
            plans[ch['id']] = (nu, eu, dupids)

    if not plans:
        print('没有重复 node_id 的规则链，无需修复。')
        conn.close()
        return

    total_n = sum(len(v[0]) for v in plans.values())
    total_e = sum(len(v[1]) for v in plans.values())
    print(f"受影响链: {len(plans)} 条；待去重节点: {total_n} 个；待重连边: {total_e} 条\n")
    for cid, (nu, eu, dupids) in plans.items():
        print(f"-- chain {cid}: 重复nodeId {len(dupids)} 个，去重节点 {len(nu)}，重连边 {len(eu)}")
        for dbid, old, new in nu:
            print(f"     节点 id={dbid}: {old}  ->  {new}")
        for edbid, os_, ot_, ns, nt in eu:
            print(f"     边  id={edbid}: src/tgt  ->  {ns} / {nt}")

    if not args.apply:
        print(f"\n[dry-run] 未写库。确认无误后加 --apply 执行（会先备份再事务写入）。")
        conn.close()
        return

    # 备份受影响链的节点与边为 SQL 文件（可直接 source 回滚：含 DELETE + INSERT）
    bakdir = os.path.join(os.getcwd(), 'nodeid_backup')
    os.makedirs(bakdir, exist_ok=True)
    bakfile = os.path.join(bakdir, f"backup_{int(time.time())}.sql")

    def sql_esc(v):
        if v is None:
            return 'NULL'
        if isinstance(v, bool):
            return '1' if v else '0'
        if isinstance(v, (int, float)):
            return str(v)
        s = str(v).replace('\\', '\\\\').replace("'", "''")
        return f"'{s}'"

    cids = list(plans.keys())
    cids_str = ','.join(str(c) for c in cids)
    sql_lines = [
        '-- 规则链重复 nodeId 修复前数据备份',
        f'-- 备份时间戳: {int(time.time())}',
        f'-- 受影响链 {len(cids)} 条: {cids}',
        '-- 回滚方法: 直接 source 本文件（含 DELETE + INSERT；id 为雪花主键非自增，带原 id 写回）',
        '',
    ]
    for table in ('center_rule_node', 'center_rule_edge'):
        cur.execute(f'SELECT * FROM {table} WHERE chain_id IN ({cids_str})')
        rows = cur.fetchall()
        if not rows:
            continue
        cols = list(rows[0].keys())
        sql_lines.append(f'-- ===== {table} ({len(rows)} 行) =====')
        sql_lines.append(f'DELETE FROM {table} WHERE chain_id IN ({cids_str});')
        col_list = ','.join(f'`{c}`' for c in cols)
        sql_lines.append(f'INSERT INTO {table} ({col_list}) VALUES')
        val_lines = ['  (' + ','.join(sql_esc(r[c]) for c in cols) + ')' for r in rows]
        sql_lines.append(',\n'.join(val_lines) + ';')
        sql_lines.append('')
    with open(bakfile, 'w', encoding='utf-8') as f:
        f.write('\n'.join(sql_lines))
    print(f"\n已备份 {len(cids)} 条链的节点+边到 SQL 文件: {bakfile}")
    print(f"  回滚命令示例: mysql -h192.168.1.200 -P2881 -uroot@sys -proot azh_admin_cloud < {os.path.basename(bakfile)}")

    try:
        for cid, (nu, eu, dupids) in plans.items():
            for dbid, old, new in nu:
                cur.execute('UPDATE center_rule_node SET node_id=%s WHERE id=%s', (new, dbid))
            for edbid, os_, ot_, ns, nt in eu:
                cur.execute('UPDATE center_rule_edge SET source_node_id=%s, target_node_id=%s WHERE id=%s',
                            (ns, nt, edbid))
        conn.commit()
        print(f"[apply] 完成：去重 {total_n} 个节点，重连 {total_e} 条边。回滚请用备份文件。")
    except Exception as e:
        conn.rollback()
        print(f"[apply] 失败，已回滚: {e}")
    finally:
        conn.close()


if __name__ == '__main__':
    main()
