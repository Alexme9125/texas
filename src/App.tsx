import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowsClockwise,
  Check,
  Copy,
  CurrencyCircleDollar,
  DotsThree,
  Eye,
  GearSix,
  Moon,
  PencilSimple,
  Plus,
  Robot,
  SignOut,
  Spade,
  SpeakerHigh,
  SpeakerSlash,
  Sun,
  TextAa,
  Users,
  X,
} from "@phosphor-icons/react";
import {
  BASES,
  DIFFICULTIES,
  PERSONALITIES,
  formatTokens,
  type Difficulty,
  type Personality,
} from "../shared/types";
import { useGame, type CommandRunner } from "./client";
import { Card, Modal, Rules } from "./ui";
import { Room } from "./Room";

const botNames = ["听澜", "见山", "晚风", "北屿", "一川", "青禾", "初夏"];
function saved(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
export default function App() {
  const { user, room, connection, send, account } = useGame();
  const [theme, setTheme] = useState(() => saved("river-theme", "light")),
    [font, setFont] = useState(() => saved("river-card-font", "classic"));
  const [sound, setSound] = useState(
    () => saved("river-sound", "off") === "on",
  );
  const [modal, setModal] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [toast, setToast] = useState("");
  const [count, setCount] = useState(4),
    [roomSize, setRoomSize] = useState(8),
    [difficulty, setDifficulty] = useState<Difficulty>("gentle");
  const [personalities, setPersonalities] = useState<Personality[]>([
    "cautious",
    "balanced",
    "aggressive",
    "balanced",
    "cautious",
    "aggressive",
    "balanced",
  ]);
  const [code, setCode] = useState(""),
    [name, setName] = useState("");
  const audio = useRef<AudioContext | null>(null),
    lastRevision = useRef("");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.cardFont = font;
    try {
      localStorage.setItem("river-theme", theme);
      localStorage.setItem("river-card-font", font);
      localStorage.setItem("river-sound", sound ? "on" : "off");
    } catch {}
  }, [theme, font, sound]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const rev = `${room?.hand?.id}:${room?.hand?.revision}`;
    if (
      rev !== lastRevision.current &&
      sound &&
      audio.current?.state === "running" &&
      room?.hand
    ) {
      const ctx = audio.current,
        osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(420, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.055);
      gain.gain.setValueAtTime(0.028, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    }
    lastRevision.current = rev;
  }, [room?.hand?.id, room?.hand?.revision, sound]);
  const run: CommandRunner = useCallback(
    async (type, payload) => {
      setBusy(true);
      try {
        const data = await send(type, payload);
        return { ok: true, data };
      } catch (e) {
        setToast((e as Error).message);
        return { ok: false };
      } finally {
        setBusy(false);
      }
    },
    [send],
  );
  const updateAccount = async (path: string, method: string, body: unknown) => {
    setBusy(true);
    try {
      await account(path, method, body);
      return true;
    } catch (e) {
      setToast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const copyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setToast("房间码已复制，发给好友就能入座");
    } catch {
      setToast(`房间码 ${room.code}，可长按房间码复制`);
    }
  };
  const toggleSound = () => {
    if (!sound) {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    }
    setSound(!sound);
  };
  const startPractice = async () => {
    const result = await run("room.create", {
      mode: "pve",
      capacity: count,
      base: user!.base,
      difficulty,
      personalities: personalities.slice(0, count - 1),
    });
    if (result.ok) await run("room.start");
  };
  const createRoom = async () => {
    const result = await run("room.create", {
      mode: "pvp",
      capacity: roomSize,
      base: user!.base,
    });
    if (result.ok) setModal(null);
  };
  const mySeat = room?.seats.find((s) => s.id === user?.id);
  const connected = connection === "connected";
  return (
    <div className={`app ${room ? "in-room" : "in-home"}`}>
      <header className="topbar">
        <div className="brand">
          <Spade weight="duotone" />
          <span>RIVER</span>
          <small>德州扑克</small>
        </div>
        {room && (
          <div className="room-identity">
            <button
              className="room-code"
              onClick={copyCode}
              aria-label={`复制房间码 ${room.code}`}
            >
              <span>
                <small>房间</small> {room.code}
              </span>
              <Copy size={16} />
            </button>
            <span className="desktop-only mode-label">
              {room.mode === "pve" ? "人机练习" : "好友对弈"}
            </span>
          </div>
        )}
        <div className="header-actions">
          {!room && (
            <>
              <button
                className="text-button desktop-only help-entry"
                onClick={() => setModal("rules")}
              >
                玩法说明 <ArrowRight size={15} />
              </button>
              <div className="wallet">
                <CurrencyCircleDollar weight="thin" />
                <span>
                  {formatTokens(user?.tokens ?? 0)}
                  <small> Tokens</small>
                </span>
                <button
                  className="icon-button reset-button"
                  disabled={!user || busy}
                  aria-label="重置 Tokens"
                  title="重置 Tokens"
                  onClick={() => setModal("reset1")}
                >
                  <ArrowsClockwise />
                </button>
              </div>
            </>
          )}
          {room && (
            <button
              className="text-button desktop-only"
              onClick={() => setModal("spectators")}
            >
              <Eye size={20} />
              <span>旁观 {room.spectators.length}</span>
            </button>
          )}
          <button
            className="icon-button"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            aria-label={theme === "light" ? "切换深色模式" : "切换浅色模式"}
            title={theme === "light" ? "深色模式" : "浅色模式"}
          >
            {theme === "light" ? <Moon /> : <Sun />}
          </button>
          <button
            className="icon-button font-toggle"
            onClick={() => setFont(font === "classic" ? "modern" : "classic")}
            aria-label={
              font === "classic" ? "切换现代牌面字体" : "切换经典牌面字体"
            }
            title={`牌面：${font === "classic" ? "经典衬线" : "现代无衬线"}`}
          >
            <TextAa />
          </button>
          <button
            className="icon-button desktop-only"
            onClick={toggleSound}
            aria-label={sound ? "关闭音效" : "开启音效"}
          >
            {sound ? <SpeakerHigh /> : <SpeakerSlash />}
          </button>
          {room && (
            <button
              className="text-button desktop-only leave-link"
              onClick={() => setModal("leave")}
            >
              <SignOut size={19} />
              离开房间
            </button>
          )}
          <button
            className="icon-button"
            onClick={() => setModal("settings")}
            aria-label="设置与更多操作"
          >
            <GearSix className="desktop-only" />
            <DotsThree className="mobile-only" />
          </button>
        </div>
      </header>
      {connection !== "connected" && (
        <div className="connection-banner" role="status">
          <span className="connection-dot" />
          {connection === "loading"
            ? "正在连接牌桌…"
            : connection === "error"
              ? "暂时无法连接牌桌"
              : "连接中断，正在为你重新连接…"}
          {connection === "error" && (
            <button className="text-button" onClick={() => location.reload()}>
              重新连接
            </button>
          )}
        </div>
      )}
      {room && user ? (
        <Room
          room={room}
          user={user}
          run={run}
          busy={busy || !connected}
          onLeave={() => setModal("leave")}
          notify={setToast}
        />
      ) : (
        <main className="home-content">
          <div className="home-meta">
            <button
              className="nickname text-button"
              disabled={!user}
              onClick={() => {
                setName(user?.name ?? "");
                setModal("name");
              }}
            >
              <span className="status-dot" />
              <span>{user?.name ?? "牌友"}</span>
              <PencilSimple size={14} />
            </button>
            <div className="base-control">
              <span>底数 / 大盲</span>
              <div className="segmented" aria-label="底数">
                {BASES.map((b) => (
                  <button
                    key={b}
                    className={user?.base === b ? "selected" : ""}
                    aria-pressed={user?.base === b}
                    disabled={!user || busy}
                    onClick={() =>
                      void updateAccount("/api/profile", "PATCH", { base: b })
                    }
                  >
                    {formatTokens(b)}
                  </button>
                ))}
              </div>
              <span className="unit">Tokens</span>
              <small>
                小盲 {formatTokens((user?.base ?? 100) / 2)} · 初始{" "}
                {formatTokens((user?.base ?? 100) * 100)}
              </small>
            </div>
          </div>
          <section className="hero">
            <div className="hero-copy">
              <div className="eyebrow">TEXAS HOLD’EM · 2–8人</div>
              <h1>
                落座，见真章<span>。</span>
              </h1>
              <p>
                两张底牌，五张公共牌。
                <br className="mobile-only" />
                下一步，由你决定。
              </p>
              <div className="hero-mark" />
            </div>
            <div className="hero-board" aria-label="现代风格纸牌预览">
              <Card card={{ rank: 11, suit: "c" }} />
              <Card card={{ rank: 12, suit: "d" }} />
              <Card card={{ rank: 13, suit: "s" }} />
              <Card back />
              <Card back />
            </div>
          </section>
          <div className="home-modes">
            <section className="practice-section">
              <div className="section-heading">
                <div className="mode-icon">
                  <Robot weight="light" />
                </div>
                <div>
                  <h2>
                    人机练习 <span className="mode-tag">PVE</span>
                  </h2>
                  <p>与不同风格的对手练一手，找到自己的节奏。</p>
                </div>
              </div>
              <div className="practice-options">
                <div className="option-line">
                  <span>人数</span>
                  <div
                    className="segmented people-select"
                    aria-label="游戏总人数"
                  >
                    {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <button
                        key={n}
                        className={count === n ? "selected" : ""}
                        aria-pressed={count === n}
                        onClick={() => setCount(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="option-line">
                  <span>难度</span>
                  <div className="segmented difficulty-select">
                    {(Object.keys(DIFFICULTIES) as Difficulty[]).map((d) => (
                      <button
                        key={d}
                        className={difficulty === d ? "selected" : ""}
                        aria-pressed={difficulty === d}
                        onClick={() => setDifficulty(d)}
                      >
                        {DIFFICULTIES[d]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="bot-list">
                {botNames.slice(0, count - 1).map((n, i) => (
                  <div className="bot-row" key={n}>
                    <span className={`avatar tone-${i % 3}`}>{n[0]}</span>
                    <div className="bot-description">
                      <strong>{n}</strong>
                      <small>
                        {personalities[i] === "cautious"
                          ? "留住控制，稳妥收尾。"
                          : personalities[i] === "aggressive"
                            ? "敢于施压，制造复杂局面。"
                            : "进退有据，静候机会。"}
                      </small>
                    </div>
                    <label className="personality-select">
                      <span className="sr-only">{n}的人格</span>
                      <select
                        value={personalities[i]}
                        onChange={(e) =>
                          setPersonalities(
                            personalities.map((v, j) =>
                              j === i ? (e.target.value as Personality) : v,
                            ),
                          )
                        }
                      >
                        {(Object.keys(PERSONALITIES) as Personality[]).map(
                          (p) => (
                            <option key={p} value={p}>
                              {PERSONALITIES[p]}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                  </div>
                ))}
              </div>
              <button
                className="primary full start-practice"
                disabled={busy || !connected || !user}
                onClick={() => void startPractice()}
              >
                <span>{busy ? "准备牌桌…" : "开始练习"}</span>
                <ArrowRight />
              </button>
              <p className="practice-footnote">
                {count} 人同桌 · {count - 1} 位对手 · {DIFFICULTIES[difficulty]}
                难度
              </p>
            </section>
            <section className="friends-section">
              <div className="section-heading">
                <div className="mode-icon">
                  <Users weight="light" />
                </div>
                <div>
                  <h2>
                    好友对弈 <span className="mode-tag">PVP</span>
                  </h2>
                  <p>一个房间码，就能坐到同一桌。</p>
                </div>
              </div>
              <button
                className="secondary full create-room"
                disabled={!connected || busy}
                onClick={() => setModal("create")}
              >
                <span>
                  <Plus size={21} />
                  创建房间
                </span>
                <ArrowRight size={20} />
              </button>
              <div className="or-divider">
                <span>或</span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run("room.join", { code });
                }}
              >
                <label htmlFor="room-code-input" className="muted">
                  输入 6 位房间码
                </label>
                <div className="join-row">
                  <input
                    id="room-code-input"
                    className="code-input"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="· · · · · ·"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  />
                  <button
                    className="secondary join-button"
                    disabled={code.length !== 6 || !connected || busy}
                  >
                    加入 <ArrowRight />
                  </button>
                </div>
              </form>
              <p className="friends-note">2–8 人 · 满座可旁观</p>
            </section>
          </div>
          <footer className="home-footer">
            <span>
              <CurrencyCircleDollar />
              底数 <b>{formatTokens(user?.base ?? 100)}</b> Tokens
            </span>
            <span>
              <Users />
              小盲 / 大盲{" "}
              <b>
                {formatTokens((user?.base ?? 100) / 2)} /{" "}
                {formatTokens(user?.base ?? 100)}
              </b>
            </span>
            <span>
              <Spade />
              初始筹码 <b>{formatTokens((user?.base ?? 100) * 100)}</b> Tokens
            </span>
            <button
              className="text-button mobile-rules"
              onClick={() => setModal("rules")}
            >
              玩法说明 <ArrowRight size={14} />
            </button>
          </footer>
        </main>
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button
            className="icon-button"
            onClick={() => setToast("")}
            aria-label="关闭提示"
          >
            <X size={16} />
          </button>
        </div>
      )}
      {modal === "rules" && (
        <Modal title="一手德州，怎么打" onClose={() => setModal(null)}>
          <Rules />
        </Modal>
      )}
      {modal === "settings" && (
        <Modal title="牌桌偏好" onClose={() => setModal(null)}>
          <p className="muted">你的偏好会保留在这台设备上。</p>
          <div className="settings-row">
            <span>界面主题</span>
            <div className="segmented">
              {["light", "dark"].map((t) => (
                <button
                  key={t}
                  className={theme === t ? "selected" : ""}
                  onClick={() => setTheme(t)}
                >
                  {t === "light" ? "浅色" : "深色"}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span>纸牌字体</span>
            <div className="segmented">
              {["classic", "modern"].map((f) => (
                <button
                  key={f}
                  className={font === f ? "selected" : ""}
                  onClick={() => setFont(f)}
                >
                  {f === "classic" ? "经典衬线" : "现代简洁"}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span>轻声音效</span>
            <button className="secondary" onClick={toggleSound}>
              {sound ? "已开启" : "已关闭"}
            </button>
          </div>
          <button className="secondary full" onClick={() => setModal("rules")}>
            玩法与房间规则 <ArrowRight />
          </button>
          {room && (
            <>
              <button
                className="secondary full"
                onClick={() => setModal("spectators")}
              >
                旁观者 · {room.spectators.length} <Eye />
              </button>
              <button
                className="secondary full"
                disabled={busy || room.status === "playing" || !mySeat}
                onClick={async () => {
                  if ((await run("room.stand")).ok) setModal(null);
                }}
              >
                站起旁观
              </button>
              <button
                className="text-button danger"
                onClick={() => setModal("leave")}
              >
                <SignOut />
                离开房间
              </button>
            </>
          )}
        </Modal>
      )}
      {modal === "name" && (
        <Modal title="牌桌上，怎么称呼你" onClose={() => setModal(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (await updateAccount("/api/profile", "PATCH", { name }))
                setModal(null);
            }}
          >
            <label className="field-label" htmlFor="nickname-input">
              昵称
            </label>
            <input
              id="nickname-input"
              autoFocus
              maxLength={16}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="输入昵称"
            />
            <p className="muted small-copy">
              1–16 个字，朋友会在房间中看到它。
            </p>
            <button className="primary full" disabled={busy || !name.trim()}>
              保存昵称 <Check />
            </button>
          </form>
        </Modal>
      )}
      {modal === "create" && (
        <Modal title="留一桌，等朋友" onClose={() => setModal(null)}>
          <p className="muted">房间通过六位数字分享，满座后可旁观。</p>
          <div className="settings-row">
            <label htmlFor="room-size">座位数量</label>
            <select
              id="room-size"
              value={roomSize}
              onChange={(e) => setRoomSize(Number(e.target.value))}
            >
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n} 人
                </option>
              ))}
            </select>
          </div>
          <div className="room-terms">
            <span>小盲 / 大盲</span>
            <strong>
              {formatTokens((user?.base ?? 100) / 2)} /{" "}
              {formatTokens(user?.base ?? 100)} Tokens
            </strong>
            <span>你的筹码</span>
            <strong>{formatTokens(user?.tokens ?? 0)} Tokens</strong>
          </div>
          <p className="small-copy muted">
            在座玩家离房会结束整场。每手结算后可站起或坐下。
          </p>
          <button
            className="primary full"
            disabled={busy}
            onClick={() => void createRoom()}
          >
            创建牌桌 <ArrowRight />
          </button>
        </Modal>
      )}
      {(modal === "reset1" || modal === "reset2") && (
        <Modal
          title={
            modal === "reset1"
              ? "臭牌篓子来重置Token啦？"
              : "这么说你承认你是臭牌篓子喽？"
          }
          onClose={() => setModal(null)}
        >
          <div className="reset-emblem">
            <ArrowsClockwise weight="light" />
          </div>
          <p className="muted">
            当前 {formatTokens(user?.tokens ?? 0)} Tokens，重置后为{" "}
            <strong>{formatTokens((user?.base ?? 100) * 100)} Tokens</strong>。
          </p>
          {modal === "reset1" ? (
            <div className="modal-actions">
              <button className="secondary" onClick={() => setModal(null)}>
                取消
              </button>
              <button className="primary" onClick={() => setModal("reset2")}>
                确认
              </button>
            </div>
          ) : (
            <div className="modal-actions stacked">
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  if (
                    await updateAccount("/api/reset", "POST", { confirm: true })
                  ) {
                    setModal(null);
                    setToast("筹码已重置。好，下一手见真章。");
                  }
                }}
              >
                我就是臭牌篓子，给我重置吧
              </button>
              <button className="secondary" onClick={() => setModal(null)}>
                我不是臭牌篓子！
              </button>
            </div>
          )}
        </Modal>
      )}
      {modal === "leave" && room && (
        <Modal title="这就离开牌桌？" onClose={() => setModal(null)}>
          <p className="muted">
            {mySeat
              ? "你在座位上，离开会结束整场牌局。未完成这一手的投入将退回，之前的结算保留。"
              : "你正在旁观，离开不会影响这场牌局。"}
          </p>
          <div className="modal-actions">
            <button className="secondary" onClick={() => setModal(null)}>
              再坐一会
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                if ((await run("room.leave")).ok) setModal(null);
              }}
            >
              离开房间
            </button>
          </div>
        </Modal>
      )}
      {modal === "spectators" && room && (
        <Modal
          title={`旁观者 · ${room.spectators.length}`}
          onClose={() => setModal(null)}
        >
          <p className="muted">旁观者只能看到公共信息和正常摊牌公开的牌。</p>
          {room.spectators.length ? (
            room.spectators.map((s) => (
              <div className="spectator-row" key={s.id}>
                <Eye size={18} />
                {s.name}
                {s.id === user?.id && <small>你</small>}
              </div>
            ))
          ) : (
            <p>此刻还没有旁观者。</p>
          )}
        </Modal>
      )}
    </div>
  );
}
