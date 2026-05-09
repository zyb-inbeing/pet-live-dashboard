# 宠物用品直播看板

在线共享版直播 BI 看板。

## 功能

- 查看直播经营总览、五维四率、趋势、明细、广告素材表现
- 直接上传 Excel 数据并预览
- 点击“保存更新”后写入共享数据
- 所有组员访问同一个网址，可同步查看最新数据

## 目录

- `index.html` / `styles.css` / `app.js`
  前端页面
- `server.js`
  Node 服务，负责页面托管和共享数据接口
- `live_dashboard_data.js`
  默认数据
- `shared/`
  在线共享后的最新数据目录
- `railway.json`
  Railway 部署配置

## 本地运行

```bash
npm start
```

打开：

```text
http://localhost:3000
```

## Railway 部署

1. 把本项目上传到 GitHub
2. 在 Railway 选择 `Deploy from GitHub repo`
3. 选择当前仓库
4. 给服务添加一个 Volume，并挂载到 `/data`
5. 在 Variables 中设置：

```text
DATA_DIR=/data
HOST=0.0.0.0
```

部署成功后验证：

- `/`
- `/api/health`
- `/api/dashboard-data`

## 共享更新逻辑

- 在线访问时，页面优先读取 `/api/dashboard-data`
- 点击“保存更新”后，当前数据会写回共享数据文件
- 页面每 45 秒自动检查一次是否有更新

## 说明

- `shared/live_dashboard_data.json` 不建议提交到 Git
- 默认基线数据仍来自 `live_dashboard_data.js`
- 如果共享数据文件不存在，系统会自动回退到默认数据

详细上线说明见：

- [DEPLOY_ONLINE.md](./DEPLOY_ONLINE.md)
