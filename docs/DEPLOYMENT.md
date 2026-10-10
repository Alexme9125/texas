# 部署

服务端使用 Node.js 24、Node 内置的 SQLite 模块和 `ws`。生产构建由 Vite 输出到 `dist/`，TypeScript 服务端输出到 `dist-server/`；同一个 HTTP 服务在一个端口上提供前端、HTTP API 和 `/ws` WebSocket 连接。应用不需要额外的数据库或外部服务。

## Docker Compose

安装 Docker Engine 和 Compose 插件后，在仓库根目录运行：

```sh
cp .env.example .env
docker compose up -d --build
docker compose logs -f river
```

默认地址为 `http://localhost:3001`。Compose 会构建 Node 24 镜像、以非 root 的 `node` 用户运行服务，并把 SQLite 数据目录挂载到名为 `river-data` 的持久卷。容器健康检查请求 `/api/health`。停止服务可运行 `docker compose down`；要同时删除账号资料和余额，才运行 `docker compose down -v`。

在 `.env` 中设置 `RIVER_PORT` 可修改宿主机端口，例如 `RIVER_PORT=8080` 会映射到 `8080:3001`。如宿主机上的反向代理负责 HTTPS，可将其限制在本机监听：

```dotenv
RIVER_PORT=127.0.0.1:3001
TRUST_PROXY=true
```

`TRUST_PROXY=true` 只应在服务前方有可信反向代理时启用。代理应覆盖转发的主机名和协议头，并且应用端口应只允许该代理访问，避免客户端伪造这些头。直接对外提供服务时保留默认的 `TRUST_PROXY=false`。建议对外站点启用 HTTPS。

以下是 Nginx 站点内的代理示例；同一段配置会转发普通 HTTP 请求和 WebSocket 升级请求：

```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
}
```

## 从源码运行

需要 Node.js 24 或更新版本。执行以下命令会安装锁定依赖、构建前端和服务端，再启动生产服务：

```sh
npm ci
npm run build
npm start
```

默认监听 `0.0.0.0:3001`。可用环境变量配置运行方式：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | HTTP 与 WebSocket 共用的监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | SQLite 数据目录；数据库文件为 `river.sqlite` |
| `TRUST_PROXY` | `false` | 仅在可信反向代理后设为 `true` |

例如：`PORT=3001 HOST=0.0.0.0 DATA_DIR=./data npm start`。健康检查地址为 `http://localhost:3001/api/health`。

## 身份、保存和重启

服务首次为浏览器生成匿名账号，并通过 HttpOnly Cookie 识别该账号。浏览器 Cookie 或站点数据被清除后，同一浏览器会创建新的匿名账号；应用没有注册、登录或跨设备账号恢复功能。

SQLite 保存账号资料、会话和已结算余额。房间、座位、AI 对手及进行中的手牌只保存在内存中，所以服务重启会结束所有房间。余额只在一手结算时写入 SQLite：已完成牌局的余额会保留，重启时未结算手牌的临时投入不会写入。

当前部署使用单个 Node 服务进程。请保持一个实例；直接增加多个副本或使用多进程集群不会共享房间状态。数据库备份可使用 SQLite 的备份功能，或先停止服务，再完整备份持久卷。

所有 Tokens 都是本地牌局的虚拟积分，不代表现金，也没有支付或提现功能。项目沿用仓库中的 MIT 许可证，详见 [LICENSE](../LICENSE)。
