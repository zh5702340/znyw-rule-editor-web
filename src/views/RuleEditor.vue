<template>
  <div class="rule-editor">
    <!-- 左侧边栏 -->
    <div class="sidebar-left">
      <!-- 规则链列表 -->
      <div class="panel chain-list-panel">
        <div class="panel-title">规则链列表</div>
        <el-button type="primary" size="small" @click="createNewChain" style="margin-bottom: 8px; width: 100%">
          新建规则链
        </el-button>
        <div class="filter-row">
          <el-select v-model="lineCodePathFilter" size="small" placeholder="线路" clearable @change="onLineFilterChange">
            <el-option v-for="item in lineFilterOptions" :key="item.lineCodePath" :label="item.lineName" :value="item.lineCodePath" />
          </el-select>
          <el-select v-model="subCodePathFilter" size="small" placeholder="变电所" clearable :disabled="!lineCodePathFilter" @change="fetchChainList">
            <el-option v-for="item in substationFilterOptions" :key="item.subCodePath" :label="item.subName" :value="item.subCodePath" />
          </el-select>
        </div>
        <div class="filter-row">
          <el-select v-model="chainTypeFilter" size="small" placeholder="类型" clearable @change="fetchChainList">
            <el-option v-for="item in CHAIN_TYPE_OPTIONS" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
          <el-select v-model="statusFilter" size="small" placeholder="状态" clearable @change="fetchChainList">
            <el-option label="启用" :value="1" />
            <el-option label="禁用" :value="0" />
          </el-select>
        </div>
        <div class="filter-row">
          <el-input v-model="ruleCodeFilter" size="small" placeholder="规则编码" clearable @input="debouncedFetchChainList" />
          <el-input v-model="ruleNameFilter" size="small" placeholder="规则链名称" clearable @input="debouncedFetchChainList" />
        </div>
        <!-- 规则链虚拟列表：只渲染视口内可见行，DOM 数量恒定，避免上百条一次性全量渲染卡顿 -->
        <div class="chain-vlist" ref="chainListRef" @scroll.passive="onChainListScroll">
          <div class="chain-vrow chain-vhead">
            <div class="cv-name">名称/编码</div>
            <div class="cv-sub">变电所</div>
            <div class="cv-type">类型</div>
            <div class="cv-line">线路</div>
            <div class="cv-switch">启用</div>
            <div class="cv-op">操作</div>
          </div>
          <div class="chain-vphantom" :style="{ height: chainTotalHeight + 'px' }">
            <div class="chain-vinner" :style="{ transform: `translateY(${chainOffsetY}px)` }">
              <div
                v-for="row in visibleChains"
                :key="row.id"
                class="chain-vrow chain-vbody"
                :class="{ 'chain-row-active': row.id === currentChain.id }"
                @click="loadChain(row)"
              >
                <div class="cv-name" :title="row.ruleName">
                  <div class="cv-name-main">{{ row.ruleName }}</div>
                  <div class="cv-name-code">{{ row.ruleCode || '-' }}</div>
                </div>
                <div class="cv-sub" :title="row.subName">{{ row.subName }}</div>
                <div class="cv-type">{{ CHAIN_TYPE_MAP[row.chainType] || '-' }}</div>
                <div class="cv-line" :title="row.lineName">{{ row.lineName }}</div>
                <div class="cv-switch">
                  <el-switch
                    v-model="row.status"
                    :active-value="1"
                    :inactive-value="0"
                    size="small"
                    @click.stop
                    @change="toggleStatus(row)"
                  />
                </div>
                <div class="cv-op">
                  <el-dropdown trigger="hover" size="small" @command="cmd => handleChainAction(cmd, row)">
                    <span class="action-more-wrapper" @click.stop>
                      <el-icon class="action-more"><MoreFilled /></el-icon>
                    </span>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item command="edit">编辑</el-dropdown-item>
                        <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
              </div>
            </div>
          </div>
          <div v-if="!chainList.length" class="chain-vempty">暂无数据</div>
        </div>

      </div>

      <!-- 节点模板 -->
      <div class="panel template-panel">
        <div class="panel-title">节点模板</div>
        <div class="node-templates">
          <div
            v-for="t in nodeTemplates"
            :key="t.type"
            class="node-template"
            :style="{ background: t.color }"
            draggable="true"
            @dragstart="onTemplateDragStart($event, t.type)"
            @dragend="onTemplateDragEnd($event)"
            @click="onTemplateClick($event, t.type)"
          >
            {{ t.label }}
          </div>
        </div>
      </div>
    </div>

    <!-- 中间画布区 -->
    <div class="canvas-area">
      <div class="toolbar">
        <el-button type="primary" size="small" :icon="CircleCheck" @click="saveCurrentChain">保存</el-button>
        <el-button type="success" size="small" :icon="VideoPlay" @click="executeChain">执行</el-button>
        <!-- 模拟执行会覆盖 Redis 实时信号值，按钮暂时隐藏（如需恢复，取消注释即可）
        <el-dropdown split-button type="warning" size="small" @click="openSimulateDialog" @command="handleSimulateCommand" title="模拟执行">
          <el-icon><CirclePlus /></el-icon> 模拟
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="lineTestFailure" :icon="Warning">线路测试失败模拟</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        -->
        <el-button type="info" size="small" :icon="Clock" @click="openHistoryDialog" title="执行历史">历史</el-button>
        <el-button type="info" size="small" :icon="Document" @click="openDiagnosisDialog" title="故障诊断列表">故障诊断</el-button>
        <el-divider direction="vertical" />
        <el-button size="small" :icon="RefreshLeft" :disabled="!canUndo" @click="undo" title="撤销 (Ctrl+Z)" />
        <el-button size="small" :icon="RefreshRight" :disabled="!canRedo" @click="redo" title="重做 (Ctrl+Y)" />
        <el-button size="small" :icon="CopyDocument" @click="copySelected" title="复制 (Ctrl+C)" />
        <el-button size="small" :icon="DocumentCopy" @click="pasteSelected" title="粘贴 (Ctrl+V)" />
        <el-button size="small" :icon="Delete" @click="deleteSelected" title="删除 (Delete)" />
        <el-button size="small" :icon="FullScreen" @click="selectAll" title="全选 (Ctrl+A)" />
        <el-divider direction="vertical" />
        <el-button size="small" :icon="ZoomIn" @click="zoomIn" title="放大 (Ctrl++)" />
        <el-button size="small" :icon="ZoomOut" @click="zoomOut" title="缩小 (Ctrl+-)" />
        <el-tag size="small" type="info" style="margin: 0 4px;">{{ zoomScale }}%</el-tag>
        <el-button size="small" :icon="Aim" @click="centerCanvas" title="居中 (Ctrl+1)" />
        <el-button size="small" :icon="ScaleToOriginal" @click="zoomToFit" title="自适应" />
        <el-divider direction="vertical" />
        <el-button size="small" :icon="DeleteFilled" @click="clearCanvas" title="清空画布" />
        <el-button size="small" :icon="QuestionFilled" @click="showShortcutHelp" title="快捷键" />
        <span v-if="currentChain.id" style="margin-left: 12px; color: #666;">
          当前: {{ currentChain.ruleName }}
          <el-tag size="small" style="margin-left: 6px;">{{ CHAIN_TYPE_MAP[currentChain.chainType] || '-' }}</el-tag>
          <el-tag size="small" type="info" style="margin-left: 4px;">{{ currentChain.lineCodePath || '-' }}</el-tag>
          <el-tag size="small" :type="currentChain.status === 1 ? 'success' : 'info'" style="margin-left: 4px;">
            {{ currentChain.status === 1 ? '启用' : '禁用' }}
          </el-tag>
        </span>
      </div>
      <div ref="graphContainer" class="graph-container" @drop="onCanvasDrop" @dragover.prevent>
        <!-- 选中节点不再弹出浮动工具栏，保持画布干净；删除用 Delete 键、新增子节点用左侧节点模板 -->
      </div>
    </div>

    <!-- 右侧属性面板 -->
    <div class="sidebar-right">
      <!-- 节点属性视图 -->
      <template v-if="rightPanelMode === 'props'">
        <div class="panel-title">节点属性</div>
        <div v-if="selectedNode" class="prop-form">
          <el-form label-width="70px" size="small">
            <el-form-item label="节点名称">
              <el-input v-model="selectedNodeData.nodeName" />
            </el-form-item>
            <el-form-item label="节点描述">
              <el-input v-model="selectedNodeData.description" type="textarea" :rows="2" placeholder="填写节点自定义描述，悬停画布节点可查看" />
            </el-form-item>
            <el-form-item label="节点类型">
              <template v-if="isLogicNode">
                <el-radio-group v-model="selectedNodeData.nodeType" size="small">
                  <el-radio-button label="AND">与</el-radio-button>
                  <el-radio-button label="OR">或</el-radio-button>
                </el-radio-group>
              </template>
              <el-tag v-else size="small">{{ selectedNodeData.nodeType }}</el-tag>
            </el-form-item>

            <!-- 设备类型规则链：节点级根因与处置建议 -->
            <template v-if="currentChain.chainType === 'DEVICE'">
              <el-form-item label="根因节点">
                <el-checkbox v-model="selectedNodeData.isRootCause" :true-label="1" :false-label="0">是否为根因节点</el-checkbox>
              </el-form-item>
              <el-form-item v-if="selectedNodeData.isRootCause === 1" label="处置建议">
                <el-input v-model="selectedNodeData.handleSuggestion" type="textarea" :rows="3" placeholder="请输入处置建议" />
              </el-form-item>
            </template>

            <!-- 停送电逻辑类型规则链：节点级失败原因与处置建议 -->
            <template v-if="isStopStartPower(currentChain.chainType)">
              <el-form-item v-if="selectedNodeData.nodeType === 'CONDITION'" label="开始节点">
                <el-checkbox v-model="selectedNodeData.isStart" :true-label="1" :false-label="0">作为停送电逻辑起点（左侧起始条件）</el-checkbox>
              </el-form-item>
              <el-form-item label="失败原因">
                <el-checkbox v-model="selectedNodeData.isPowerFailureCause" :true-label="1" :false-label="0">是否为停送电失败原因</el-checkbox>
              </el-form-item>
              <el-form-item v-if="selectedNodeData.isPowerFailureCause === 1" label="处置建议">
                <el-input v-model="selectedNodeData.handleSuggestion" type="textarea" :rows="3" placeholder="请输入处置建议" />
              </el-form-item>
            </template>

            <!-- 条件节点特有属性 -->
            <template v-if="selectedNodeData.nodeType === 'CONDITION'">
              <el-divider content-position="left">条件配置</el-divider>
              <el-form-item label="设备名称">
                <el-input v-model="conditionConfig.deviceName" disabled placeholder="点击下方选择设备" />
              </el-form-item>
              <el-form-item label="设备码标">
                <el-input v-model="conditionConfig.deviceCodePath" disabled placeholder="点击下方选择设备">
                  <template #append>
                    <el-button @click="clearConditionDevice">清空</el-button>
                  </template>
                </el-input>
              </el-form-item>
              <el-form-item>
                <el-button type="primary" size="small" style="width: 100%" @click="openDeviceSelector">
                  {{ conditionConfig.deviceCodePath ? '重新选择设备' : '选择设备' }}
                </el-button>
              </el-form-item>
              <el-form-item label="信号名称">
                <el-select
                  v-model="conditionConfig.signalCode"
                  filterable
                  placeholder="请选择信号"
                  style="width: 100%"
                  popper-class="signal-dropdown"
                  @change="onSignalChange"
                >
                  <el-option
                    v-for="s in signalList"
                    :key="s.signalCodePath || s.signalCode"
                    :label="s.signalName || s.attrDefName || s.signalCode"
                    :value="s.signalCodePath || s.signalCode"
                  >
                    <div style="display: flex; flex-direction: column; line-height: 1.4; padding: 4px 0;">
                      <span style="font-weight: 500;">{{ s.signalName || s.attrDefName || s.signalCode }}</span>
                      <span style="font-size: 12px; color: #909399;">
                        单位：{{ s.unitName || '-' }} | {{ s.ext0 || '-' }}/{{ s.ext1 || '-' }}
                      </span>
                    </div>
                  </el-option>
                </el-select>
              </el-form-item>
              <el-form-item label="信号码标">
                <el-input v-model="conditionConfig.signalCode" disabled placeholder="选择信号后显示" />
              </el-form-item>
              <!-- 设备链非首条件节点支持按故障时刻偏移取信号值 -->
              <template v-if="showSignalTimeConfig">
                <el-form-item label="信号时间">
                  <el-select v-model="conditionConfig.signalTimeMode" style="width: 100%">
                    <el-option label="故障时" value="FAULT" />
                    <el-option label="故障前" value="BEFORE" />
                    <el-option label="故障后" value="AFTER" />
                    <el-option label="故障前后" value="AROUND" />
                  </el-select>
                </el-form-item>
                <el-form-item v-if="conditionConfig.signalTimeMode === 'BEFORE' || conditionConfig.signalTimeMode === 'AROUND'" label="故障前">
                  <div style="display: flex; align-items: center; gap: 8px; width: 100%;">
                    <span>前</span>
                    <el-input-number v-model="conditionConfig.signalTimeBeforeOffset" :precision="0" :min="1" :max="conditionConfig.signalTimeBeforeUnit === 'MINUTE' ? 60 : 3600" :controls="false" placeholder="N" style="flex: 1;" />
                    <el-select v-model="conditionConfig.signalTimeBeforeUnit" style="width: 90px;">
                      <el-option label="秒" value="SECOND" />
                      <el-option label="分钟" value="MINUTE" />
                    </el-select>
                  </div>
                </el-form-item>
                <el-form-item v-if="conditionConfig.signalTimeMode === 'AFTER' || conditionConfig.signalTimeMode === 'AROUND'" label="故障后">
                  <div style="display: flex; align-items: center; gap: 8px; width: 100%;">
                    <span>后</span>
                    <el-input-number v-model="conditionConfig.signalTimeAfterOffset" :precision="0" :min="1" :max="conditionConfig.signalTimeAfterUnit === 'MINUTE' ? 60 : 3600" :controls="false" placeholder="M" style="flex: 1;" />
                    <el-select v-model="conditionConfig.signalTimeAfterUnit" style="width: 90px;">
                      <el-option label="秒" value="SECOND" />
                      <el-option label="分钟" value="MINUTE" />
                    </el-select>
                  </div>
                </el-form-item>
              </template>
              <el-form-item label="运算符">
                <el-select v-model="conditionConfig.operator" placeholder="选择运算符" style="width: 100%">
                  <el-option label=">" value=">" />
                  <el-option label=">=" value=">=" />
                  <el-option label="<" value="<" />
                  <el-option label="<=" value="<=" />
                  <el-option label="==" value="==" />
                  <el-option label="!=" value="!=" />
                  <el-option label="范围(BETWEEN)" value="BETWEEN" />
                </el-select>
              </el-form-item>
              <template v-if="conditionConfig.operator === 'BETWEEN'">
                <el-form-item label="范围值">
                  <div style="display: flex; align-items: center; gap: 8px; width: 100%;">
                    <el-input-number v-model="conditionConfig.minValue" :controls="false" placeholder="最小值" style="flex: 1;" />
                    <span>~</span>
                    <el-input-number v-model="conditionConfig.maxValue" :controls="false" placeholder="最大值" style="flex: 1;" />
                  </div>
                </el-form-item>
                <el-form-item label="模拟目标值">
                  <el-input v-model="conditionConfig.simulateTargetValue" placeholder="模拟时使用的源信号值，部分通过时仅在范围内才会通过" />
                </el-form-item>
              </template>
              <template v-else>
                <el-form-item label="目标值">
                  <el-input v-model="conditionConfig.targetValue" placeholder="比较值" />
                </el-form-item>
                <el-form-item label="模拟目标值">
                  <el-input v-model="conditionConfig.simulateTargetValue" placeholder="模拟时使用的值，留空则自动计算" />
                </el-form-item>
                <el-form-item label="目标类型">
                  <el-radio-group v-model="conditionConfig.targetType">
                    <el-radio-button label="CONSTANT">常量</el-radio-button>
                    <el-radio-button label="SIGNAL">信号</el-radio-button>
                  </el-radio-group>
                </el-form-item>
              </template>
              <!-- 停送电逻辑专用：条件失败时关联查询的「特定场景」设备子链（仅可选设备类型规则链） -->
              <template v-if="isStopStartPower(currentChain.chainType)">
                <el-divider content-position="left">特定场景子链（可选）</el-divider>
                <el-form-item label="关联设备子链">
                  <el-select v-model="conditionConfig.refChainIds" multiple filterable clearable placeholder="条件失败时展示的设备场景，可不选" popper-class="condition-sub-chain-dropdown" class="condition-sub-chain-select" style="width: 100%">
                    <el-option v-for="c in deviceChainOptions" :key="c.id" :label="`${c.ruleName}（${c.ruleCode || '-'}）`" :value="c.id">
                      <div style="display: flex; flex-direction: column; line-height: 1.4; padding: 4px 0;">
                        <span style="font-weight: 500;">{{ c.ruleName }}<span style="font-size: 12px; color: #909399;">（{{ c.ruleCode || '-' }}）</span></span>
                        <span style="font-size: 12px; color: #909399;">变电所：{{ c.subCodePath ? (c.subName || c.subCodePath) : '未绑定变电所' }}</span>
                      </div>
                    </el-option>
                  </el-select>
                </el-form-item>
              </template>
            </template>

            <!-- 子链节点特有属性 -->
            <template v-if="selectedNodeData.nodeType === 'SUB_CHAIN'">
              <el-divider content-position="left">子链配置</el-divider>
              <el-form-item label="引用链">
                <el-select v-model="subChainConfig.refChainId" filterable placeholder="请选择规则链" popper-class="sub-chain-dropdown" style="width: 100%">
                  <el-option v-for="c in chainOptions" :key="c.id" :label="`${c.ruleName}（${c.ruleCode || '-'}）`" :value="c.id">
                    <div style="display: flex; flex-direction: column; line-height: 1.4; padding: 4px 0;">
                      <span style="font-weight: 500;">{{ c.ruleName }}<span style="font-size: 12px; color: #909399;">（{{ c.ruleCode || '-' }}）</span></span>
                      <span style="font-size: 12px; color: #909399;">变电所：{{ c.subCodePath ? (c.subName || c.subCodePath) : '未绑定变电所' }}</span>
                    </div>
                  </el-option>
                </el-select>
              </el-form-item>
            </template>

            <el-form-item style="margin-top: 12px;">
              <el-button type="primary" size="small" @click="applyNodeProps">应用</el-button>
            </el-form-item>
          </el-form>
        </div>
        <el-empty v-else description="选中节点以编辑属性" />
      </template>

      <!-- 设备选择视图 -->
      <template v-else>
        <div class="panel-title device-panel-title">
          <el-button link size="small" :icon="ArrowLeft" @click="rightPanelMode = 'props'">返回属性</el-button>
          <span>选择设备</span>
        </div>
        <el-input
          v-model="deviceTreeSearch"
          size="small"
          placeholder="搜索设备名称"
          clearable
          style="margin-bottom: 8px;"
        />
        <div class="device-tree-wrap">
          <el-tree
            v-if="filteredDeviceTree.length"
            :data="filteredDeviceTree"
            :props="{ label: getTreeLabel, children: 'children' }"
            node-key="nodeId"
            highlight-current
            default-expand-all
            @node-click="onDeviceTreeClick"
          />
          <el-empty v-else description="无匹配数据" />
        </div>
      </template>
    </div>

    <!-- 新建规则链弹窗 -->
    <el-dialog v-model="chainDialogVisible" :title="chainDialogMode === 'create' ? '新建规则链' : '编辑规则链'" width="420px">
      <el-form :model="chainForm" label-width="90px">
        <el-form-item label="规则名称" required>
          <el-input v-model="chainForm.ruleName" />
        </el-form-item>
        <el-form-item label="规则编码" required>
          <el-input v-model="chainForm.ruleCode" />
        </el-form-item>
        <el-form-item label="规则类型" required>
          <el-select v-model="chainForm.chainType" placeholder="请选择规则类型" style="width: 100%;" @change="onChainTypeChange">
            <el-option v-for="item in CHAIN_TYPE_OPTIONS" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="requireFaultLevel(chainForm.chainType)" label="故障等级" required>
          <el-select v-model="chainForm.faultLevel" placeholder="请选择故障等级" style="width: 100%;">
            <el-option v-for="item in FAULT_LEVEL_OPTIONS" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="关联线路" required>
          <el-select v-model="chainForm.lineCodePath" placeholder="请选择线路" style="width: 100%;" @change="onLineChange">
            <el-option v-for="item in lineList" :key="item.lineCodePath" :label="item.lineName" :value="item.lineCodePath" />
          </el-select>
        </el-form-item>
        <el-form-item label="关联变电所" :required="requireSubstation(chainForm.chainType)">
          <el-select v-model="chainForm.subCodePath" placeholder="请选择变电所" clearable style="width: 100%;" :disabled="!chainForm.lineCodePath">
            <el-option v-for="item in substationList" :key="item.subCodePath" :label="item.subName" :value="item.subCodePath" />
          </el-select>
        </el-form-item>
        <el-form-item label="启用状态">
          <el-radio-group v-model="chainForm.status">
            <el-radio-button :label="1">启用</el-radio-button>
            <el-radio-button :label="0">禁用</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="chainForm.description" type="textarea" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="chainDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmSaveChain">确定</el-button>
      </template>
    </el-dialog>

    <!-- 执行结果弹窗 -->
    <el-dialog v-model="execDialogVisible" title="执行结果" class="exec-result-dialog" width="90vw" top="5vh" @closed="destroyExecGraph">
      <div v-if="execResult">
        <p><strong>最终结果:</strong> <el-tag :type="execResult.finalResult === true ? 'success' : 'danger'">{{ execResult.finalResult === true ? '成功' : '失败' }}</el-tag></p>
        <!-- 停送电逻辑失败原因汇总：展示所有未通过的条件节点（按左→右顺序）及其特定场景子链 -->
        <div v-if="execResult.failureCauses && execResult.failureCauses.length" style="margin-top: 10px; padding: 10px 12px; background: #fef0f0; border: 1px solid #fbc4c4; border-radius: 4px;">
          <div style="font-weight: 600; color: #f56c6c; margin-bottom: 6px;">停送电失败原因（共 {{ execResult.failureCauses.length }} 项，按左→右顺序）</div>
          <div v-for="(f, idx) in execResult.failureCauses" :key="'fc-' + idx" style="padding: 6px 0; border-top: 1px dashed #fbc4c4;">
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <el-tag type="danger" size="small">{{ idx + 1 }}</el-tag>
              <span style="font-weight: 500;">{{ f.nodeName || f.nodeId }}</span>
              <span v-if="f.handleSuggestion" style="color: #909399; font-size: 12px;">处置建议：{{ f.handleSuggestion }}</span>
            </div>
            <div v-if="(f.scenarioChainResults && f.scenarioChainResults.length) || f.scenarioChainResult" style="margin-top: 6px; display: flex; flex-direction: column; gap: 4px;">
              <div v-for="(sc, scIdx) in (f.scenarioChainResults && f.scenarioChainResults.length ? f.scenarioChainResults : [f.scenarioChainResult])" :key="'sc-' + scIdx" v-show="sc && sc.finalResult === true" style="display: flex; align-items: center; gap: 6px; color: #67c23a;">
                <el-tag type="success" size="small">特定场景</el-tag>
                <span>关联设备子链【{{ sc.ruleName }}】成立（双击该条件节点可查看子链执行链路）</span>
              </div>
            </div>
          </div>
        </div>
        <p style="margin: 4px 0 0 0; color: #909399; font-size: 12px;">提示：可滚动鼠标滚轮缩放，按住空白处拖拽平移</p>
        <div ref="execGraphContainer" class="exec-graph-container" style="width: 100%; height: 55vh; min-height: 420px; margin-top: 8px; border: 1px solid #ebeef5; border-radius: 4px; background: #fafafa; overflow: hidden;"></div>
        <el-table :data="execResult.nodeResults" size="small" class="exec-result-table" style="margin-top: 12px;">
          <el-table-column type="expand" width="40">
            <template #default="scope">
              <div v-if="scope.row.subChainResult && scope.row.subChainResult.nodeResults" style="padding: 8px 16px; background: #f5f7fa; border-radius: 4px;">
                <p style="margin: 0 0 8px 0; font-weight: 500;">
                  子链结果：{{ scope.row.subChainResult.ruleName }} ({{ scope.row.subChainResult.ruleCode }}) — 最终结果：
                  <el-tag :type="scope.row.subChainResult.finalResult === true ? 'success' : 'danger'" size="small">
                    {{ scope.row.subChainResult.finalResult === true ? '成功' : '失败' }}
                  </el-tag>
                </p>
                <el-table :data="scope.row.subChainResult.nodeResults" size="small" border>
                  <el-table-column prop="nodeId" label="节点ID" min-width="180" show-overflow-tooltip />
                  <el-table-column prop="nodeName" label="节点名称" width="90" />
                  <el-table-column prop="description" label="描述" min-width="140" show-overflow-tooltip />
                  <el-table-column prop="passed" label="结果" width="60" align="center">
                    <template #default="subScope">
                      <el-tag
                        :type="getTableRowDisplayPassed(subScope.row, scope.row.subChainResult.nodeResults, null, scope.row.subChainResult.chainType) ? 'success' : 'danger'"
                        size="small"
                      >
                        {{ getTableRowDisplayPassed(subScope.row, scope.row.subChainResult.nodeResults, null, scope.row.subChainResult.chainType) ? '是' : '否' }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column prop="rootCause" label="根因" width="70" align="center">
                    <template #default="subScope">
                      <el-tag v-if="subScope.row.rootCause === true" type="danger" size="small">是</el-tag>
                      <span v-else>-</span>
                    </template>
                  </el-table-column>
                  <el-table-column prop="powerFailureCause" label="停送电失败原因" width="120" align="center">
                    <template #default="subScope">
                      <el-tag v-if="subScope.row.powerFailureCause === true" type="warning" size="small">是</el-tag>
                      <span v-else>-</span>
                    </template>
                  </el-table-column>
                  <el-table-column prop="handleSuggestion" label="处置建议" min-width="160" show-overflow-tooltip />
                  <el-table-column prop="message" label="消息" show-overflow-tooltip />
                </el-table>
              </div>
              <div v-else style="padding: 8px 16px; color: #999;">无子链执行结果</div>
            </template>
          </el-table-column>
          <el-table-column prop="nodeId" label="节点ID" min-width="220" show-overflow-tooltip />
          <el-table-column prop="nodeName" label="节点名称" width="100" />
          <el-table-column prop="description" label="描述" min-width="160" show-overflow-tooltip />
          <el-table-column prop="passed" label="结果" width="60" align="center">
            <template #default="scope">
              <el-tag
                :type="getTableRowDisplayPassed(scope.row, execResult.nodeResults, execGraph, execResult.chainType) ? 'success' : 'danger'"
                size="small"
              >
                {{ getTableRowDisplayPassed(scope.row, execResult.nodeResults, execGraph, execResult.chainType) ? '是' : '否' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="rootCause" label="根因" width="70" align="center">
            <template #default="scope">
              <el-tag v-if="scope.row.rootCause === true" type="danger" size="small">是</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column prop="powerFailureCause" label="停送电失败原因" width="120" align="center">
            <template #default="scope">
              <el-tag v-if="scope.row.powerFailureCause === true" type="warning" size="small">是</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column prop="handleSuggestion" label="处置建议" min-width="160" show-overflow-tooltip />
          <el-table-column prop="message" label="消息" show-overflow-tooltip />
        </el-table>
      </div>
    </el-dialog>

    <!-- 执行历史弹窗 -->
    <el-dialog v-model="historyDialogVisible" title="执行历史" width="960px" @open="onHistoryDialogOpen">
      <div class="history-filter-row" style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
        <el-date-picker
          v-model="historyQuery.timeRange"
          type="datetimerange"
          range-separator="至"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          value-format="YYYY-MM-DD HH:mm:ss"
          format="YYYY-MM-DD HH:mm:ss"
          size="small"
          style="width: 340px;"
        />
        <el-select v-model="historyQuery.lineCodePath" placeholder="线路" clearable size="small" style="width: 140px;" @change="onHistoryLineChange">
          <el-option v-for="item in historyLineOptions" :key="item.lineCodePath" :label="item.lineName" :value="item.lineCodePath" />
        </el-select>
        <el-select v-model="historyQuery.subCodePath" placeholder="变电所" clearable size="small" style="width: 140px;" :disabled="!historyQuery.lineCodePath">
          <el-option v-for="item in historySubstationOptions" :key="item.subCodePath" :label="item.subName" :value="item.subCodePath" />
        </el-select>
        <el-select v-model="historyQuery.finalResult" placeholder="状态" clearable size="small" style="width: 100px;">
          <el-option label="成功" :value="1" />
          <el-option label="失败" :value="0" />
        </el-select>
        <el-button type="primary" size="small" @click="fetchHistoryList">查询</el-button>
        <el-button size="small" @click="resetHistoryQuery">重置</el-button>
      </div>
      <el-table v-loading="historyLoading" :data="historyList" size="small" highlight-current-row @row-click="viewHistoryDetail" class="history-table">
        <el-table-column prop="executeTime" label="执行时间" min-width="150" show-overflow-tooltip />
        <el-table-column prop="ruleName" label="规则名称" min-width="120" show-overflow-tooltip />
        <el-table-column prop="ruleCode" label="规则编码" min-width="120" show-overflow-tooltip />
        <el-table-column prop="chainType" label="类型" width="90" show-overflow-tooltip>
          <template #default="scope">
            {{ CHAIN_TYPE_MAP[scope.row.chainType] || '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="lineName" label="线路" width="100" show-overflow-tooltip />
        <el-table-column prop="subName" label="变电所" width="120" show-overflow-tooltip />
        <el-table-column prop="finalResult" label="状态" width="70" align="center">
          <template #default="scope">
            <el-tag :type="scope.row.finalResult === 1 ? 'success' : 'danger'" size="small">
              {{ scope.row.finalResult === 1 ? '成功' : '失败' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="message" label="消息" min-width="160" show-overflow-tooltip />
      </el-table>
      <div style="display: flex; justify-content: flex-end; margin-top: 12px;">
        <el-pagination
          v-model:current-page="historyQuery.pageNum"
          v-model:page-size="historyQuery.pageSize"
          :total="historyTotal"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next"
          size="small"
          @size-change="fetchHistoryList"
          @current-change="fetchHistoryList"
        />
      </div>
    </el-dialog>

    <!-- 故障诊断列表弹窗 -->
    <el-dialog v-model="diagnosisDialogVisible" title="故障诊断" width="1100px" @open="onDiagnosisDialogOpen">
      <div class="diagnosis-filter-row" style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
        <el-date-picker
          v-model="diagnosisQuery.timeRange"
          type="datetimerange"
          range-separator="至"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          value-format="YYYY-MM-DD HH:mm:ss"
          format="YYYY-MM-DD HH:mm:ss"
          size="small"
          style="width: 340px;"
        />
        <el-select v-model="diagnosisQuery.faultStatus" placeholder="故障状态" clearable size="small" style="width: 120px;">
          <el-option label="未确认" :value="0" />
          <el-option label="已确认" :value="1" />
        </el-select>
        <el-select v-model="diagnosisQuery.chainType" placeholder="故障类型" clearable size="small" style="width: 120px;">
          <el-option label="设备" value="DEVICE" />
          <el-option label="站点" value="STOP_START_POWER" />
          <el-option label="中压环网" value="STOP_START_POWER_MV" />
        </el-select>
        <el-button type="primary" size="small" @click="fetchDiagnosisList">查询</el-button>
        <el-button size="small" @click="resetDiagnosisQuery">重置</el-button>
      </div>
      <el-table v-loading="diagnosisLoading" :data="diagnosisList" size="small" class="diagnosis-table" max-height="520">
        <el-table-column prop="faultStatus" label="故障状态" width="90" align="center">
          <template #default="scope">
            <el-tag :type="scope.row.faultStatus === 1 ? 'success' : 'warning'" size="small">
              {{ scope.row.faultStatus === 1 ? '已确认' : '未确认' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="faultLevel" label="故障等级" width="80" align="center">
          <template #default="scope">
            {{ FAULT_LEVEL_MAP[scope.row.faultLevel] || '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="chainType" label="故障类型" width="90" align="center">
          <template #default="scope">
            {{ FAULT_TYPE_MAP[scope.row.chainType] || '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="diagnosisTime" label="诊断时间" width="160" show-overflow-tooltip />
        <el-table-column prop="faultDescription" label="故障描述" min-width="180" show-overflow-tooltip />
        <el-table-column prop="faultRootCause" label="故障根因" min-width="180" show-overflow-tooltip />
        <el-table-column prop="disposalSuggestion" label="处置建议" min-width="180" show-overflow-tooltip />
        <el-table-column label="操作" width="130" align="center" fixed="right">
          <template #default="scope">
            <el-button type="primary" link size="small" @click="openDiagnosisDetail(scope.row)">详情</el-button>
            <el-button type="primary" link size="small" @click="openFeedbackDialog(scope.row)">诊断反馈</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-dialog>

    <!-- 诊断反馈弹窗 -->
    <el-dialog v-model="feedbackDialogVisible" title="诊断反馈" width="460px">
      <el-form label-position="top">
        <el-form-item label="意见" required>
          <el-select v-model="feedbackForm.disposalOpinion" placeholder="请选择" style="width: 100%;">
            <el-option label="诊断准确" :value="1" />
            <el-option label="诊断错误" :value="0" />
          </el-select>
        </el-form-item>
        <el-form-item label="说明">
          <el-input
            v-model="feedbackForm.disposalRemark"
            type="textarea"
            :rows="4"
            placeholder="选择诊断不准确时，请填写说明"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="feedbackDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="feedbackSubmitting" @click="submitFeedback">确定</el-button>
      </template>
    </el-dialog>

    <!-- 故障诊断详情弹窗（列表中点“详情”打开） -->
    <el-dialog v-model="diagnosisDetailVisible" title="故障诊断详情" width="900px">
      <div v-loading="diagnosisDetailLoading">
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="标题">{{ diagnosisDetail.title || '-' }}</el-descriptions-item>
          <el-descriptions-item label="诊断时间">{{ diagnosisDetail.diagnosisTime || '-' }}</el-descriptions-item>
          <el-descriptions-item label="处置建议">{{ diagnosisDetail.disposalSuggestion || '-' }}</el-descriptions-item>
        </el-descriptions>
        <div style="margin: 12px 0 6px; font-weight: 600;">实时监测</div>
        <el-table :data="diagnosisDetail.realtimeMonitor || []" size="small" border>
          <el-table-column prop="deviceName" label="设备名称" min-width="140" show-overflow-tooltip />
          <el-table-column prop="signalName" label="信号名称" min-width="160" show-overflow-tooltip />
          <el-table-column prop="faultValue" label="故障值" min-width="90" show-overflow-tooltip />
          <el-table-column prop="faultTime" label="故障时间" width="160" show-overflow-tooltip />
          <el-table-column prop="currentValue" label="当前值" min-width="90" show-overflow-tooltip />
          <el-table-column prop="updateTime" label="更新时间" width="160" show-overflow-tooltip />
        </el-table>
      </div>
    </el-dialog>

    <!-- 子链详情/执行结果弹窗（内容与主链执行结果弹窗一致，默认偏移不与主弹窗完全重叠，可拖动） -->
    <el-dialog
      v-model="subChainDialogVisible"
      :title="subChainExecResult ? ('子链执行结果：' + (subChainExecResult.ruleName || '')) : '子链详情'"
      class="sub-chain-dialog"
      width="1000px"
      top="10vh"
      :modal="false"
      draggable
      @closed="destroySubChainGraph"
    >
      <div v-if="subChainDetail">
        <el-form v-if="subChainOptions.length > 1" size="small" style="margin-bottom: 8px;">
          <el-form-item label="切换子链" style="margin-bottom: 0;">
            <el-select v-model="subChainSelectedId" placeholder="请选择子链" style="width: 320px;" @change="onSubChainSelectChange">
              <el-option v-for="opt in subChainOptions" :key="opt.chainId" :label="`${opt.ruleName || opt.chainId}${opt.finalResult === true ? '（成立）' : ''}`" :value="opt.chainId" />
            </el-select>
          </el-form-item>
        </el-form>
        <p v-if="subChainExecResult">
          <strong>最终结果:</strong>
          <el-tag :type="subChainExecResult.finalResult === true ? 'success' : 'danger'">{{ subChainExecResult.finalResult === true ? '成功' : '失败' }}</el-tag>
        </p>
        <p v-else><strong>规则链:</strong> {{ subChainDetail.ruleName }} <el-tag size="small">{{ subChainDetail.ruleCode }}</el-tag></p>
        <p v-if="subChainExecResult" style="margin: 4px 0 0 0; color: #909399; font-size: 12px;">提示：可滚动鼠标滚轮缩放，按住空白处拖拽平移；弹窗可拖动</p>
        <div ref="subChainGraphContainer" class="sub-chain-graph-container" style="width: 100%; height: 50vh; min-height: 360px; margin-top: 8px; border: 1px solid #ebeef5; border-radius: 4px; background: #fafafa; overflow: hidden;"></div>
        <el-table v-if="subChainExecResult && subChainExecResult.nodeResults" :data="subChainExecResult.nodeResults" size="small" class="exec-result-table" style="margin-top: 12px;">
          <el-table-column prop="nodeId" label="节点ID" min-width="220" show-overflow-tooltip />
          <el-table-column prop="nodeName" label="节点名称" width="100" />
          <el-table-column prop="description" label="描述" min-width="160" show-overflow-tooltip />
          <el-table-column prop="passed" label="结果" width="60" align="center">
            <template #default="scope">
              <el-tag :type="getTableRowDisplayPassed(scope.row, subChainExecResult.nodeResults, subChainGraph, subChainDetail?.chainType) ? 'success' : 'danger'" size="small">
                {{ getTableRowDisplayPassed(scope.row, subChainExecResult.nodeResults, subChainGraph, subChainDetail?.chainType) ? '是' : '否' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="rootCause" label="根因" width="70" align="center">
            <template #default="scope">
              <el-tag v-if="scope.row.rootCause === true" type="danger" size="small">是</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column prop="powerFailureCause" label="停送电失败原因" width="120" align="center">
            <template #default="scope">
              <el-tag v-if="scope.row.powerFailureCause === true" type="warning" size="small">是</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column prop="handleSuggestion" label="处置建议" min-width="160" show-overflow-tooltip />
          <el-table-column prop="message" label="消息" show-overflow-tooltip />
        </el-table>
      </div>
    </el-dialog>

    <!-- 模拟执行选择弹窗 -->
    <el-dialog v-model="simulateDialogVisible" title="模拟执行" width="360px">
      <div style="text-align: center; padding: 16px 0;">
        <p style="margin-bottom: 16px; color: #666;">请选择模拟类型：</p>
        <el-radio-group v-model="simulateType" size="large">
          <el-radio-button label="ALL_PASS">全通过</el-radio-button>
          <el-radio-button label="PARTIAL_PASS">部分通过</el-radio-button>
          <el-radio-button label="CLEAR">清除模拟</el-radio-button>
        </el-radio-group>
      </div>
      <template #footer>
        <el-button @click="simulateDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="doSimulate">确定</el-button>
      </template>
    </el-dialog>

    <!-- 快捷键提示弹窗 -->
    <el-dialog v-model="shortcutDialogVisible" title="键盘快捷键" width="420px">
      <el-table :data="shortcutList" size="small" border>
        <el-table-column prop="keys" label="快捷键" width="160" />
        <el-table-column prop="desc" label="功能" />
      </el-table>
    </el-dialog>

    <!-- 规则链执行结果详情弹窗（WebSocket 推送统一展示） -->
    <el-dialog v-model="faultDialogVisible" title="故障诊断" width="80vw" class="fault-dialog" align-center destroy-on-close @closed="onFaultDialogClosed">
      <div v-if="faultResult" class="fault-panel">
        <!-- WebSocket 推送故障诊断实时详情时，替换为与 azh-resource 同源的数据展示 -->
        <template v-if="pushFaultDiagnosis">
          <!-- 故障信号 -->
          <div class="fault-section fault-signals">
            <div class="section-label">故障信号</div>
            <el-table
              v-if="(pushFaultDiagnosis.realtimeMonitor || []).length"
              :data="pushFaultDiagnosis.realtimeMonitor"
              size="small"
              border
              max-height="300"
              :header-cell-style="{ background: '#fff3cd', color: '#856404', fontWeight: 'bold' }"
            >
              <el-table-column prop="deviceName" label="设备名称" min-width="120" show-overflow-tooltip />
              <el-table-column prop="signalName" label="信号名称" min-width="160" show-overflow-tooltip />
              <el-table-column prop="faultValue" label="故障值" min-width="100" show-overflow-tooltip>
                <template #default="{ row }">
                  <span class="fault-value-cell">{{ row.faultValue ?? '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column prop="faultTime" label="故障时间" min-width="160">
                <template #default="{ row }">{{ formatFaultTime(row.faultTime) }}</template>
              </el-table-column>
              <el-table-column prop="currentValue" label="当前值" min-width="100" show-overflow-tooltip>
                <template #default="{ row }">
                  <span class="fault-value-cell">{{ row.currentValue ?? '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column prop="updateTime" label="更新时间" min-width="160">
                <template #default="{ row }">{{ formatFaultTime(row.updateTime) }}</template>
              </el-table-column>
            </el-table>
            <div v-else class="signal-empty">无</div>
          </div>

          <!-- 故障诊断 -->
          <div class="fault-section fault-diagnosis-info">
            <div class="section-label">故障诊断</div>
            <div class="diagnosis-info-card">
              <div class="diagnosis-tags">
                <el-tag v-if="pushFaultDiagnosis.faultDiagnosis?.faultLevel" type="danger" effect="dark" size="small">
                  {{ pushFaultDiagnosis.faultDiagnosis.faultLevel }}
                </el-tag>
                <el-tag v-if="pushFaultDiagnosis.faultDiagnosis?.faultType" type="primary" size="small">
                  {{ pushFaultDiagnosis.faultDiagnosis.faultType }}
                </el-tag>
              </div>
              <div class="diagnosis-title">
                {{ pushFaultDiagnosis.faultDiagnosis?.title || pushFaultDiagnosis.title || '-' }}
              </div>
              <div class="diagnosis-root-cause">
                <span class="root-cause-label">故障根因</span>
                <span>{{ pushFaultDiagnosis.faultDiagnosis?.faultRootCause || '-' }}</span>
              </div>
              <template v-if="pushFaultDiagnosis.faultDiagnosis?.subChainList?.length">
                <div
                  v-for="(sub, idx) in pushFaultDiagnosis.faultDiagnosis.subChainList"
                  :key="'sub-chain-' + idx"
                  class="diagnosis-sub-chain"
                >
                  <div class="diagnosis-tags">
                    <el-tag v-if="sub.faultLevel" type="danger" effect="dark" size="small">{{ sub.faultLevel }}</el-tag>
                    <el-tag v-if="sub.faultType" type="primary" size="small">{{ sub.faultType }}</el-tag>
                  </div>
                  <div class="sub-chain-title">{{ sub.title || '-' }}</div>
                  <div class="sub-chain-root-cause">
                    <span class="root-cause-label">故障根因</span>
                    <span>{{ sub.faultRootCause || '-' }}</span>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <!-- 处置建议 -->
          <div class="fault-section fault-suggestion">
            <div class="section-label">处置建议</div>
            <div class="suggestion-text" v-html="formatSuggestion(pushFaultDiagnosis.disposalSuggestion)"></div>
          </div>
        </template>

        <!-- 暂未收到故障诊断 WebSocket 推送时，展示加载占位（推送到达后自动替换为故障信号/故障诊断/处置建议） -->
        <div v-else class="fault-loading" style="text-align: center; padding: 48px 0; color: #909399;">
          <div v-if="!faultDiagnosisPollExhausted">正在接收故障诊断推送...</div>
          <div v-else>
            <div>未获取到故障诊断数据</div>
            <div style="font-size: 12px; margin-top: 8px;">请检查 WebSocket 连接或后端日志</div>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button type="primary" @click="faultDialogVisible = false">确定</el-button>
        <el-button @click="faultDialogVisible = false">取消</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick, reactive, computed, getCurrentInstance } from 'vue'
import { Graph } from '@antv/x6'
import { Selection } from '@antv/x6-plugin-selection'
import { Snapline } from '@antv/x6-plugin-snapline'
import { Keyboard } from '@antv/x6-plugin-keyboard'
import { History } from '@antv/x6-plugin-history'
import { Clipboard } from '@antv/x6-plugin-clipboard'
import { Transform } from '@antv/x6-plugin-transform'
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus'
import {
  CircleCheck, VideoPlay, RefreshLeft, RefreshRight,
  CopyDocument, DocumentCopy, Delete, FullScreen,
  ZoomIn, ZoomOut, Aim, ScaleToOriginal,
  DeleteFilled, QuestionFilled, Plus, Edit, Brush, CirclePlus, ArrowLeft, Clock,
  MoreFilled, Warning, Document
} from '@element-plus/icons-vue'
import { listChains, listAllChains, getChainDetail, saveChain, updateChain, changeChainStatus, deleteChain, executeChain as executeChainApi, simulateChain as simulateChainApi, clearSimulateCache as clearSimulateCacheApi, simulateByCodeWithSignals as simulateByCodeWithSignalsApi, listSignals, listLines, listSubstations, listExecuteHistory, getExecuteHistoryDetail, listFaultDiagnosis, feedbackFaultDiagnosis, getFaultDiagnosisRealtimeDetail } from '../api/ruleEngine'
import { getDeviceTreeStructure } from '../api/deviceTree'
import ruleChainWebSocketService from '../utils/ruleChainWebsocket'
import { debounce } from 'lodash-es'

const graphContainer = ref(null)
let graph = null

let dialogDragCleanup = null

// 为故障/执行结果弹窗启用标题栏拖动
function enableFaultDialogDrag() {
  if (dialogDragCleanup) {
    dialogDragCleanup()
    dialogDragCleanup = null
  }
  nextTick(() => {
    const headerEl = document.querySelector('.fault-dialog .el-dialog__header')
    const dialogEl = document.querySelector('.fault-dialog .el-dialog')
    if (!headerEl || !dialogEl) return

    headerEl.style.cursor = 'move'
    headerEl.style.userSelect = 'none'

    let isDragging = false
    let startX = 0
    let startY = 0
    let initialX = 0
    let initialY = 0

    const getTranslate = () => {
      const style = window.getComputedStyle(dialogEl)
      const matrix = new DOMMatrixReadOnly(style.transform)
      return { x: matrix.m41, y: matrix.m42 }
    }

    const onMouseMove = (e) => {
      if (!isDragging) return
      const dx = e.clientX - startX
      const dy = e.clientY - startY
      dialogEl.style.transform = `translate(${initialX + dx}px, ${initialY + dy}px)`
    }

    const onMouseUp = () => {
      isDragging = false
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    const onMouseDown = (e) => {
      isDragging = true
      startX = e.clientX
      startY = e.clientY
      const t = getTranslate()
      initialX = t.x
      initialY = t.y
      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)
    }

    headerEl.addEventListener('mousedown', onMouseDown)
    dialogDragCleanup = () => {
      headerEl.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  })
}

const chainList = ref([])
const currentChain = ref({})
window.__currentChain = currentChain

// ===== 规则链列表虚拟滚动 =====
const CHAIN_ROW_HEIGHT = 46
const CHAIN_ROW_BUFFER = 5
const chainListRef = ref(null)
const chainScrollTop = ref(0)
const chainViewportH = ref(0)
let chainListResizeObserver = null

const chainTotalHeight = computed(() => chainList.value.length * CHAIN_ROW_HEIGHT)
const chainStartIndex = computed(() =>
  Math.max(0, Math.floor(chainScrollTop.value / CHAIN_ROW_HEIGHT) - CHAIN_ROW_BUFFER)
)
const chainEndIndex = computed(() =>
  Math.min(
    chainList.value.length,
    Math.ceil((chainScrollTop.value + chainViewportH.value) / CHAIN_ROW_HEIGHT) + CHAIN_ROW_BUFFER
  )
)
const visibleChains = computed(() => chainList.value.slice(chainStartIndex.value, chainEndIndex.value))
const chainOffsetY = computed(() => chainStartIndex.value * CHAIN_ROW_HEIGHT)

function onChainListScroll(e) {
  chainScrollTop.value = e.target.scrollTop
}

// 列表数据刷新后回到顶部，避免停留在旧滚动位置
function resetChainListScroll() {
  chainScrollTop.value = 0
  if (chainListRef.value) chainListRef.value.scrollTop = 0
}

const chainDialogVisible = ref(false)
const chainDialogMode = ref('create')
const chainForm = reactive({ ruleName: '', ruleCode: '', description: '', chainType: '', faultLevel: null, lineCodePath: '', subCodePath: '', status: 1 })
let editingChainDetail = null

const chainTypeFilter = ref('')
const statusFilter = ref('')
const ruleCodeFilter = ref('')
const ruleNameFilter = ref('')
const lineCodePathFilter = ref('')
const subCodePathFilter = ref('')
const lineList = ref([])
const substationList = ref([])
const lineFilterOptions = ref([])
const substationFilterOptions = ref([])
const rightPanelMode = ref('props')

// 规则类型（新增/编辑可选）：设备 / 停送电逻辑(站点) / 停送电逻辑(中压环网)
const CHAIN_TYPE_OPTIONS = [
  { label: '设备', value: 'DEVICE' },
  { label: '停送电逻辑(站点)', value: 'STOP_START_POWER' },
  { label: '停送电逻辑(中压环网)', value: 'STOP_START_POWER_MV' }
]

// 类型显示映射（保留已下线的历史类型，避免已有数据显示为空）
const CHAIN_TYPE_MAP = {
  DEVICE: '设备',
  STOP_START_POWER: '停送电逻辑(站点)',
  STOP_START_POWER_MV: '停送电逻辑(中压环网)',
  MAIN_SUBSTATION: '主所',
  MV_RING_NETWORK: '中压环网',
  INTERLOCK_TRIP: '连锁联跳'
}

// 故障诊断列表-故障类型展示映射
const FAULT_TYPE_MAP = {
  DEVICE: '设备',
  STOP_START_POWER: '站点',
  STOP_START_POWER_MV: '中压环网'
}

// 故障等级选项：一级~四级
const FAULT_LEVEL_OPTIONS = [
  { label: '一级', value: 1 },
  { label: '二级', value: 2 },
  { label: '三级', value: 3 },
  { label: '四级', value: 4 }
]

// 故障等级显示映射
const FAULT_LEVEL_MAP = { 1: '一级', 2: '二级', 3: '三级', 4: '四级' }

// 是否为停送电逻辑类型（站点 STOP_START_POWER / 中压环网 STOP_START_POWER_MV）
function isStopStartPower(chainType) {
  return chainType === 'STOP_START_POWER' || chainType === 'STOP_START_POWER_MV'
}

// 是否必填故障等级：停送电逻辑(站点/中压环网)必填
function requireFaultLevel(chainType) {
  return isStopStartPower(chainType)
}

// 是否必填变电所：设备、停送电逻辑(站点)必填；停送电逻辑(中压环网)非必填
function requireSubstation(chainType) {
  return chainType === 'DEVICE' || chainType === 'STOP_START_POWER'
}

const deviceTree = ref([])
const deviceTreeSearch = ref('')
const signalList = ref([])

const filteredDeviceTree = computed(() => {
  if (!deviceTreeSearch.value) return deviceTree.value
  const kw = deviceTreeSearch.value.trim().toLowerCase()
  if (!kw) return deviceTree.value

  function dfs(node) {
    const label = String(getTreeLabel(node) || '').toLowerCase()
    const selfMatch = label.includes(kw)
    let filteredChildren = []
    if (node.children && node.children.length) {
      for (const child of node.children) {
        const res = dfs(child)
        if (res) filteredChildren.push(res)
      }
    }
    if (selfMatch || filteredChildren.length) {
      return { ...node, children: filteredChildren }
    }
    return null
  }

  return deviceTree.value.map(n => dfs(n)).filter(Boolean)
})

// 故障弹窗相关计算属性
const triggeredSubChains = computed(() => {
  const result = faultResult.value?.result
  if (!result?.nodeResults) return []
  // 设备类型规则链成立时，展示通过（触发）的子链；其他类型按故障模式展示对应状态子链
  const showPassed = result.chainType === 'DEVICE' ? true : !isFaultMode.value
  return result.nodeResults.filter(
    n => n.nodeType === 'SUB_CHAIN' && n.passed === showPassed && n.subChainResult
  )
})

// 关键触发信号/处置建议的生效范围：存在条件成立的子链时优先展示子链，否则展示主链
const effectiveSignalNodes = computed(() => {
  const result = faultResult.value?.result
  if (!result?.nodeResults) return []
  const showPassed = result.chainType === 'DEVICE' ? true : !isFaultMode.value
  const hasSignal = n => n.signalCode && String(n.signalCode).trim() !== ''
  const subChains = triggeredSubChains.value
  let nodes
  if (subChains.length) {
    nodes = subChains.flatMap(subNode =>
      (subNode.subChainResult?.nodeResults || []).filter(
        n => n.nodeType === 'CONDITION' && n.passed === showPassed && hasSignal(n)
      )
    )
  } else {
    nodes = result.nodeResults.filter(
      n => n.nodeType === 'CONDITION' && n.passed === showPassed && hasSignal(n)
    )
  }
  // 设备类型规则链：引擎会对所有节点无条件求值，需按可视化走通状态过滤，避免未走通分支上的条件节点被展示
  if (result.chainType === 'DEVICE') {
    const visualNodes = subChains.length
      ? subChains.flatMap(subNode => subNode.subChainResult?.nodeResults || [])
      : result.nodeResults
    const visualEdges = subChains.length
      ? subChains.flatMap(subNode => subNode.subChainResult?.edges || [])
      : result.edges
    const visualMap = computeVisualPassedMapFromEdges(visualNodes, visualEdges, result.chainType)
    nodes = nodes.filter(n => visualMap.get(n.nodeId) === true)
  }
  // 同一信号码标被多个条件节点引用时去重，避免故障信号表格重复展示
  const seen = new Set()
  return nodes.filter(n => {
    if (seen.has(n.signalCode)) return false
    seen.add(n.signalCode)
    return true
  })
})

function getSubChainDeviceText(subNode) {
  const subName = faultResult.value?.chainInfo?.subName || '-'
  // 子链内每个条件节点设备名称相同，取任意一个带有设备名称的条件节点
  const anyNode = subNode.subChainResult?.nodeResults?.find(
    n => n.nodeType === 'CONDITION' && n.deviceName
  )
  const deviceText = anyNode?.deviceName || ''
  return deviceText ? `${subName} / ${deviceText}` : subName
}

function getSubChainRootCauseNodes(subNode) {
  const subResult = subNode?.subChainResult
  const nodeResults = subResult?.nodeResults
  if (!nodeResults) return []
  // 使用子链边快照计算可视化通过状态，过滤掉子条件不成立的根因逻辑节点
  const visualMap = computeVisualPassedMapFromEdges(nodeResults, subResult?.edges, subResult?.chainType)
  return nodeResults
    .filter(n => n.rootCause === true && visualMap.get(n.nodeId) === true)
    .map(n => n.nodeName)
    .filter(Boolean)
}

const isFaultMode = computed(() => {
  const result = faultResult.value?.result
  if (!result) return false
  // 设备类型：规则链成立（finalResult=true）即为故障/触发
  if (result.chainType === 'DEVICE') {
    return result.finalResult === true
  }
  return result.finalResult === false
})

const signalDisplayList = computed(() => {
  return effectiveSignalNodes.value.map(n => {
    const cfgNode = faultResult.value?.chainNodes?.find(cn => cn.nodeId === n.nodeId)
    let cfg = {}
    try {
      cfg = JSON.parse(cfgNode?.configJson || '{}')
    } catch (e) {
      cfg = {}
    }
    const deviceName = n.deviceName || cfg.deviceName || ''
    const signalName = n.signalName || cfg.signalName || ''
    return { ...n, deviceName, signalName }
  })
})

const suggestionText = computed(() => {
  const result = faultResult.value?.result
  if (!result?.nodeResults || !isFaultMode.value) return ''

  const subChains = triggeredSubChains.value
  const suggestions = []

  // 存在条件成立的子链时，优先展示子链中链路成立节点的处置建议
  if (subChains.length) {
    subChains.forEach(subNode => {
      const subResult = subNode.subChainResult
      const subNodes = subResult?.nodeResults || []
      const subEdges = subResult?.edges
      const visualMap = computeVisualPassedMapFromEdges(subNodes, subEdges, subResult?.chainType)
      subNodes
        .filter(n => visualMap.get(n.nodeId) === true && n.handleSuggestion)
        .forEach(n => suggestions.push(n.handleSuggestion))
    })
  } else {
    // 无子链时展示主链中链路成立节点的处置建议
    const visualMap = computeVisualPassedMapFromEdges(result.nodeResults, faultResult.value?.chainEdges, result.chainType)
    result.nodeResults
      .filter(n => visualMap.get(n.nodeId) === true && n.handleSuggestion)
      .forEach(n => suggestions.push(n.handleSuggestion))
  }

  return suggestions.length ? [...new Set(suggestions)].join('；') : ''
})

const mainRootCauseNodes = computed(() => {
  const result = faultResult.value?.result
  if (!result?.nodeResults) return []
  // 按子树聚合计算通过状态，过滤掉子条件不成立的根因逻辑节点
  const visualMap = computeVisualPassedMapFromEdges(result.nodeResults, faultResult.value?.chainEdges, result.chainType)
  return result.nodeResults
    .filter(n => n.rootCause === true && visualMap.get(n.nodeId) === true)
    .map(n => n.nodeName)
    .filter(Boolean)
})

// 停送电逻辑失败原因：后端收集的全部未通过条件节点（按左→右顺序），可能带特定场景子链结果
const failureCauseList = computed(() => {
  const result = faultResult.value?.result
  if (!result) return []
  return result.failureCauses || []
})

const chainResultSuffix = computed(() => {
  if (faultResult.value?.result?.chainType === 'DEVICE') return ''
  return faultResult.value?.result?.finalResult === false ? '失败' : '成功'
})

// 故障等级展示文本：按规则链配置的故障等级生成"【X级故障】"，未配置时兜底为"【故障】"
const faultLevelText = computed(() => {
  if (!isFaultMode.value) return ''
  const level = faultResult.value?.chainInfo?.faultLevel
  const name = FAULT_LEVEL_MAP[level]
  return name ? `【${name}故障】` : '【故障】'
})

function formatSuggestion(text) {
  if (!text) return '<div class="suggestion-empty">暂无处置建议</div>'
  // 将 /处置建议： 或 /处置建议: 替换为换行，再按换行分段
  const normalized = text
    .replace(/\/处置建议[：:]/g, '\n')
    .replace(/处置建议[：:]/g, '')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)
  if (!normalized.length) return '<div class="suggestion-empty">暂无处置建议</div>'
  return normalized.map(s => `<p>${escapeHtml(s)}</p>`).join('')
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatFaultTime(time) {
  if (!time) return '-'
  const d = new Date(time)
  if (isNaN(d.getTime())) return String(time)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const selectedNode = ref(null)
const selectedNodeData = reactive({ nodeName: '', nodeType: '', description: '', isRootCause: 0, isPowerFailureCause: 0, isStart: 0, handleSuggestion: '' })
const isLogicNode = computed(() => selectedNodeData.nodeType === 'AND' || selectedNodeData.nodeType === 'OR')
const graphStructureVersion = ref(0)
const SIGNAL_TIME_DEFAULT_CONFIG = {
  signalTimeMode: 'FAULT',
  signalTimeBeforeOffset: 1,
  signalTimeBeforeUnit: 'SECOND',
  signalTimeAfterOffset: 1,
  signalTimeAfterUnit: 'SECOND'
}
const conditionConfig = reactive({
  ...SIGNAL_TIME_DEFAULT_CONFIG,
  deviceCode: '',
  deviceCodePath: '',
  deviceName: '',
  signalCode: '',
  signalName: '',
  operator: '==',
  targetValue: '',
  simulateTargetValue: '',
  targetType: 'CONSTANT',
  minValue: null,
  maxValue: null,
  refChainIds: []
})

// 首条件节点是唯一 START 节点唯一直连的 CONDITION；结构不合法时不认定首节点
function getStartConditionNode() {
  if (!graph) return null
  const startNodes = graph.getNodes().filter(n => n.getData()?.nodeType === 'START')
  if (startNodes.length !== 1) return null
  const outgoingEdges = graph.getOutgoingEdges(startNodes[0]) || []
  if (outgoingEdges.length !== 1) return null
  const target = outgoingEdges[0].getTargetCell()
  return target?.isNode() && target.getData()?.nodeType === 'CONDITION' ? target : null
}

const showSignalTimeConfig = computed(() => {
  // 画布连线变化后重新判断当前节点是否为首条件节点
  graphStructureVersion.value
  return currentChain.value.chainType === 'DEVICE' &&
    selectedNodeData.nodeType === 'CONDITION' &&
    selectedNode.value &&
    getStartConditionNode()?.id !== selectedNode.value.id
})
const subChainConfig = reactive({ refChainId: null })
const chainOptions = ref([])
// 条件节点「特定场景子链」可选的设备类型规则链（停送电逻辑条件下仅可选设备类型）
const deviceChainOptions = computed(() => (chainOptions.value || []).filter(c => c.chainType === 'DEVICE'))

const execDialogVisible = ref(false)
const execResult = ref(null)
const faultDialogVisible = ref(false)
const faultResult = ref(null)
// WebSocket 推送的故障诊断实时详情（与 azh-resource 通道数据一致），用于覆盖 faultDialogVisible 弹窗内容
const pushFaultDiagnosis = ref(null)
// 是否已通过 WebSocket 收到故障诊断推送（用于避免 HTTP 兜底覆盖实时推送）
const wsFaultDiagnosisReceived = ref(false)
// 故障诊断兜底拉取轮询定时器与计数
let faultDiagnosisPollTimer = null
let faultDiagnosisPollCount = 0
const FAULT_DIAGNOSIS_POLL_MAX = 5
const FAULT_DIAGNOSIS_POLL_INTERVAL = 2000
// 兜底轮询是否已结束且未获取到数据（用于占位文案切换）
const faultDiagnosisPollExhausted = ref(false)

const execGraphContainer = ref(null)
let execGraph = null
let execGraphCells = null

const historyDialogVisible = ref(false)
const historyLoading = ref(false)
const historyList = ref([])
const historyTotal = ref(0)
const historyQuery = reactive({
  pageNum: 1,
  pageSize: 10,
  timeRange: [],
  lineCodePath: '',
  subCodePath: '',
  finalResult: ''
})
const historyLineOptions = ref([])
const historySubstationOptions = ref([])

// 故障诊断列表
const diagnosisDialogVisible = ref(false)
const diagnosisLoading = ref(false)
const diagnosisList = ref([])
const diagnosisQuery = reactive({
  timeRange: [],
  faultStatus: '',
  chainType: ''
})

// 诊断反馈
const feedbackDialogVisible = ref(false)
const feedbackSubmitting = ref(false)
const feedbackForm = reactive({
  id: null,
  disposalOpinion: 1,
  disposalRemark: ''
})

// 故障诊断详情（实时详情）
const diagnosisDetailVisible = ref(false)
const diagnosisDetailLoading = ref(false)
const diagnosisDetail = ref({ title: '', diagnosisTime: '', disposalSuggestion: '', realtimeMonitor: [] })

const simulateDialogVisible = ref(false)
const simulateType = ref('ALL_PASS')
const subChainDialogVisible = ref(false)
const subChainDetail = ref(null)
const subChainExecResult = ref(null)
const subChainParentVisualPassed = ref(null)
// 子链弹窗切换选项（当条件节点配置了多个特定场景子链时使用）
const subChainOptions = ref([])
const subChainSelectedId = ref(null)
const subChainGraphContainer = ref(null)
let subChainGraph = null

const canUndo = ref(false)
const canRedo = ref(false)
const zoomScale = ref(100)
const isDirty = ref(false)
// 执行/模拟高亮属于程序性样式变更，不应标记为未保存
const ignoreDirtyMark = ref(false)
const shortcutDialogVisible = ref(false)
const draggingNodeType = ref(null)

// 页面关闭前提示未保存修改
function beforeUnloadHandler(e) {
  if (isDirty.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}
const nodeAddCount = ref(0)
const floatingToolbarStyle = ref({ left: '-9999px', top: '-9999px' })

const nodeTemplates = [
  { type: 'START', label: '开始', color: '#67c23a' },
  { type: 'CONDITION', label: '条件', color: '#409eff' },
  { type: 'AND', label: '与', color: '#9254de' },
  { type: 'OR', label: '或', color: '#e6a23c' },
  { type: 'SUB_CHAIN', label: '子链', color: '#13c2c2' },
  { type: 'END', label: '结束', color: '#f56c6c' }
]

const shortcutList = [
  { keys: 'Ctrl + Z', desc: '撤销上一步操作' },
  { keys: 'Ctrl + Y / Ctrl+Shift+Z', desc: '重做' },
  { keys: 'Ctrl + C', desc: '复制选中节点/边' },
  { keys: 'Ctrl + V', desc: '粘贴' },
  { keys: 'Ctrl + A', desc: '全选画布' },
  { keys: 'Delete / Backspace', desc: '删除选中' },
  { keys: 'Ctrl + +', desc: '放大画布' },
  { keys: 'Ctrl + -', desc: '缩小画布' },
  { keys: 'Ctrl + 0', desc: '重置缩放' },
  { keys: 'Ctrl + 1', desc: '画布内容居中' },
  { keys: '鼠标滚轮 + Ctrl', desc: '缩放画布' },
  { keys: '鼠标左键拖拽空白处', desc: '平移画布' }
]

// 注册节点
Graph.registerNode('rule-node', {
  inherit: 'rect',
  width: 156,
  height: 52,
  attrs: {
    body: {
      rx: 4,
      ry: 4,
      stroke: '#ccc',
      strokeWidth: 1,
      fill: '#fff'
    },
    label: {
      fill: '#333',
      fontSize: 12,
      textWrap: { width: 146, ellipsis: true }
    },
    title: {
      text: ''
    }
  },
  markup: [
    { tagName: 'rect', selector: 'body' },
    { tagName: 'text', selector: 'label' },
    { tagName: 'title', selector: 'title' }
  ],
  ports: {
    groups: {
      top: { position: 'top', attrs: { circle: { r: 0, magnet: true, stroke: 'transparent', fill: 'transparent' } } },
      bottom: { position: 'bottom', attrs: { circle: { r: 0, magnet: true, stroke: 'transparent', fill: 'transparent' } } },
      left: { position: 'left', attrs: { circle: { r: 0, magnet: true, stroke: 'transparent', fill: 'transparent' } } },
      right: { position: 'right', attrs: { circle: { r: 0, magnet: true, stroke: 'transparent', fill: 'transparent' } } }
    },
    items: [
      { id: 'top', group: 'top' },
      { id: 'bottom', group: 'bottom' },
      { id: 'left', group: 'left' },
      { id: 'right', group: 'right' }
    ]
  }
})

Graph.registerEdge('rule-edge', {
  inherit: 'edge',
  attrs: {
    line: {
      stroke: '#5a6c7d',
      strokeWidth: 2,
      targetMarker: {
        name: 'block',
        width: 10,
        height: 8,
        fill: '#5a6c7d',
        stroke: '#5a6c7d'
      }
    }
  },
  router: { name: 'manhattan' },
  connector: { name: 'rounded' }
})

function initGraph() {
  if (window.__ruleGraph) {
    window.__ruleGraph.dispose()
    window.__ruleGraph = null
  }
  graph = new Graph({
    container: graphContainer.value,
    grid: true,
    mousewheel: { enabled: true, zoomAtMousePosition: true, modifiers: ['ctrl', 'meta'] },
    connecting: {
      router: 'manhattan',
      connector: { name: 'rounded' },
      allowBlank: false,
      allowLoop: false,
      allowMulti: true,
      highlight: true,
      snap: { radius: 20 },
      createEdge() {
        return graph.createEdge({ shape: 'rule-edge' })
      },
      validateConnection({ sourceCell, targetCell, sourceMagnet, targetMagnet, sourcePort, targetPort }) {
        if (!sourceMagnet || !targetMagnet || sourceMagnet === targetMagnet) return false
        // 禁止自环
        if (sourceCell === targetCell) return false
        // 树形规则引擎：只允许从父节点右侧连接到子节点左侧（支持多入边）
        if (sourcePort !== 'right' || targetPort !== 'left') return false
        // 去重：避免两节点之间重复连线
        const exists = graph.getEdges().some(e => {
          const s = e.getSourceCell()
          const t = e.getTargetCell()
          return s && s === sourceCell && t && t === targetCell
        })
        return !exists
      }
    },
    panning: { enabled: true, eventTypes: ['leftMouseDown', 'mouseWheel'] }
  })

  graph.use(new Selection({ enabled: true, multiple: true, rubberband: true, showNodeSelectionBox: true, showEdgeSelectionBox: true }))
  graph.use(new Snapline({ enabled: true }))
  graph.use(new Keyboard({
    enabled: true,
    // 焦点在输入框/文本域/下拉/可编辑元素时，屏蔽画布快捷键（delete/backspace/ctrl+a/c/v/z…），
    // 避免编辑节点属性（如「模拟目标值」）时按退格误删选中节点。guard 返回 false 即忽略该快捷键。
    guard: (e) => {
      const t = (e && (e.target || e.srcElement)) || document.activeElement
      if (!t) return true
      const tag = t.tagName ? t.tagName.toLowerCase() : ''
      return !(tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable)
    }
  }))
  graph.use(new History({ enabled: true }))
  graph.use(new Clipboard({ enabled: true }))
  graph.use(new Transform({ enabled: true, resizing: { minWidth: 80, minHeight: 30 }, rotating: false }))

  // 更新浮动工具栏位置（使用 DOM getBoundingClientRect 确保精准定位）
  function updateFloatingToolbar() {
    const node = selectedNode.value
    if (!node || !graph || !graphContainer.value) {
      floatingToolbarStyle.value = { left: '-9999px', top: '-9999px' }
      return
    }
    try {
      const containerRect = graphContainer.value.getBoundingClientRect()
      const view = node.findView(graph)
      if (!view || !view.container) {
        floatingToolbarStyle.value = { left: '-9999px', top: '-9999px' }
        return
      }
      const nodeRect = view.container.getBoundingClientRect()
      // 工具栏宽度假设约 120px，取半宽 60；高度约 28px，向上偏移 32px 紧贴节点
      const x = nodeRect.left - containerRect.left + nodeRect.width / 2 - 60
      const y = nodeRect.top - containerRect.top - 32
      floatingToolbarStyle.value = {
        left: `${Math.max(0, x)}px`,
        top: `${Math.max(0, y)}px`
      }
    } catch (e) {
      floatingToolbarStyle.value = { left: '-9999px', top: '-9999px' }
    }
  }

  // 监听历史栈变化，更新按钮状态
  graph.on('history:change', () => {
    canUndo.value = graph.canUndo()
    canRedo.value = graph.canRedo()
  })

  // 监听画布内容变化，标记为未保存并刷新首条件节点判断
  const markDirty = () => {
    graphStructureVersion.value++
    if (ignoreDirtyMark.value) return
    isDirty.value = true
  }
  graph.on('cell:changed', markDirty)
  graph.on('cell:added', markDirty)
  graph.on('cell:removed', markDirty)

  // 监听缩放变化
  graph.on('scale', ({ sx }) => {
    zoomScale.value = Math.round(sx * 100)
    updateFloatingToolbar()
  })

  // 节点移动时更新工具栏位置
  graph.on('node:moved', ({ node }) => {
    if (selectedNode.value && selectedNode.value.id === node.id) {
      updateFloatingToolbar()
    }
  })

  // 键盘快捷键绑定
  graph.bindKey(['ctrl+z', 'meta+z'], () => {
    if (graph.canUndo()) {
      graph.undo()
      return false
    }
  })
  graph.bindKey(['ctrl+y', 'meta+shift+z', 'ctrl+shift+z'], () => {
    if (graph.canRedo()) {
      graph.redo()
      return false
    }
  })
  graph.bindKey(['ctrl+c', 'meta+c'], () => {
    const cells = graph.getSelectedCells()
    if (cells.length) {
      graph.copy(cells)
      ElMessage.success('已复制')
    }
    return false
  })
  graph.bindKey(['ctrl+v', 'meta+v'], () => {
    pasteSelected()
    return false
  })
  graph.bindKey(['ctrl+a', 'meta+a'], () => {
    graph.select(graph.getCells())
    return false
  })
  graph.bindKey(['delete', 'backspace'], () => {
    // 正在输入框/文本域编辑时，删除键用于删字符，不触发画布删节点（兜底，避免误删选中节点）
    if (isEditingText()) return
    const cells = graph.getSelectedCells()
    if (cells.length === 1 && cells[0].isNode()) {
      // 统一走单节点删除逻辑：停送电逻辑保持手动布局，设备类型提升子节点并重新布局
      deleteSingleNode(cells[0])
    } else if (cells.length) {
      graph.removeCells(cells)
    }
    return false
  })
  graph.bindKey(['ctrl+=', 'meta+='], () => {
    graph.zoom(0.2)
    return false
  })
  graph.bindKey(['ctrl+-', 'meta+-'], () => {
    graph.zoom(-0.2)
    return false
  })
  graph.bindKey(['ctrl+0', 'meta+0'], () => {
    graph.zoomTo(1)
    return false
  })
  graph.bindKey(['ctrl+1', 'meta+1'], () => {
    graph.centerContent()
    return false
  })

  graph.on('selection:changed', () => {
    const cells = graph.getSelectedCells()
    if (cells.length === 1 && cells[0].isNode()) {
      selectedNode.value = cells[0]
      updateFloatingToolbar()
      const data = cells[0].getData() || {}
      selectedNodeData.nodeName = data.nodeName || ''
      selectedNodeData.nodeType = data.nodeType || ''
      selectedNodeData.description = data.description || ''
      selectedNodeData.isRootCause = data.isRootCause ?? 0
      selectedNodeData.isPowerFailureCause = data.isPowerFailureCause ?? 0
      selectedNodeData.isStart = data.isStart ?? 0
      selectedNodeData.handleSuggestion = data.handleSuggestion || ''
      if (data.nodeType === 'CONDITION' && data.configJson) {
        const cfg = typeof data.configJson === 'string' ? JSON.parse(data.configJson) : data.configJson
        // 补齐全部字段默认值：新增节点的 configJson 只含 operator/targetType 等少数字段，
        // 缺少的字段（设备、信号、目标值、信号时间等）必须用默认值覆盖，避免残留上一个选中节点的配置
        const mergedCfg = { ...SIGNAL_TIME_DEFAULT_CONFIG, deviceCode: '', deviceCodePath: '', deviceName: '', signalCode: '', signalName: '', operator: '==', targetValue: '', simulateTargetValue: '', targetType: 'CONSTANT', minValue: null, maxValue: null, refChainIds: [], ...cfg }
        // 兼容旧版单值 refChainId：自动转为 refChainIds 数组
        if (mergedCfg.refChainId && (!mergedCfg.refChainIds || !mergedCfg.refChainIds.length)) {
          mergedCfg.refChainIds = [mergedCfg.refChainId]
        }
        Object.assign(conditionConfig, mergedCfg)
        // 清理已废弃的单值字段，避免再次保存时残留
        delete conditionConfig.refChainId
        if (cfg.deviceCodePath) {
          loadSignals(cfg.deviceCodePath)
        } else if (cfg.deviceCode) {
          loadSignals(cfg.deviceCode)
        } else {
          // 新节点未绑定设备时清空信号下拉，避免残留上一个选中节点的信号列表
          signalList.value = []
        }
      } else if (data.nodeType === 'SUB_CHAIN') {
        const cfg = data.configJson ? (typeof data.configJson === 'string' ? JSON.parse(data.configJson) : data.configJson) : {}
        subChainConfig.refChainId = cfg.refChainId || null
        Object.assign(conditionConfig, { ...SIGNAL_TIME_DEFAULT_CONFIG, deviceCode: '', deviceCodePath: '', deviceName: '', signalCode: '', signalName: '', operator: '==', targetValue: '', simulateTargetValue: '', targetType: 'CONSTANT', minValue: null, maxValue: null, refChainIds: [] })
      } else {
        Object.assign(conditionConfig, { ...SIGNAL_TIME_DEFAULT_CONFIG, deviceCode: '', deviceCodePath: '', deviceName: '', signalCode: '', signalName: '', operator: '==', targetValue: '', simulateTargetValue: '', targetType: 'CONSTANT', minValue: null, maxValue: null, refChainIds: [] })
        subChainConfig.refChainId = null
      }
    } else {
      selectedNode.value = null
      updateFloatingToolbar()
    }
  })

  // 暴露 graph 实例供调试/自动化使用
  window.__ruleGraph = graph

  // 双击子链节点/绑定了子链的条件节点 打开被引用链详情
  graph.on('node:dblclick', ({ node }) => {
    const data = node.getData() || {}
    const cfg = data.configJson ? (typeof data.configJson === 'string' ? JSON.parse(data.configJson) : data.configJson) : {}
    if (data.nodeType === 'SUB_CHAIN') {
      if (cfg.refChainId) {
        openSubChainDialog(cfg.refChainId)
      } else {
        ElMessage.warning('该子链节点未配置引用链')
      }
    } else if (data.nodeType === 'CONDITION') {
      // 条件节点绑定了"特定场景"设备子链：双击查看子链结构（执行链路在执行结果弹窗里双击查看）
      const chainIds = resolveConditionSubChainIds(cfg)
      if (chainIds.length) {
        const options = chainIds.map(id => ({ chainId: id, ruleName: getChainNameById(id), result: null }))
        openSubChainDialog(chainIds[0], null, null, options)
      }
    }
  })
}

async function fetchChainList() {
  try {
    const res = await listChains(chainTypeFilter.value, statusFilter.value, ruleCodeFilter.value, ruleNameFilter.value, lineCodePathFilter.value, subCodePathFilter.value)
    chainList.value = res.data || []
    resetChainListScroll()
    nextTick(() => highlightCurrentChainRow())
  } catch (e) {
    ElMessage.error('获取规则链列表失败: ' + e.message)
  }
}

const debouncedFetchChainList = debounce(fetchChainList, 300)

// 首次进入：左侧列表（无筛选）与下拉选项（全部规则链）数据一致，合并为一次请求，避免重复调用 /ruleEngine/chain/list
async function initChainData() {
  try {
    const res = await listAllChains()
    const data = res.data || []
    chainOptions.value = data
    chainList.value = data
    resetChainListScroll()
    nextTick(() => highlightCurrentChainRow())
  } catch (e) {
    ElMessage.error('获取规则链列表失败: ' + e.message)
  }
}

// 高亮当前规则链：行高亮由模板 :class 绑定完成，这里负责把当前链滚入可视区域
function highlightCurrentChainRow() {
  if (!chainListRef.value || !currentChain.value.id) return
  const idx = chainList.value.findIndex(item => item.id === currentChain.value.id)
  if (idx < 0) return
  const rowTop = idx * CHAIN_ROW_HEIGHT
  const rowBottom = rowTop + CHAIN_ROW_HEIGHT
  const viewTop = chainListRef.value.scrollTop
  const viewBottom = viewTop + chainViewportH.value
  // 仅当目标行不在当前视口内时才滚动
  if (rowTop < viewTop) {
    chainListRef.value.scrollTop = rowTop
  } else if (rowBottom > viewBottom) {
    chainListRef.value.scrollTop = rowBottom - chainViewportH.value
  }
}


function getDefaultHistoryTimeRange() {
  const end = new Date()
  const start = new Date()
  start.setDate(start.getDate() - 7)
  start.setHours(0, 0, 0, 0)
  return [formatDateTime(start), formatDateTime(end)]
}

function formatDateTime(date) {
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

async function openHistoryDialog() {
  historyDialogVisible.value = true
}

async function onHistoryDialogOpen() {
  if (historyLineOptions.value.length === 0) {
    await fetchHistoryLineList()
  }
  if (!historyQuery.timeRange || historyQuery.timeRange.length === 0) {
    historyQuery.timeRange = getDefaultHistoryTimeRange()
  }
  await fetchHistoryList()
}

async function fetchHistoryLineList() {
  try {
    const res = await listLines()
    const lines = res.data || []
    historyLineOptions.value = lines
  } catch (e) {
    ElMessage.error('获取线路列表失败: ' + e.message)
  }
}

async function onHistoryLineChange(val) {
  historyQuery.subCodePath = ''
  historySubstationOptions.value = []
  if (!val) return
  try {
    const res = await listSubstations(val)
    historySubstationOptions.value = res.data || []
  } catch (e) {
    ElMessage.error('获取变电所列表失败: ' + e.message)
  }
}

function resetHistoryQuery() {
  historyQuery.pageNum = 1
  historyQuery.pageSize = 10
  historyQuery.timeRange = getDefaultHistoryTimeRange()
  historyQuery.lineCodePath = ''
  historyQuery.subCodePath = ''
  historyQuery.finalResult = ''
  historySubstationOptions.value = []
  fetchHistoryList()
}

async function fetchHistoryList() {
  historyLoading.value = true
  try {
    const params = {
      pageNum: historyQuery.pageNum,
      pageSize: historyQuery.pageSize,
      startTime: historyQuery.timeRange && historyQuery.timeRange.length > 0 ? historyQuery.timeRange[0] : '',
      endTime: historyQuery.timeRange && historyQuery.timeRange.length > 0 ? historyQuery.timeRange[1] : '',
      lineCodePath: historyQuery.lineCodePath,
      subCodePath: historyQuery.subCodePath,
      finalResult: historyQuery.finalResult
    }
    const res = await listExecuteHistory(params)
    const data = res.data || {}
    historyList.value = data.rows || []
    historyTotal.value = data.total || 0
  } catch (e) {
    ElMessage.error('获取执行历史失败: ' + e.message)
  } finally {
    historyLoading.value = false
  }
}

// ===== 故障诊断列表 / 诊断反馈 =====
function openDiagnosisDialog() {
  diagnosisDialogVisible.value = true
}

async function onDiagnosisDialogOpen() {
  await fetchDiagnosisList()
}

async function fetchDiagnosisList() {
  diagnosisLoading.value = true
  try {
    const params = {
      startTime: diagnosisQuery.timeRange && diagnosisQuery.timeRange.length > 0 ? diagnosisQuery.timeRange[0] : '',
      endTime: diagnosisQuery.timeRange && diagnosisQuery.timeRange.length > 0 ? diagnosisQuery.timeRange[1] : '',
      faultStatus: diagnosisQuery.faultStatus,
      chainType: diagnosisQuery.chainType
    }
    const res = await listFaultDiagnosis(params)
    diagnosisList.value = res.data || []
  } catch (e) {
    ElMessage.error('获取故障诊断列表失败: ' + e.message)
  } finally {
    diagnosisLoading.value = false
  }
}

function resetDiagnosisQuery() {
  diagnosisQuery.timeRange = []
  diagnosisQuery.faultStatus = ''
  diagnosisQuery.chainType = ''
  fetchDiagnosisList()
}

function openFeedbackDialog(row) {
  feedbackForm.id = row.id
  feedbackForm.disposalOpinion = row.disposalOpinion != null ? row.disposalOpinion : 1
  feedbackForm.disposalRemark = row.disposalRemark || ''
  feedbackDialogVisible.value = true
}

async function openDiagnosisDetail(row) {
  diagnosisDetail.value = { title: '', diagnosisTime: '', disposalSuggestion: '', realtimeMonitor: [] }
  diagnosisDetailVisible.value = true
  diagnosisDetailLoading.value = true
  try {
    const res = await getFaultDiagnosisRealtimeDetail(row.id)
    diagnosisDetail.value = res.data || { title: '', diagnosisTime: '', disposalSuggestion: '', realtimeMonitor: [] }
  } catch (e) {
    ElMessage.error('获取故障诊断详情失败: ' + e.message)
  } finally {
    diagnosisDetailLoading.value = false
  }
}

async function submitFeedback() {
  if (feedbackForm.disposalOpinion === null || feedbackForm.disposalOpinion === '' || feedbackForm.disposalOpinion === undefined) {
    ElMessage.warning('请选择意见')
    return
  }
  feedbackSubmitting.value = true
  try {
    await feedbackFaultDiagnosis({
      id: feedbackForm.id,
      disposalOpinion: feedbackForm.disposalOpinion,
      disposalRemark: feedbackForm.disposalRemark
    })
    ElMessage.success('反馈成功')
    feedbackDialogVisible.value = false
    fetchDiagnosisList()
  } catch (e) {
    ElMessage.error('反馈失败: ' + e.message)
  } finally {
    feedbackSubmitting.value = false
  }
}

async function viewHistoryDetail(row) {
  try {
    const res = await getExecuteHistoryDetail(row.id)
    const detail = res.data
    if (!detail) {
      ElMessage.warning('未获取到历史详情')
      return
    }
    execResult.value = {
      chainId: detail.chainId,
      ruleCode: detail.ruleCode,
      ruleName: detail.ruleName,
      finalResult: detail.finalResult === 1,
      message: detail.message,
      nodeResults: detail.nodeResults || []
    }
    execGraphCells = buildCellsFromHistory(detail.nodes || [], detail.edges || [])
    execDialogVisible.value = true
    nextTick(() => {
      setTimeout(() => {
        initExecGraph(execGraphCells)
      }, 150)
    })
  } catch (e) {
    ElMessage.error('获取历史详情失败: ' + e.message)
  }
}

function buildCellsFromHistory(nodes, edges) {
  const cells = []
  const nodeIdMap = {}
  const __dupNodeIds = new Set()
  nodes.forEach(n => {
    const cellId = `hist-node-${n.nodeId}`
    if (nodeIdMap[n.nodeId]) __dupNodeIds.add(n.nodeId)
    nodeIdMap[n.nodeId] = cellId
    cells.push({
      shape: 'rule-node',
      id: cellId,
      x: n.posX || 100,
      y: n.posY || 100,
      attrs: {
        body: { fill: getNodeColor(n.nodeType) },
        label: { text: getNodeLabel(n) },
        title: { text: n.description || '' }
      },
      data: { ...n }
    })
  })
  if (__dupNodeIds.size) {
    console.warn('[历史] 检测到重复 nodeId，对应连线会错乱/丢失（多为历史复制粘贴遗留），重复 nodeId：', [...__dupNodeIds])
  }
  edges.forEach(e => {
    const sourceId = nodeIdMap[e.sourceNodeId]
    const targetId = nodeIdMap[e.targetNodeId]
    if (sourceId && targetId) {
      const edgeCell = {
        shape: 'rule-edge',
        source: { cell: sourceId, port: 'right' },
        target: { cell: targetId, port: 'left' }
      }
      if (e.label) {
        edgeCell.labels = [{ attrs: { label: { text: e.label } } }]
      }
      cells.push(edgeCell)
    }
  })
  return cells
}

async function fetchFilterLineList() {
  try {
    const res = await listLines()
    const lines = res.data || []
    lineFilterOptions.value = lines

    // 默认选中第一项线路，并联动刷新变电所与规则链列表
    if (lineFilterOptions.value.length && !lineCodePathFilter.value) {
      const firstLine = lineFilterOptions.value[0].lineCodePath
      lineCodePathFilter.value = firstLine
      onLineFilterChange(firstLine)
    }
  } catch (e) {
    ElMessage.error('获取线路列表失败: ' + e.message)
  }
}

async function fetchFilterSubstationList(lineCodePath) {
  if (!lineCodePath) {
    substationFilterOptions.value = []
    return
  }
  try {
    const res = await listSubstations(lineCodePath)
    substationFilterOptions.value = res.data || []
  } catch (e) {
    ElMessage.error('获取变电所列表失败: ' + e.message)
  }
}

function onLineFilterChange(val) {
  subCodePathFilter.value = ''
  fetchFilterSubstationList(val)
  fetchChainList()
}

function openDeviceSelector() {
  if (!selectedNode.value || selectedNodeData.nodeType !== 'CONDITION') {
    ElMessage.warning('请先选中条件节点')
    return
  }
  rightPanelMode.value = 'device'
}

function clearConditionDevice() {
  conditionConfig.deviceCodePath = ''
  conditionConfig.deviceCode = ''
  conditionConfig.deviceName = ''
  conditionConfig.signalCode = ''
  conditionConfig.signalName = ''
  conditionConfig.simulateTargetValue = ''
  signalList.value = []
}

/**
 * 递归剔除“接触网”虚拟节点
 * <p>
 * 后端在 item=3 时会为全息监测页插入 contactNet 虚拟节点（nodeId 形如 CN-CQ-R15:CONTACT_NET），
 * 该节点不是真实变电所，且本页 getTreeLabel 不认识该类型会回退显示原始 nodeId，需在选择设备树中剔除
 *
 * @param {Array} nodes 设备树节点
 * @returns {Array} 剔除接触网节点后的设备树
 */
function stripContactNetNodes(nodes) {
  return (nodes || [])
    .filter(n => n.nodeType !== 'contactNet')
    .map(n => (n.children && n.children.length ? { ...n, children: stripContactNetNodes(n.children) } : n))
}

async function fetchDeviceTree() {
  try {
    const params = { item: '3', deviceTypeCodeList: [], deviceCategoryList: ['PE'] }
    console.log('[fetchDeviceTree] 请求参数:', params)
    const res = await getDeviceTreeStructure(params)
    const all = res.data || []
    console.log('[fetchDeviceTree] 接口返回条数:', all.length)
    console.log('[fetchDeviceTree] 前5条原始数据:', JSON.parse(JSON.stringify(all.slice(0, 5).map(n => ({
      nodeId: n.nodeId || n.node_id,
      nodeType: n.nodeType,
      parentId: n.parentId || n.parent_id,
      lineName: n.lineName,
      childrenLen: (n.children || []).length
    })))))

    let tree = []
    // 自动检测：如果数据已经是树形结构（根节点parentId为空且有children），则直接使用
    const isAlreadyTree = all.length > 0 && all.every(n => {
      const pid = n.parentId || n.parent_id
      return (pid === null || pid === undefined || pid === '') && (n.children && n.children.length >= 0)
    })
    if (isAlreadyTree) {
      console.log('[fetchDeviceTree] 检测到后端已返回树形结构，直接使用')
      tree = all
    } else {
      console.log('[fetchDeviceTree] 后端返回扁平列表，前端构建树')
      tree = buildDeviceTree(all)
    }

    console.log('[fetchDeviceTree] 树根节点数:', tree.length, '根节点类型:', tree.map(n => n.nodeType))
    // 后端返回的是 country->city->line 的完整树形结构，根节点是 country，
    // 必须递归收集所有 line 节点作为设备树根，而不是只在顶层过滤。
    const allLineNodes = collectNodesByType(tree, 'line')
    // 剔除后端为全息监测插入的“接触网”虚拟节点，避免在选择设备树中显示为不存在的变电所
    deviceTree.value = stripContactNetNodes(allLineNodes)
    console.log('[fetchDeviceTree] 过滤后设备树:', deviceTree.value.map(n => ({ nodeId: n.nodeId, lineName: n.lineName, childrenCount: (n.children || []).length })))
  } catch (e) {
    console.error('[fetchDeviceTree] 获取设备树失败:', e)
    ElMessage.error('获取设备树失败: ' + e.message)
  }
}

/**
 * 将扁平设备节点列表构建为树形结构
 * 兼容字段：parentId / parent_id
 * @param {Array} flatNodes 扁平节点列表
 * @returns {Array} 树形根节点列表
 */
function buildDeviceTree(flatNodes) {
  if (!flatNodes || !flatNodes.length) return []
  const nodeMap = {}
  const roots = []
  // 第一遍：放入 map 并初始化 children
  flatNodes.forEach((node, idx) => {
    const nodeId = node.nodeId || node.node_id
    if (!nodeId) {
      console.warn('[buildDeviceTree] 第', idx, '个节点缺少 nodeId:', node)
      return
    }
    node.nodeId = nodeId
    node.children = []
    nodeMap[nodeId] = node
  })
  // 第二遍：根据 parentId 挂到父节点下，找不到父节点的作为根
  flatNodes.forEach(node => {
    const nodeId = node.nodeId
    if (!nodeId) return
    const parentId = node.parentId || node.parent_id
    if (parentId && nodeMap[parentId]) {
      nodeMap[parentId].children.push(node)
    } else {
      roots.push(node)
    }
  })
  return roots
}

/**
 * 递归收集树中指定 nodeType 的所有节点（含子树）
 * @param {Array} nodes 树节点列表
 * @param {string} nodeType 目标节点类型
 * @returns {Array} 匹配的节点列表
 */
function collectNodesByType(nodes, nodeType) {
  const result = []
  function dfs(list) {
    if (!list || !list.length) return
    for (const node of list) {
      if (node.nodeType === nodeType) {
        result.push(node)
      }
      dfs(node.children)
    }
  }
  dfs(nodes)
  return result
}

async function loadSignals(deviceCodePath) {
  if (!deviceCodePath) return
  try {
    const res = await listSignals(deviceCodePath)
    signalList.value = res.data || []
  } catch (e) {
    ElMessage.error('获取信号列表失败: ' + e.message)
  }
}

function getTreeLabel(data) {
  switch (data.nodeType) {
    case 'line': return data.lineName || data.nodeId || '未命名'
    case 'substation': return data.substationName || data.nodeId || '未命名'
    case 'room': return data.roomName || data.nodeId || '未命名'
    case 'deviceType': return data.deviceTypeName || data.deviceTypeCode || data.nodeId || '未命名'
    case 'device': return data.deviceName || data.deviceCode || data.nodeId || '未命名'
    default: return data.nodeId || '未命名'
  }
}

function onDeviceTreeClick(data) {
  if (selectedNode.value && selectedNodeData.nodeType === 'CONDITION') {
    if (data.deviceCodePath) {
      // 设备变化时，旧设备的信号已不适用，需重置信号选择，避免保存新设备不存在的信号导致回显失败
      if (conditionConfig.deviceCodePath !== data.deviceCodePath) {
        conditionConfig.signalCode = ''
        conditionConfig.signalName = ''
      }
      conditionConfig.deviceCodePath = data.deviceCodePath
      conditionConfig.deviceCode = data.deviceCode || ''
      conditionConfig.deviceName = data.deviceName || data.deviceCode || ''
      loadSignals(data.deviceCodePath)
      rightPanelMode.value = 'props'
      ElMessage.success(`已选择设备：${conditionConfig.deviceName}`)
    } else {
      ElMessage.info('请选择叶子设备节点')
    }
  }
}

function onSignalChange(val) {
  const signal = signalList.value.find(s => (s.signalCodePath || s.signalCode) === val)
  conditionConfig.signalName = signal ? (signal.signalName || signal.signalCode || '') : ''
}

async function createNewChain() {
  // 有未保存修改时给出确认提示
  if (isDirty.value) {
    try {
      await ElMessageBox.confirm(
        '当前规则链有未保存的修改，新建规则链后将丢失这些修改，是否继续？',
        '未保存的修改',
        { confirmButtonText: '继续新建', cancelButtonText: '取消', type: 'warning' }
      )
    } catch (e) {
      return
    }
  }
  chainDialogMode.value = 'create'
  chainForm.ruleName = ''
  chainForm.ruleCode = ''
  chainForm.description = ''
  chainForm.chainType = ''
  chainForm.faultLevel = null
  chainForm.lineCodePath = ''
  chainForm.subCodePath = ''
  chainForm.status = 1
  fetchLineList()
  chainDialogVisible.value = true
}

async function editChain(row) {
  try {
    const res = await getChainDetail(row.id)
    editingChainDetail = res.data || null
    if (!editingChainDetail) {
      ElMessage.warning('未获取到规则链详情')
      return
    }
    chainDialogMode.value = 'edit'
    chainForm.ruleName = editingChainDetail.ruleName || ''
    chainForm.ruleCode = editingChainDetail.ruleCode || ''
    chainForm.description = editingChainDetail.description || ''
    chainForm.chainType = editingChainDetail.chainType || ''
    chainForm.faultLevel = editingChainDetail.faultLevel ?? null
    chainForm.lineCodePath = editingChainDetail.lineCodePath || ''
    chainForm.status = editingChainDetail.status ?? 1
    await fetchLineList()
    await fetchSubstationList(chainForm.lineCodePath)
    chainForm.subCodePath = editingChainDetail.subCodePath || ''
    chainDialogVisible.value = true
  } catch (e) {
    ElMessage.error('获取规则链详情失败: ' + e.message)
  }
}

async function confirmSaveChain() {
  if (!chainForm.ruleName || !chainForm.ruleCode) {
    ElMessage.warning('请填写名称和编码')
    return
  }
  if (!chainForm.chainType) {
    ElMessage.warning('请选择规则类型')
    return
  }
  if (!chainForm.lineCodePath) {
    ElMessage.warning('请选择关联线路')
    return
  }
  if (requireFaultLevel(chainForm.chainType) && !chainForm.faultLevel) {
    ElMessage.warning('请选择故障等级')
    return
  }
  if (requireSubstation(chainForm.chainType) && !chainForm.subCodePath) {
    ElMessage.warning('请选择关联变电所')
    return
  }
  if (chainDialogMode.value === 'create') {
    currentChain.value = { ...chainForm, id: null }
    clearCanvas()
    const ok = await saveCurrentChain()
    if (ok) {
      chainDialogVisible.value = false
    }
  } else {
    if (!editingChainDetail) return
    const payload = {
      ...editingChainDetail,
      ruleName: chainForm.ruleName,
      ruleCode: chainForm.ruleCode,
      description: chainForm.description,
      chainType: chainForm.chainType,
      faultLevel: chainForm.faultLevel,
      lineCodePath: chainForm.lineCodePath,
      subCodePath: chainForm.subCodePath,
      status: chainForm.status
    }
    try {
      await updateChain(payload)
      ElMessage.success('更新成功')
      if (currentChain.value.id === editingChainDetail.id) {
        currentChain.value.ruleName = chainForm.ruleName
        currentChain.value.ruleCode = chainForm.ruleCode
        currentChain.value.description = chainForm.description
        currentChain.value.chainType = chainForm.chainType
        currentChain.value.faultLevel = chainForm.faultLevel
        currentChain.value.lineCodePath = chainForm.lineCodePath
        currentChain.value.subCodePath = chainForm.subCodePath
        currentChain.value.status = chainForm.status
      }
      chainDialogVisible.value = false
      await fetchChainList()
      highlightCurrentChainRow()
    } catch (e) {
      ElMessage.error('更新失败: ' + e.message)
    }
  }
}

async function fetchLineList() {
  try {
    const res = await listLines()
    const lines = res.data || []
    lineList.value = lines
    if (lineList.value.length > 0 && !chainForm.lineCodePath) {
      chainForm.lineCodePath = lineList.value[0].lineCodePath
      await fetchSubstationList(chainForm.lineCodePath)
    }
  } catch (e) {
    ElMessage.error('获取线路列表失败: ' + e.message)
  }
}

async function fetchSubstationList(lineCodePath) {
  if (!lineCodePath) {
    substationList.value = []
    return
  }
  try {
    const res = await listSubstations(lineCodePath)
    substationList.value = res.data || []
  } catch (e) {
    ElMessage.error('获取变电所列表失败: ' + e.message)
  }
}

function onLineChange(val) {
  chainForm.subCodePath = ''
  fetchSubstationList(val)
}

function onChainTypeChange() {
  // 切换为非停送电逻辑类型时，清空已选故障等级，避免残留无效配置
  if (!requireFaultLevel(chainForm.chainType)) {
    chainForm.faultLevel = null
  }
}

async function toggleStatus(row) {
  // 启用当前已加载的规则链时，先按画布最新配置执行与保存一致的信号时间校验；
  // 其他规则链不在当前画布中，不做假校验，由后端启停校验兜底。
  if (row.status === 1 && graph && currentChain.value.id && currentChain.value.id === row.id) {
    syncSelectedNodePropsToData()
    normalizeStartConditionSignalTime()
    if (!validateSignalTimeConfig()) {
      row.status = 0
      return
    }
  }
  try {
    await changeChainStatus(row.id, row.status)
    ElMessage.success('状态更新成功')
    fetchChainList()
  } catch (e) {
    ElMessage.error('状态更新失败: ' + e.message)
    row.status = row.status === 1 ? 0 : 1
  }
}

async function loadChain(row) {
  // 点击当前已加载的规则链，不重复加载也不触发未保存提示
  if (currentChain.value.id && currentChain.value.id === row.id) return

  // 有未保存修改时给出确认提示
  if (isDirty.value) {
    try {
      await ElMessageBox.confirm(
        '当前规则链有未保存的修改，切换后将丢失这些修改，是否继续？',
        '未保存的修改',
        { confirmButtonText: '继续切换', cancelButtonText: '取消', type: 'warning' }
      )
    } catch (e) {
      // 用户取消，保持当前规则链，并恢复表格高亮
      highlightCurrentChainRow()
      return
    }
  }

  try {
    const res = await getChainDetail(row.id)
    const data = res.data
    console.log('[loadChain] 加载规则链:', data.ruleName || data.ruleCode || data.id, '后端返回节点数:', (data.nodes || []).length)
    currentChain.value = {
      id: data.id,
      ruleName: data.ruleName,
      ruleCode: data.ruleCode,
      description: data.description,
      chainType: data.chainType,
      lineCodePath: data.lineCodePath,
      subCodePath: data.subCodePath,
      status: data.status
    }
    clearCanvas()

    const nodeMap = {}
    const __dupNodeIds = new Set()
    if (data.nodes) {
      data.nodes.forEach(n => {
        const labelText = getNodeLabel(n)
        const node = graph.addNode({
          shape: 'rule-node',
          x: n.posX || 100,
          y: n.posY || 100,
          attrs: {
            body: { fill: getNodeColor(n.nodeType) },
            label: { text: labelText }
          },
          data: { ...n }
        })
        node.setAttrByPath('title/text', n.description || '')
        applyNodeStyling(node)
        applyPortInteractivity(node)
        if (nodeMap[n.nodeId]) __dupNodeIds.add(n.nodeId)
        nodeMap[n.nodeId] = node
      })
    }
    if (__dupNodeIds.size) {
      console.warn('[规则链] 检测到重复 nodeId，对应节点连线会错乱/丢失（多为历史复制粘贴遗留），重复 nodeId：', [...__dupNodeIds])
    }
    if (data.edges) {
      data.edges.forEach(e => {
        const source = nodeMap[e.sourceNodeId]
        const target = nodeMap[e.targetNodeId]
        if (source && target) {
          graph.addEdge({
            shape: 'rule-edge',
            source: { cell: source.id, port: 'right' },
            target: { cell: target.id, port: 'left' },
            labels: e.label ? [{ attrs: { label: { text: e.label } } }] : [],
            data: { ...e }
          })
        }
      })
    }
    console.log('[loadChain] 渲染到画布节点数:', graph.getNodes().length, '边数:', graph.getEdges().length)
    // 所有规则链类型均保留用户手动布局
    // （早期设备类型会在此自动 layoutTree，现已统一为自由连线 DAG 模式）
    clearExecutionHighlight()
    highlightCurrentChainRow()
    // 加载完成后自动适应视图：节点按保存的 posX/posY 摆放，可能落在当前视口之外，
    // 若不重置视口，画布看似空白，需手动点「自适应」才可见。此处等节点渲染后统一自适应。
    await nextTick()
    if (data.nodes && data.nodes.length) {
      graph.zoomToFit({ padding: 20, maxScale: 1 })
    }
    // 加载完成后重置脏状态和历史栈
    isDirty.value = false
    graph.cleanHistory()
    canUndo.value = graph.canUndo()
    canRedo.value = graph.canRedo()
  } catch (e) {
    ElMessage.error('加载规则链失败: ' + e.message)
  }
}

function getNodeColor(type) {
  const map = { START: '#e1f3d8', CONDITION: '#d9ecff', AND: '#f3e8ff', OR: '#faecd8', SUB_CHAIN: '#d3f5f5', END: '#fde2e2' }
  return map[type] || '#fff'
}

/**
 * 按 isStart 标记统一应用节点边框样式（停送电逻辑开始节点用加粗绿色虚线，更直观）。
 * 执行高亮会覆盖 stroke 颜色/粗细，但 isStart 的虚线样式在执行高亮中也会被重新补上。
 */
function applyNodeStyling(node) {
  if (!node) return
  const isStart = (node.getData() || {}).isStart === 1
  node.setAttrByPath('body/stroke', isStart ? '#67c23a' : '#ccc')
  node.setAttrByPath('body/strokeWidth', isStart ? 2 : 1)
  node.setAttrByPath('body/strokeDasharray', isStart ? '6 3' : '0')
}

/**
 * 统一所有规则链类型的端口可见性与可拖拽连线能力。
 * 左/右端口显示为可拖拽圆点（支持手动连线、多入边）；上下端口保持隐藏。
 */
function applyPortInteractivity(node) {
  if (!node) return
  const on = { r: 6, magnet: true, stroke: '#409eff', strokeWidth: 1.5, fill: '#fff', cursor: 'crosshair' }
  const off = { r: 0, magnet: true, stroke: 'transparent', fill: 'transparent' }
  node.portProp('left', 'attrs/circle', on)
  node.portProp('right', 'attrs/circle', on)
  node.portProp('top', 'attrs/circle', off)
  node.portProp('bottom', 'attrs/circle', off)
}

function getNodeLabel(cfg) {
  if (!cfg) return ''
  if (cfg.nodeType === 'SUB_CHAIN') {
    let config = cfg.configJson
    if (typeof config === 'string') {
      try { config = JSON.parse(config) } catch (e) { config = null }
    }
    const refName = config?.refChainId ? getChainNameById(config.refChainId) : ''
    return refName ? `子链:${refName}` : (cfg.nodeName || '子链')
  }
  // 节点统一展示节点名称，先注释掉原有设备名称+信号名称+判断信号值的展示逻辑
  return cfg.nodeName || cfg.nodeType || ''

  // if (cfg.nodeType !== 'CONDITION') return cfg.nodeName || cfg.nodeType || ''
  // let config = cfg.configJson
  // if (typeof config === 'string') {
  //   try { config = JSON.parse(config) } catch (e) { config = null }
  // }
  // if (!config) return cfg.nodeName || '条件'
  // const deviceName = config.deviceName || ''
  // const signalName = config.signalName || ''
  // const op = config.operator || ''
  // const val = config.targetValue || ''
  // if (!deviceName && !signalName) return cfg.nodeName || '条件'
  // let label = ''
  // if (deviceName && signalName) {
  //   label = `${deviceName}-${signalName}`
  // } else if (deviceName) {
  //   label = deviceName
  // } else if (signalName) {
  //   label = signalName
  // }
  // if (op === 'BETWEEN') {
  //   const min = config.minValue !== undefined && config.minValue !== null ? config.minValue : ''
  //   const max = config.maxValue !== undefined && config.maxValue !== null ? config.maxValue : ''
  //   label += `在${min}~${max}之间`
  // } else if (op && val !== '') {
  //   label += `${op}${val}`
  // }
  // return label
}

function getChainNameById(id) {
  const chain = chainOptions.value.find(c => c.id === id)
  return chain ? (chain.ruleName || chain.ruleCode || id) : ''
}

/**
 * 解析条件节点配置的特定场景子链 ID 列表，兼容旧版单值 refChainId。
 */
function resolveConditionSubChainIds(cfg) {
  if (!cfg) return []
  const ids = new Set()
  if (Array.isArray(cfg.refChainIds)) {
    cfg.refChainIds.forEach(id => id && ids.add(id))
  }
  if (cfg.refChainId) {
    ids.add(cfg.refChainId)
  }
  return [...ids]
}

/**
 * 生成全局唯一的节点 nodeId。
 * 规则链的节点 nodeId 必须唯一：loadChain / 历史渲染 / 子链渲染都用 nodeId 建立 nodeMap，
 * 一旦出现重复 nodeId（典型来源：复制粘贴继承了源节点 nodeId），后插入的节点会在 nodeMap 中
 * 覆盖先插入的，导致大量节点丢失、所有引用该 nodeId 的边全部连到同一个节点上，
 * 表现为「刷新后连线走向错乱、部分连线消失」（编辑时用 cell.id 连线所以看不出问题，保存往返后才暴露）。
 * 这里用「时间戳 + 自增序号 + 随机」三重保证同一会话内绝对唯一。
 */
let __nodeIdSeq = 0
function genNodeId(type = 'NODE') {
  return `${type}_${Date.now()}_${__nodeIdSeq++}_${Math.random().toString(36).slice(2, 6)}`
}

/**
 * 为粘贴（复制）产生的节点重新分配唯一 nodeId 并清除后端主键。
 * X6 的 graph.paste 会深拷贝源节点的 data（含 nodeId 与后端 id），若不重置，
 * 粘贴节点会与源节点共享 nodeId，保存后必然产生重复 nodeId。
 */
function reassignPastedNodeIds(cells) {
  if (!cells) return cells
  cells.forEach(c => {
    if (c.isNode()) {
      const data = c.getData() || {}
      data.nodeId = genNodeId(data.nodeType || 'NODE')
      data.id = null
      c.setData(data)
    }
  })
  return cells
}

function addNode(type, x, y, parentNode = null) {
  if (!graph) return
  const nodeName = nodeTemplates.find(t => t.type === type)?.label || type
  const id = genNodeId(type)

  let nx, ny
  if (x !== undefined && y !== undefined) {
    nx = x
    ny = y
  } else if (parentNode) {
    // 有父节点（选中节点后点击模板新增子节点）：放在父节点右侧，
    // 并按父节点已有出边数（子节点数）纵向错开，避免连续新增多个子节点互相遮挡。
    const pp = parentNode.getPosition()
    const ps = parentNode.getSize()
    const childCount = (graph.getOutgoingEdges(parentNode) || []).length
    nx = pp.x + (ps.width || 156) + 80
    ny = pp.y + childCount * 72
  } else {
    // 点击模板新增节点时，放在当前可视区域中心，避免节点跑到全局区域外
    const rect = graphContainer.value.getBoundingClientRect()
    const localPoint = graph.clientToLocal(rect.left + rect.width / 2, rect.top + rect.height / 2)
    const offset = nodeAddCount.value * 30
    nx = localPoint.x - 78 + offset
    ny = localPoint.y - 26 + offset
    nodeAddCount.value++
  }

  const newNode = graph.addNode({
    shape: 'rule-node',
    x: nx,
    y: ny,
    attrs: {
      body: { fill: getNodeColor(type) },
      label: { text: nodeName },
      title: { text: '' }
    },
    data: {
      nodeId: id,
      nodeType: type,
      nodeName: nodeName,
      isStart: 0,
      configJson: type === 'CONDITION'
        ? JSON.stringify({ ...SIGNAL_TIME_DEFAULT_CONFIG, operator: '==', targetType: 'CONSTANT', refChainIds: [] })
        : (type === 'SUB_CHAIN' ? JSON.stringify({ refChainId: null }) : null)
    }
  })
  applyNodeStyling(newNode)
  applyPortInteractivity(newNode)

  // 仅在明确指定了父节点时才自动连线（从父节点右侧到子节点左侧）
  if (parentNode && parentNode.id !== newNode.id) {
    graph.addEdge({
      shape: 'rule-edge',
      source: { cell: parentNode.id, port: 'right' },
      target: { cell: newNode.id, port: 'left' }
    })
  }

  return newNode
}

function onTemplateClick(e, type) {
  e.stopPropagation()
  e.preventDefault()
  if (selectedNode.value) {
    addChildNode(type)
  } else {
    addNode(type)
  }
}

function addChildNode(type) {
  if (!selectedNode.value || !graph) return
  // 直接添加节点（位置由 addNode 按父节点右侧+已有子节点数错开计算）
  const newNode = addNode(type, undefined, undefined, selectedNode.value)
  // 停送电逻辑：新增后自动选中新节点，连续点击模板即可向右延伸链路，避免反复堆叠在同一父节点右侧
  if (newNode && isStopStartPower(currentChain.value.chainType)) {
    graph.cleanSelection()
    graph.select(newNode)
  }
  // 所有规则链类型均保留用户手动布局（自由连线 DAG）
}

function deleteSingleNode(node) {
  if (!node || !graph) return
  // 所有规则链类型统一为多入边 DAG，不提升子节点，直接删除（含相关连线）
  graph.removeCells([node])
  if (selectedNode.value && selectedNode.value.id === node.id) {
    selectedNode.value = null
  }
}

/**
 * 收集指定节点下的所有后代节点及连接边（BFS，避免环）
 */
function collectDescendants(rootNode) {
  const result = [rootNode]
  const visited = new Set([rootNode.id])
  const queue = [rootNode]
  while (queue.length) {
    const node = queue.shift()
    const outgoingEdges = graph.getOutgoingEdges(node)
    if (!outgoingEdges) continue
    outgoingEdges.forEach(edge => {
      const target = edge.getTargetCell()
      if (target && target.isNode() && !visited.has(target.id)) {
        visited.add(target.id)
        result.push(edge)
        result.push(target)
        queue.push(target)
      }
    })
  }
  return result
}

function focusNodeProps() {
  if (!selectedNode.value) return
  ElMessage.info('请在右侧属性面板编辑节点属性')
}

function onTemplateDragStart(e, type) {
  draggingNodeType.value = type
  e.dataTransfer.setData('nodeType', type)
  e.dataTransfer.effectAllowed = 'copy'
  // 拖拽节点模板时禁用画布平移，避免拖拽过程中画布跟随鼠标移动
  if (graph) {
    graph.disablePanning()
  }
}

function onTemplateDragEnd(e) {
  // 拖拽结束后恢复画布平移
  if (graph) {
    graph.enablePanning()
  }
  // 兜底：若 drop 事件未被触发但鼠标仍在画布区域内，手动创建节点
  if (draggingNodeType.value && graph && e.clientX != null && e.clientY != null) {
    const rect = graphContainer.value.getBoundingClientRect()
    if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
      const localPoint = graph.clientToLocal(e.clientX, e.clientY)
      addNode(draggingNodeType.value, localPoint.x - 78, localPoint.y - 26)
      console.log('[onTemplateDragEnd] fallback addNode at', localPoint)
    }
  }
  draggingNodeType.value = null
}

function onCanvasDrop(e) {
  e.preventDefault()
  e.stopPropagation()
  // 恢复画布平移（保险：防止 dragend 未触发时 panning 仍处于禁用状态）
  if (graph) {
    graph.enablePanning()
  }
  const type = e.dataTransfer.getData('nodeType') || draggingNodeType.value
  draggingNodeType.value = null
  console.log('[onCanvasDrop] type=', type, 'clientX=', e.clientX, 'clientY=', e.clientY)
  if (!type || !graph) return
  // 使用 X6 坐标转换，把鼠标客户端坐标转为画布本地坐标（已考虑平移与缩放）
  const localPoint = graph.clientToLocal(e.clientX, e.clientY)
  console.log('[onCanvasDrop] localPoint=', localPoint)
  const nodeWidth = 156
  const nodeHeight = 52
  addNode(type, localPoint.x - nodeWidth / 2, localPoint.y - nodeHeight / 2)
}

function clearCanvas() {
  if (graph) {
    graph.clearCells()
  }
  selectedNode.value = null
  nodeAddCount.value = 0
}

/**
 * 在程序性修改（如执行/模拟结果高亮）期间临时忽略 cell 变化事件，
 * 避免仅用于展示的属性变更被误判为用户未保存的编辑。
 */
function withDirtyMarkIgnored(fn) {
  ignoreDirtyMark.value = true
  try {
    return fn()
  } finally {
    ignoreDirtyMark.value = false
  }
}

/**
 * 判断 AND/OR 节点是否为“容器/分组”：
 * - 类型为 AND/OR
 * - 没有实质配置（config_json 为空/null）
 * 业务上在设备链把这类逻辑门当作容器/标题节点使用。
 */
function isContainerLogic(item) {
  if (!item || (item.nodeType !== 'AND' && item.nodeType !== 'OR')) return false
  const cfg = item.configJson
  if (cfg && (cfg.signalCode || (cfg.refChainIds && cfg.refChainIds.length) || cfg.refChainId)) return false
  return true
}

/**
 * 判断 CONDITION 节点是否为“分组/汇总容器”：
 * - 类型为 CONDITION
 * - 在画布上存在出边，且至少一个直接后继也是 CONDITION 节点
 * 业务上常把这类 CONDITION 当作容器/标题节点使用，其视觉状态应由子条件共同决定。
 */
function isGroupCondition(item, targetGraph) {
  if (!item || item.nodeType !== 'CONDITION' || !targetGraph) return false
  const node = targetGraph.getNodes().find(n => {
    const data = n.getData() || {}
    return data.nodeId === item.nodeId
  })
  if (!node) return false
  const outgoing = targetGraph.getOutgoingEdges(node) || []
  if (!outgoing.length) return false
  return outgoing.some(edge => {
    const tgt = edge.getTargetCell()
    if (!tgt || !tgt.isNode()) return false
    const tgtData = tgt.getData() || {}
    return tgtData.nodeType === 'CONDITION'
  })
}

/**
 * 计算节点用于前端展示的通过状态。
 * - 设备链（DEVICE 等）：容器 AND/OR 按直接后继子节点聚合；普通 AND/OR 按前驱聚合。
 * - 停送电链（STOP_START_POWER / STOP_START_POWER_MV）：AND/OR 一律按前驱聚合，
 *   保持“左侧成立才轮到右侧”的关键路径语义。
 * - 分组 CONDITION（下方挂有 CONDITION 子节点）按直接后继的展示 passed 聚合。
 * - 其他节点直接使用自身 passed。
 */
function getDisplayPassed(item, resultMap, targetGraph, visiting = new Set(), chainType = '') {
  if (!item) return false
  if (visiting.has(item.nodeId)) return false
  const type = item.nodeType
  if (type === 'AND' || type === 'OR') {
    const node = targetGraph.getNodes().find(n => {
      const data = n.getData() || {}
      return data.nodeId === item.nodeId
    })
    if (!node) return item.passed === true

    // 容器逻辑门且非停送电链：按后继（子节点）聚合
    if (!isStopStartPower(chainType) && isContainerLogic(item)) {
      const outgoing = targetGraph.getOutgoingEdges(node) || []
      const children = []
      outgoing.forEach(edge => {
        const tgt = edge.getTargetCell()
        if (!tgt || !tgt.isNode()) return
        const tgtData = tgt.getData() || {}
        const childItem = resultMap.get(tgtData.nodeId)
        if (childItem) children.push(childItem)
      })
      if (!children.length) return item.passed === true
      visiting.add(item.nodeId)
      const res = type === 'AND'
        ? children.every(c => getDisplayPassed(c, resultMap, targetGraph, visiting, chainType))
        : children.some(c => getDisplayPassed(c, resultMap, targetGraph, visiting, chainType))
      visiting.delete(item.nodeId)
      return res
    }

    // 普通逻辑门 / 停送电链：按前驱聚合
    const incoming = targetGraph.getIncomingEdges(node) || []
    const parents = []
    incoming.forEach(edge => {
      const src = edge.getSourceCell()
      if (!src || !src.isNode()) return
      const srcData = src.getData() || {}
      const parentItem = resultMap.get(srcData.nodeId)
      if (parentItem) parents.push(parentItem)
    })
    if (!parents.length) return item.passed === true
    visiting.add(item.nodeId)
    const res = type === 'AND'
      ? parents.every(p => getDisplayPassed(p, resultMap, targetGraph, visiting, chainType))
      : parents.some(p => getDisplayPassed(p, resultMap, targetGraph, visiting, chainType))
    visiting.delete(item.nodeId)
    return res
  }
  if (isGroupCondition(item, targetGraph)) {
    const node = targetGraph.getNodes().find(n => {
      const data = n.getData() || {}
      return data.nodeId === item.nodeId
    })
    const outgoing = targetGraph.getOutgoingEdges(node) || []
    const children = []
    outgoing.forEach(edge => {
      const tgt = edge.getTargetCell()
      if (!tgt || !tgt.isNode()) return
      const tgtData = tgt.getData() || {}
      const childItem = resultMap.get(tgtData.nodeId)
      if (childItem) children.push(childItem)
    })
    if (!children.length) return item.passed === true
    visiting.add(item.nodeId)
    const res = children.every(c => getDisplayPassed(c, resultMap, targetGraph, visiting, chainType))
    visiting.delete(item.nodeId)
    return res
  }
  return item.passed === true
}

/**
 * 为执行结果表格计算一行应展示的 passed 状态。
 * 对分组 CONDITION / 容器 AND/OR 会按子节点聚合，保持表格与画布视觉一致。
 */
function getTableRowDisplayPassed(row, resultList, targetGraph, chainType = '') {
  if (!row || !resultList || !resultList.length) return row?.passed === true
  const resultMap = new Map(resultList.map(n => [n.nodeId, n]))
  return getDisplayPassed(row, resultMap, targetGraph, new Set(), chainType)
}

function highlightExecutionResult(nodeResults) {
  if (!graph || !nodeResults) return
  const chainType = execResult.value?.chainType || currentChain.value?.chainType || ''
  withDirtyMarkIgnored(() => {
    clearExecutionHighlight()
    // 边框/标签按展示 passed 着色；fill/边仍按「走通主流程」visualPassed 标识关键路径
    const visualMap = getVisualPassedMap(nodeResults, graph, chainType)
    const resultMap = new Map(nodeResults.map(n => [n.nodeId, n]))
    graph.getNodes().forEach(node => {
      const data = node.getData() || {}
      const item = resultMap.get(data.nodeId)
      const passed = getDisplayPassed(item, resultMap, graph, new Set(), chainType)
      const onCritical = visualMap.get(data.nodeId) === true
      node.setAttrByPath('body/stroke', passed ? '#67c23a' : '#f56c6c')
      node.setAttrByPath('body/strokeWidth', 3)
      node.setAttrByPath('body/fill', onCritical ? '#f0f9eb' : '#fef0f0')
      node.setAttrByPath('label/fill', passed ? '#67c23a' : '#f56c6c')
      // 执行高亮覆盖颜色/粗细后，仍保留停送电逻辑开始节点的虚线样式
      if (data.isStart === 1) {
        node.setAttrByPath('body/strokeDasharray', '6 3')
      }
    })
    // 设备与停送电逻辑统一为正向（左→右）执行，边流向一致
    updateEdgeExecutionHighlight(graph, nodeResults, false, visualMap, chainType)
  })
}

/**
 * 按前驱(输入)聚合计算节点的“可视化通过状态”，与后端 ner.passed 及 RuleEngine.computeVisualPassed 一致。
 * 逻辑门按前驱聚合：AND=所有前驱走通、OR=任一前驱走通（避免 OR 被当成 AND，
 * 出现“任一输入成立却显红”）；条件/START/END/子链等取自身 passed，
 * 且至少被一条走通的前驱到达（无前驱的源节点除外）——上游失败时下游不误绿。
 */
function computeVisualPassedMapWithAdj(nodeResults, adj, chainType = '') {
  const resultMap = new Map(nodeResults.map(n => [n.nodeId, n]))
  // 反向邻接表：节点 -> 其前驱(入边来源/输入)列表
  const parentMap = new Map()
  resultMap.forEach((_, nodeId) => parentMap.set(nodeId, []))
  adj.forEach((children, parentId) => {
    children.forEach(childId => {
      if (!parentMap.has(childId)) parentMap.set(childId, [])
      parentMap.get(childId).push(parentId)
    })
  })
  // 正向：从前驱到当前节点
  const forwardMemo = new Map()
  const forwardVisiting = new Set()
  function computeForwardGreen(nodeId) {
    if (forwardMemo.has(nodeId)) return forwardMemo.get(nodeId)
    if (forwardVisiting.has(nodeId)) return false
    const n = resultMap.get(nodeId)
    if (!n) {
      forwardMemo.set(nodeId, false)
      return false
    }
    forwardVisiting.add(nodeId)
    const parents = parentMap.get(nodeId) || []
    let val
    if (n.nodeType === 'AND') {
      val = parents.length ? parents.every(computeForwardGreen) : n.passed === true
    } else if (n.nodeType === 'OR') {
      val = parents.length ? parents.some(computeForwardGreen) : n.passed === true
    } else {
      val = n.passed === true && (!parents.length || parents.some(computeForwardGreen))
    }
    forwardVisiting.delete(nodeId)
    forwardMemo.set(nodeId, val)
    return val
  }
  nodeResults.forEach(n => computeForwardGreen(n.nodeId))

  // 反向：从当前节点到最终输出（汇节点）
  const backwardMemo = new Map()
  const backwardVisiting = new Set()
  function computeBackwardGreen(nodeId) {
    if (backwardMemo.has(nodeId)) return backwardMemo.get(nodeId)
    if (backwardVisiting.has(nodeId)) return false
    const n = resultMap.get(nodeId)
    if (!n) {
      backwardMemo.set(nodeId, false)
      return false
    }
    backwardVisiting.add(nodeId)
    const children = adj.get(nodeId) || []
    let val
    if (!children.length) {
      // 汇节点/无后继：自身 passed 才视为最终输出
      val = n.passed === true
    } else if (n.nodeType === 'AND' || n.nodeType === 'OR') {
      // 逻辑节点：只要有一个出口能到达最终输出
      val = children.some(computeBackwardGreen)
    } else {
      // CONDITION/START/END/SUB_CHAIN：自身 passed 且至少一个后继反向可达
      val = n.passed === true && children.some(computeBackwardGreen)
    }
    backwardVisiting.delete(nodeId)
    backwardMemo.set(nodeId, val)
    return val
  }
  nodeResults.forEach(n => computeBackwardGreen(n.nodeId))

  // 真正走通 = 正向走通 且 反向可达最终输出
  const memo = new Map()
  resultMap.forEach((_, nodeId) => {
    memo.set(nodeId, !!forwardMemo.get(nodeId) && !!backwardMemo.get(nodeId))
  })

  // 分组 CONDITION（未配置信号、下方挂子节点）本身不表示具体条件，
  // 其“走通主流程”状态应当由所有直接后继共同决定（AND 语义）。
  // 迭代至稳定，以兼容分组 CONDITION 嵌套的情况。
  let changed = true
  while (changed) {
    changed = false
    resultMap.forEach((n, nodeId) => {
      if (n.nodeType !== 'CONDITION') return
      const children = adj.get(nodeId) || []
      if (!children.length) return
      // 至少有一个直接后继是 CONDITION 才视为分组/汇总容器
      const hasConditionChild = children.some(childId => resultMap.get(childId)?.nodeType === 'CONDITION')
      if (!hasConditionChild) return
      const childVals = children
        .filter(childId => memo.has(childId))
        .map(childId => memo.get(childId) === true)
      if (!childVals.length) return
      const newVal = childVals.every(Boolean)
      if (memo.get(nodeId) !== newVal) {
        memo.set(nodeId, newVal)
        changed = true
      }
    })
  }

  // 容器 AND/OR：无实质配置，其“走通主流程”状态由直接后继共同决定。
  // 仅对设备链生效；停送电链保持前驱驱动，避免破坏左侧成立才轮到右侧的语义。
  if (!isStopStartPower(chainType)) {
    changed = true
    while (changed) {
      changed = false
      resultMap.forEach((n, nodeId) => {
        const type = n.nodeType
        if (type !== 'AND' && type !== 'OR') return
        const children = adj.get(nodeId) || []
        if (!children.length) return
        const cfg = n.configJson
        const hasConfig = cfg && (cfg.signalCode || (cfg.refChainIds && cfg.refChainIds.length) || cfg.refChainId)
        if (hasConfig) return
        const childVals = children
          .filter(childId => memo.has(childId))
          .map(childId => memo.get(childId) === true)
        if (!childVals.length) return
        const newVal = type === 'OR'
          ? childVals.some(Boolean)
          : childVals.every(Boolean)
        if (memo.get(nodeId) !== newVal) {
          memo.set(nodeId, newVal)
          changed = true
        }
      })
    }
  }

  return memo
}

function computeVisualPassedMap(nodeResults, targetGraph, chainType = '') {
  const adj = new Map()
  targetGraph.getEdges().forEach(edge => {
    const src = edge.getSourceCell()
    const tgt = edge.getTargetCell()
    if (!src || !tgt || !src.isNode() || !tgt.isNode()) return
    const sId = (src.getData() || {}).nodeId
    const tId = (tgt.getData() || {}).nodeId
    if (!sId || !tId) return
    if (!adj.has(sId)) adj.set(sId, [])
    adj.get(sId).push(tId)
  })
  return computeVisualPassedMapWithAdj(nodeResults, adj, chainType)
}

function computeVisualPassedMapFromEdges(nodeResults, edges, chainType = '') {
  const adj = new Map()
  ;(edges || []).forEach(e => {
    if (!e.sourceNodeId || !e.targetNodeId) return
    if (!adj.has(e.sourceNodeId)) adj.set(e.sourceNodeId, [])
    adj.get(e.sourceNodeId).push(e.targetNodeId)
  })
  return computeVisualPassedMapWithAdj(nodeResults, adj, chainType)
}

/**
 * 取节点可视化通过状态：统一采用「走通主流程」算法（自身 passed + 父链传导），
 * 与后端 RuleEngine.computeVisualPassed 一致。
 */
function getVisualPassedMap(nodeResults, targetGraph, chainType = '') {
  return computeVisualPassedMap(nodeResults, targetGraph, chainType)
}

function updateEdgeExecutionHighlight(targetGraph, nodeResults, bottomUp = false, passedMap = null, chainType = '') {
  if (!targetGraph || !nodeResults) return
  const visualMap = passedMap || computeVisualPassedMap(nodeResults, targetGraph, chainType)
  // 成功链路蚂蚁线始终朝箭头方向（source→target）流动
  const flowClass = 'edge-flow'
  targetGraph.getEdges().forEach(edge => {
    const src = edge.getSourceCell()
    const tgt = edge.getTargetCell()
    if (!src || !tgt || !src.isNode() || !tgt.isNode()) return
    const sData = src.getData() || {}
    const tData = tgt.getData() || {}
    const sId = sData.nodeId
    const tId = tData.nodeId
    const isFlow = sId && tId && visualMap.get(sId) === true && visualMap.get(tId) === true
    if (isFlow) {
      edge.setAttrByPath('line/stroke', '#67c23a')
      edge.setAttrByPath('line/strokeWidth', 3)
      edge.setAttrByPath('line/targetMarker/fill', '#67c23a')
      edge.setAttrByPath('line/targetMarker/stroke', '#67c23a')
      edge.setAttrByPath('line/class', flowClass)
    } else {
      edge.setAttrByPath('line/stroke', '#5a6c7d')
      edge.setAttrByPath('line/strokeWidth', 2)
      edge.setAttrByPath('line/targetMarker/fill', '#5a6c7d')
      edge.setAttrByPath('line/targetMarker/stroke', '#5a6c7d')
      edge.setAttrByPath('line/class', '')
    }
  })
}

function clearExecutionHighlight() {
  if (!graph) return
  // 复位节点边框：保留停送电逻辑开始节点的显著样式（isStart），其余恢复默认
  graph.getNodes().forEach(node => applyNodeStyling(node))
  graph.getEdges().forEach(edge => {
    edge.setAttrByPath('line/stroke', '#5a6c7d')
    edge.setAttrByPath('line/strokeWidth', 2)
    edge.setAttrByPath('line/targetMarker/fill', '#5a6c7d')
    edge.setAttrByPath('line/targetMarker/stroke', '#5a6c7d')
    edge.setAttrByPath('line/class', '')
  })
}

function initExecGraph(cells) {
  if (!execGraphContainer.value) return
  if (!cells && !graph) return
  if (execGraph) {
    execGraph.dispose()
    execGraph = null
  }
  execGraph = new Graph({
    container: execGraphContainer.value,
    width: execGraphContainer.value.clientWidth,
    height: execGraphContainer.value.clientHeight || 420,
    background: { color: '#fafafa' },
    grid: { size: 10, visible: true, type: 'dot' },
    interacting: false,
    panning: {
      enabled: true,
      modifiers: null
    },
    mousewheel: {
      enabled: true,
      modifiers: null,
      minScale: 0.2,
      maxScale: 3
    }
  })
  execGraph.on('node:dblclick', ({ node }) => {
    const data = node.getData() || {}
    const cfg = data.configJson ? JSON.parse(typeof data.configJson === 'string' ? data.configJson : JSON.stringify(data.configJson)) : {}
    const nodeResult = execResult.value?.nodeResults?.find(item => item.nodeId === data.nodeId)
    const chainType = execResult.value?.chainType || currentChain.value?.chainType || ''
    try {
      if (data.nodeType === 'SUB_CHAIN' && cfg.refChainId) {
        const visualMap = getVisualPassedMap(execResult.value?.nodeResults, execGraph, chainType)
        openSubChainDialog(cfg.refChainId, nodeResult?.subChainResult, visualMap?.get(data.nodeId) === true)
      } else if (data.nodeType === 'CONDITION' && nodeResult) {
        // 条件节点绑定的"特定场景"设备子链：双击展示其执行链路情况
        const scenarioResults = nodeResult.scenarioChainResults?.length
          ? nodeResult.scenarioChainResults
          : (nodeResult.scenarioChainResult ? [nodeResult.scenarioChainResult] : [])
        if (scenarioResults.length) {
          const options = scenarioResults.map(r => ({ chainId: r.chainId, ruleName: r.ruleName, result: r }))
          openSubChainDialog(scenarioResults[0].chainId, scenarioResults[0], nodeResult.passed === true, options)
        }
      }
    } catch (e) {
      console.error('解析子链配置失败', e)
    }
  })
  const graphCells = cells || graph.toJSON().cells || []
  if (graphCells.length) {
    execGraph.fromJSON({ cells: graphCells })
    execGraph.getNodes().forEach(node => {
      const data = node.getData() || {}
      node.setAttrByPath('title/text', data.description || '')
    })
    if (execResult.value && execResult.value.nodeResults) {
      const chainType = execResult.value?.chainType || currentChain.value?.chainType || ''
      const visualMap = getVisualPassedMap(execResult.value.nodeResults, execGraph, chainType)
      const resultMap = new Map(execResult.value.nodeResults.map(n => [n.nodeId, n]))
      execResult.value.nodeResults.forEach(item => {
        const node = execGraph.getNodes().find(n => {
          const data = n.getData() || {}
          return data.nodeId === item.nodeId
        })
        if (node) {
          const passed = getDisplayPassed(item, resultMap, execGraph, new Set(), chainType)
          const onCritical = visualMap.get(item.nodeId) === true
          // 边框/标签按展示 passed；填充按关键路径
          node.setAttrByPath('body/fill', onCritical ? '#f0f9eb' : '#fef0f0')
          node.setAttrByPath('body/stroke', passed ? '#67c23a' : '#f56c6c')
          node.setAttrByPath('body/strokeWidth', 3)
          node.setAttrByPath('label/fill', passed ? '#67c23a' : '#f56c6c')
        }
      })
      const execBottomUp = isStopStartPower(execResult.value?.chainType) || isStopStartPower(currentChain.value?.chainType)
      updateEdgeExecutionHighlight(execGraph, execResult.value.nodeResults, execBottomUp, visualMap, chainType)
    }
    execGraph.zoomToFit({ padding: 20 })
  }
}

function destroyExecGraph() {
  if (execGraph) {
    execGraph.dispose()
    execGraph = null
  }
  execGraphCells = null
}

/**
 * 判断当前焦点是否在可编辑元素（输入框/文本域/下拉/可编辑区）内。
 * 用于屏蔽画布快捷键——编辑节点属性（如「模拟目标值」）时按退格/删除应删字符，而非删选中节点。
 */
function isEditingText() {
  const el = document.activeElement
  if (!el) return false
  const tag = el.tagName ? el.tagName.toLowerCase() : ''
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
}

function deleteSelected() {
  if (graph) {
    const cells = graph.getSelectedCells()
    if (cells.length === 0) {
      ElMessage.info('请先选中节点或边')
      return
    }
    const nodes = cells.filter(c => c.isNode())
    if (nodes.length === 1 && cells.length === 1) {
      // 单节点删除：走统一逻辑，停送电逻辑保持手动布局，设备类型提升子节点并重新布局
      deleteSingleNode(nodes[0])
    } else {
      // 多选或包含边：级联删除节点及其子树
      const cellsToRemove = new Set()
      cells.forEach(cell => {
        if (cell.isNode()) {
          collectDescendants(cell).forEach(c => cellsToRemove.add(c))
        } else {
          cellsToRemove.add(cell)
        }
      })
      graph.removeCells(Array.from(cellsToRemove))
    }
  }
}

function undo() {
  if (graph && graph.canUndo()) {
    graph.undo()
  }
}

function redo() {
  if (graph && graph.canRedo()) {
    graph.redo()
  }
}

function copySelected() {
  if (graph) {
    const cells = graph.getSelectedCells()
    if (cells.length) {
      graph.copy(cells)
      ElMessage.success('已复制')
    } else {
      ElMessage.info('请先选中节点或边')
    }
  }
}

function pasteSelected() {
  if (graph && !graph.isClipboardEmpty()) {
    const cells = graph.paste({ offset: 32 })
    reassignPastedNodeIds(cells)
    graph.cleanSelection()
    graph.select(cells)

    // 修复：从其他规则链复制并粘贴到空画布时，若粘贴内容不在当前视口内，
    // 自动执行自适应，避免用户看不到粘贴的节点。
    nextTick(() => {
      if (!cells || !cells.length) return
      let pastedBBox = null
      cells.forEach(cell => {
        const bbox = cell.getBBox()
        if (bbox && bbox.width > 0 && bbox.height > 0) {
          pastedBBox = pastedBBox ? pastedBBox.union(bbox) : bbox
        }
      })
      if (pastedBBox) {
        const viewport = graph.getGraphArea()
        if (!viewport.containsRect(pastedBBox)) {
          graph.zoomToFit({ padding: 20, maxScale: 1 })
        }
      }
    })
  } else {
    ElMessage.info('剪贴板为空')
  }
}

function selectAll() {
  if (graph) {
    graph.select(graph.getCells())
  }
}

function zoomIn() {
  if (graph) graph.zoom(0.2)
}

function zoomOut() {
  if (graph) graph.zoom(-0.2)
}

function resetZoom() {
  if (graph) graph.zoomTo(1)
}

function zoomToFit() {
  if (graph) graph.zoomToFit({ padding: 20 })
}

function centerCanvas() {
  if (graph) graph.centerContent()
}

function showShortcutHelp() {
  shortcutDialogVisible.value = true
}

// 非首节点成为首节点后，隐藏控件前遗留的模式必须同步归一为“故障时”，其他条件节点保持不变
function normalizeStartConditionSignalTime() {
  if (currentChain.value.chainType !== 'DEVICE') return
  const firstCondition = getStartConditionNode()
  const rawConfig = firstCondition?.getData()?.configJson
  if (!rawConfig) return
  let config
  try {
    config = typeof rawConfig === 'string' ? JSON.parse(rawConfig) : rawConfig
  } catch (e) {
    return
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return
  if (config.signalTimeMode === 'FAULT') return
  config.signalTimeMode = 'FAULT'
  const data = { ...firstCondition.getData(), configJson: JSON.stringify(config) }
  firstCondition.setData(data)
  if (selectedNode.value?.id === firstCondition.id) {
    conditionConfig.signalTimeMode = 'FAULT'
  }
}

/**
 * 保存或启用前校验信号时间配置。
 * 使用非“故障时”的设备链要求严格的首节点结构；被停送电链引用不影响此处的校验规则。
 */
function validateSignalTimeConfig() {
  const conditionNodes = graph.getNodes().filter(n => n.getData()?.nodeType === 'CONDITION')
  const configMap = new Map()
  conditionNodes.forEach(node => {
    const rawConfig = node.getData()?.configJson
    let config = {}
    if (rawConfig) {
      try {
        config = typeof rawConfig === 'string' ? JSON.parse(rawConfig) : rawConfig
      } catch (e) {
        config = {}
      }
    }
    configMap.set(node, config || {})
  })
  const getMode = node => configMap.get(node)?.signalTimeMode || 'FAULT'

  if (currentChain.value.chainType !== 'DEVICE') {
    const invalidNode = conditionNodes.find(node => getMode(node) !== 'FAULT')
    if (invalidNode) {
      ElMessage.warning(`非设备规则链的条件节点“${invalidNode.getData()?.nodeName || '未命名条件'}”不支持信号时间配置，请改为“故障时”`)
      return false
    }
    return true
  }

  const hasCustomSignalTime = conditionNodes.some(node => getMode(node) !== 'FAULT')
  if (!hasCustomSignalTime) return true

  const startNodes = graph.getNodes().filter(n => n.getData()?.nodeType === 'START')
  if (startNodes.length !== 1) {
    ElMessage.warning('使用信号时间配置的设备链必须且只能有一个 START 节点')
    return false
  }
  const outgoingEdges = graph.getOutgoingEdges(startNodes[0]) || []
  const firstCondition = outgoingEdges.length === 1 ? outgoingEdges[0].getTargetCell() : null
  if (!firstCondition?.isNode() || firstCondition.getData()?.nodeType !== 'CONDITION') {
    ElMessage.warning('START 节点必须且只能直连一个 CONDITION 首条件节点')
    return false
  }
  if (getMode(firstCondition) !== 'FAULT') {
    ElMessage.warning('设备链首条件节点的信号时间必须为“故障时”')
    return false
  }

  const validModes = ['FAULT', 'BEFORE', 'AFTER', 'AROUND']
  const validUnits = ['SECOND', 'MINUTE']
  for (const node of conditionNodes) {
    const mode = getMode(node)
    if (!validModes.includes(mode)) {
      ElMessage.warning(`条件节点“${node.getData()?.nodeName || '未命名条件'}”的信号时间模式不合法`)
      return false
    }
    if (mode === 'FAULT') continue

    const config = configMap.get(node)
    const requiredGroups = []
    if (mode === 'BEFORE' || mode === 'AROUND') {
      requiredGroups.push(['signalTimeBeforeOffset', 'signalTimeBeforeUnit', '故障前'])
    }
    if (mode === 'AFTER' || mode === 'AROUND') {
      requiredGroups.push(['signalTimeAfterOffset', 'signalTimeAfterUnit', '故障后'])
    }
    for (const [offsetField, unitField, label] of requiredGroups) {
      if (!Number.isInteger(config[offsetField]) || config[offsetField] <= 0) {
        ElMessage.warning(`条件节点“${node.getData()?.nodeName || '未命名条件'}”的${label}偏移必须为正整数`)
        return false
      }
      if (!validUnits.includes(config[unitField])) {
        ElMessage.warning(`条件节点“${node.getData()?.nodeName || '未命名条件'}”的${label}单位只能为秒或分钟`)
        return false
      }
      const seconds = config[offsetField] * (config[unitField] === 'MINUTE' ? 60 : 1)
      if (seconds > 3600) {
        ElMessage.warning(`条件节点“${node.getData()?.nodeName || '未命名条件'}”的${label}时间窗口不能超过60分钟`)
        return false
      }
    }
  }
  return true
}

async function saveCurrentChain() {
  if (!currentChain.value.ruleName) {
    ElMessage.warning('请先新建或加载一个规则链')
    return false
  }
  if (!currentChain.value.chainType) {
    ElMessage.warning('规则类型不能为空')
    return false
  }
  if (!currentChain.value.lineCodePath) {
    ElMessage.warning('关联线路不能为空')
    return false
  }

  // 保存前先把右侧面板的属性同步到节点，防止用户忘记点「应用」
  syncSelectedNodePropsToData()
  normalizeStartConditionSignalTime()
  if (!validateSignalTimeConfig()) return false
  console.log('[saveCurrentChain] 规则链:', currentChain.value.ruleName || currentChain.value.ruleCode || currentChain.value.id, '保存前画布节点数:', graph.getNodes().length)

  const nodes = []
  const edges = []
  graph.getNodes().forEach((n, idx) => {
    const pos = n.getPosition()
    const data = n.getData() || {}
    nodes.push({
      id: data.id,
      nodeId: data.nodeId || n.id,
      nodeType: data.nodeType,
      nodeName: data.nodeName,
      description: data.description,
      configJson: data.configJson,
      posX: pos.x,
      posY: pos.y,
      sort: idx,
      isRootCause: data.isRootCause ?? 0,
      isPowerFailureCause: data.isPowerFailureCause ?? 0,
      isStart: data.isStart ?? 0,
      handleSuggestion: data.handleSuggestion || ''
    })
  })
  graph.getEdges().forEach(e => {
    const src = e.getSourceCell()
    const tgt = e.getTargetCell()
    if (src && tgt) {
      const sData = src.getData() || {}
      const tData = tgt.getData() || {}
      edges.push({
        id: e.data?.id,
        sourceNodeId: sData.nodeId || src.id,
        targetNodeId: tData.nodeId || tgt.id,
        label: e.labels?.[0]?.attrs?.label?.text || ''
      })
    }
  })

  const payload = {
    ...currentChain.value,
    nodes,
    edges
  }

  console.log('[saveCurrentChain] 即将保存节点数:', payload.nodes.length, '边数:', payload.edges.length)

  try {
    if (currentChain.value.id) {
      await updateChain(payload)
      ElMessage.success('更新成功')
    } else {
      const res = await saveChain(payload)
      currentChain.value.id = res.data
      ElMessage.success('保存成功')
    }
    await fetchChainList()
    highlightCurrentChainRow()
    isDirty.value = false
    graph.cleanHistory()
    canUndo.value = graph.canUndo()
    canRedo.value = graph.canRedo()
    return true
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
    return false
  }
}

/**
 * 将右侧面板编辑的属性同步到当前选中节点的 data（不弹提示）。
 * 在「应用」按钮和「保存」前都会调用，避免用户忘记点应用导致配置丢失。
 */
function syncSelectedNodePropsToData() {
  if (!selectedNode.value) return
  const data = selectedNode.value.getData() || {}
  data.nodeName = selectedNodeData.nodeName
  data.description = selectedNodeData.description
  data.isRootCause = selectedNodeData.isRootCause
  data.isPowerFailureCause = selectedNodeData.isPowerFailureCause
  data.isStart = selectedNodeData.isStart
  data.handleSuggestion = selectedNodeData.handleSuggestion
  if (data.nodeType !== selectedNodeData.nodeType && (data.nodeType === 'AND' || data.nodeType === 'OR')) {
    data.nodeType = selectedNodeData.nodeType
    data.nodeName = data.nodeType === 'AND' ? '与' : '或'
    data.configJson = null
    selectedNode.value.setAttrByPath('body/fill', getNodeColor(data.nodeType))
  }
  if (data.nodeType === 'CONDITION') {
    if (currentChain.value.chainType === 'DEVICE' && getStartConditionNode()?.id === selectedNode.value.id) {
      conditionConfig.signalTimeMode = 'FAULT'
    }
    data.configJson = JSON.stringify({ ...conditionConfig })
  } else if (data.nodeType === 'SUB_CHAIN') {
    data.configJson = JSON.stringify({ ...subChainConfig })
  }
  selectedNode.value.setData(data)
  const labelText = getNodeLabel(data)
  selectedNode.value.setAttrByPath('label/text', labelText)
  selectedNode.value.setAttrByPath('title/text', data.description || '')
  applyNodeStyling(selectedNode.value)
  clearExecutionHighlight()
  isDirty.value = true
}

function applyNodeProps() {
  syncSelectedNodePropsToData()
  ElMessage.success('属性已应用')
}

async function handleExecResult(result) {
  execResult.value = result
  execDialogVisible.value = true
  if (result && result.nodeResults) {
    highlightExecutionResult(result.nodeResults)
  }
  const cells = await resolveExecGraphCells(result)
  nextTick(() => {
    setTimeout(() => {
      initExecGraph(cells)
    }, 150)
  })
}

function openExecResultDialog() {
  if (!faultResult.value?.result) return
  handleExecResult(faultResult.value.result)
}

async function showFaultDialog(result) {
  // 每次打开执行结果详情弹窗时重置 ws 推送的故障诊断数据，等待新的推送覆盖
  pushFaultDiagnosis.value = null
  wsFaultDiagnosisReceived.value = false
  faultDiagnosisPollExhausted.value = false
  clearFaultDiagnosisPoll()
  // 优先使用当前链的缓存信息，否则根据 chainId 拉取详情
  let chainInfo = currentChain.value
  let chainNodes = []
  let chainEdges = []

  if (result.chainId) {
    try {
      const res = await getChainDetail(result.chainId)
      const data = res.data || {}
      chainInfo = {
        id: data.id,
        ruleName: data.ruleName,
        ruleCode: data.ruleCode,
        lineCodePath: data.lineCodePath,
        subCodePath: data.subCodePath,
        chainType: data.chainType
      }
      chainNodes = data.nodes || []
      chainEdges = data.edges || []
    } catch (e) {
      console.error('获取规则链详情失败', e)
    }
  }

  // 优先使用执行结果自带的边快照（包含子链边），没有时回退到规则链详情
  chainEdges = result.edges || chainEdges

  // 补齐线路名称映射
  const lineItem = lineList.value.find(l => l.lineCodePath === chainInfo.lineCodePath)
  chainInfo.lineName = lineItem?.lineName || chainInfo.lineCodePath || '-'

  // 动态获取变电所名称，避免 substationList 未加载时直接展示码标
  if (chainInfo.lineCodePath && chainInfo.subCodePath) {
    try {
      const res = await listSubstations(chainInfo.lineCodePath)
      const subs = res.data || []
      const subItem = subs.find(s => s.subCodePath === chainInfo.subCodePath)
      chainInfo.subName = subItem?.subName || chainInfo.subCodePath || '-'
    } catch (e) {
      console.error('获取变电所名称失败', e)
      chainInfo.subName = chainInfo.subCodePath || '-'
    }
  } else {
    chainInfo.subName = chainInfo.subCodePath || '-'
  }

  faultResult.value = {
    result,
    chainInfo,
    chainNodes,
    chainEdges
  }
  faultDialogVisible.value = true
  enableFaultDialogDrag()

  // 启动兜底拉取：若 WebSocket 推送未到达，主动轮询查询故障诊断记录
  startFaultDiagnosisFallback(result)
}

/**
 * 清理故障诊断兜底轮询定时器
 */
function clearFaultDiagnosisPoll() {
  if (faultDiagnosisPollTimer) {
    clearTimeout(faultDiagnosisPollTimer)
    faultDiagnosisPollTimer = null
  }
  faultDiagnosisPollCount = 0
}

/**
 * 故障诊断兜底拉取：WebSocket 未推送时，通过 HTTP 接口主动查询并显示
 */
function startFaultDiagnosisFallback(result) {
  clearFaultDiagnosisPoll()
  faultDiagnosisPollExhausted.value = false
  const tryPull = async () => {
    if (wsFaultDiagnosisReceived.value || !faultDialogVisible.value) {
      clearFaultDiagnosisPoll()
      return
    }
    if (faultDiagnosisPollCount >= FAULT_DIAGNOSIS_POLL_MAX) {
      console.warn('故障诊断兜底拉取达到最大次数，停止轮询')
      faultDiagnosisPollExhausted.value = true
      clearFaultDiagnosisPoll()
      return
    }
    faultDiagnosisPollCount++
    try {
      await pullFaultDiagnosisByResult(result)
      if (pushFaultDiagnosis.value) {
        clearFaultDiagnosisPoll()
        return
      }
    } catch (e) {
      console.error('故障诊断兜底拉取异常', e)
    }
    faultDiagnosisPollTimer = setTimeout(tryPull, FAULT_DIAGNOSIS_POLL_INTERVAL)
  }
  // 首次延迟 1 秒，给 WebSocket 留出正常到达时间
  faultDiagnosisPollTimer = setTimeout(tryPull, 1000)
}

/**
 * 根据执行结果查询对应的故障诊断实时详情
 */
async function pullFaultDiagnosisByResult(result) {
  if (!result || !result.chainId) {
    return
  }
  try {
    let records = []
    // 优先按执行历史ID精确查询
    if (result.executeHistoryId) {
      const res = await listFaultDiagnosis({ executeHistoryId: result.executeHistoryId })
      records = res.data || []
    }
    // 未精确命中时按 chainId + 时间兜底
    if (!records.length) {
      const res = await listFaultDiagnosis({ chainId: result.chainId })
      records = res.data || []
    }
    if (!records.length) {
      return
    }
    let latest = records[0]
    // 按 executeHistoryId 查询时通常只有一条；按 chainId 查询时取与执行时间最接近的记录
    if (!result.executeHistoryId && records.length > 1) {
      const executeTime = parseLocalDateTime(result.executeTime) || Date.now()
      const sorted = records.slice().sort((a, b) => {
        const ta = parseLocalDateTime(a.diagnosisTime) || 0
        const tb = parseLocalDateTime(b.diagnosisTime) || 0
        return Math.abs(tb - executeTime) - Math.abs(ta - executeTime)
      })
      latest = sorted[0]
    }
    if (!latest || !latest.id) {
      return
    }
    const detailRes = await getFaultDiagnosisRealtimeDetail(latest.id)
    if (detailRes.code === 200 && detailRes.data) {
      console.log('故障诊断兜底拉取成功', detailRes.data)
      pushFaultDiagnosis.value = detailRes.data
    }
  } catch (e) {
    console.error('根据执行结果拉取故障诊断详情失败', e)
  }
}

/**
 * 将 yyyy-MM-dd HH:mm:ss 格式字符串解析为时间戳
 */
function parseLocalDateTime(str) {
  if (!str) return null
  const iso = String(str).replace(' ', 'T')
  const date = new Date(iso)
  return isNaN(date.getTime()) ? null : date.getTime()
}

/**
 * 故障诊断弹窗关闭时清理轮询
 */
function onFaultDialogClosed() {
  clearFaultDiagnosisPoll()
}

async function resolveExecGraphCells(result) {
  if (!result) return null
  // 1. 如果结果自带快照节点/边，直接渲染（历史详情等场景）
  if (result.nodes && result.edges && result.nodes.length) {
    return buildCellsFromHistory(result.nodes, result.edges)
  }
  // 2. 如果当前画布就是该规则链，复用画布 cells
  const sameChain = result.chainId && currentChain.value.id && String(result.chainId) === String(currentChain.value.id)
  if (sameChain && graph && graph.getCells().length) {
    return graph.toJSON().cells
  }
  // 3. 否则根据 chainId 拉取规则链详情后渲染
  if (result.chainId) {
    try {
      const res = await getChainDetail(result.chainId)
      const detail = res.data || {}
      if (detail.nodes && detail.edges) {
        return buildCellsFromHistory(detail.nodes, detail.edges)
      }
    } catch (e) {
      console.error('获取规则链详情用于渲染执行结果失败', e)
    }
  }
  return null
}

async function executeChain() {
  if (!currentChain.value.id) {
    ElMessage.warning('请先保存规则链')
    return
  }
  try {
    const res = await executeChainApi(currentChain.value.id)
    handleExecResult(res.data)
  } catch (e) {
    ElMessage.error('执行失败: ' + e.message)
  }
}

function openSimulateDialog() {
  if (!currentChain.value.id) {
    ElMessage.warning('请先保存规则链')
    return
  }
  simulateType.value = 'ALL_PASS'
  simulateDialogVisible.value = true
}

async function doSimulate() {
  simulateDialogVisible.value = false
  try {
    if (simulateType.value === 'CLEAR') {
      const res = await clearSimulateCacheApi(currentChain.value.ruleCode)
      ElMessage.success(`已清除 ${res.data || 0} 个信号缓存`)
      return
    }
    // 模拟执行前若画布存在未保存修改，先自动保存，避免后端读取数据库旧配置导致模拟结果与当前界面不一致
    if (isDirty.value) {
      const saved = await saveCurrentChain()
      if (!saved) return
    }
    const res = await simulateChainApi(currentChain.value.id, simulateType.value)
    handleExecResult(res.data)
  } catch (e) {
    ElMessage.error('模拟执行失败: ' + e.message)
  }
}

const LINE_TEST_FAILURE_SIGNALS = {
  'CN-CQ-L9-TPS01-JZL01-MVFC2-N-DI-N-215': '0',
  'CN-CQ-L9-TPS01-JZL01-MVFC5-N-DI-N-335': '0',
  'CN-CQ-L9-TPS01-JZL01-MVFC5-N-DI-N-333': '0',
  'CN-CQ-L9-TPS01-JCW01-IS1-N-DI-N-800': '0'
}

function handleSimulateCommand(command) {
  if (command === 'lineTestFailure') {
    doLineTestFailureSimulate()
  }
}

async function doLineTestFailureSimulate() {
  if (!currentChain.value.id) {
    ElMessage.warning('请先保存规则链')
    return
  }
  if (!currentChain.value.ruleCode) {
    ElMessage.warning('当前规则链没有规则编码，无法模拟')
    return
  }
  try {
    // 线路测试失败模拟前若存在未保存修改，先自动保存，确保使用最新配置
    if (isDirty.value) {
      const saved = await saveCurrentChain()
      if (!saved) return
    }
    await simulateByCodeWithSignalsApi(currentChain.value.ruleCode, LINE_TEST_FAILURE_SIGNALS)
    ElMessage.success('线路测试失败模拟已发送，等待 WebSocket 推送结果')
  } catch (e) {
    ElMessage.error('线路测试失败模拟执行失败: ' + e.message)
  }
}

async function openSubChainDialog(chainId, execResultOpt, parentVisualPassed = null, options = null) {
  try {
    const res = await getChainDetail(chainId)
    subChainDetail.value = res.data || null
    subChainParentVisualPassed.value = parentVisualPassed
    subChainExecResult.value = execResultOpt || null
    subChainOptions.value = options || []
    subChainSelectedId.value = chainId
    subChainDialogVisible.value = true
    nextTick(() => {
      setTimeout(() => {
        initSubChainGraph()
      }, 150)
    })
  } catch (e) {
    ElMessage.error('加载子链详情失败: ' + e.message)
  }
}

async function onSubChainSelectChange(chainId) {
  if (!chainId) return
  const option = subChainOptions.value.find(o => o.chainId === chainId)
  await openSubChainDialog(chainId, option?.result || null, subChainParentVisualPassed.value, subChainOptions.value)
}

function initSubChainGraph() {
  if (!subChainGraphContainer.value || !subChainDetail.value) return
  if (subChainGraph) {
    subChainGraph.dispose()
    subChainGraph = null
  }
  subChainGraph = new Graph({
    container: subChainGraphContainer.value,
    width: subChainGraphContainer.value.clientWidth,
    height: subChainGraphContainer.value.clientHeight || 420,
    background: { color: '#fafafa' },
    grid: { size: 10, visible: true, type: 'dot' },
    interacting: false,
    panning: false,
    mousewheel: false
  })
  const data = subChainDetail.value
  const nodeMap = {}
  const __dupNodeIds = new Set()
  if (data.nodes) {
    data.nodes.forEach(n => {
      const node = subChainGraph.addNode({
        shape: 'rule-node',
        x: n.posX || 100,
        y: n.posY || 100,
        attrs: {
          body: { fill: getNodeColor(n.nodeType) },
          label: { text: getNodeLabel(n) },
          title: { text: n.description || '' }
        },
        data: { ...n }
      })
      if (nodeMap[n.nodeId]) __dupNodeIds.add(n.nodeId)
      nodeMap[n.nodeId] = node
    })
  }
  if (__dupNodeIds.size) {
    console.warn('[子链] 检测到重复 nodeId，对应连线会错乱/丢失（多为历史复制粘贴遗留），重复 nodeId：', [...__dupNodeIds])
  }
  if (data.edges) {
    data.edges.forEach(e => {
      const source = nodeMap[e.sourceNodeId]
      const target = nodeMap[e.targetNodeId]
      if (source && target) {
        subChainGraph.addEdge({
          shape: 'rule-edge',
          source: { cell: source.id, port: 'right' },
          target: { cell: target.id, port: 'left' },
          labels: e.label ? [{ attrs: { label: { text: e.label } } }] : [],
          data: { ...e }
        })
      }
    })
  }
  if (subChainExecResult.value && subChainExecResult.value.nodeResults) {
    const subChainType = subChainDetail.value?.chainType || ''
    const parentFailed = subChainParentVisualPassed.value === false
    const resultMap = new Map(subChainExecResult.value.nodeResults.map(n => [n.nodeId, n]))
    subChainExecResult.value.nodeResults.forEach(item => {
      const node = subChainGraph.getNodes().find(n => {
        const nData = n.getData() || {}
        return nData.nodeId === item.nodeId
      })
      if (node) {
        const displayPassed = getDisplayPassed(item, resultMap, subChainGraph, new Set(), subChainType)
        const isSuccess = !parentFailed && displayPassed
        node.setAttrByPath('body/fill', isSuccess ? '#f0f9eb' : '#fef0f0')
        node.setAttrByPath('body/stroke', isSuccess ? '#67c23a' : '#f56c6c')
        node.setAttrByPath('body/strokeWidth', 3)
        node.setAttrByPath('label/fill', isSuccess ? '#67c23a' : '#f56c6c')
      }
    })
    const subBottomUp = isStopStartPower(subChainDetail.value?.chainType)
    if (parentFailed) {
      // 父链未触发，子链连线也整体置灰
      subChainGraph.getEdges().forEach(edge => {
        edge.setAttrByPath('line/stroke', '#5a6c7d')
        edge.setAttrByPath('line/strokeWidth', 2)
        edge.setAttrByPath('line/targetMarker/fill', '#5a6c7d')
        edge.setAttrByPath('line/targetMarker/stroke', '#5a6c7d')
        edge.setAttrByPath('line/class', '')
      })
    } else {
      updateEdgeExecutionHighlight(subChainGraph, subChainExecResult.value.nodeResults, subBottomUp, null, subChainType)
    }
  }
  subChainGraph.zoomToFit({ padding: 20 })
}

function destroySubChainGraph() {
  if (subChainGraph) {
    subChainGraph.dispose()
    subChainGraph = null
  }
  subChainDetail.value = null
  subChainExecResult.value = null
  subChainParentVisualPassed.value = null
}

function handleChainAction(cmd, row) {
  if (cmd === 'edit') {
    editChain(row)
  } else if (cmd === 'delete') {
    delChain(row)
  }
}

async function delChain(row) {
  try {
    await ElMessageBox.confirm(`确认删除规则链 "${row.ruleName || row.ruleCode || ''}" 吗？`, '提示', { type: 'warning' })
    await deleteChain(row.id)
    ElMessage.success('删除成功')
    if (currentChain.value.id === row.id) {
      currentChain.value = {}
      clearCanvas()
    }
    fetchChainList()
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

onMounted(() => {
  const instance = getCurrentInstance()
  if (instance) {
    window.__ruleEditor = instance.proxy
  }
  window.addEventListener('beforeunload', beforeUnloadHandler)
  nextTick(() => {
    initGraph()
    canUndo.value = graph.canUndo()
    canRedo.value = graph.canRedo()
    zoomScale.value = Math.round(graph.zoom() * 100)
    initChainData()
    fetchFilterLineList()
    fetchDeviceTree()

    // 规则链虚拟列表：监听容器尺寸变化，维护可视区高度
    if (chainListRef.value) {
      chainViewportH.value = chainListRef.value.clientHeight
      chainListResizeObserver = new ResizeObserver(() => {
        if (chainListRef.value) chainViewportH.value = chainListRef.value.clientHeight
      })
      chainListResizeObserver.observe(chainListRef.value)
    }

    // 连接规则链模拟执行结果 WebSocket（默认接收所有规则链的模拟结果）
    ruleChainWebSocketService.onMessage(async notify => {
      if (!notify) return
      // 诊断生成后的更新通知：携带 faultDiagnosisId，直接拉取详情，不再重新打开弹窗
      if (notify.faultDiagnosisId) {
        if (faultDialogVisible.value) {
          try {
            const res = await getFaultDiagnosisRealtimeDetail(notify.faultDiagnosisId)
            if (res.code === 200 && res.data) {
              wsFaultDiagnosisReceived.value = true
              faultDiagnosisPollExhausted.value = false
              clearFaultDiagnosisPoll()
              pushFaultDiagnosis.value = res.data
              ElMessage.success('已获取故障诊断详情')
            }
          } catch (e) {
            console.error('根据 faultDiagnosisId 拉取诊断详情失败', e)
          }
        }
        return
      }
      const chainType = notify.chainType
      const finalResult = notify.finalResult === true
      // 设备类型规则链：规则链成立（finalResult=true）才弹窗
      if (chainType === 'DEVICE' && !finalResult) {
        return
      }
      // 停送电类型规则链：条件不成立（finalResult=false）才弹窗
      if ((chainType === 'STOP_START_POWER' || chainType === 'STOP_START_POWER_MV') && finalResult) {
        return
      }
      // 仅收到精简通知，通过 executeHistoryId 拉取完整执行详情
      // 实时信号触发的通知不再写执行历史(executeHistoryId 为 null)，静默跳过；
      // 实时故障展示改由 onFaultDiagnosis 内联推送的 FAULT_DIAGNOSIS 详情承担
      if (!notify.executeHistoryId) {
        return
      }
      try {
        const res = await getExecuteHistoryDetail(notify.executeHistoryId)
        if (res.code !== 200 || !res.data) {
          console.warn('拉取规则链执行详情失败', res)
          return
        }
        const detail = res.data
        // 把 finalResult 从 1/0 转换为 true/false，保持 showFaultDialog 兼容
        detail.finalResult = detail.finalResult === 1
        showFaultDialog(detail)
        ElMessage.success('收到规则链模拟执行结果')
      } catch (e) {
        console.error('拉取规则链执行详情异常', e)
      }
    })
    // 故障诊断记录生成时的实时详情推送（与执行结果不同的消息类型）
    ruleChainWebSocketService.onFaultDiagnosis(detail => {
      if (!detail) return
      wsFaultDiagnosisReceived.value = true
      faultDiagnosisPollExhausted.value = false
      clearFaultDiagnosisPoll()
      ElNotification({
        title: '收到故障诊断推送',
        message: detail.title || ('诊断记录ID: ' + (detail.id || '-')),
        type: 'warning',
        duration: 8000
      })
      // 把故障诊断详情同步到执行结果详情弹窗，替换原“故障事件链/实时监测”区域
      pushFaultDiagnosis.value = detail
    })
    ruleChainWebSocketService.connect()
  })
})

onUnmounted(() => {
  window.removeEventListener('beforeunload', beforeUnloadHandler)
  if (chainListResizeObserver) {
    chainListResizeObserver.disconnect()
    chainListResizeObserver = null
  }
  if (graph) {
    graph.dispose()
    graph = null
  }
  ruleChainWebSocketService.disconnect()
})
</script>

<style scoped>
.rule-editor {
  display: flex;
  width: 100%;
  height: 100vh;
  background: #f5f7fa;
}

.sidebar-left {
  width: 460px;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-right: 1px solid #e4e7ed;
  padding: 8px;
  box-sizing: border-box;
}

.panel {
  margin-bottom: 8px;
}

.chain-list-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.chain-list-panel .filter-row {
  display: flex;
  gap: 4px;
  margin-bottom: 8px;
}

.chain-list-panel .filter-row .el-select,
.chain-list-panel .filter-row .el-input {
  flex: 1;
}

/* ===== 规则链虚拟列表 ===== */
.chain-vlist {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  overflow-x: auto;
  position: relative;
  border: 1px solid #ebeef5;
  border-radius: 4px;
}

.chain-vrow {
  display: grid;
  grid-template-columns: minmax(280px, 1fr) 64px 56px 56px 48px 40px;
  align-items: center;
  column-gap: 4px;
  padding: 0 6px;
  box-sizing: border-box;
  font-size: 12px;
  width: 100%;
}

.chain-vhead {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 34px;
  background: #f5f7fa;
  font-weight: bold;
  color: #606266;
  border-bottom: 1px solid #ebeef5;
}

.chain-vbody {
  height: 46px;
  border-bottom: 1px solid #f0f0f0;
  cursor: pointer;
}

.chain-vbody:hover {
  background-color: #f5f7fa;
}

.chain-vbody.chain-row-active {
  background-color: #b3d8ff;
}

.chain-vphantom {
  position: relative;
  width: 100%;
}

.chain-vinner {
  position: absolute;
  top: 0;
  left: 0;
  min-width: 100%;
}

.chain-vempty {
  text-align: center;
  color: #909399;
  font-size: 12px;
  padding: 24px 0;
}

.chain-vrow .cv-name,
.chain-vrow .cv-sub,
.chain-vrow .cv-line {
  overflow: hidden;
}

.chain-vrow .cv-name-main,
.chain-vrow .cv-name-code,
.chain-vrow .cv-sub,
.chain-vrow .cv-line {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chain-vrow .cv-name-code {
  font-size: 11px;
  color: #909399;
  line-height: 1.2;
}

.chain-vrow .cv-switch,
.chain-vrow .cv-type {
  text-align: center;
}

/* 操作列悬浮固定在右侧 */
.chain-vrow .cv-op {
  position: sticky;
  right: 0;
  z-index: 1;
  background: inherit;
  box-shadow: -2px 0 4px rgba(0, 0, 0, 0.06);
  display: flex;
  align-items: center;
  justify-content: center;
}

.chain-vhead .cv-op {
  z-index: 3;
  background: #f5f7fa;
}

.chain-vbody:hover .cv-op,
.chain-vbody.chain-row-active .cv-op {
  background: inherit;
}

.action-more-wrapper {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: 4px;
  background: #409eff;
}

.action-more {
  color: #fff;
  font-size: 14px;
}

.action-more-wrapper:hover {
  background: #66b1ff;
}

.template-panel {
  flex-shrink: 0;
}

.panel-title {
  font-weight: bold;
  margin-bottom: 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid #e4e7ed;
  font-size: 14px;
}

.node-templates {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.node-template {
  width: calc(50% - 4px);
  padding: 8px 0;
  text-align: center;
  border-radius: 4px;
  color: #fff;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  transition: opacity 0.2s;
}

.node-template:hover {
  opacity: 0.85;
}

.canvas-area {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.toolbar {
  height: 44px;
  background: #fff;
  border-bottom: 1px solid #e4e7ed;
  display: flex;
  align-items: center;
  padding: 0 12px;
}

.graph-container {
  flex: 1;
  background: #fafafa;
  position: relative;
  overflow: hidden;
}

.node-floating-toolbar {
  position: absolute;
  z-index: 10;
  pointer-events: auto;
}

.sidebar-right {
  width: 364px;
  background: #fff;
  border-left: 1px solid #e4e7ed;
  padding: 8px;
  box-sizing: border-box;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.prop-form {
  padding-top: 8px;
}

.device-panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.device-tree-wrap {
  flex: 1;
  overflow: auto;
  min-height: 0;
}


/* 信号下拉框：选项高度自适应、下拉面板更高，避免双行信息被遮挡 */
:global(.signal-dropdown) {
  max-height: 70vh !important;
}
:global(.signal-dropdown .el-select-dropdown__wrap) {
  max-height: 70vh !important;
}
:global(.signal-dropdown .el-select-dropdown__list) {
  max-height: 70vh !important;
  padding: 4px 0;
}
:global(.signal-dropdown .el-select-dropdown__item) {
  height: auto !important;
  min-height: 34px;
  padding: 8px 16px !important;
  line-height: 1.5 !important;
  white-space: normal !important;
}

/* 条件节点特定场景子链多选：标签文字自动换行完整展示，不撑宽右侧节点属性面板（Element Plus 2.14 结构：selection/selected-item/tags-text） */
:global(.condition-sub-chain-select) {
  height: auto !important;
}
:global(.condition-sub-chain-select .el-select__wrapper) {
  height: auto !important;
}
:global(.condition-sub-chain-select .el-select__selection) {
  flex-wrap: wrap !important;
  gap: 4px 6px;
  max-width: 100% !important;
}
:global(.condition-sub-chain-select .el-select__selected-item) {
  max-width: 100% !important;
}
/* 标签本体允许多行、随内容增高，关闭按钮顶部对齐 */
:global(.condition-sub-chain-select .el-select__selected-item .el-tag) {
  height: auto !important;
  max-width: 100% !important;
  white-space: normal !important;
  align-items: flex-start;
}
:global(.condition-sub-chain-select .el-select__selected-item .el-tag .el-tag__content) {
  white-space: normal !important;
  overflow: visible !important;
  word-break: break-all;
}
/* 去掉 Element Plus 默认的省略号截断，改为完整换行展示 */
:global(.condition-sub-chain-select .el-select__tags-text) {
  max-width: none !important;
  overflow: visible !important;
  text-overflow: clip !important;
  white-space: normal !important;
  word-break: break-all;
}
:global(.condition-sub-chain-dropdown) {
  min-width: 360px !important;
}
:global(.condition-sub-chain-dropdown .el-select-dropdown__item) {
  height: auto !important;
  min-height: 56px;
  padding: 11px 16px !important;
  line-height: 1.6 !important;
  white-space: normal !important;
}

/* 子链引用链下拉：面板加宽、选项允许换行，避免变电所名称被遮挡 */
:global(.sub-chain-dropdown) {
  min-width: 360px !important;
}
:global(.sub-chain-dropdown .el-select-dropdown__item) {
  height: auto !important;
  min-height: 56px;
  padding: 11px 16px !important;
  line-height: 1.6 !important;
  white-space: normal !important;
}

/* 边选中样式：加粗、高亮，提升删除前的选中感知 */
:global(.x6-edge-selected .x6-edge-stroke) {
  stroke: #409eff !important;
  stroke-width: 3 !important;
}

/* 执行结果中走通连线的流动动画（ProcessOn 式蚂蚁线） */
:global(.edge-flow) {
  stroke-dasharray: 8 4;
  animation: edge-flow-anim 1s linear infinite;
}

:global(.edge-flow-reverse) {
  stroke-dasharray: 8 4;
  animation: edge-flow-anim-reverse 1s linear infinite;
}

@keyframes edge-flow-anim {
  to {
    stroke-dashoffset: -24;
  }
}

@keyframes edge-flow-anim-reverse {
  to {
    stroke-dashoffset: 24;
  }
}

/* 执行结果弹窗：最大化利用屏幕空间展示链路 */
:global(.exec-result-dialog) {
  width: 90vw !important;
  max-width: 1600px !important;
}

:global(.exec-result-dialog .el-dialog__body) {
  padding: 12px 20px 20px;
  max-height: calc(90vh - 54px);
  overflow: auto;
}

:global(.exec-result-dialog .exec-graph-container) {
  height: 55vh;
  min-height: 420px;
}

/* 子链弹窗：默认向右下偏移，避免与主链执行结果弹窗完全重叠（弹窗本身可拖动） */
:global(.sub-chain-dialog) {
  margin-left: 140px;
}

:global(.exec-result-dialog .exec-result-table) {
  max-height: 28vh;
}

:global(.exec-result-dialog .exec-result-table .el-table__body-wrapper) {
  max-height: calc(28vh - 40px);
  overflow-y: auto;
}

/* 规则链执行失败故障弹窗 */
:global(.fault-dialog .el-dialog__header) {
  padding: 16px 20px;
  border-bottom: 1px solid #ebeef5;
}

:global(.fault-dialog .el-dialog__header .el-dialog__title) {
  font-size: 16px;
  font-weight: bold;
  color: #303133;
}

:global(.fault-dialog .el-dialog__body) {
  padding: 0;
}

:global(.fault-dialog .el-dialog__footer) {
  padding: 12px 20px 20px;
  border-top: 1px solid #ebeef5;
  text-align: right;
}

.fault-panel {
  border-radius: 0;
  overflow: hidden;
  background: #fff;
}

.fault-header {
  display: none;
}

.fault-section {
  margin: 12px 20px;
  padding: 12px;
  border-radius: 8px;
  background: #f8f9fa;
}

.fault-section .section-label {
  font-size: 15px;
  font-weight: bold;
  color: #303133;
  margin-bottom: 12px;
  padding-left: 8px;
  border-left: 4px solid #909399;
  line-height: 1.2;
}

.fault-signals .section-label {
  border-left-color: #e6a23c;
}

.fault-diagnosis-info .section-label {
  border-left-color: #409eff;
}

.fault-suggestion .section-label {
  border-left-color: #67c23a;
}

.fault-failure-causes {
  background: #fef0f0;
}

.fault-failure-causes .section-label {
  color: #f56c6c;
}

.failure-cause-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.failure-cause-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 8px;
  background: #fff;
  border-radius: 4px;
  border: 1px solid #fbc4c4;
}

.failure-cause-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 10px;
  background: #f56c6c;
  color: #fff;
  font-size: 12px;
  font-weight: bold;
}

.failure-cause-name {
  font-weight: 500;
  color: #303133;
}

.failure-cause-scenario {
  font-size: 12px;
  color: #67c23a;
}

.event-tree {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.event-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.main-failure {
  font-weight: bold;
}

.sub-chain-item {
  padding-left: 24px;
}

.failure-tag {
  background: #fde2e2;
  color: #c45656;
  padding: 4px 8px;
  border-radius: 4px;
}

.success-tag {
  background: #e1f3d8;
  color: #529b2e;
  padding: 4px 8px;
  border-radius: 4px;
}

.clickable-tag {
  cursor: pointer;
  text-decoration: underline;
}

.event-level {
  color: #d32f2f;
  font-weight: bold;
}

.event-label {
  color: #606266;
  min-width: 60px;
}

.event-value {
  color: #303133;
}

.root-cause-text {
  color: #d32f2f;
  font-weight: bold;
}

.signal-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.signal-item {
  background: #fff8e6;
  color: #8a6d3b;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 13px;
}

.signal-item.success {
  background: #f0f9eb;
  color: #529b2e;
}

.signal-empty {
  color: #909399;
  font-size: 13px;
}

.suggestion-text {
  background: #f0f9eb;
  color: #303133;
  padding: 14px 16px;
  border-radius: 4px;
  font-size: 13px;
  line-height: 1.8;
  min-height: 42px;
}

.suggestion-text :deep(p) {
  margin: 0 0 8px;
}

.suggestion-text :deep(p:last-child) {
  margin-bottom: 0;
}

.suggestion-empty {
  background: #f0f9eb;
  color: #67c23a;
  padding: 14px 16px;
  border-radius: 4px;
  font-size: 13px;
  line-height: 1.6;
  min-height: 42px;
  display: flex;
  align-items: center;
}

/* 故障诊断详情弹窗：诊断信息面板 */
.diagnosis-info-panel {
  background: #f5f7fa;
  border-radius: 6px;
  padding: 12px;
}

.diagnosis-info-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.diagnosis-info-row:last-child {
  margin-bottom: 0;
}

.diagnosis-info-title {
  color: #303133;
  font-size: 14px;
  font-weight: 500;
}

.diagnosis-info-label {
  color: #606266;
  font-size: 13px;
  min-width: 60px;
}

.diagnosis-info-value {
  color: #303133;
  font-size: 13px;
}

.diagnosis-info-subchain {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #dcdfe6;
}

/* 故障信号表格：故障值/当前值标红 */
.fault-value-text {
  color: #f56c6c;
  font-weight: 600;
}

:global(.diagnosis-detail-dialog .el-dialog__body) {
  padding-top: 10px;
}

/* 故障诊断实时详情（与 azh-resource 同源）展示样式 */
.fault-value-cell {
  color: #f56c6c;
  font-weight: 600;
}

.diagnosis-info-card {
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 6px;
  padding: 14px 16px;
}

.diagnosis-tags {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.diagnosis-title {
  font-size: 15px;
  font-weight: bold;
  color: #303133;
  margin-bottom: 10px;
}

.diagnosis-root-cause,
.sub-chain-root-cause {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  color: #303133;
  line-height: 1.6;
}

.diagnosis-sub-chain {
  margin-top: 10px;
  padding-top: 10px;
  padding-left: 16px;
  border-top: 1px dashed #dcdfe6;
  position: relative;
}

.diagnosis-sub-chain::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 0;
  width: 3px;
  background: #dcdfe6;
  border-radius: 2px;
}

.sub-chain-title {
  font-size: 14px;
  font-weight: 500;
  color: #303133;
  margin-bottom: 6px;
}

.root-cause-label {
  color: #909399;
  flex-shrink: 0;
}
</style>
