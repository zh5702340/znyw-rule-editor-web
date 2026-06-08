<template>
  <div class="rule-editor">
    <!-- 左侧边栏 -->
    <div class="sidebar-left">
      <!-- 规则链列表 -->
      <div class="panel">
        <div class="panel-title">规则链列表</div>
        <el-button type="primary" size="small" @click="createNewChain" style="margin-bottom: 8px; width: 100%">
          新建规则链
        </el-button>
        <el-table :data="chainList" size="small" highlight-current-row @row-click="loadChain" style="width: 100%">
          <el-table-column prop="ruleName" label="名称" show-overflow-tooltip />
          <el-table-column prop="ruleCode" label="编码" show-overflow-tooltip />
          <el-table-column label="操作" width="80">
            <template #default="scope">
              <el-button link type="danger" size="small" @click.stop="delChain(scope.row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <!-- 节点模板 -->
      <div class="panel">
        <div class="panel-title">节点模板</div>
        <div class="node-templates">
          <div
            v-for="t in nodeTemplates"
            :key="t.type"
            class="node-template"
            :style="{ background: t.color }"
            draggable="true"
            @dragstart="onTemplateDragStart($event, t.type)"
            @click="onTemplateClick(t.type)"
          >
            {{ t.label }}
          </div>
        </div>
      </div>

      <!-- 设备树 -->
      <div class="panel" style="flex: 1; overflow: auto;">
        <div class="panel-title">设备树</div>
        <el-input
          v-model="deviceTreeSearch"
          size="small"
          placeholder="搜索设备名称"
          clearable
          style="margin-bottom: 8px;"
        />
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
    </div>

    <!-- 中间画布区 -->
    <div class="canvas-area">
      <div class="toolbar">
        <el-button type="primary" size="small" :icon="CircleCheck" @click="saveCurrentChain">保存</el-button>
        <el-button type="success" size="small" :icon="VideoPlay" @click="executeChain">执行</el-button>
        <el-button type="warning" size="small" :icon="CirclePlus" @click="openSimulateDialog" title="模拟执行">模拟</el-button>
        <el-button size="small" :icon="Brush" @click="clearExecutionHighlight" title="清除执行高亮">清除高亮</el-button>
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
        </span>
      </div>
      <div ref="graphContainer" class="graph-container" @drop="onCanvasDrop" @dragover.prevent>
        <!-- 节点浮动工具栏 -->
        <div v-show="selectedNode" class="node-floating-toolbar" :style="floatingToolbarStyle">
          <el-button-group size="small">
            <el-button :icon="Edit" @click="focusNodeProps" title="编辑属性" />
            <el-button :icon="Plus" @click="addChildNode('CONDITION')" title="添加子条件节点" />
            <el-button :icon="Aim" @click="autoLayout" title="自动布局" />
            <el-button :icon="Delete" type="danger" @click="deleteSelectedNode" title="删除节点" />
          </el-button-group>
        </div>
      </div>
    </div>

    <!-- 右侧属性面板 -->
    <div class="sidebar-right">
      <div class="panel-title">节点属性</div>
      <div v-if="selectedNode" class="prop-form">
        <el-form label-width="70px" size="small">
          <el-form-item label="节点名称">
            <el-input v-model="selectedNodeData.nodeName" />
          </el-form-item>
          <el-form-item label="节点类型">
            <el-tag size="small">{{ selectedNodeData.nodeType }}</el-tag>
          </el-form-item>

          <!-- 条件节点特有属性 -->
          <template v-if="selectedNodeData.nodeType === 'CONDITION'">
            <el-divider content-position="left">条件配置</el-divider>
            <el-form-item label="设备名称">
              <el-input v-model="conditionConfig.deviceName" disabled placeholder="点击左侧设备树选择" />
            </el-form-item>
            <el-form-item label="设备码标">
              <el-input v-model="conditionConfig.deviceCodePath" disabled placeholder="点击左侧设备树选择">
                <template #append>
                  <el-button @click="conditionConfig.deviceCodePath = ''; conditionConfig.deviceCode = ''; conditionConfig.deviceName = ''; conditionConfig.signalCode = ''; conditionConfig.signalName = ''; signalList.value = []">清空</el-button>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item label="信号名称">
              <el-select
                v-model="conditionConfig.signalCode"
                filterable
                placeholder="请选择信号"
                style="width: 100%"
                @change="onSignalChange"
              >
                <el-option
                  v-for="s in signalList"
                  :key="s.signalCodePath || s.signalCode"
                  :label="s.signalName || s.signalCode"
                  :value="s.signalCodePath || s.signalCode"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="信号码标">
              <el-input v-model="conditionConfig.signalCode" disabled placeholder="选择信号后显示" />
            </el-form-item>
            <el-form-item label="运算符">
              <el-select v-model="conditionConfig.operator" placeholder="选择运算符" style="width: 100%">
                <el-option label=">" value=">" />
                <el-option label=">=" value=">=" />
                <el-option label="<" value="<" />
                <el-option label="<=" value="<=" />
                <el-option label="==" value="==" />
                <el-option label="!=" value="!=" />
              </el-select>
            </el-form-item>
            <el-form-item label="目标值">
              <el-input v-model="conditionConfig.targetValue" placeholder="比较值" />
            </el-form-item>
            <el-form-item label="目标类型">
              <el-radio-group v-model="conditionConfig.targetType">
                <el-radio-button label="CONSTANT">常量</el-radio-button>
                <el-radio-button label="SIGNAL">信号</el-radio-button>
              </el-radio-group>
            </el-form-item>
          </template>

          <el-form-item style="margin-top: 12px;">
            <el-button type="primary" size="small" @click="applyNodeProps">应用</el-button>
          </el-form-item>
        </el-form>
      </div>
      <el-empty v-else description="选中节点以编辑属性" />
    </div>

    <!-- 新建规则链弹窗 -->
    <el-dialog v-model="chainDialogVisible" title="新建规则链" width="400px">
      <el-form :model="newChainForm" label-width="80px">
        <el-form-item label="规则名称">
          <el-input v-model="newChainForm.ruleName" />
        </el-form-item>
        <el-form-item label="规则编码">
          <el-input v-model="newChainForm.ruleCode" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="newChainForm.description" type="textarea" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="chainDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmCreateChain">确定</el-button>
      </template>
    </el-dialog>

    <!-- 执行结果弹窗 -->
    <el-dialog v-model="execDialogVisible" title="执行结果" width="1000px" @closed="destroyExecGraph">
      <div v-if="execResult">
        <p><strong>最终结果:</strong> <el-tag :type="execResult.finalResult === true ? 'success' : 'danger'">{{ execResult.finalResult === true ? '成功' : '失败' }}</el-tag></p>
        <div ref="execGraphContainer" class="exec-graph-container" style="width: 100%; height: 420px; margin-top: 12px; border: 1px solid #ebeef5; border-radius: 4px; background: #fafafa;"></div>
        <el-table :data="execResult.nodeResults" size="small" style="margin-top: 12px;">
          <el-table-column prop="nodeId" label="节点ID" width="160" show-overflow-tooltip />
          <el-table-column prop="nodeName" label="节点名称" width="80" />
          <el-table-column prop="passed" label="结果" width="60" align="center">
            <template #default="scope">
              <el-tag
                :type="scope.row.passed === true ? 'success' : (scope.row.passed === false ? 'danger' : 'info')"
                size="small"
              >
                {{ scope.row.passed === true ? '是' : (scope.row.passed === false ? '否' : '-') }}
              </el-tag>
            </template>
          </el-table-column>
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
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick, reactive, computed } from 'vue'
import { Graph } from '@antv/x6'
import { Selection } from '@antv/x6-plugin-selection'
import { Snapline } from '@antv/x6-plugin-snapline'
import { Keyboard } from '@antv/x6-plugin-keyboard'
import { History } from '@antv/x6-plugin-history'
import { Clipboard } from '@antv/x6-plugin-clipboard'
import { Transform } from '@antv/x6-plugin-transform'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  CircleCheck, VideoPlay, RefreshLeft, RefreshRight,
  CopyDocument, DocumentCopy, Delete, FullScreen,
  ZoomIn, ZoomOut, Aim, ScaleToOriginal,
  DeleteFilled, QuestionFilled, Plus, Edit, Brush, CirclePlus
} from '@element-plus/icons-vue'
import { listChains, getChainDetail, saveChain, updateChain, deleteChain, executeChain as executeChainApi, simulateChain as simulateChainApi, listSignals } from '../api/ruleEngine'
import { getDeviceTreeStructure } from '../api/deviceTree'

