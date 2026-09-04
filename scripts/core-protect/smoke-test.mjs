/**
 * 冒烟测试（vendor 侧）：比对「交付目录 src/core|utils」模块 与「vendor 可读原版」的行为一致性。
 * 用法：node smoke-test.mjs
 *  - 在本地混淆前运行：两份都是可读版（应一致）；
 *  - 本地混淆后运行：交付版为混淆产物，若输出仍与可读版完全一致，证明混淆未改变行为。
 */
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..', '..')
const COPY = resolve(ROOT, 'znyw-rule-web')
const VENDOR = resolve(ROOT, '_core-readable')

async function loadPair(relCopy, relVendor) {
  const stamp = Date.now()
  const a = await import(pathToFileURL(resolve(COPY, relCopy)).href + '?t=' + stamp)
  const v = await import(pathToFileURL(resolve(VENDOR, relVendor)).href + '?t=' + stamp)
  return { delivered: a, vendor: v }
}

// ---------- X6 画布桩 ----------
function makeNode(id, data, position = { x: 0, y: 0 }) {
  return { id, getData: () => data, getPosition: () => position, isNode: () => true }
}
function makeEdge(src, tgt) {
  return {
    id: 'e-' + src.id + '-to-' + tgt.id,
    data: { id: 'e-' + src.id + '-to-' + tgt.id },
    getSourceCell: () => src,
    getTargetCell: () => tgt,
    labels: [{ attrs: { label: { text: 'lbl' } } }]
  }
}
function makeGraph(nodes, edges) {
  const out = new Map()
  const inc = new Map()
  for (const e of edges) {
    const s = e.getSourceCell().id
    const t = e.getTargetCell().id
    if (!out.has(s)) out.set(s, [])
    out.get(s).push(t)
    if (!inc.has(t)) inc.set(t, [])
    inc.get(t).push(s)
  }
  const nodeById = id => nodes.find(n => n.id === id)
  return {
    getNodes: () => nodes,
    getEdges: () => edges,
    getOutgoingEdges: node => (out.get(node.id) || []).map(id => ({ getTargetCell: () => nodeById(id), isNode: () => true, getSourceCell: () => node })),
    getIncomingEdges: node => (inc.get(node.id) || []).map(id => ({ getSourceCell: () => nodeById(id), isNode: () => true, getTargetCell: () => node }))
  }
}

// ---------- 用例 ----------
const plain = { nodeId: 'n1', nodeType: 'CONDITION', passed: true, configJson: { signalCode: 'S1' } }
const cases = []
function collect(name, fn) {
  cases.push({ name, fn })
}

// 用例1：容器 AND（DEVICE 链），下方挂 2 个 CONDITION 子条件
{
  const and = { nodeId: 'and1', nodeType: 'AND', passed: true, configJson: null, description: '容器门' }
  const c1 = { nodeId: 'c1', nodeType: 'CONDITION', passed: true, configJson: { signalCode: 'S1' } }
  const c2 = { nodeId: 'c2', nodeType: 'CONDITION', passed: false, configJson: { signalCode: 'S2' } }
  const nodes = [makeNode('and1', and), makeNode('c1', c1), makeNode('c2', c2)]
  const edges = [makeEdge(nodes[0], nodes[1]), makeEdge(nodes[0], nodes[2])]
  const graph = makeGraph(nodes, edges)
  const results = [and, c1, c2]
  const resultMap = new Map(results.map(n => [n.nodeId, n]))
  const adj = new Map([['and1', ['c1', 'c2']]])
  collect('container-AND-devicemap', m => obj(m.computeVisualPassedMapWithAdj(results, adj, 'DEVICE')))
  collect('container-AND-direct', m => obj(m.computeVisualPassedMap(results, graph, 'DEVICE')))
  collect('container-AND-display', m => {
    const o = {}
    for (const it of results) o[it.nodeId] = m.getDisplayPassed(it, resultMap, graph, new Set(), 'DEVICE')
    return o
  })
}

// 用例2：OR 逻辑门（普通前驱聚合，DEVICE 链）
{
  const or = { nodeId: 'or1', nodeType: 'OR', passed: true, configJson: { signalCode: 'SO' } }
  const p1 = { nodeId: 'p1', nodeType: 'CONDITION', passed: true, configJson: { signalCode: 'P1' } }
  const p2 = { nodeId: 'p2', nodeType: 'CONDITION', passed: false, configJson: { signalCode: 'P2' } }
  const nodes = [makeNode('or1', or), makeNode('p1', p1), makeNode('p2', p2)]
  const edges = [makeEdge(nodes[1], nodes[0]), makeEdge(nodes[2], nodes[0])]
  const graph = makeGraph(nodes, edges)
  const results = [or, p1, p2]
  const adj = new Map([['p1', ['or1']], ['p2', ['or1']]])
  collect('or-forward', m => obj(m.computeVisualPassedMapWithAdj(results, adj, 'DEVICE')))
  collect('or-from-edges', m => obj(m.computeVisualPassedMapFromEdges(results,
    edges.map(e => ({ sourceNodeId: e.getSourceCell().getData().nodeId, targetNodeId: e.getTargetCell().getData().nodeId })), 'DEVICE')))
}

