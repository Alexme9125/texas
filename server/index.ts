import {
  createServer as httpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  mkdirSync,
  realpathSync,
  statSync,
  createReadStream,
  existsSync,
} from "node:fs";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { BASES, type ClientCommand } from "../shared/types.js";
import { Store } from "./store.js";
import { RoomManager } from "./rooms.js";

const cookieName = "river_session";
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
};
function cookie(req: IncomingMessage): string | undefined {
  const part = (req.headers.cookie ?? "")
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${cookieName}=`));
  return part?.slice(cookieName.length + 1);
}
function originAllowed(req: IncomingMessage, trustProxy: boolean): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const value = new URL(origin);
    const forwarded = trustProxy ? req.headers["x-forwarded-host"] : undefined;
    const host =
      typeof forwarded === "string"
        ? forwarded.split(",")[0].trim()
        : req.headers.host;
    const proto =
      trustProxy && req.headers["x-forwarded-proto"] === "https"
        ? "https:"
        : "http:";
    return value.host === host && value.protocol === proto;
  } catch {
    return false;
  }
}
function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(value));
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 8192) throw new Error("请求内容过大");
    chunks.push(Buffer.from(chunk));
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new Error("请求格式无效");
  }
}

export function createApp(
  options: {
    dataDir?: string;
    distDir?: string;
    trustProxy?: boolean;
    store?: Store;
  } = {},
) {
  const dataDir = resolve(options.dataDir ?? process.env.DATA_DIR ?? "./data");
  if (!options.store) mkdirSync(dataDir, { recursive: true });
  const store = options.store ?? new Store(resolve(dataDir, "river.sqlite"));
  const rooms = new RoomManager(store);
  const distDir = resolve(options.distDir ?? "./dist");
  const trustProxy = options.trustProxy ?? process.env.TRUST_PROXY === "true";
  const server = httpServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      json(res, 400, { error: "请求地址无效" });
      return;
    }
    try {
      if (pathname === "/api/health" && req.method === "GET") {
        json(res, 200, { ok: true });
        return;
      }
      if (pathname.startsWith("/api/")) {
        if (!originAllowed(req, trustProxy)) {
          json(res, 403, { error: "请求来源无效" });
          return;
        }
        let user = store.session(cookie(req));
        if (pathname === "/api/session" && req.method === "GET") {
          if (!user) {
            const session = store.createSession();
            user = session.user;
            const secure =
              trustProxy && req.headers["x-forwarded-proto"] === "https";
            res.setHeader(
              "Set-Cookie",
              `${cookieName}=${session.secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? "; Secure" : ""}`,
            );
          }
          const state = rooms.state(user.id);
          json(res, 200, { user: state.user, room: state.room });
          return;
        }
        if (!user) {
          json(res, 401, { error: "请刷新页面恢复账号" });
          return;
        }
        if (pathname === "/api/profile" && req.method === "PATCH") {
          const input = await body(req);
          const changes: { name?: string; base?: number } = {};
          if ("name" in input) {
            if (typeof input.name !== "string") throw new Error("昵称无效");
            const name = input.name.trim();
            if (
              name.length < 1 ||
              name.length > 16 ||
              /[\u0000-\u001f\u007f]/.test(name)
            )
              throw new Error("昵称须为 1 至 16 个字符");
            changes.name = name;
          }
          if ("base" in input) {
            if (!BASES.includes(input.base as (typeof BASES)[number]))
              throw new Error("请选择有效底注");
            if (rooms.hasRoom(user.id))
              throw new Error("离开房间后才可修改基础筹码");
            changes.base = input.base as number;
          }
          user = store.profile(user.id, changes);
          rooms.refresh(user.id);
          json(res, 200, { user });
          return;
        }
        if (pathname === "/api/reset" && req.method === "POST") {
          const input = await body(req);
          if (input.confirm !== true) throw new Error("请确认重置筹码");
          if (rooms.hasRoom(user.id)) throw new Error("离开房间后才可重置筹码");
          user = store.reset(user.id);
          rooms.refresh(user.id);
          json(res, 200, { user });
          return;
        }
        json(res, 404, { error: "接口不存在" });
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        json(res, 405, { error: "请求方法无效" });
        return;
      }
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        json(res, 400, { error: "请求地址无效" });
        return;
      }
      if (decoded.includes("\0") || decoded.includes("\\")) {
        json(res, 400, { error: "请求地址无效" });
        return;
      }
      const candidate = resolve(distDir, `.${decoded}`);
      if (candidate !== distDir && !candidate.startsWith(distDir + sep)) {
        json(res, 403, { error: "访问被拒绝" });
        return;
      }
      let file = candidate;
      if (!existsSync(file) || !statSync(file).isFile()) {
        if (extname(decoded)) {
          json(res, 404, { error: "文件不存在" });
          return;
        }
        file = resolve(distDir, "index.html");
      }
      if (!existsSync(file)) {
        json(res, 404, {
          error: "前端尚未构建，请使用开发服务器或运行 npm run build",
        });
        return;
      }
      const real = realpathSync(file);
      const root = realpathSync(distDir);
      if (!real.startsWith(root + sep)) {
        json(res, 403, { error: "访问被拒绝" });
        return;
      }
      res.writeHead(200, {
        "Content-Type": mime[extname(real)] ?? "application/octet-stream",
        "Cache-Control":
          extname(real) === ".html" ? "no-cache" : "public, max-age=3600",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const stream = createReadStream(real);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    } catch (error) {
      json(res, 400, {
        error: error instanceof Error ? error.message : "请求失败",
      });
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 8192,
    perMessageDeflate: false,
  });
  server.on("upgrade", (req, socket, head) => {
    const reject = (status: string) => {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (req.url !== "/ws") {
      reject("404 Not Found");
      return;
    }
    if (!originAllowed(req, trustProxy)) {
      reject("403 Forbidden");
      return;
    }
    const user = store.session(cookie(req));
    if (!user) {
      reject("401 Unauthorized");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const send = (value: unknown) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > 256 * 1024) {
          ws.close(1013, "连接拥堵，请重连");
          return;
        }
        ws.send(JSON.stringify(value));
      };
      const disconnect = rooms.connect(user.id, send);
      let windowStart = Date.now();
      let count = 0;
      let alive = true;
      ws.on("pong", () => {
        alive = true;
      });
      const heartbeat = setInterval(() => {
        if (!alive) {
          ws.terminate();
          return;
        }
        alive = false;
        ws.ping();
      }, 15000);
      heartbeat.unref();
      ws.on("close", () => {
        clearInterval(heartbeat);
        disconnect();
      });
      ws.on("error", () => {
        /* close event handles membership */
      });
      ws.on("message", (data, binary) => {
        if (Date.now() - windowStart > 10000) {
          windowStart = Date.now();
          count = 0;
        }
        if (++count > 60) {
          ws.close(1008, "操作过于频繁");
          return;
        }
        if (binary) {
          ws.close(1003, "仅支持 JSON 消息");
          return;
        }
        let command: ClientCommand;
        try {
          const parsed: unknown = JSON.parse(data.toString());
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            throw new Error();
          command = parsed as ClientCommand;
          if (
            typeof command.id !== "string" ||
            !command.id.length ||
            command.id.length > 100 ||
            typeof command.type !== "string" ||
            command.type.length > 64 ||
            (command.payload !== undefined &&
              (!command.payload ||
                typeof command.payload !== "object" ||
                Array.isArray(command.payload)))
          )
            throw new Error();
        } catch {
          send({ type: "ack", id: "", ok: false, error: "消息格式无效" });
          return;
        }
        send(rooms.command(user.id, command));
      });
    });
  });
  const timer = setInterval(() => rooms.tick(), 250);
  timer.unref();
  let closing: Promise<void> | undefined;
  function close(): Promise<void> {
    if (closing) return closing;
    clearInterval(timer);
    for (const client of wss.clients) client.terminate();
    closing = Promise.all([
      new Promise<void>((resolveClose) => server.close(() => resolveClose())),
      new Promise<void>((resolveClose) => wss.close(() => resolveClose())),
    ]).then(() => {
      store.close();
    });
    return closing;
  }
  return { server, rooms, store, close };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const app = createApp();
  const port = Number(process.env.PORT ?? 3001);
  app.server.listen(port, process.env.HOST ?? "0.0.0.0", () =>
    console.log(`RIVER 德州扑克服务已启动，端口 ${port}`),
  );
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close().then(() => process.exit(0));
    });
}
