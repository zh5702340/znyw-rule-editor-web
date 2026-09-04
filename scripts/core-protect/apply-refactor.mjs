/**
 * 一次性工具（vendor 侧维护，不出现在交付副本中）：
 * 从 znyw-rule-web/src/views/RuleEditor.vue 精确抽取「执行结果可视化算法」9 个纯函数
 * 与「保存序列化」函数体，生成：
 *   - src/core/execVisual.js   （可读版，供后续就地混淆）
 *   - src/core/serialize.js    （可读版）
 * 并同步改造 RuleEditor.vue：
 *   - 顶部 import 来自 ../core/*
 *   - 删除本地重复定义
 *   - saveCurrentChain 改用 serializeGraphToPayload
 * 同时把 ruleChainWebsocket.js 当前可读内容备份到 vendor 目录。
 *
 * 用法：node apply-refactor.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..', '..') // znyw-rule-editor-web（git 仓库根）
const COPY = resolve(ROOT, 'znyw-rule-web') // 交付副本
const VENDOR = resolve(ROOT, '_core-readable') // vendor 可读备份（不交付）

const sfcFile = resolve(COPY, 'src/views/RuleEditor.vue')
const src = readFileSync(sfcFile, 'utf8')

/** 从 openIdx 处的 '{' 找到匹配的 '}'（跳过字符串/模板/注释） */
function findClosingBrace(text, openIdx) {
  let depth = 0
  let i = openIdx
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (c === "'" || c === '"') {
      const q = c
      i++
      while (i < n) {
        if (text[i] === '\\') { i += 2; continue }
        if (text[i] === q) { i++; break }
        i++
      }
      continue
    }
    if (c === '`') {
      i++
      while (i < n) {
        if (text[i] === '\\') { i += 2; continue }
        if (text[i] === '`') { i++; break }
        if (text[i] === '$' && text[i + 1] === '{') {
          const close = findClosingBrace(text, i + 1)
          if (close < 0) throw new Error('模板字符串未闭合')
          i = close + 1
          continue
        }
        i++
      }
      continue
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++
      continue
    }
    if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2)
      i = close < 0 ? n : close + 2
      continue
    }
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return i
    }
    i++
  }
  return -1
}

/** 把 span 起始向前扩展到紧邻的 doc 注释/空白行（基于行号，必然终止） */
function extendStartBack(text, start) {
  const lineStarts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') lineStarts.push(i + 1)
  }
  // start 所在行号
  let li = 0
  while (li + 1 < lineStarts.length && lineStarts[li + 1] <= start) li++
  let k = li
  while (k - 1 >= 0) {
    const t = text.slice(lineStarts[k - 1], Math.min(lineStarts[k], text.length)).replace(/\r$/, '').trim()
    if (t === '' || t[0] === '*' || /^\/\*/.test(t)) k--
    else break
  }
  // 再吞一个紧跟其上的空行（保持排版整洁）
  if (k - 1 >= 0) {
    const t = text.slice(lineStarts[k - 1], Math.min(lineStarts[k], text.length)).replace(/\r$/, '').trim()
    if (t === '') k--
  }
  return lineStarts[k]
}

// ---- 1. 定位并抽取 9 个函数 ----
const FUNCS = [
  'isStopStartPower',
  'isContainerLogic',
  'isGroupCondition',
  'getDisplayPassed',
  'getTableRowDisplayPassed',
  'computeVisualPassedMapWithAdj',
  'computeVisualPassedMap',
  'computeVisualPassedMapFromEdges',
  'getVisualPassedMap'
]
const defRe = new RegExp('^function (' + FUNCS.join('|') + ')\\s*\\(', 'gm')
const spans = []
let mm
while ((mm = defRe.exec(src))) {
  const name = mm[1]
  const openIdx = src.indexOf('{', mm.index)
  if (openIdx < 0 || openIdx >= mm.index + 200) throw new Error('无法定位函数体左花括号：' + name)
  const closeIdx = findClosingBrace(src, openIdx)
  if (closeIdx < 0) throw new Error('括号未闭合：' + name)
  spans.push({ name, start: mm.index, end: closeIdx + 1 })
}
for (const name of FUNCS) {
  const count = spans.filter(s => s.name === name).length
  if (count !== 1) throw new Error(`函数 ${name} 应有 1 处定义，实际 ${count} 处`)
}
console.log('抽取函数定义：', spans.map(s => `${s.name}@${s.start}-${s.end}`).join('\n'))
console.log('[step1] spans ok')

// ---- 2. 生成可读版核心模块 ----
const ORDER = [
  'isStopStartPower', 'isContainerLogic', 'isGroupCondition', 'getDisplayPassed',
  'getTableRowDisplayPassed', 'computeVisualPassedMapWithAdj', 'computeVisualPassedMap',
  'computeVisualPassedMapFromEdges', 'getVisualPassedMap'
]
const fnText = {}
for (const s of spans.sort((a, b) => (ORDER.indexOf(a.name) - ORDER.indexOf(b.name)) || a.start - b.start)) {
  const body = src.slice(s.start, s.end)
  // 若函数体上方带了 doc 注释则一并保留
  const extStart = extendStartBack(src, s.start)
  fnText[s.name] = (extStart < s.start ? src.slice(extStart, s.start) : '') + body
}

