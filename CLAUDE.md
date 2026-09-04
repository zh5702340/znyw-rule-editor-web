# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> 规则引擎编排前端项目。属于 `azh-gitlab`（供电智能运维平台）工作空间的一个独立子项目，与后端 `znyw-admn-cloud` 的 `azh-center` 服务配合使用。上级目录 `azh-gitlab/CLAUDE.md` 描述整个平台，本文件只描述本仓库。

## 仓库目录注意（重要）

- **git 仓库根在 `znyw-rule-editor-web/`**（本文件所在目录），被跟踪的源码在仓库根。
- 内部 `znyw-rule-web/` 是**未跟踪的整套项目拷贝**（与根目录内容一致）。⚠️ 修改时以仓库根为准，不要两边都改；`znyw-rule-web/` 是历史遗留的整目录副本，若不再需要可考虑删除。
- 本仓库**没有** `.codegraph/` 索引，也没有 lint/test 配置（无 ESLint、无单元测试、无 husky）。

## 常用命令

```bash
npm install          # 安装依赖（存在 package-lock.json 与 pnpm-lock.yaml，README 以 npm 为准）
npm run dev          # 开发模式，http://localhost:8869（vite 监听 0.0.0.0）
npm run build        # 生产构建
npm run preview      # 预览构建产物
```

### 前端依赖后端才能跑起来

开发时代理指向本地后端：vite.config.js 中 `/pro-api`（重写前缀）与 `/openApi`（不重写）都代理到 `http://127.0.0.1:9206`（含 ws）。需先启动 Nacos 再启动 azh-center：

```bash
# 1. Nacos
cd znyw-admn-cloud/azh-visual/azh-nacos/target
java "-Dfile.encoding=UTF-8" -jar azh-nacos.jar --server.port=8848
# 2. azh-center (9206)
cd znyw-admn-cloud/azh-modules/azh-center/target
java "-Dfile.encoding=UTF-8" "-Dspring.cloud.sentinel.enabled=false" "-Ddubbo.protocol.host=127.0.0.1" -jar azh-center.jar
```

- 后端未启动时页面能打开但拉不到规则链列表/设备树。
- 访问远程/测试后端时改 `vite.config.js` 的 proxy target 即可，无需登录认证。

## 架构总览

单页应用，**全部功能集中在一个巨型视图组件** `src/views/RuleEditor.vue`（约 4700 行，template about 830-831 / script 833-3981）：

- **三栏布局**：左侧 = 规则链列表（虚拟列表，固定行高 46）+ 节点模板（拖拽）+ 设备树；中间 = AntV X6 画布 + 浮动工具栏；右侧 = 节点属性面板。
- **对话框**：规则链 CRUD、模拟/执行结果、故障诊断、执行历史、子链查看。
- **持久化字段**：节点配置以 JSON 字符串存在 cell 的 `data.configJson`（条件节点的设备/信号/算子/目标值，子链节点的 `refChainId`）。

### X6 画布（`initGraph()`，约 1434 行）

- 插件：Selection / Snapline / Keyboard / History / Clipboard / Transform；自定义边 shape `rule-edge`，Manhattan 路由 + rounded 连接器。
- **连线校验是"树形"模型**：只允许父节点右侧 port → 子节点左侧 port；禁止自环、禁止两节点间重复连线。规则引擎按树从上往下执行，`validateConnection` 即此语义。
- 节点类型：`START` / `CONDITION` / `AND` / `OR` / `SUB_CHAIN`（模板可拖入），`END` 仅渲染使用；颜色/文案见 `NODE_TEMPLATES`（约 1348）与 `getNodeColor`（约 2421）。
- 调试钩子：`window.__ruleGraph`（graph 实例）、`window.__ruleEditor`（组件 proxy）。
- 编辑器在输入框/下拉聚焦时屏蔽画布快捷键（`Keyboard` 的 `guard`），防止改字段时按退格误删节点。
- 历史 bug（已修复，`scripts/fix_duplicate_nodeid.py` 有完整背景）：复制粘贴曾继承源节点 nodeId，保存时边按 `source_node_id/target_node_id` 落库，重复 nodeId 导致重载后连线错乱。现 `addNode` 用 `genNodeId()`、粘贴复用 `reassignPastedNodeIds()` 重新生成唯一 id。

### 规则链类型与校验

`CHAIN_TYPE_OPTIONS`：`DEVICE`（设备）、`STOP_START_POWER`（停送电逻辑·站点）、`STOP_START_POWER_MV`（停送电逻辑·中压环网）；`CHAIN_TYPE_MAP` 中还保留历史类型 `MAIN_SUBSTATION / MV_RING_NETWORK / INTERLOCK_TRIP` 供旧数据显示——新增类型请沿用此 map。部分类型要求故障等级（`requireFaultLevel`）和变电所（`requireSubstation`）。

### API 层与数据契约

- `src/api/request.js`：axios 实例，baseURL `/pro-api`，超时 30s。拦截器校验 `{code,msg,data}`——`code !== 200` 抛错，否则**返回整个 `res`**，业务代码要用 `res.data`。
- `src/api/ruleEngine.js`：规则链 CRUD/启停/删除、`execute`、`simulate`（含 `simulateByCodeWithSignals` 带信号模拟）、`signal/line/substation` 列表、执行历史、故障诊断（列表/反馈/实时详情）。
- `src/api/deviceTree.js`：`/openApi/epipole/getTreeStructure`（**白名单免登录**）。`item` 参数：1=截止线路，3=截止设备（含接触网），4=线路-变电所-配电间-设备。

### 模拟/执行链路（WebSocket + 轮询兜底）

- 单例 `src/utils/ruleChainWebsocket.js` 连接 `ws://<host>/pro-api/ruleEngine/simulate/ws`，接收 `ruleChainSimulateNotify`（模拟结果）与 `faultDiagnosis`（故障诊断）两类消息；自动重连（最多 3 次/5s）+ 页面 visibilitychange 恢复。
- 执行流程：`executeChain` / `doSimulate` → 后端执行 → 优先 WS 推送；故障诊断结果会开故障弹窗，若 WS 未到则轮询兜底（`startFaultDiagnosisFallback`，5 次 × 2s）。收到 `faultDiagnosisId` 通知时直接拉实时详情更新弹窗。
- 结果可视化：按执行结果自底向上计算视觉"通过"状态（`computeVisualPassedMap(WithAdj)` 等，`getDisplayPassed` 处理容器/组合逻辑），再高亮画布边与节点；`initExecGraph()` 生成只读的执行链路图。

## `scripts/` 一次性数据库修复工具

针对 azh-center 数据库的 `center_rule_chain / center_rule_node / center_rule_edge` 表（与前端保存的规则链数据强耦合）。均为**离线、一次性** Python 工具（非 CI/构建链路），用途见各文件头注释：

- `fix_duplicate_nodeid.py`：修复历史复制粘贴 bug 遗留的重复 node_id 脏数据（坐标邻近重分配，尽量保留连线）。
- `generate_bridge_arm_recovery.py` + `execute_bridge_arm_recovery.py` + 相关 SQL：从 Navicat 备份恢复"桥臂熔断跳闸"规则链。
- 一般规则链数据问题优先用工具 + 备份，**不要手改线上表**（见脚本内注释）。

## 备注

- 语言与文化：注释、commit、README 用中文；业务围绕电力运维（遥测/遥信、停送电、桥臂熔断、PSCADA 等）。
- 页面无登录；`logs/`、`dist/`、`node_modules` 已在 .gitignore 中。