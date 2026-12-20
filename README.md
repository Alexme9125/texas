# RIVER · 德州扑克

RIVER 是一款中文德州扑克网页应用，支持 2–8 人无上限牌局、好友房间、旁观，以及可调难度和风格的 AI 对手。界面提供浅色/深色主题和现代/经典牌面字体；快捷下注金额随基础大盲调整。重置筹码需要经过两次确认。

盲注固定为基础大盲的 1/2 与 1 倍，基础大盲可选 100、1,000 或 10,000 Tokens。新账号初始筹码为 100 个大盲；修改基础大盲不会改变现有余额。筹码是游戏积分，没有现金或支付功能。账号由匿名浏览器 Cookie 标识，不提供登录或跨设备找回。

## 运行

需要 Node.js 24 或更新版本。

```sh
npm ci
npm run build
npm start
```

服务默认监听 `0.0.0.0:3001`，前端、HTTP API 和 WebSocket 共用此端口。也可用 Docker Compose 启动：

```sh
cp .env.example .env
docker compose up -d --build
```

打开 `http://localhost:3001`。端口、反向代理、数据持久化和重启行为见[部署说明](docs/DEPLOYMENT.md)。

## 牌局规则摘要

- 使用标准 52 张牌，固定盲注，支持 2–8 人；加注按 TDA 最小加注规则处理，不足额全押不重置最小加注增量。
- 每手结束后可站起或重新入座。在座玩家离房会结束整场牌局并退回本手尚未结算的投入；已结算余额会保留。
- 旁观者只能看到公共信息和正常摊牌公开的底牌。断线后牌局最多暂停等待 30 秒；普通行动限时 25 秒，超时可过牌时过牌，否则弃牌。
- 筹码耗尽后可答题领取 20 个大盲的游戏积分救济。桌内支持三种 AI 难度和三种 AI 风格。

无上限德州没有每轮自动翻倍：大盲 100，加注到 300 的增量为 200，下一次最小加注到 500。转牌、河牌固定翻倍属于限注玩法，本项目不采用。规则参考 [Poker TDA](https://www.pokertda.com/view-poker-tda-rules/) 与 [PokerStars 德州规则](https://www.pokerstars.com/poker/games/texas-holdem/)。

## 开发与验证

```sh
npm ci
npm run dev:all
npm test
npm run build
```

开发页面为 `http://localhost:5173`。浏览器验证使用已安装的 Chromium，默认路径为 `/usr/bin/chromium`，可通过 `CHROMIUM_PATH` 覆盖。先启动应用，然后运行：

```sh
npm run test:browser
npm run test:visual
```

`QA_URL` 可指定其他服务地址。浏览器流程测试使用真实独立账号与真实房间；视觉测试使用固定公共状态，不改变服务端牌局。截图和检查结果输出到 `artifacts/`。详见[验收记录](docs/design-qa.md)。

## 数据与许可

账号资料、匿名会话和已结算余额保存在 `DATA_DIR/river.sqlite`（默认 `./data`）；房间和进行中的手牌只保存在内存中。项目采用 GNU GPL v3（仅限第 3 版），详见 [LICENSE](LICENSE)。
