import { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  CaretRight,
  Check,
  Clock,
  Coins,
  Copy,
  Crown,
  Eye,
  Hourglass,
  ListBullets,
  Plus,
  Robot,
  SignOut,
  Spade,
  Users,
} from "@phosphor-icons/react";
import {
  DIFFICULTIES,
  PERSONALITIES,
  STREETS,
  formatTokens,
  type Action,
  type Challenge,
  type RoomView,
  type SeatView,
  type UserView,
} from "../shared/types";
import type { CommandRunner } from "./client";
import { Card, Modal } from "./ui";

const layouts: Record<number, number[][]> = {
  2: [
    [50, 85],
    [50, 11],
  ],
  3: [
    [50, 85],
    [19, 27],
    [81, 27],
  ],
  4: [
    [50, 85],
    [10, 45],
    [50, 10],
    [90, 45],
  ],
  5: [
    [50, 85],
    [10, 53],
    [29, 14],
    [71, 14],
    [90, 53],
  ],
  6: [
    [50, 85],
    [12, 65],
    [12, 27],
    [50, 7],
    [88, 27],
    [88, 65],
  ],
  7: [
    [50, 85],
    [19, 75],
    [10, 43],
    [32, 12],
    [68, 12],
    [90, 43],
    [81, 75],
  ],
  8: [
    [50, 85],
    [21, 75],
    [9, 44],
    [27, 14],
    [50, 7],
    [73, 14],
    [91, 44],
    [79, 75],
  ],
};
const phaseOrder = ["preflop", "flop", "turn", "river"] as const;
export function Room({
  room,
  user,
  run,
  busy,
  onLeave,
  notify,
}: {
  room: RoomView;
  user: UserView;
  run: CommandRunner;
  busy: boolean;
  onLeave: () => void;
  notify: (message: string) => void;
}) {
  const h = room.hand,
    me = room.seats.find((s) => s.id === user.id),
    anchor = me?.seat ?? 0,
    isHost = room.hostId === user.id;
  const [clock, setClock] = useState(Date.now()),
    [bet, setBet] = useState(""),
    [modal, setModal] = useState<string | null>(null),
    [inspect, setInspect] = useState<SeatView | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null),
    [answer, setAnswer] = useState("");
  const [confirmAction, setConfirmAction] = useState<Action | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const legal = h?.legal,
    playing = room.status === "playing",
    paused = room.pausedUntil !== null;
  const seconds = Math.max(
    0,
    Math.ceil(((paused ? room.pausedUntil : room.turnDeadline) ?? 0) - clock) /
      1000,
  );
  const min = legal ? Math.min(legal.minRaiseTo, legal.maxRaiseTo) : room.base,
    max = legal?.maxRaiseTo ?? room.base;
  useEffect(() => {
    setBet(String(min));
  }, [h?.id, h?.revision, min]);
  const amount = Number(bet),
    betValid = Number.isSafeInteger(amount) && amount >= min && amount <= max;
  const actor = room.seats.find((s) => s.seat === h?.turnSeat);
  const canAct = !!legal && playing && !paused && !busy;
  const aliveSeats = room.seats.filter((s) => s.stack > 0),
    ready =
      aliveSeats.length >= 2 && aliveSeats.every((s) => s.ready && s.connected);
  const nextHandMember =
    playing && me && !h?.players.some((p) => p.id === me.id);
  const requestAct = async (action: Action) => {
    if (!h) return;
    await run("hand.act", { handId: h.id, revision: h.revision, action });
  };
  const submitAction = (action: Action) => {
    if (
      (action.type === "raise" && action.amount === max) ||
      (action.type === "call" && legal?.callAmount === me?.stack) ||
      action.type === "allin"
    )
      setConfirmAction(action);
    else void requestAct(action);
  };
  const chooseAmount = (value: number) =>
    setBet(String(Math.max(min, Math.min(max, Math.round(value)))));
  const question = async () => {
    const result = await run("relief.question");
    if (result.ok) {
      setChallenge(result.data as Challenge);
      setAnswer("");
      setModal("relief");
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      notify("房间码已复制");
    } catch {
      notify(`房间码 ${room.code}`);
    }
  };
  const winners =
    h?.winners.map((w) => ({
      ...w,
      name: room.seats.find((s) => s.id === w.id)?.name ?? "牌友",
    })) ?? [];
  return (
    <main className="room-content">
      <div className="room-hud">
        <div className="blind-hud">
          <span className="base-label">
            底数 <b>{formatTokens(room.base)}</b> Tokens
          </span>
          <span>
            小盲 / 大盲{" "}
            <b>
              {formatTokens(room.base / 2)} / {formatTokens(room.base)}
            </b>
          </span>
        </div>
        <div className="street-track" aria-label="下注阶段">
          {phaseOrder.map((stage, i) => (
            <span
              key={stage}
              className={
                (h?.street === stage ? "current " : "") +
                (h?.complete ||
                i < phaseOrder.indexOf(h?.street as (typeof phaseOrder)[number])
                  ? "done"
                  : "")
              }
            >
              <i />
              {STREETS[stage]}
            </span>
          ))}
        </div>
        <div className="table-count">
          <span>第 {room.handNumber || 1} 手</span>
          <span>
            {room.seats.length} / {room.capacity} 人
          </span>
        </div>
      </div>
      {paused && (
        <div className="pause-banner" role="status">
          <Hourglass />
          等待玩家重连 · {Math.ceil(seconds)}s，牌局已暂停
        </div>
      )}
      <div
        className={`table-arena seats-${room.capacity} ${!playing ? "between-hands" : ""}`}
      >
        <div className="table-surface" />
        <div className={`table-center ${!h ? "no-hand" : ""}`}>
          {!h ? (
            <>
              <Spade className="waiting-spade" weight="thin" />
              <div className="eyebrow">
                {room.mode === "pve"
                  ? "YOUR NEXT HAND"
                  : "GOOD COMPANY. GOOD CARDS."}
              </div>
              <h1>
                {room.status === "ended"
                  ? "这一场，先到这里。"
                  : "坐定，等牌来。"}
              </h1>
              {room.mode === "pvp" && room.status !== "ended" ? (
                <button
                  className="waiting-code"
                  onClick={copy}
                  aria-label="复制房间码"
                >
                  {room.code}
                  <Copy size={20} />
                </button>
              ) : (
                <p className="muted">
                  {room.mode === "pve"
                    ? "对手已就位，随时发牌。"
                    : room.message}
                </p>
              )}
              <p className="waiting-note">
                {room.mode === "pvp"
                  ? "把房间码发给好友，准备后即可开局。"
                  : "读懂牌面，也读懂对手。"}
              </p>
            </>
          ) : (
            <>
              <div className="pot">
                <span>{h.complete ? "本手底池" : "底池"}</span>
                <div className="pot-amount" key={`${h.id}:${h.pot}`}>
                  <strong>{formatTokens(h.pot)}</strong>
                  <small>Tokens</small>
                </div>
                {h.pots.length > 1 && (
                  <button
                    className="pot-detail text-button"
                    onClick={() => setModal("history")}
                  >
                    含 {h.pots.length - 1} 个边池 <CaretRight size={12} />
                  </button>
                )}
              </div>
              <div className="community-cards" aria-label="公共牌">
                {Array.from({ length: 5 }, (_, i) =>
                  h.board[i] ? (
                    <Card
                      key={`${h.id}:${i}:${h.board[i].rank}${h.board[i].suit}`}
                      card={h.board[i]}
                      delay={i * 95}
                    />
                  ) : (
                    <Card
                      key={`ghost-${i}`}
                      ghost={i < 3 ? "翻牌" : i === 3 ? "转牌" : "河牌"}
                    />
                  ),
                )}
              </div>
              <div className="last-action" aria-live="polite">
                {h.complete ? (
                  <span className="settlement-note">
                    <Check size={16} />
                    本手已结算
                  </span>
                ) : (
                  h.logs.at(-1)?.text
                )}
              </div>
            </>
          )}
        </div>
        {Array.from({ length: room.capacity }, (_, index) => {
          const seatNumber = (anchor + index) % room.capacity,
            seat = room.seats.find((s) => s.seat === seatNumber),
            [x, y] = layouts[room.capacity][index];
          const p = h?.players.find((p) => p.id === seat?.id),
            self = seat?.id === user.id,
            turn = playing && h?.turnSeat === seatNumber && !paused;
          const won = h?.complete && h.winners.some((w) => w.id === seat?.id),
            role =
              h?.dealerSeat === seatNumber
                ? h?.sbSeat === seatNumber
                  ? "D/SB"
                  : "D"
                : h?.sbSeat === seatNumber
                  ? "SB"
                  : h?.bbSeat === seatNumber
                    ? "BB"
                    : null;
          return (
            <div
              key={seatNumber}
              className={`seat position-${index} ${x < 50 ? "left-side" : "right-side"} ${seat ? "occupied" : "empty"} ${self ? "is-self" : ""} ${turn ? "is-turn" : ""} ${p?.folded ? "is-folded" : ""} ${won ? "is-winner" : ""}`}
              style={
                {
                  "--seat-x": `${x}%`,
                  "--seat-y": `${y}%`,
                  "--seat-index": index,
                } as CSSProperties
              }
            >
              {!seat ? (
                <button
                  className="empty-seat"
                  disabled={!!me || busy || room.status === "ended"}
                  aria-label={`坐到 ${seatNumber + 1} 号空座`}
                  onClick={() => void run("room.sit", { seat: seatNumber })}
                >
                  <Plus weight="light" />
                  <span>{me ? "空座" : "入座"}</span>
                </button>
              ) : (
                <>
                  {p && (self || (!p.folded && h)) && (
                    <div
                      className={`seat-cards ${self ? "hero-cards" : ""}`}
                      key={`${h!.id}:${seat.id}`}
                    >
                      {[0, 1].map((i) => (
                        <Card
                          key={`${h!.id}:${seat.id}:${i}`}
                          card={p.cards?.[i]}
                          back={!p.cards}
                          small={!self}
                          delay={self ? i * 110 : index * 40 + i * 55}
                          className={`hole-${i} ${p.folded ? "mucked" : ""}`}
                        />
                      ))}
                    </div>
                  )}
                  <button
                    className="seat-info"
                    onClick={() => setInspect(seat)}
                    aria-label={`${self ? "你" : seat.name}，${seat.stack} Tokens${turn ? "，正在行动" : ""}`}
                  >
                    <span className={`avatar tone-${seat.seat % 3}`}>
                      {self ? "你" : seat.name[0]}
                    </span>
                    <span className="seat-details">
                      <strong>
                        {self ? "你" : seat.name}
                        {!seat.connected && <i className="offline-dot" />}
                      </strong>
                      <span className="seat-stack">
                        {formatTokens(seat.stack)}
                        {self && <small> Tokens</small>}
                      </span>
                    </span>
                    {role && (
                      <span
                        className={`position-marker ${role.startsWith("D") ? "dealer" : ""}`}
                        title={
                          role === "D/SB"
                            ? "庄家 / 小盲"
                            : role === "D"
                              ? "庄家"
                              : role === "SB"
                                ? "小盲"
                                : "大盲"
                        }
                      >
                        {role}
                      </span>
                    )}
                  </button>
                  {playing && p && !self && p.streetBet > 0 && (
                    <div className="wager" key={p.streetBet}>
                      <Coins weight="duotone" />
                      {formatTokens(p.streetBet)}
                    </div>
                  )}
                  <div className="seat-status">
                    {turn ? (
                      <span className="turn-clock">
                        <Clock size={14} />
                        {self ? "轮到你 · " : ""}
                        {Math.ceil(seconds)}s
                      </span>
                    ) : playing && p?.folded ? (
                      <span>已弃牌</span>
                    ) : playing && p?.allIn ? (
                      <span className="allin-label">ALL IN</span>
                    ) : playing && !p ? (
                      <span>下一手加入</span>
                    ) : !playing && seat.stack === 0 ? (
                      <span>暂无筹码</span>
                    ) : !playing ? (
                      <span className={seat.ready ? "ready-status" : ""}>
                        {seat.ready ? (
                          <>
                            <Check size={12} />
                            已准备
                          </>
                        ) : (
                          "等待准备"
                        )}
                      </span>
                    ) : p?.lastAction ? (
                      <span>{p.lastAction}</span>
                    ) : null}
                    {self && h?.myHandName && !p?.folded && (
                      <small className="my-hand-name">{h.myHandName}</small>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div
        className={`action-dock ${!playing ? "lobby-dock" : ""} ${!me ? "spectator-dock" : ""}`}
      >
        {room.status === "ended" ? (
          <div className="dock-summary">
            <div>
              <strong>本场牌局已结束</strong>
              <p>{room.message}</p>
            </div>
            <button className="primary" onClick={onLeave}>
              返回大厅 <ArrowRight />
            </button>
          </div>
        ) : !me ? (
          <div className="dock-summary">
            <div>
              <strong>
                <Eye size={20} />
                你正在旁观
              </strong>
              <p>
                {room.seats.length === room.capacity
                  ? "目前已满座，空位出现后即可入座。"
                  : "选择桌边的空座，下一手一起玩。"}
              </p>
            </div>
            <button
              className="primary"
              disabled={
                busy || room.seats.length === room.capacity || user.tokens === 0
              }
              onClick={() => void run("room.sit")}
            >
              {room.seats.length === room.capacity
                ? "等待空位"
                : "找个空位坐下"}{" "}
              <ArrowRight />
            </button>
          </div>
        ) : !playing ? (
          <div className="between-content">
            <div className="between-summary">
              <div>
                {h?.complete ? (
                  <>
                    <span className="eyebrow">HAND COMPLETE</span>
                    <strong>
                      {winners
                        .map((w) => `${w.name} +${formatTokens(w.amount)}`)
                        .join(" · ")}
                    </strong>
                    <span className="muted">
                      {winners
                        .map((w) => w.handName)
                        .filter((v, i, a) => a.indexOf(v) === i)
                        .join(" / ")}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="eyebrow">
                      {room.mode === "pve"
                        ? "PRACTICE TABLE"
                        : "YOUR TABLE IS READY"}
                    </span>
                    <strong>
                      {room.mode === "pve"
                        ? "对手已就位"
                        : "等好友准备好，就发牌。"}
                    </strong>
                    <span className="muted">
                      小盲 {formatTokens(room.base / 2)} / 大盲{" "}
                      {formatTokens(room.base)} · 固定盲注
                    </span>
                  </>
                )}
              </div>
              <div className="between-tools">
                {h && (
                  <button
                    className="text-button"
                    onClick={() => setModal("history")}
                  >
                    <ListBullets />
                    本手详情
                  </button>
                )}
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => void run("room.stand")}
                >
                  <Eye />
                  站起旁观
                </button>
              </div>
            </div>
            <div className="between-buttons">
              {me.stack === 0 ? (
                <>
                  <p className="relief-note">筹码见底了，答一道小题再来。</p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void question()}
                  >
                    领取救济 <Plus />
                  </button>
                </>
              ) : (
                <>
                  {!isHost && (
                    <button
                      className={me.ready ? "secondary" : "primary"}
                      disabled={busy}
                      onClick={() =>
                        void run("room.ready", { ready: !me.ready })
                      }
                    >
                      {me.ready ? "取消准备" : "我准备好了"} <Check />
                    </button>
                  )}
                  {isHost ? (
                    <button
                      className="primary"
                      disabled={busy || !ready}
                      onClick={() => void run("room.start")}
                    >
                      {aliveSeats.length < 2
                        ? room.mode === "pve"
                          ? "这一桌，你赢了"
                          : "等待至少两位玩家"
                        : !ready
                          ? "等待所有玩家准备"
                          : room.handNumber
                            ? "下一手"
                            : "开始发牌"}{" "}
                      <ArrowRight />
                    </button>
                  ) : (
                    <span className="waiting-host">等待房主发牌</span>
                  )}
                </>
              )}
            </div>
          </div>
        ) : nextHandMember ? (
          <div className="dock-summary">
            <div>
              <strong>座位已为你留好</strong>
              <p>这一手还在进行，你将在下一手加入。</p>
            </div>
            <span className="soft-badge">等待下一手</span>
          </div>
        ) : (
          <>
            <div className="action-topline">
              <div className="call-information">
                <span>
                  {legal?.canCheck
                    ? "无需跟注"
                    : canAct
                      ? "需跟注"
                      : "等待行动"}
                </span>
                <strong>
                  {canAct
                    ? legal?.canCheck
                      ? "可过牌"
                      : formatTokens(legal!.callAmount)
                    : (actor?.name ?? "—")}
                </strong>
              </div>
              <div className="bet-editor">
                <label htmlFor="bet-amount">
                  {h?.currentBet === 0 ? "下注至" : "加注至"}
                </label>
                <input
                  id="bet-amount"
                  type="number"
                  inputMode="numeric"
                  value={bet}
                  min={min}
                  max={max}
                  step={1}
                  disabled={!canAct || !legal?.canRaise}
                  onChange={(e) => setBet(e.target.value)}
                  onBlur={() => {
                    if (bet === "") setBet(String(min));
                  }}
                  aria-invalid={canAct && legal?.canRaise && !betValid}
                />
                <div className="quick-increments">
                  {[room.base / 2, room.base, room.base * 5].map((n) => (
                    <button
                      key={n}
                      className="quick-button"
                      disabled={!canAct || !legal?.canRaise}
                      onClick={() =>
                        chooseAmount(
                          (Number.isFinite(amount) ? amount : min) + n,
                        )
                      }
                    >
                      +{formatTokens(n)}
                    </button>
                  ))}
                </div>
              </div>
              <input
                className="bet-slider"
                aria-label="选择加注总额"
                type="range"
                min={min}
                max={Math.max(min, max)}
                step={1}
                value={Math.max(min, Math.min(max, amount || min))}
                disabled={!canAct || !legal?.canRaise}
                onChange={(e) => setBet(e.target.value)}
              />
              <div className="bet-presets">
                <button
                  disabled={!canAct || !legal?.canRaise}
                  onClick={() => chooseAmount(min)}
                >
                  最小
                </button>
                <button
                  disabled={!canAct || !legal?.canRaise}
                  onClick={() =>
                    chooseAmount(
                      h!.currentBet + (h!.pot + (legal?.callAmount ?? 0)) * 0.5,
                    )
                  }
                >
                  半池
                </button>
                <button
                  disabled={!canAct || !legal?.canRaise}
                  onClick={() =>
                    chooseAmount(
                      h!.currentBet + h!.pot + (legal?.callAmount ?? 0),
                    )
                  }
                >
                  底池
                </button>
                <button
                  disabled={!canAct || !legal?.canAllIn}
                  onClick={() =>
                    legal?.canRaise
                      ? chooseAmount(max)
                      : submitAction({ type: "allin" })
                  }
                >
                  全押
                </button>
              </div>
            </div>
            <div className="action-buttons">
              <button
                className="fold-button"
                disabled={!canAct}
                onClick={() => submitAction({ type: "fold" })}
              >
                弃牌
              </button>
              <button
                className="call-button"
                disabled={!canAct}
                onClick={() =>
                  submitAction({ type: legal?.canCheck ? "check" : "call" })
                }
              >
                {legal?.canCheck
                  ? "过牌"
                  : `跟注${legal ? " " + formatTokens(legal.callAmount) : ""}`}
              </button>
              <button
                className="primary raise-button"
                disabled={!canAct || !legal?.canRaise || !betValid}
                onClick={() => submitAction({ type: "raise", amount })}
              >
                <span>
                  {amount === max && legal?.canRaise
                    ? "全押"
                    : h?.currentBet === 0
                      ? "下注至"
                      : "加注至"}{" "}
                  {formatTokens(amount || min)}
                </span>
                <ArrowRight className="desktop-only" />
              </button>
            </div>
            {canAct && legal?.canRaise && !betValid && (
              <p className="bet-error" role="alert">
                输入 {min.toLocaleString()} 至 {max.toLocaleString()} 的整数总额
              </p>
            )}
          </>
        )}
      </div>
      <div className="room-bottom">
        <span>
          <span className="status-dot" />
          {room.mode === "pve" ? "人机练习" : "好友牌局"} · {user.name}
        </span>
        <button
          className="text-button"
          onClick={() => setModal("history")}
          disabled={!h}
        >
          <ListBullets size={14} />
          本手记录
        </button>
      </div>
      {modal === "history" && h && (
        <Modal
          title={`第 ${room.handNumber} 手 · 牌局记录`}
          onClose={() => setModal(null)}
        >
          {h.pots.length > 0 && (
            <div className="pot-list">
              {h.pots.map((p, i) => (
                <div key={i}>
                  <span>
                    {i === 0 ? "主池" : `边池 ${i}`} · {formatTokens(p.amount)}{" "}
                    Tokens
                  </span>
                  {p.winners.length > 0 && (
                    <strong>
                      {p.winners
                        .map(
                          (id) =>
                            room.seats.find((s) => s.id === id)?.name ?? "牌友",
                        )
                        .join("、")}
                    </strong>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="hand-log">
            {h.logs.map((l) => (
              <div key={l.id}>
                <span>{String(l.id).padStart(2, "0")}</span>
                {l.text}
              </div>
            ))}
          </div>
        </Modal>
      )}
      {inspect && (
        <Modal
          title={inspect.id === user.id ? "你的座位" : inspect.name}
          onClose={() => setInspect(null)}
        >
          <div className="player-inspect">
            <span className="avatar">{inspect.name[0]}</span>
            <strong>
              {formatTokens(
                room.seats.find((s) => s.id === inspect.id)?.stack ??
                  inspect.stack,
              )}{" "}
              <small>Tokens</small>
            </strong>
          </div>
          <p className="muted">
            {inspect.isBot
              ? `${DIFFICULTIES[inspect.difficulty!]}难度 · ${PERSONALITIES[inspect.personality!]}人格`
              : "真人玩家"}{" "}
            · {inspect.seat + 1} 号座位
          </p>
          {h?.players.find((p) => p.id === inspect.id)?.cards && (
            <div className="inspect-cards" aria-label="可查看的底牌">
              {h.players
                .find((p) => p.id === inspect.id)!
                .cards!.map((card, i) => (
                  <Card key={i} card={card} />
                ))}
            </div>
          )}
          {inspect.id === user.id && room.status !== "playing" && (
            <button
              className="secondary full"
              disabled={busy}
              onClick={async () => {
                if ((await run("room.stand")).ok) setInspect(null);
              }}
            >
              站起，切换到旁观 <Eye />
            </button>
          )}
        </Modal>
      )}
      {modal === "relief" && challenge && (
        <Modal title="小题一答，继续下一手" onClose={() => setModal(null)}>
          <p className="muted">
            答对领取 {formatTokens(challenge.amount)} Tokens，下一手可用。
          </p>
          <div className="math-question">{challenge.prompt}</div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const result = await run("relief.answer", {
                challengeId: challenge.challengeId,
                answer: Number(answer),
              });
              if (result.ok) {
                setModal(null);
                notify("救济金到账了。下一手，稳一点。");
              } else await question();
            }}
          >
            <label className="field-label" htmlFor="math-answer">
              你的答案
            </label>
            <input
              id="math-answer"
              autoFocus
              type="number"
              inputMode="numeric"
              min={0}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="输入一个整数"
            />
            <button
              className="primary full"
              disabled={
                busy || answer === "" || !Number.isSafeInteger(Number(answer))
              }
            >
              提交答案 <ArrowRight />
            </button>
          </form>
        </Modal>
      )}
      {confirmAction && (
        <Modal
          title="把剩下的筹码都推上去？"
          onClose={() => setConfirmAction(null)}
        >
          <p className="muted">
            本次将投入剩余的 {formatTokens(me?.stack ?? 0)}{" "}
            Tokens。全押后由公共牌与其他玩家的行动决定结果。
          </p>
          <div className="modal-actions">
            <button
              className="secondary"
              onClick={() => setConfirmAction(null)}
            >
              再想一下
            </button>
            <button
              className="primary"
              disabled={busy || !canAct}
              onClick={async () => {
                await requestAct(confirmAction);
                setConfirmAction(null);
              }}
            >
              确认全押
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