const execVisual = `/**
 * 规则链执行结果可视化算法（核心实现 —— 生产中此文件以混淆形式分发）。
 * 通过/失败判定、关键路径、容器聚合的业务语义，与后端 RuleEngine.computeVisualPassed 对齐。
 * 声明：X6 画布实例一律经参数注入，模块本身不依赖组件内部状态。
 */
${fnText.isStopStartPower}
${fnText.isContainerLogic}
${fnText.isGroupCondition}
${fnText.getDisplayPassed}
${fnText.getTableRowDisplayPassed}
${fnText.computeVisualPassedMapWithAdj}
${fnText.computeVisualPassedMap}
${fnText.computeVisualPassedMapFromEdges}
${fnText.getVisualPassedMap}
export {
  isStopStartPower,
  isContainerLogic,
  isGroupCondition,
  getDisplayPassed,
  getTableRowDisplayPassed,
  computeVisualPassedMapWithAdj,
  computeVisualPassedMap,
  computeVisualPassedMapFromEdges,
  getVisualPassedMap
}
`

// ---- 3. 序列化模块（图 -> 落库 payload，逐字搬移自 saveCurrentChain）----
const serializeJs = `/**
 * 规则链图 -> 落库 payload 序列化（核心数据模型契约 —— 生产中此文件以混淆形式分发）。
 * graph：X6 画布实例；meta：规则链元信息（{ ...currentChain }）。
 */
export function serializeGraphToPayload(graph, meta) {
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
  return { ...meta, nodes, edges }
}
`

// ---- 4. 改造 RuleEditor.vue ----
let out = src

// 4a. 删除 9 个本地定义（自下而上）
const rm = [...spans].sort((a, b) => b.start - a.start)
for (const s of rm) {
  const extStart = extendStartBack(out, s.start)
  // 注意：span 基于原 src，out 与 src 在该区域相同（extend 只向前，不和其它删除交叉，因为我们自下而上）
  out = out.slice(0, extStart) + out.slice(s.end)
}

// 4b. 顶部 import
const anchor = "import { debounce } from 'lodash-es'"
const anchorIdx = out.indexOf(anchor)
if (anchorIdx < 0) throw new Error('未找到 lodash import 锚点')
const importBlock =
  `import {\n  isStopStartPower, isContainerLogic, isGroupCondition, getDisplayPassed,\n  getTableRowDisplayPassed, computeVisualPassedMapWithAdj, computeVisualPassedMap,\n  computeVisualPassedMapFromEdges, getVisualPassedMap\n} from '../core/execVisual'\n` +
  `import { serializeGraphToPayload } from '../core/serialize'\n`
out = out.slice(0, anchorIdx + anchor.length) + '\n' + importBlock + out.slice(anchorIdx + anchor.length)

// 4c. saveCurrentChain 里 图->payload 部分替换为序列化模块调用
const nodesAnchor = '  const nodes = []'
let nodesIdx = out.indexOf(nodesAnchor)
if (nodesIdx < 0) throw new Error('未找到 nodes 收集起始')
// 校验该处确是 saveCurrentChain 的收集块（后续文本应含 graph.getNodes() 与 posX）
if (!out.slice(nodesIdx, nodesIdx + 600).includes('graph.getNodes().forEach')) {
  throw new Error('nodes 锚点上下文不符，中止（防止错删）')
}
const payloadLiteral = '  const payload = {\n    ...currentChain.value,\n    nodes,\n    edges\n  }'
const payloadIdx = out.indexOf(payloadLiteral, nodesIdx)
if (payloadIdx < 0) throw new Error('未找到 payload 字面量')
const payloadEnd = payloadIdx + payloadLiteral.length
out = out.slice(0, nodesIdx) + '  const payload = serializeGraphToPayload(graph, currentChain.value)\n' + out.slice(payloadEnd)

writeFileSync(sfcFile, out, 'utf8')

// ---- 5. 输出可读模块（vendor 备份 + 副本 src/core 临时可读）----
mkdirSync(VENDOR, { recursive: true })
mkdirSync(resolve(COPY, 'src/core'), { recursive: true })
writeFileSync(resolve(VENDOR, 'execVisual.js'), execVisual, 'utf8')
writeFileSync(resolve(VENDOR, 'serialize.js'), serializeJs, 'utf8')
writeFileSync(resolve(COPY, 'src/core/execVisual.js'), execVisual, 'utf8')
writeFileSync(resolve(COPY, 'src/core/serialize.js'), serializeJs, 'utf8')

// 6. 备份 ruleChainWebsocket（vendor）
const wsFile = resolve(COPY, 'src/utils/ruleChainWebsocket.js')
if (existsSync(wsFile)) copyFileSync(wsFile, resolve(VENDOR, 'ruleChainWebsocket.js'))

// ---- 7. 校验报告 ----
const beforeLines = src.split('\n').length
const afterLines = out.split('\n').length
console.log('\n=== 校验报告 ===')
console.log('RuleEditor.vue 行数: 读入', beforeLines, '-> 写出', afterLines, '(删除', beforeLines - afterLines, '行)')
for (const name of FUNCS) {
  const defLeft = out.split('\n').filter(l => new RegExp(`^function ${name}\\(`).test(l)).length
  console.log(`本地定义残留 ${name}: ${defLeft}（应为 0）`)
}
console.log('import 已插入:', out.includes("from '../core/execVisual'"), '/', out.includes("from '../core/serialize'"))
console.log('serialize 调用已替换:', out.includes('const payload = serializeGraphToPayload(graph, currentChain.value)'))
console.log('可读模块已生成:')
console.log('  vendor :', resolve(VENDOR, 'execVisual.js'))
console.log('  vendor :', resolve(VENDOR, 'serialize.js'))
console.log('  vendor :', resolve(VENDOR, 'ruleChainWebsocket.js'))
console.log('  copy   :', resolve(COPY, 'src/core/execVisual.js'))
console.log('  copy   :', resolve(COPY, 'src/core/serialize.js'))