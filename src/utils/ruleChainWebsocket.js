/**
 * 规则链模拟执行结果 WebSocket 服务
 *
 * 连接到 azh-center 的匿名 WebSocket 端点，接收所有规则链的模拟执行结果。
 */

class RuleChainWebSocketService {
  constructor() {
    this.ws = null
    this.reconnectAttempts = 0
    this.maxReconnectAttempts = 3
    this.reconnectInterval = 5000
    this.messageCallback = null
    this.faultDiagnosisCallback = null
    this.connected = false
    this.destroyed = false
    this.reconnectTimer = null
    this.visibilityHandler = null
  }

  connect() {
    this.bindVisibilityListener()
    if (this.destroyed) {
      return
    }
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      console.log("规则链模拟结果 WebSocket 已连接或连接中，跳过重复连接")
      return
    }
    try {
      const protocol = location.protocol === "https:" ? "wss" : "ws"
      const wsUrl = `${protocol}://${location.host}/pro-api/ruleEngine/simulate/ws`
      console.log(`规则链模拟结果 WebSocket 尝试连接: ${wsUrl}`)
      this.ws = new WebSocket(wsUrl)

      this.ws.onopen = () => {
        console.log("规则链模拟结果 WebSocket 连接成功")
        this.connected = true
        this.reconnectAttempts = 0
      }

      this.ws.onmessage = event => {
        try {
          const data = JSON.parse(event.data)
          console.log("规则链模拟结果 WebSocket 收到消息", data)
          if (data && data.type === "ruleChainSimulateNotify" && this.messageCallback) {
            this.messageCallback(data.data)
          } else if (data && data.type === "faultDiagnosis" && this.faultDiagnosisCallback) {
            this.faultDiagnosisCallback(data.data)
          }
        } catch (e) {
          console.error("规则链模拟结果 WebSocket 消息解析失败", e)
        }
      }

      this.ws.onclose = event => {
        this.connected = false
        console.warn("规则链模拟结果 WebSocket 连接关闭", event ? { code: event.code, reason: event.reason } : "")
        this.attemptReconnect()
      }

      this.ws.onerror = error => {
        this.connected = false
        console.error("规则链模拟结果 WebSocket 连接错误", error)
      }
    } catch (error) {
      console.error("规则链模拟结果 WebSocket 连接失败", error)
      this.attemptReconnect()
    }
  }

  attemptReconnect() {
    if (this.destroyed) {
      return
    }
    this.clearReconnectTimer()
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++
      const delay = this.reconnectAttempts * this.reconnectInterval
      console.log(
        `规则链模拟结果 WebSocket 尝试重连... (${this.reconnectAttempts}/${this.maxReconnectAttempts})，${delay}ms 后重试`
      )
      this.reconnectTimer = setTimeout(() => this.connect(), delay)
    } else {
      console.error("规则链模拟结果 WebSocket 重连失败，后续将持续尝试恢复连接")
      this.reconnectTimer = setTimeout(() => {
        this.reconnectAttempts = 0
        this.connect()
      }, this.reconnectInterval * 2)
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  bindVisibilityListener() {
    if (this.visibilityHandler || typeof document === "undefined") {
      return
    }
    this.visibilityHandler = () => {
      if (document.visibilityState === "visible" && !this.connected) {
        console.log("页面重新可见，尝试恢复规则链 WebSocket 连接")
        this.reconnectAttempts = 0
        this.connect()
      }
    }
    document.addEventListener("visibilitychange", this.visibilityHandler)
  }

  isConnected() {
    return this.connected && this.ws && this.ws.readyState === WebSocket.OPEN
  }

  onMessage(callback) {
    this.messageCallback = callback
  }

  onFaultDiagnosis(callback) {
    this.faultDiagnosisCallback = callback
  }

  disconnect() {
    this.destroyed = true
    this.clearReconnectTimer()
    if (this.visibilityHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler)
      this.visibilityHandler = null
    }
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    this.connected = false
  }
}

const ruleChainWebSocketService = new RuleChainWebSocketService()
export default ruleChainWebSocketService
