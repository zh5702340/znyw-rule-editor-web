# znyw-rule-editor-web

规则引擎编排前端项目（独立 Vue3 + AntV X6）

## 技术栈

- Vue 3
- Vite 5
- Element Plus
- AntV X6 v2
- Axios

## 特点

- **无需登录**：直接访问规则引擎编排页面
- **设备树白名单接口**：调用 `/openApi/epipole/getTreeStructure`（无需认证）
- **独立部署**：不依赖 znyw-admin-web

## 安装依赖

```bash
npm install
```

## 开发模式

```bash
npm run dev
```

默认运行在 http://localhost:8869

## 生产构建

```bash
npm run build
```

## API 代理配置

vite.config.js 中默认代理到本地 azh-center 9206 端口：

```js
proxy: {
  '/api': {
    target: 'http://127.0.0.1:9206',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, '')
  }
}
```

## 后端启动方式（重要）

**必须先启动本地 Nacos，再启动 azh-center 服务。**

### 1. 启动本地 Nacos

```bash
cd znyw-admn-cloud/azh-visual/azh-nacos/target
java "-Dfile.encoding=UTF-8" -jar azh-nacos.jar --server.port=8848
```

Nacos 控制台：http://127.0.0.1:8848/nacos

### 2. 启动 azh-center

```bash
cd znyw-admn-cloud/azh-modules/azh-center/target
java "-Dfile.encoding=UTF-8" "-Dspring.cloud.sentinel.enabled=false" "-Ddubbo.protocol.host=127.0.0.1" -jar azh-center.jar
```

参数说明：
- `-Dfile.encoding=UTF-8`：解决 Nacos 配置 UTF-8 编码问题
- `-Dspring.cloud.sentinel.enabled=false`：禁用 Sentinel（避免连接 Nacos 查找 dashboard 失败）
- `-Ddubbo.protocol.host=127.0.0.1`：Dubbo 协议绑定本地地址

azh-center 端口：9206

## 页面功能

- 左侧：规则链列表 + 节点模板 + 设备树
- 中间：X6 画布（拖拽连线）
- 右侧：节点属性编辑（条件节点支持信号配置）
