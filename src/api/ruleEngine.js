import request from './request'

export function listChains(chainType, status, ruleCode, ruleName, lineCodePath, subCodePath) {
  return request.get('/ruleEngine/chain/list', { params: { chainType, status, ruleCode, ruleName, lineCodePath, subCodePath } })
}

export function listAllChains() {
  return request.get('/ruleEngine/chain/list')
}

export function getChainDetail(id) {
  return request.get(`/ruleEngine/chain/${id}`)
}

export function saveChain(data) {
  return request.post('/ruleEngine/chain', data)
}

export function updateChain(data) {
  return request.put('/ruleEngine/chain', data)
}

export function changeChainStatus(id, status) {
  return request.put(`/ruleEngine/chain/${id}/status`, null, { params: { status } })
}

export function deleteChain(ids) {
  return request.delete(`/ruleEngine/chain/${ids}`)
}

export function executeChain(chainId) {
  return request.post(`/ruleEngine/chain/execute/${chainId}`, {})
}

export function simulateChain(chainId, simulateType) {
  return request.post(`/ruleEngine/chain/simulate/${chainId}?simulateType=${simulateType}`)
}

export function listSignals(deviceCodePath) {
  return request.get('/ruleEngine/signal/list', { params: { deviceCodePath } })
}

export function listLines() {
  return request.get('/ruleEngine/line/list')
}

export function listSubstations(lineCodePath) {
  return request.get('/ruleEngine/substation/list', { params: { lineCodePath } })
}

export function listExecuteHistory(params) {
  return request.get('/ruleEngine/chain/executeHistory/page', { params })
}

export function getExecuteHistoryDetail(id) {
  return request.get(`/ruleEngine/chain/executeHistory/${id}`)
}

export function clearSimulateCache(ruleCode) {
  return request.post(`/ruleEngine/chain/clearSimulateCache/${ruleCode}`)
}

export function simulateByCodeWithSignals(ruleCode, signalValues) {
  return request.post(`/ruleEngine/chain/simulateByCode/${ruleCode}/withSignals`, signalValues)
}

export function listFaultDiagnosis(params) {
  return request.get('/ruleEngine/faultDiagnosis/list', { params })
}

export function feedbackFaultDiagnosis(data) {
  return request.put('/ruleEngine/faultDiagnosis/feedback', data)
}

export function getFaultDiagnosisRealtimeDetail(id) {
  return request.get(`/ruleEngine/faultDiagnosis/realtimeDetail/${id}`)
}
