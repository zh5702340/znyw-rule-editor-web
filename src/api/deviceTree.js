import request from './request'

/**
 * 获取设备树结构（白名单接口，无需登录）
 * @param {Object} params
 * @param {string} params.item - 1:截止线路, 3:截止设备(含接触网), 4:线路-变电所-配电间-设备
 * @param {Array<string>} params.deviceTypeCodeList - 设备类型码标列表
 */
export function getDeviceTreeStructure(params) {
  return request.post('/openApi/epipole/getTreeStructure', params)
}