// 用例3：停送电链下的容器 AND —— 不应按子节点聚合
{
  const and = { nodeId: 'and2', nodeType: 'AND', passed: false, configJson: null }
  const c1 = { nodeId: 'c1', nodeType: 'CONDITION', passed: true, configJson: { signalCode: 'S1' } }
  const c2 = { nodeId: 'c2', nodeType: 'CONDITION', passed: true, configJson: { signalCode: 'S2' } }
  const or = { nodeId: 'or9', nodeType: 'OR', passed: false, configJson: { signalCode: 'SO' } }
  const nodes = [makeNode('and2', and), makeNode('c1', c1), makeNode('c2', c2), makeNode('or9', or)]
  const edges = [makeEdge(nodes[0], nodes[1]), makeEdge(nodes[0], nodes[2]), makeEdge(nodes[1], nodes[3]), makeEdge(nodes[2], nodes[3])]
  const graph = makeGraph(nodes, edges)
  const results = [and, c1, c2, or]
  const resultMap = new Map(results.map(n => [n.nodeId, n]))
  const adj = new Map([['and2', ['c1', 'c2']], ['c1', ['or9']], ['c2', ['or9']]])
  collect('stoppower-container-AND', m => obj(m.computeVisualPassedMapWithAdj(results, adj, 'STOP_START_POWER')))
  collect('stoppower-display', m => {
    const o = {}
    for (const it of results) o[it.nodeId] = m.getDisplayPassed(it, resultMap, graph, new Set(), 'STOP_START_POWER')
    return o
  })
}

// 用例4：分组 CONDITION（下方挂 CONDITION 子条件，无信号配置）
{
  const gc = { nodeId: 'gc1', nodeType: 'CONDITION', passed: true, configJson: null }
  const cc1 = { nodeId: 'cc1', nodeType: 'CONDITION', passed: true, configJson: { signalCode: 'C1' } }
  const cc2 = { nodeId: 'cc2', nodeType: 'CONDITION', passed: false, configJson: { signalCode: 'C2' } }
  const nodes = [makeNode('gc1', gc), makeNode('cc1', cc1), makeNode('cc2', cc2)]
  const edges = [makeEdge(nodes[0], nodes[1]), makeEdge(nodes[0], nodes[2])]
  const graph = makeGraph(nodes, edges)
  const results = [gc, cc1, cc2]
  const resultMap = new Map(results.map(n => [n.nodeId, n]))
  const adj = new Map([['gc1', ['cc1', 'cc2']]])
  collect('group-condition', m => obj(m.computeVisualPassedMapWithAdj(results, adj, 'DEVICE')))
  collect('group-condition-display', m => {
    const o = {}
    for (const it of results) o[it.nodeId] = m.getDisplayPassed(it, resultMap, graph, new Set(), 'DEVICE')
    return o
  })
}

// 用例5：空图 / 平凡节点
collect('empty', m => obj(m.computeVisualPassedMapWithAdj([], new Map(), 'DEVICE')))
collect('plain-passed', m => m.getDisplayPassed(plain, new Map([[plain.nodeId, plain]]), makeGraph([], []), new Set(), 'DEVICE'))
collect('flags', m => ({
  isStopStartPower: [m.isStopStartPower('STOP_START_POWER'), m.isStopStartPower('STOP_START_POWER_MV'), m.isStopStartPower('DEVICE')],
  isContainerLogic: [m.isContainerLogic({ nodeType: 'AND', configJson: null }), m.isContainerLogic({ nodeType: 'AND', configJson: { signalCode: 'S' } })]
}))

// 用例6：serialize
{
  const n1 = makeNode('node-1', { id: 'db1', nodeId: 'n1', nodeType: 'CONDITION', nodeName: '条件1', description: '', configJson: '{"signalCode":"S1"}', isRootCause: 1, isPowerFailureCause: 0, isStart: 0, handleSuggestion: '' }, { x: 10, y: 20 })
  const n2 = makeNode('node-2', { id: 'db2', nodeId: 'n2', nodeType: 'END', nodeName: '结束', configJson: undefined }, { x: 30, y: 40 })
  const nodes = [n1, n2]
  const edges = [makeEdge(n1, n2)]
  const graph = makeGraph(nodes, edges)
  collect('serialize', m => m.serializeGraphToPayload(graph, { ruleName: '链路A', ruleCode: 'RC' }))
}

// ---------- 执行与比对 ----------
function obj(map) {
  const out = {}
  if (!map) return out
  map.forEach((v, k) => { out[k] = v })
  return out
}

function normalize(data) {
  return JSON.stringify(data, Object.keys(data).sort())
}

const execR = await loadPair('src/core/execVisual.js', 'execVisual.js')
const serR = await loadPair('src/core/serialize.js', 'serialize.js')

const deliv = { execVisual: execR.delivered, serialize: serR.delivered }
const vend = { execVisual: execR.vendor, serialize: serR.vendor }

let failed = 0
for (const c of cases) {
  const modD = c.name === 'serialize' ? deliv.serialize : deliv.execVisual
  const modV = c.name === 'serialize' ? vend.serialize : vend.execVisual
  let rd, rv
  try { rd = c.fn(modD) } catch (e) { rd = { __err: String(e && e.stack || e) } }
  try { rv = c.fn(modV) } catch (e) { rv = { __err: String(e && e.stack || e) } }
  const same = normalize(rd) === normalize(rv)
  if (!same) failed++
  console.log(`${same ? 'PASS' : 'FAIL'}  ${c.name}`)
  if (!same) {
    console.log('  delivered:', JSON.stringify(rd).slice(0, 400))
    console.log('  vendor   :', JSON.stringify(rv).slice(0, 400))
  }
}
console.log('\n结果: ' + (cases.length - failed) + '/' + cases.length + ' 通过')
if (failed > 0) process.exit(1)