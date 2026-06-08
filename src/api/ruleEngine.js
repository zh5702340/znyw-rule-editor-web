import request from './request'

export function listChains() {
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