const graphContainer = ref(null)
let graph = null

const chainList = ref([])
const currentChain = ref({})
window.__currentChain = currentChain
const chainDialogVisible = ref(false)
const newChainForm = reactive({ ruleName: '', ruleCode: '', description: '' })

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

const selectedNode = ref(null)
const selectedNodeData = reactive({ nodeName: '', nodeType: '' })
const conditionConfig = reactive({
  deviceCode: '',
  deviceCodePath: '',
  deviceName: '',
  signalCode: '',
  signalName: '',
  operator: '==',
  targetValue: '',
  targetType: 'CONSTANT'
})

const execDialogVisible = ref(false)
const execResult = ref(null)
const execGraphContainer = ref(null)
let execGraph = null

const simulateDialogVisible = ref(false)
const simulateType = ref('ALL_PASS')

const canUndo = ref(false)
const canRedo = ref(false)
const zoomScale = ref(100)
const shortcutDialogVisible = ref(false)
const nodeAddCount = ref(0)
const floatingToolbarStyle = ref({ left: '-9999px', top: '-9999px' })

const nodeTemplates = [
  { type: 'START', label: '开始', color: '#67c23a' },
  { type: 'CONDITION', label: '条件', color: '#409eff' },
  { type: 'AND', label: '与', color: '#9254de' },
  { type: 'OR', label: '或', color: '#e6a23c' },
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
    }
  },
  ports: {
    groups: {
      top: { position: 'top', attrs: { circle: { r: 4, magnet: true, stroke: '#999', fill: '#fff' } } },
      bottom: { position: 'bottom', attrs: { circle: { r: 4, magnet: true, stroke: '#999', fill: '#fff' } } },
      left: { position: 'left', attrs: { circle: { r: 4, magnet: true, stroke: '#999', fill: '#fff' } } },
      right: { position: 'right', attrs: { circle: { r: 4, magnet: true, stroke: '#999', fill: '#fff' } } }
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
      stroke: '#999',
      strokeWidth: 1,
      targetMarker: { name: 'classic', size: 8 }
    }
  },
  router: { name: 'orth' },
  connector: { name: 'rounded' }
})

