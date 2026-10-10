import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomView, StateMessage, UserView } from "../shared/types";
export type CommandRunner = (
  type: string,
  payload?: Record<string, unknown>,
) => Promise<{ ok: boolean; data?: unknown }>;
export function useGame() {
  const [user, setUser] = useState<UserView | null>(null),
    [room, setRoom] = useState<RoomView | null>(null);
  const [connection, setConnection] = useState<
    "loading" | "connected" | "reconnecting" | "error"
  >("loading");
  const ws = useRef<WebSocket | null>(null);
  const pending = useRef(
    new Map<
      string,
      {
        resolve: (value: unknown) => void;
        reject: (e: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >(),
  );
  useEffect(() => {
    let closed = false,
      retry: ReturnType<typeof setTimeout>,
      attempts = 0;
    const connect = () => {
      if (closed) return;
      const socket = new WebSocket(
        `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws`,
      );
      ws.current = socket;
      socket.onopen = () => {
        attempts = 0;
        setConnection("connected");
      };
      socket.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "state") {
          const state = m as StateMessage;
          setUser(state.user);
          setRoom(state.room);
        } else if (m.type === "ack") {
          const waiter = pending.current.get(m.id);
          if (waiter) {
            clearTimeout(waiter.timer);
            pending.current.delete(m.id);
            m.ok ? waiter.resolve(m.data) : waiter.reject(new Error(m.error));
          }
        }
      };
      socket.onclose = () => {
        pending.current.forEach((p) => {
          clearTimeout(p.timer);
          p.reject(new Error("连接已断开，请稍后重试"));
        });
        pending.current.clear();
        if (!closed) {
          setConnection("reconnecting");
          retry = setTimeout(connect, Math.min(5000, 800 * ++attempts));
        }
      };
      socket.onerror = () => socket.close();
    };
    fetch("/api/session")
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((s) => {
        if (!closed) {
          setUser(s.user);
          setRoom(s.room);
          connect();
        }
      })
      .catch(() => {
        if (!closed) setConnection("error");
      });
    return () => {
      closed = true;
      clearTimeout(retry);
      ws.current?.close();
    };
  }, []);
  const send = useCallback(
    (type: string, payload: Record<string, unknown> = {}) =>
      new Promise<unknown>((resolve, reject) => {
        if (ws.current?.readyState !== WebSocket.OPEN) {
          reject(new Error("正在连接牌桌，请稍候"));
          return;
        }
        const id =
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
                n.toString(16).padStart(2, "0"),
              ).join("");
        const timer = setTimeout(() => {
          pending.current.delete(id);
          reject(new Error("操作响应超时，请确认牌局状态后重试"));
        }, 10000);
        pending.current.set(id, { resolve, reject, timer });
        ws.current.send(JSON.stringify({ id, type, payload }));
      }),
    [],
  );
  const account = useCallback(
    async (path: string, method: string, body: unknown) => {
      const r = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "操作失败");
      setUser(data.user as UserView);
      return data.user as UserView;
    },
    [],
  );
  return { user, room, connection, send, account };
}
