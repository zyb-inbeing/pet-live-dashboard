Railway 部署说明

目标
- 把当前直播看板部署成在线网页
- 组员可在线上传 Excel 并点击“保存更新”
- 所有人访问同一个网址，都能看到最新共享数据

当前项目
- `index.html` / `styles.css` / `app.js`：前端页面
- `server.js`：Node 服务，负责静态页面和共享数据接口
- `live_dashboard_data.js`：默认数据
- `shared/live_dashboard_data.json`：共享后的最新数据

上线前说明
- 本项目已经支持 Railway 直接运行
- `npm start` 会启动 `server.js`
- 共享数据目录支持环境变量 `DATA_DIR`
- 在 Railway 上建议把 `DATA_DIR` 指向挂载卷，例如 `/data`

一、上传到 Git 仓库
1. 把当前项目上传到 GitHub 仓库
2. 确保这些文件都在仓库里：
   - `index.html`
   - `styles.css`
   - `app.js`
   - `server.js`
   - `package.json`
   - `live_dashboard_data.js`

二、Railway 创建项目
1. 打开 Railway
2. 选择 `New Project`
3. 选择 `Deploy from GitHub repo`
4. 选择这个仓库

三、添加持久化卷
1. 进入当前服务
2. 点击 `Volumes`
3. 新建一个 Volume
4. Mount Path 填：
   `/data`

四、配置环境变量
在 Railway 服务的 Variables 里增加：

- `DATA_DIR=/data`
- `HOST=0.0.0.0`

可选：
- `DASHBOARD_UPDATE_KEY=你自己的密钥`

注意
- 如果设置了 `DASHBOARD_UPDATE_KEY`，当前前端还没有登录鉴权流程，不适合直接公开给组员使用
- 现阶段建议先不要设置这个密钥，先用内部地址或受限分享方式运行

五、启动命令
默认即可：
- Build Command：留空
- Start Command：`npm start`

六、验证是否成功
部署成功后，访问：
- `/`
- `/api/health`
- `/api/dashboard-data`

正常时：
- 首页能打开看板
- `/api/health` 返回 `{"ok":true,"mode":"shared-online"}`
- `/api/dashboard-data` 返回当前共享数据

七、使用方式
1. 组员打开同一个网址
2. 点击 `上传新数据`
3. 导入直播 Excel 和广告 Excel
4. 页面先预览
5. 点击 `保存更新`
6. 新数据会写入共享数据文件
7. 其他人刷新页面，或等待自动同步，即可看到最新版

八、自动同步
- 页面在线访问时会优先读取共享接口
- 页面每 45 秒自动检查一次共享数据更新
- 如果接口不可用，会回退到默认数据，不会让页面直接报错

九、后续建议
如果准备长期多人使用，建议下一步补：
- 登录权限
- 更新日志
- 操作人记录
- 店铺级权限