function initGraph() {
  graph = new Graph({
    container: graphContainer.value,
    grid: true,
    mousewheel: { enabled: true, zoomAtMousePosition: true, modifiers: ['ctrl', 'meta'] },
    connecting: {
      router: 'orth',
      connector: { name: 'rounded' },
      allowBlank: false,
      allowLoop: false,
      highlight: true,
      snap: { radius: 20 },
      createEdge() {
        return graph.createEdge({ shape: 'rule-edge' })
      },
      validateConnection({ sourceMagnet, targetMagnet, sourcePort, targetPort }) {
        if (!sourceMagnet || !targetMagnet || sourceMagnet === targetMagnet) return false
        // 树形规则引擎：只允许从父节点右侧连接到子节点左侧
        if (sourcePort !== 'right' || targetPort !== 'left') return false
        return true
      }
    },
    panning: { enabled: true, eventTypes: ['leftMouseDown', 'mouseWheel'] }
  })

  graph.use(new Selection({ enabled: true, multiple: true, rubberband: true, showNodeSelectionBox: true }))
  graph.use(new Snapline({ enabled: true }))
  graph.use(new Keyboard({ enabled: true }))
  graph.use(new History({ enabled: true }))
  graph.use(new Clipboard({ enabled: true }))
  graph.use(new Transform({ enabled: true, resizing: { minWidth: 80, minHeight: 30 }, rotating: false }))

  window.__ruleGraph = graph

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
    if (!graph.isClipboardEmpty()) {
      const cells = graph.paste({ offset: 32 })
      graph.cleanSelection()
      graph.select(cells)
    }
    return false
  })
  graph.bindKey(['ctrl+a', 'meta+a'], () => {
    graph.select(graph.getCells())
    return false
  })
  graph.bindKey(['delete', 'backspace'], () => {
    const cells = graph.getSelectedCells()
    if (cells.length) {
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
      if (data.nodeType === 'CONDITION' && data.configJson) {
        const cfg = typeof data.configJson === 'string' ? JSON.parse(data.configJson) : data.configJson
        Object.assign(conditionConfig, cfg)
        if (cfg.deviceCodePath) {
          loadSignals(cfg.deviceCodePath)
        } else if (cfg.deviceCode) {
          loadSignals(cfg.deviceCode)
        }
      } else {
        Object.assign(conditionConfig, { deviceCode: '', deviceCodePath: '', deviceName: '', signalCode: '', signalName: '', operator: '==', targetValue: '', targetType: 'CONSTANT' })
      }
    } else {
      selectedNode.value = null
      updateFloatingToolbar()
    }
  })
}

