/**
 * 就地混淆（vendor 侧工具，不交付）：
 * 读取 _core-readable/ 下的可读原版，用标准档 javascript-obfuscator 混淆后
 * 写入交付副本 znyw-rule-web 对应路径：
 *   execVisual.js            -> znyw-rule-web/src/core/execVisual.js
 *   serialize.js             -> znyw-rule-web/src/core/serialize.js
 *   ruleChainWebsocket.js    -> znyw-rule-web/src/utils/ruleChainWebsocket.js
 *
 * ignoreImports:true 保证 export 名原样保留（RuleEditor.vue 的 import 联结安全）。
 * 用法：node obfuscate-core.mjs
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..', '..')
const VENDOR = resolve(ROOT, '_core-readable')
const COPY = resolve(ROOT, 'znyw-rule-web')
// javascript-obfuscator 挂在交付副本的 node_modules 下，锚定到副本 package.json 解析
const require = createRequire(resolve(COPY, 'package.json'))
const JavaScriptObfuscator = require('javascript-obfuscator')

const OPTIONS = {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  simplify: true,
  numbersToExpressions: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.5,
  rotateStringArray: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  debugProtection: false,
  selfDefending: false,
  disableConsoleOutput: false,
  ignoreImports: true,
  target: 'browser'
}

const JOBS = [
  { src: 'execVisual.js', dest: 'src/core/execVisual.js' },
  { src: 'serialize.js', dest: 'src/core/serialize.js' },
  { src: 'ruleChainWebsocket.js', dest: 'src/utils/ruleChainWebsocket.js' }
]

for (const job of JOBS) {
  const readable = readFileSync(resolve(VENDOR, job.src), 'utf8')
  const result = JavaScriptObfuscator.obfuscate(readable, OPTIONS).getObfuscatedCode()
  const destPath = resolve(COPY, job.dest)
  writeFileSync(destPath, result, 'utf8')
  console.log(`混淆完成: ${job.src} (${(readable.length / 1024).toFixed(1)}KB -> ${(result.length / 1024).toFixed(1)}KB) -> ${job.dest}`)
}
console.log('3 个核心文件已就地混淆写回交付副本。')