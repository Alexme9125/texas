import type {
  Action,
  Card,
  Hand,
  HandPlayer,
  HandView,
  LegalActions,
  PlayerInput,
  PotResult,
  Street,
} from "../shared/types.js";
import { createDeck, evaluate, shuffleDeck } from "./cards.js";

export function nextSeat(players: { seat: number }[], after: number): number {
  const seats = players.map((p) => p.seat).sort((a, b) => a - b);
  return seats.find((s) => s > after) ?? seats[0];
}
const alive = (h: Hand) => h.players.filter((p) => !p.folded);
const able = (h: Hand) => alive(h).filter((p) => !p.allIn && p.stack > 0);
function log(h: Hand, text: string) {
  h.logs.push({ id: (h.logs.at(-1)?.id ?? 0) + 1, text });
  if (h.logs.length > 60) h.logs.shift();
}
function put(p: HandPlayer, amount: number) {
  p.stack -= amount;
  p.streetBet += amount;
  p.contribution += amount;
  p.allIn = p.stack === 0;
}
function take(h: Hand): Card {
  const c = h.deck.shift();
  if (!c) throw new Error("牌堆不足");
  return c;
}
function owed(h: Hand, p: HandPlayer): number {
  // A lone player with chips never has to cover an unposted portion of a short blind.
  const ceiling =
    able(h).length <= 1
      ? Math.min(
          h.currentBet,
          Math.max(
            0,
            ...alive(h)
              .filter((o) => o.id !== p.id)
              .map((o) => o.streetBet),
          ),
        )
      : h.currentBet;
  return Math.min(p.stack, Math.max(0, ceiling - p.streetBet));
}
export function legalActions(h: Hand, id: string): LegalActions | null {
  const p = h.players.find((x) => x.id === id);
  if (h.complete || !p || p.folded || p.allIn || h.turnSeat !== p.seat)
    return null;
  const callAmount = owed(h, p),
    maxRaiseTo = p.streetBet + p.stack;
  const rights = !p.acted || h.currentBet >= p.reopenAt;
  const canRaise =
    rights && maxRaiseTo > h.currentBet && able(h).some((o) => o.id !== id);
  return {
    canCheck: callAmount === 0,
    callAmount,
    canRaise,
    minRaiseTo: h.currentBet + h.minRaise,
    maxRaiseTo,
    canAllIn: maxRaiseTo <= h.currentBet || canRaise,
  };
}
function pending(h: Hand): HandPlayer[] {
  const active = able(h);
  if (active.length <= 1) return active.filter((p) => owed(h, p) > 0);
  return active.filter((p) => !p.acted || p.streetBet < h.currentBet);
}
function dealStreet(h: Hand) {
  take(h); // Burn exactly one card before every public street.
  if (h.street === "preflop") {
    h.board.push(take(h), take(h), take(h));
    h.street = "flop";
  } else if (h.street === "flop") {
    h.board.push(take(h));
    h.street = "turn";
  } else if (h.street === "turn") {
    h.board.push(take(h));
    h.street = "river";
  }
  h.currentBet = 0;
  h.minRaise = h.bigBlind;
  h.players.forEach((p) => {
    p.streetBet = 0;
    p.acted = false;
    p.reopenAt = h.bigBlind;
    p.lastAction = p.folded ? "弃牌" : p.allIn ? "全押" : "";
  });
  log(
    h,
    { flop: "翻牌", turn: "转牌", river: "河牌" }[
      h.street as "flop" | "turn" | "river"
    ] ?? "",
  );
}
function pots(h: Hand): PotResult[] {
  const levels = [
    ...new Set(h.players.map((p) => p.contribution).filter((n) => n > 0)),
  ].sort((a, b) => a - b);
  let previous = 0;
  return levels.map((level) => {
    const contributors = h.players.filter((p) => p.contribution >= level);
    const result = {
      amount: (level - previous) * contributors.length,
      eligible: contributors.filter((p) => !p.folded).map((p) => p.id),
      winners: [] as string[],
    };
    previous = level;
    return result;
  });
}
function settle(h: Hand, reveal: boolean) {
  // Return the unmatched part before forming main/side pots; it is not winnings.
  const amounts = h.players.map((p) => p.contribution).sort((a, b) => b - a);
  if (amounts[0] > amounts[1]) {
    const p = h.players.find((p) => p.contribution === amounts[0])!;
    const refund = amounts[0] - amounts[1];
    p.stack += refund;
    p.contribution -= refund;
    p.streetBet = Math.max(0, p.streetBet - refund);
    h.refunded[p.id] = refund;
  }
  h.pots = pots(h);
  h.totalPot = h.pots.reduce((s, p) => s + p.amount, 0);
  const evaluations = new Map(
    alive(h).map((p) => [
      p.id,
      reveal ? evaluate([...p.cards, ...h.board]) : null,
    ]),
  );
  const awarded = new Map<string, number>();
  for (const pot of h.pots) {
    const eligible = pot.eligible.length
      ? pot.eligible
      : alive(h).map((p) => p.id);
    const best = Math.max(
      ...eligible.map((id) => evaluations.get(id)?.score ?? 0),
    );
    pot.winners = eligible.filter(
      (id) => (evaluations.get(id)?.score ?? 0) === best,
    );
    const order = pot.winners
      .map((id) => h.players.find((p) => p.id === id)!)
      .sort(
        (a, b) =>
          ((a.seat - h.dealerSeat + 8) % 8 || 8) -
          ((b.seat - h.dealerSeat + 8) % 8 || 8),
      );
    const share = Math.floor(pot.amount / order.length);
    let odd = pot.amount % order.length;
    for (const p of order) {
      const amount = share + (odd-- > 0 ? 1 : 0);
      p.stack += amount;
      awarded.set(p.id, (awarded.get(p.id) ?? 0) + amount);
    }
  }
  h.winners = [...awarded]
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) => ({
      id,
      amount,
      handName: evaluations.get(id)?.name ?? "其他玩家弃牌",
      bestCards: evaluations.get(id)?.bestCards ?? [],
    }));
  h.winners.forEach((w) =>
    log(
      h,
      `${h.players.find((p) => p.id === w.id)!.name} 赢得 ${w.amount} Tokens · ${w.handName}`,
    ),
  );
  h.complete = true;
  h.revealed = reveal;
  h.turnSeat = null;
  h.street = "showdown";
  if (h.players.reduce((sum, p) => sum + p.stack, 0) !== h.initialTotal)
    throw new Error("筹码结算守恒校验失败");
}
function advance(h: Hand, after: number) {
  if (alive(h).length === 1) {
    settle(h, false);
    return;
  }
  const wait = pending(h);
  if (wait.length) {
    h.turnSeat = nextSeat(wait, after);
    return;
  }
  if (h.street === "river") {
    settle(h, true);
    return;
  }
  dealStreet(h);
  if (able(h).length < 2) {
    while (h.board.length < 5) dealStreet(h);
    settle(h, true);
    return;
  }
  h.turnSeat = nextSeat(able(h), h.dealerSeat);
}
export function createHand(options: {
  id: number;
  players: PlayerInput[];
  dealerSeat: number;
  bigBlind: number;
  deck?: Card[];
}): Hand {
  const { id, players, dealerSeat, bigBlind } = options;
  if (
    players.length < 2 ||
    players.length > 8 ||
    !Number.isSafeInteger(bigBlind) ||
    bigBlind < 2 ||
    bigBlind % 2 !== 0
  )
    throw new Error("无效的牌局参数");
  if (
    new Set(players.map((p) => p.id)).size !== players.length ||
    new Set(players.map((p) => p.seat)).size !== players.length ||
    !players.some((p) => p.seat === dealerSeat)
  )
    throw new Error("座位或玩家重复");
  if (
    players.some(
      (p) =>
        !Number.isSafeInteger(p.stack) ||
        p.stack <= 0 ||
        p.stack > 1e12 ||
        !Number.isInteger(p.seat) ||
        p.seat < 0 ||
        p.seat > 7,
    )
  )
    throw new Error("无效的筹码或座位");
  const deck =
    options.deck?.map((c) => ({ ...c })) ?? shuffleDeck(createDeck());
  if (
    deck.length !== 52 ||
    new Set(deck.map((c) => `${c.rank}${c.suit}`)).size !== 52 ||
    deck.some(
      (c) =>
        !Number.isInteger(c.rank) ||
        c.rank < 2 ||
        c.rank > 14 ||
        !["s", "h", "c", "d"].includes(c.suit),
    )
  )
    throw new Error("牌堆必须是完整且不重复的52张牌");
  const sbSeat =
      players.length === 2 ? dealerSeat : nextSeat(players, dealerSeat),
    bbSeat = nextSeat(players, sbSeat);
  const h: Hand = {
    id,
    revision: 0,
    players: players.map((p) => ({
      ...p,
      startStack: p.stack,
      cards: [],
      folded: false,
      allIn: false,
      streetBet: 0,
      contribution: 0,
      acted: false,
      reopenAt: bigBlind,
      lastAction: "",
    })),
    deck,
    board: [],
    street: "preflop",
    dealerSeat,
    sbSeat,
    bbSeat,
    bigBlind,
    currentBet: bigBlind,
    minRaise: bigBlind,
    turnSeat: null,
    complete: false,
    pots: [],
    winners: [],
    logs: [],
    initialTotal: players.reduce((s, p) => s + p.stack, 0),
    totalPot: 0,
    revealed: false,
    refunded: {},
  };
  let cursor = dealerSeat;
  for (let i = 0; i < players.length * 2; i++) {
    cursor = nextSeat(h.players, cursor);
    h.players.find((p) => p.seat === cursor)!.cards.push(take(h));
  }
  for (const [seat, amount, label] of [
    [sbSeat, bigBlind / 2, "小盲"],
    [bbSeat, bigBlind, "大盲"],
  ] as const) {
    const p = h.players.find((p) => p.seat === seat)!;
    put(p, Math.min(amount, p.stack));
    p.lastAction = label;
  }
  log(h, `第 ${id} 手 · 小盲 ${bigBlind / 2} / 大盲 ${bigBlind}`);
  advance(h, bbSeat);
  return h;
}
export function act(h: Hand, id: string, action: Action): void {
  const legal = legalActions(h, id),
    p = h.players.find((p) => p.id === id);
  if (!legal || !p) throw new Error("还没有轮到你，或本手已经结束");
  if (
    !action ||
    !["fold", "check", "call", "raise", "allin"].includes(action.type)
  )
    throw new Error("无效操作");
  let type = action.type,
    amount = type === "raise" ? (action as { amount: number }).amount : 0;
  if (type === "check" && !legal.canCheck)
    throw new Error("需要跟注，不能过牌");
  if (type === "allin") {
    if (!legal.canAllIn) throw new Error("不足额全押未恢复你的加注权");
    type = legal.maxRaiseTo <= h.currentBet ? "call" : "raise";
    amount = legal.maxRaiseTo;
  }
  if (type === "raise") {
    if (!legal.canRaise) throw new Error("目前不能加注");
    if (
      !Number.isSafeInteger(amount) ||
      amount <= h.currentBet ||
      amount > legal.maxRaiseTo
    )
      throw new Error("加注金额超出范围");
    if (amount < legal.minRaiseTo && amount !== legal.maxRaiseTo)
      throw new Error(`最低须加注至 ${legal.minRaiseTo}`);
  }
  if (type === "fold") {
    p.folded = true;
    p.lastAction = "弃牌";
  } else if (type === "check" || (type === "call" && legal.callAmount === 0))
    p.lastAction = "过牌";
  else if (type === "call") {
    put(p, legal.callAmount);
    p.lastAction = p.allIn ? `全押 ${p.streetBet}` : `跟注 ${legal.callAmount}`;
  } else if (type === "raise") {
    const increment = amount - h.currentBet;
    put(p, amount - p.streetBet);
    if (increment >= h.minRaise) h.minRaise = increment;
    h.currentBet = amount;
    p.lastAction = p.allIn ? `全押至 ${amount}` : `加注至 ${amount}`;
  }
  p.acted = true;
  p.reopenAt = h.currentBet + h.minRaise;
  log(h, `${p.name} ${p.lastAction}`);
  h.revision++;
  advance(h, p.seat);
}
export function publicHand(h: Hand, viewerId: string): HandView {
  const me = h.players.find((p) => p.id === viewerId);
  return {
    id: h.id,
    revision: h.revision,
    players: h.players.map((p) => ({
      id: p.id,
      seat: p.seat,
      stack: p.stack,
      cards:
        p.id === viewerId || (h.revealed && !p.folded)
          ? p.cards.map((c) => ({ ...c }))
          : null,
      folded: p.folded,
      allIn: p.allIn,
      streetBet: p.streetBet,
      contribution: p.contribution,
      lastAction: p.lastAction,
    })),
    board: h.board.map((c) => ({ ...c })),
    street: h.street,
    dealerSeat: h.dealerSeat,
    sbSeat: h.sbSeat,
    bbSeat: h.bbSeat,
    currentBet: h.currentBet,
    minRaise: h.minRaise,
    turnSeat: h.turnSeat,
    complete: h.complete,
    pot: h.complete
      ? h.totalPot
      : h.players.reduce((s, p) => s + p.contribution, 0),
    pots: h.complete
      ? structuredClone(h.pots)
      : h.players.some((p) => p.allIn)
        ? pots(h)
        : [],
    winners: structuredClone(h.winners),
    logs: h.logs.map((l) => ({ ...l })),
    legal: legalActions(h, viewerId),
    myHandName:
      me && !me.folded && h.board.length >= 3
        ? evaluate([...me.cards, ...h.board]).name
        : null,
  };
}