async function fetchChainList() {
  try {
    const res = await listChains()
    chainList.value = res.data || []
  } catch (e) {
    ElMessage.error('获取规则链列表失败: ' + e.message)
  }
}

async function fetchDeviceTree() {
  try {
    const res = await getDeviceTreeStructure({ item: '4', deviceTypeCodeList: [] })
    deviceTree.value = res.data || []
  } catch (e) {
    ElMessage.error('获取设备树失败: ' + e.message)
  }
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
    case 'device': return data.deviceName || data.deviceCode || data.nodeId || '未命名'
    default: return data.nodeId || '未命名'
  }
}

function onDeviceTreeClick(data) {
  if (selectedNode.value && selectedNodeData.nodeType === 'CONDITION') {
    if (data.deviceCodePath) {
      conditionConfig.deviceCodePath = data.deviceCodePath
      conditionConfig.deviceCode = data.deviceCode || ''
      conditionConfig.deviceName = data.deviceName || data.deviceCode || ''
      loadSignals(data.deviceCodePath)
    }
  }
}

function onSignalChange(val) {
  const signal = signalList.value.find(s => (s.signalCodePath || s.signalCode) === val)
  conditionConfig.signalName = signal ? (signal.signalName || signal.signalCode || '') : ''
}

function createNewChain() {
  newChainForm.ruleName = ''
  newChainForm.ruleCode = ''
  newChainForm.description = ''
  chainDialogVisible.value = true
}

function confirmCreateChain() {
  if (!newChainForm.ruleName || !newChainForm.ruleCode) {
    ElMessage.warning('请填写名称和编码')
    return
  }
  currentChain.value = { ...newChainForm, id: null, status: '1' }
  clearCanvas()
  chainDialogVisible.value = false
}

async function loadChain(row) {
  try {
    const res = await getChainDetail(row.id)
    const data = res.data
    currentChain.value = {
      id: data.id,
      ruleName: data.ruleName,
      ruleCode: data.ruleCode,
      description: data.description,
      status: data.status
    }
    clearCanvas()

    const nodeMap = {}
    if (data.nodes) {
      data.nodes.forEach(n => {
        const labelText = n.nodeType === 'CONDITION' ? getConditionLabel(n) : (n.nodeName || n.nodeType)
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
        nodeMap[n.nodeId] = node
      })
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
    layoutTree()
    clearExecutionHighlight()
  } catch (e) {
    ElMessage.error('加载规则链失败: ' + e.message)
  }
}

function getNodeColor(type) {
  const map = { START: '#e1f3d8', CONDITION: '#d9ecff', AND: '#f3e8ff', OR: '#faecd8', END: '#fde2e2' }
  return map[type] || '#fff'
}

function getConditionLabel(cfg) {
  if (!cfg || cfg.nodeType !== 'CONDITION') return cfg?.nodeName || cfg?.nodeType || ''
  let config = cfg.configJson
  if (typeof config === 'string') {
    try { config = JSON.parse(config) } catch (e) { config = null }
  }
  if (!config) return cfg.nodeName || '条件'
  const deviceName = config.deviceName || ''
  const signalName = config.signalName || ''
  const op = config.operator || ''
  const val = config.targetValue || ''
  if (!deviceName && !signalName) return cfg.nodeName || '条件'
  let label = ''
  if (deviceName && signalName) {
    label = `${deviceName}-${signalName}`
  } else if (deviceName) {
    label = deviceName
  } else if (signalName) {
    label = signalName
  }
  if (op && val !== '') {
    label += `${op}${val}`
  }
  return label
}

function addNode(type, x, y, parentNode = null) {
  if (!graph) return
  const nodeName = nodeTemplates.find(t => t.type === type)?.label || type
  const id = type + '_' + Date.now()

  let nx, ny
  if (x !== undefined && y !== undefined) {
    nx = x
    ny = y
  } else {
    const center = graph.getGraphArea()
    const offset = nodeAddCount.value * 30
    nx = center.x + center.width / 2 - 78 + offset
    ny = center.y + center.height / 2 - 26 + offset
    nodeAddCount.value++
  }

  const newNode = graph.addNode({
    shape: 'rule-node',
    x: nx,
    y: ny,
    attrs: {
      body: { fill: getNodeColor(type) },
      label: { text: nodeName }
    },
    data: {
      nodeId: id,
      nodeType: type,
      nodeName: nodeName,
      configJson: type === 'CONDITION' ? JSON.stringify({ operator: '==', targetType: 'CONSTANT' }) : null
    }
  })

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

function onTemplateClick(type) {
  if (selectedNode.value) {
    addChildNode(type)
  } else {
    addNode(type)
  }
}

function addChildNode(type) {
  if (!selectedNode.value || !graph) return
  // 直接添加节点（不指定位置），然后通过自动布局计算位置
  addNode(type, undefined, undefined, selectedNode.value)
  // 重新计算整棵树布局
  nextTick(() => layoutTree())
}

function deleteSelectedNode() {
  if (!selectedNode.value || !graph) return
  graph.removeCells([selectedNode.value])
  nextTick(() => layoutTree())
}

function focusNodeProps() {
  if (!selectedNode.value) return
  ElMessage.info('请在右侧属性面板编辑节点属性')
}

function autoLayout() {
  layoutTree()
  ElMessage.success('自动布局完成')
}

function layoutTree() {
  if (!graph) return
  const nodes = graph.getNodes()
  if (nodes.length === 0) return

  // 构建父子关系（基于当前 edges）
  const childrenMap = new Map() // nodeId -> [childNode]
  const parentMap = new Map()   // nodeId -> parentNode

  graph.getEdges().forEach(edge => {
    const src = edge.getSourceCell()
    const tgt = edge.getTargetCell()
    if (src && tgt && src.isNode() && tgt.isNode()) {
      if (!childrenMap.has(src.id)) childrenMap.set(src.id, [])
      childrenMap.get(src.id).push(tgt)
      parentMap.set(tgt.id, src)
    }
  })

  // 找到所有根节点（没有父节点的 START 节点，或任意没有父节点的节点）
  let roots = nodes.filter(n => !parentMap.has(n.id))
  if (roots.length === 0) roots = [nodes[0]]

  const subtreeHeight = new Map()
  const nodeY = new Map()
  const nodeX = new Map()
  const LEVEL_GAP = 286  // 层级水平间距
  const NODE_GAP = 60    // 节点垂直间距

  // 后序遍历计算每棵子树需要的"单位高度"
  function calcHeight(node) {
    const children = childrenMap.get(node.id) || []
    if (children.length === 0) {
      subtreeHeight.set(node.id, 1)
      return 1
    }
    let h = 0
    children.forEach(child => { h += calcHeight(child) })
    subtreeHeight.set(node.id, h)
    return h
  }
  roots.forEach(root => calcHeight(root))

  // 前序遍历计算坐标
  function calcPos(node, startY) {
    const depth = getDepth(node)
    const x = depth * LEVEL_GAP + 80
    nodeX.set(node.id, x)

    const children = childrenMap.get(node.id) || []
    if (children.length === 0) {
      nodeY.set(node.id, startY)
      return
    }

    let currentY = startY
    children.forEach(child => {
      const childH = subtreeHeight.get(child.id) * NODE_GAP
      calcPos(child, currentY)
      currentY += childH
    })

    // 父节点 Y 取子节点的中点
    const firstY = nodeY.get(children[0].id)
    const lastY = nodeY.get(children[children.length - 1].id)
    nodeY.set(node.id, (firstY + lastY) / 2)
  }

  function getDepth(node) {
    let depth = 0
    let cur = node
    while (parentMap.has(cur.id)) {
      depth++
      cur = parentMap.get(cur.id)
    }
    return depth
  }

  let globalStartY = 80
  roots.forEach(root => {
    const h = subtreeHeight.get(root.id) * NODE_GAP
    calcPos(root, globalStartY)
    globalStartY += h + 40
  })

  // 应用位置（带动画效果更平滑，但这里直接设置）
  nodes.forEach(node => {
    if (nodeX.has(node.id) && nodeY.has(node.id)) {
      node.setPosition(nodeX.get(node.id), nodeY.get(node.id))
    }
  })

  graph.centerContent()
}

function onTemplateDragStart(e, type) {
  e.dataTransfer.setData('nodeType', type)
}

function onCanvasDrop(e) {
  const type = e.dataTransfer.getData('nodeType')
  if (!type || !graph) return
  const rect = graphContainer.value.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  addNode(type, x - 60, y - 20)
}

function clearCanvas() {
  if (graph) {
    graph.clearCells()
  }
  selectedNode.value = null
  nodeAddCount.value = 0
}

function highlightExecutionResult(nodeResults) {
  if (!graph || !nodeResults) return
  clearExecutionHighlight()
  nodeResults.forEach(item => {
    const node = graph.getNodes().find(n => {
      const data = n.getData() || {}
      return data.nodeId === item.nodeId
    })
    if (node) {
      const isSuccess = item.passed === true
      const strokeColor = isSuccess ? '#67c23a' : '#f56c6c'
      node.setAttrByPath('body/stroke', strokeColor)
      node.setAttrByPath('body/strokeWidth', 3)
    }
  })
}

function clearExecutionHighlight() {
  if (!graph) return
  graph.getNodes().forEach(node => {
    node.setAttrByPath('body/stroke', '#ccc')
    node.setAttrByPath('body/strokeWidth', 1)
  })
}

function initExecGraph() {
  if (!execGraphContainer.value || !graph) return
  if (execGraph) {
    execGraph.dispose()
    execGraph = null
  }
  execGraph = new Graph({
    container: execGraphContainer.value,
    width: execGraphContainer.value.clientWidth,
    height: 420,
    background: { color: '#fafafa' },
    grid: { size: 10, visible: true, type: 'dot' },
    interacting: false,
    panning: false,
    mousewheel: false
  })
  const cells = graph.toJSON().cells || []
  if (cells.length) {
    execGraph.fromJSON({ cells })
    if (execResult.value && execResult.value.nodeResults) {
      execResult.value.nodeResults.forEach(item => {
        const node = execGraph.getNodes().find(n => {
          const data = n.getData() || {}
          return data.nodeId === item.nodeId
        })
        if (node) {
          const isSuccess = item.passed === true
          node.setAttrByPath('body/fill', isSuccess ? '#f0f9eb' : '#fef0f0')
          node.setAttrByPath('body/stroke', isSuccess ? '#67c23a' : '#f56c6c')
          node.setAttrByPath('body/strokeWidth', 3)
          node.setAttrByPath('label/fill', isSuccess ? '#67c23a' : '#f56c6c')
        }
      })
    }
    execGraph.zoomToFit({ padding: 20 })
  }
}

function destroyExecGraph() {
  if (execGraph) {
    execGraph.dispose()
    execGraph = null
  }
}

function deleteSelected() {
  if (graph) {
    const cells = graph.getSelectedCells()
    if (cells.length) {
      graph.removeCells(cells)
    } else {
      ElMessage.info('请先选中节点或边')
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
    graph.cleanSelection()
    graph.select(cells)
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

async function saveCurrentChain() {
  if (!currentChain.value.ruleName) {
    ElMessage.warning('请先新建或加载一个规则链')
    return
  }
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
      configJson: data.configJson,
      posX: pos.x,
      posY: pos.y,
      sort: idx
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

  try {
    if (currentChain.value.id) {
      await updateChain(payload)
      ElMessage.success('更新成功')
    } else {
      const res = await saveChain(payload)
      currentChain.value.id = res.data
      ElMessage.success('保存成功')
    }
    fetchChainList()
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

function applyNodeProps() {
  if (!selectedNode.value) return
  const data = selectedNode.value.getData() || {}
  data.nodeName = selectedNodeData.nodeName
  if (data.nodeType === 'CONDITION') {
    data.configJson = JSON.stringify({ ...conditionConfig })
  }
  selectedNode.value.setData(data)
  const labelText = data.nodeType === 'CONDITION' ? getConditionLabel(data) : (selectedNodeData.nodeName || data.nodeType)
  selectedNode.value.setAttrByPath('label/text', labelText)
  clearExecutionHighlight()
  ElMessage.success('属性已应用')
}

async function executeChain() {
  if (!currentChain.value.id) {
    ElMessage.warning('请先保存规则链')
    return
  }
  try {
    const res = await executeChainApi(currentChain.value.id)
    execResult.value = res.data
    execDialogVisible.value = true
    if (res.data && res.data.nodeResults) {
      highlightExecutionResult(res.data.nodeResults)
    }
    nextTick(() => {
      setTimeout(() => {
        initExecGraph()
      }, 150)
    })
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
    const res = await simulateChainApi(currentChain.value.id, simulateType.value)
    execResult.value = res.data
    execDialogVisible.value = true
    if (res.data && res.data.nodeResults) {
      highlightExecutionResult(res.data.nodeResults)
    }
    nextTick(() => {
      setTimeout(() => {
        initExecGraph()
      }, 150)
    })
  } catch (e) {
    ElMessage.error('模拟执行失败: ' + e.message)
  }
}

async function delChain(row) {
  try {
    await ElMessageBox.confirm('确认删除该规则链?', '提示', { type: 'warning' })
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
  nextTick(() => {
    initGraph()
    canUndo.value = graph.canUndo()
    canRedo.value = graph.canRedo()
    zoomScale.value = Math.round(graph.zoom() * 100)
    fetchChainList()
    fetchDeviceTree()
  })
})

onUnmounted(() => {
  if (graph) {
    graph.dispose()
    graph = null
  }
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
  width: 260px;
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
}

.prop-form {
  padding-top: 8px;
}
</style>
