import test from "node:test";
import assert from "node:assert/strict";
import {
  createHand,
  act,
  publicHand,
  legalActions,
  nextSeat,
} from "../server/engine.js";
import { createDeck, evaluate, shuffleDeck } from "../server/cards.js";
import type { Action, Card, Hand, PlayerInput } from "../shared/types.js";

const card = (rank: number, suit: Card["suit"] = "s"): Card => ({ rank, suit });
const key = (c: Card) => `${c.rank}${c.suit}`;
const players = (stacks: number[]): PlayerInput[] =>
  stacks.map((stack, seat) => ({
    id: `p${seat}`,
    name: `Player ${seat}`,
    seat,
    stack,
  }));
const make = (stacks = [2000, 2000, 2000], deck?: Card[]) =>
  createHand({
    id: 1,
    players: players(stacks),
    dealerSeat: 0,
    bigBlind: 100,
    ...(deck ? { deck } : {}),
  });
const player = (h: Hand, seat: number) =>
  h.players.find((p) => p.seat === seat)!;
const move = (h: Hand, seat: number, action: Action) =>
  act(h, `p${seat}`, action);
const legal = (h: Hand, seat: number) => {
  const result = legalActions(h, `p${seat}`);
  assert.ok(result, `expected legal actions for seat ${seat}`);
  return result;
};
function orderedDeck(prefix: Card[]): Card[] {
  assert.equal(
    new Set(prefix.map(key)).size,
    prefix.length,
    "fixture has duplicate cards",
  );
  return [
    ...prefix,
    ...createDeck().filter((c) => !prefix.some((p) => key(p) === key(c))),
  ];
}
function checkDown(h: Hand): void {
  for (let steps = 0; !h.complete && steps < 100; steps++) {
    assert.notEqual(h.turnSeat, null);
    const p = player(h, h.turnSeat!);
    const actions = legal(h, p.seat);
    move(h, p.seat, { type: actions.canCheck ? "check" : "call" });
  }
  assert.ok(h.complete, "check/call sequence must finish the hand");
}
function rejectsUnchanged(h: Hand, id: string, action: Action): void {
  const before = JSON.stringify(h);
  assert.throws(() => act(h, id, action));
  assert.equal(JSON.stringify(h), before, "rejected action mutated hand");
}

test("deck contains exactly 52 unique valid cards; shuffling preserves its contents", () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map(key)).size, 52);
  for (const c of deck) {
    assert.ok(Number.isInteger(c.rank) && c.rank >= 2 && c.rank <= 14);
    assert.ok(["s", "h", "c", "d"].includes(c.suit));
  }
  assert.deepEqual(shuffleDeck(deck).map(key).sort(), deck.map(key).sort());
});

test("all nine categories have strict strength ordering", () => {
  const examples = [
    [card(14), card(11, "h"), card(9, "c"), card(6, "d"), card(3)],
    [card(14), card(14, "h"), card(9, "c"), card(6, "d"), card(3)],
    [card(14), card(14, "h"), card(9, "c"), card(9, "d"), card(3)],
    [card(14), card(14, "h"), card(14, "c"), card(6, "d"), card(3)],
    [card(5), card(6, "h"), card(7, "c"), card(8, "d"), card(9)],
    [card(14), card(11), card(9), card(6), card(3)],
    [card(14), card(14, "h"), card(14, "c"), card(6, "d"), card(6)],
    [card(14), card(14, "h"), card(14, "c"), card(14, "d"), card(3)],
    [card(10), card(11), card(12), card(13), card(14)],
  ];
  const evaluated = examples.map(evaluate);
  for (let i = 1; i < evaluated.length; i++)
    assert.ok(evaluated[i].score > evaluated[i - 1].score);
  for (const result of evaluated) {
    assert.equal(result.bestCards.length, 5);
    assert.ok(result.name.length > 0);
  }
});

test("wheel is five-high; flush kickers and board quads use the right kicker", () => {
  const wheel = evaluate([
    card(14),
    card(2, "h"),
    card(3, "c"),
    card(4, "d"),
    card(5),
    card(13, "h"),
    card(12, "c"),
  ]);
  const six = evaluate([
    card(2),
    card(3, "h"),
    card(4, "c"),
    card(5, "d"),
    card(6),
  ]);
  assert.ok(six.score > wheel.score);
  const flushA = evaluate([
    card(14),
    card(12),
    card(9),
    card(6),
    card(3),
    card(2, "h"),
    card(2, "c"),
  ]);
  const flushB = evaluate([
    card(14),
    card(11),
    card(10),
    card(8),
    card(7),
    card(13, "h"),
    card(13, "c"),
  ]);
  assert.ok(flushA.score > flushB.score);
  const quads = [card(8), card(8, "h"), card(8, "c"), card(8, "d"), card(2)];
  assert.ok(
    evaluate([...quads, card(14, "h"), card(3, "c")]).score >
      evaluate([...quads, card(13, "h"), card(12, "c")]).score,
  );
});

test("a player may use zero or one hole card, including a counterfeited board full house", () => {
  const royalBoard = [card(10), card(11), card(12), card(13), card(14)];
  const a = evaluate([...royalBoard, card(2, "h"), card(3, "c")]);
  const b = evaluate([...royalBoard, card(4, "h"), card(5, "c")]);
  assert.equal(a.score, b.score);
  assert.deepEqual(a.bestCards.map(key).sort(), royalBoard.map(key).sort());
  const fullHouse = [
    card(14),
    card(14, "h"),
    card(14, "c"),
    card(13),
    card(13, "h"),
  ];
  assert.equal(
    evaluate([...fullHouse, card(2), card(2, "h")]).score,
    evaluate(fullHouse).score,
  );
  const oneHole = evaluate([
    card(14),
    card(2, "h"),
    card(3, "c"),
    card(4, "d"),
    card(5),
    card(9, "h"),
    card(12, "c"),
  ]);
  assert.equal(oneHole.bestCards.length, 5);
  assert.ok(oneHole.bestCards.some((c) => c.rank === 14));
});

test("heads-up dealer posts small blind, acts first preflop and last after flop", () => {
  const h = make([1000, 1000]);
  assert.equal(h.sbSeat, 0);
  assert.equal(h.bbSeat, 1);
  assert.equal(h.turnSeat, 0);
  move(h, 0, { type: "call" });
  assert.equal(h.turnSeat, 1);
  assert.ok(legal(h, 1).canCheck);
  assert.ok(legal(h, 1).canRaise, "BB retains option after a limp");
  move(h, 1, { type: "check" });
  assert.equal(h.street, "flop");
  assert.equal(h.turnSeat, 1);
  move(h, 1, { type: "check" });
  assert.equal(h.turnSeat, 0);
});

test("clockwise dealing and burn cards respect a supplied full deck", () => {
  const prefix = [
    card(2),
    card(3),
    card(4),
    card(5),
    card(6),
    card(7),
    card(8),
    card(9),
    card(10),
    card(11),
    card(12),
    card(13),
    card(14),
    card(2, "h"),
  ];
  const h = make([1000, 1000, 1000], orderedDeck(prefix));
  assert.deepEqual(player(h, 1).cards, [prefix[0], prefix[3]]);
  assert.deepEqual(player(h, 2).cards, [prefix[1], prefix[4]]);
  assert.deepEqual(player(h, 0).cards, [prefix[2], prefix[5]]);
  checkDown(h);
  assert.deepEqual(h.board, [
    prefix[7],
    prefix[8],
    prefix[9],
    prefix[11],
    prefix[13],
  ]);
  assert.equal(
    nextSeat(
      players([100, 100, 100]).filter((p) => p.seat !== 1),
      0,
    ),
    2,
  );
  assert.equal(nextSeat(players([100, 100, 100]), 2), 0);
});

test("100 → 300 → 500 is legal; an ordinary underraise rejects atomically", () => {
  const h = make();
  assert.equal(legal(h, 0).minRaiseTo, 200);
  move(h, 0, { type: "raise", amount: 300 });
  assert.equal(legal(h, 1).minRaiseTo, 500);
  rejectsUnchanged(h, "p1", { type: "raise", amount: 499 });
  move(h, 1, { type: "raise", amount: 500 });
  assert.equal(h.currentBet, 500);
  assert.equal(legal(h, 2).minRaiseTo, 700);
});

test("short all-in does not reopen a prior raiser but an unacted player can raise", () => {
  const h = make([2000, 400, 2000]);
  move(h, 0, { type: "raise", amount: 300 });
  move(h, 1, { type: "allin" });
  assert.equal(h.currentBet, 400);
  assert.ok(legal(h, 2).canRaise);
  assert.equal(legal(h, 2).minRaiseTo, 600);
  move(h, 2, { type: "call" });
  assert.equal(h.turnSeat, 0);
  assert.equal(legal(h, 0).canRaise, false);
  rejectsUnchanged(h, "p0", { type: "raise", amount: 600 });
  move(h, 0, { type: "call" });
  assert.equal(h.street, "flop");
});

test("cumulative short all-ins reopen rights relative to each player’s own last action", () => {
  const h = make([2000, 500, 2000, 2000, 400]);
  assert.equal(h.turnSeat, 3);
  move(h, 3, { type: "raise", amount: 300 });
  move(h, 4, { type: "allin" });
  move(h, 0, { type: "call" });
  move(h, 1, { type: "allin" });
  move(h, 2, { type: "call" });
  assert.equal(h.currentBet, 500);
  assert.equal(h.turnSeat, 3);
  assert.ok(legal(h, 3).canRaise, "300 to 500 reaches the full 200 increment");
  assert.equal(legal(h, 3).minRaiseTo, 700);
  move(h, 3, { type: "call" });
  assert.equal(h.turnSeat, 0);
  assert.equal(
    legal(h, 0).canRaise,
    false,
    "400 to 500 is only a 100 increase",
  );
  rejectsUnchanged(h, "p0", { type: "allin" });
  move(h, 0, { type: "call" });
  assert.equal(h.street, "flop");
});

test("checking then facing an opening short all-in below the blind does not reopen", () => {
  const h = make([1000, 1000, 150]);
  move(h, 0, { type: "call" });
  move(h, 1, { type: "call" });
  move(h, 2, { type: "check" });
  move(h, 1, { type: "check" });
  move(h, 2, { type: "allin" });
  assert.ok(legal(h, 0).canRaise, "unacted player may raise");
  assert.equal(legal(h, 0).minRaiseTo, 150);
  move(h, 0, { type: "call" });
  assert.equal(legal(h, 1).canRaise, false);
  move(h, 1, { type: "call" });
  assert.equal(h.street, "turn");
});

test("fold victory pays the hand, hides cards and rejects further actions", () => {
  const h = make([1000, 1000]);
  move(h, 0, { type: "fold" });
  assert.ok(h.complete);
  assert.equal(player(h, 0).stack, 950);
  assert.equal(player(h, 1).stack, 1050);
  assert.equal(h.board.length, 0);
  assert.equal(h.revealed, false);
  assert.equal(
    publicHand(h, "spectator").players.filter((p) => p.cards !== null).length,
    0,
  );
  assert.equal(legalActions(h, "p1"), null);
  rejectsUnchanged(h, "p1", { type: "check" });
});

test("all-in runout independently awards side pots and refunds unmatched excess", () => {
  const deck = orderedDeck([
    card(14),
    card(13),
    card(12),
    card(14, "h"),
    card(13, "h"),
    card(12, "h"),
    card(4, "c"),
    card(2, "c"),
    card(3, "d"),
    card(7),
    card(5, "c"),
    card(9, "c"),
    card(6, "c"),
    card(11, "h"),
  ]);
  const h = make([300, 100, 200], deck);
  move(h, 0, { type: "allin" });
  move(h, 1, { type: "allin" });
  move(h, 2, { type: "allin" });
  assert.ok(h.complete);
  assert.equal(h.board.length, 5);
  assert.deepEqual(
    h.players.map((p) => p.stack),
    [100, 300, 200],
  );
  assert.equal(h.refunded.p0, 100);
  assert.deepEqual(
    h.pots.map((p) => p.amount).sort((a, b) => a - b),
    [200, 300],
  );
  assert.deepEqual(h.pots.find((p) => p.amount === 300)?.winners, ["p1"]);
  assert.deepEqual(h.pots.find((p) => p.amount === 200)?.winners, ["p2"]);
});

test("odd token in a tied pot goes to first eligible winner left of dealer", () => {
  const deck = orderedDeck([
    card(14),
    card(14, "c"),
    card(12),
    card(14, "h"),
    card(14, "d"),
    card(12, "h"),
    card(4, "c"),
    card(2, "c"),
    card(3, "d"),
    card(7),
    card(5, "c"),
    card(9, "c"),
    card(6, "c"),
    card(11, "h"),
  ]);
  const h = make([101, 102, 102], deck);
  move(h, 0, { type: "allin" });
  move(h, 1, { type: "allin" });
  move(h, 2, { type: "call" });
  assert.ok(h.complete);
  assert.deepEqual(
    h.players.map((p) => p.stack),
    [0, 153, 152],
  );
});

test("public views isolate hole cards, reveal only showdown survivors and omit deck", () => {
  const h = make();
  const own = publicHand(h, "p0");
  assert.equal(own.players.find((p) => p.id === "p0")?.cards?.length, 2);
  assert.ok(
    own.players.filter((p) => p.id !== "p0").every((p) => p.cards === null),
  );
  assert.ok(publicHand(h, "spectator").players.every((p) => p.cards === null));
  assert.equal("deck" in own, false);
  assert.equal(own.legal?.callAmount, 100);
  assert.equal(publicHand(h, "spectator").legal, null);
  move(h, 0, { type: "fold" });
  checkDown(h);
  const showdown = publicHand(h, "spectator");
  assert.equal(showdown.players.find((p) => p.id === "p0")?.cards, null);
  assert.ok(
    showdown.players
      .filter((p) => p.id !== "p0")
      .every((p) => p.cards?.length === 2),
  );
  assert.equal("deck" in showdown, false);
});

test("malformed and out-of-turn actions fail without mutation", () => {
  const h = make();
  rejectsUnchanged(h, "p1", { type: "call" });
  rejectsUnchanged(h, "unknown", { type: "fold" });
  rejectsUnchanged(h, "p0", { type: "check" });
  for (const amount of [NaN, Infinity, -10, 0, 200.5, 5000])
    rejectsUnchanged(h, "p0", { type: "raise", amount });
  rejectsUnchanged(h, "p0", { type: "dance" } as unknown as Action);
  assert.equal(legalActions(h, "p1"), null);
  assert.equal(legalActions(h, "unknown"), null);
});

test("invalid seating and stacks reject before creating a hand", () => {
  const base = { id: 1, dealerSeat: 0, bigBlind: 100 };
  assert.throws(() => createHand({ ...base, players: players([1000]) }));
  assert.throws(() =>
    createHand({
      ...base,
      players: [{ ...players([1000])[0] }, { ...players([1000])[0] }],
    }),
  );
  assert.throws(() =>
    createHand({
      ...base,
      players: [
        players([1000])[0],
        { id: "other", name: "Other", seat: 0, stack: 1000 },
      ],
    }),
  );
  for (const stack of [-1, 0, NaN, Infinity, 100.5])
    assert.throws(() =>
      createHand({ ...base, players: players([stack, 1000]) }),
    );
});

test("seeded legal games conserve chips, never duplicate cards, and always finish for 2–8 seats", () => {
  let seed = 0x6e624eb7;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let seats = 2; seats <= 8; seats++) {
    for (let game = 0; game < 24; game++) {
      const stacks = Array.from(
        { length: seats },
        () => 25 + Math.floor(random() * 2000),
      );
      const deck = createDeck();
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      const h = make(stacks, deck);
      const initial = stacks.reduce((sum, n) => sum + n, 0);
      for (let steps = 0; !h.complete && steps < 500; steps++) {
        assert.notEqual(
          h.turnSeat,
          null,
          `no actor in unfinished ${seats}-seat hand`,
        );
        const seat = h.turnSeat!;
        const actions = legal(h, seat);
        const choices: Action[] = [
          { type: actions.canCheck ? "check" : "call" },
        ];
        if (steps < 100) choices.push({ type: "fold" });
        if (steps < 100 && actions.canAllIn) choices.push({ type: "allin" });
        if (
          steps < 100 &&
          actions.canRaise &&
          actions.minRaiseTo <= actions.maxRaiseTo
        )
          choices.push({ type: "raise", amount: actions.minRaiseTo });
        move(h, seat, choices[Math.floor(random() * choices.length)]);
        for (const p of h.players) {
          assert.ok(Number.isSafeInteger(p.stack) && p.stack >= 0);
          assert.ok(
            Number.isSafeInteger(p.contribution) && p.contribution >= 0,
          );
        }
        const dealt = [...h.players.flatMap((p) => p.cards), ...h.board];
        assert.equal(new Set(dealt.map(key)).size, dealt.length);
        if (!h.complete)
          assert.equal(
            h.players.reduce((sum, p) => sum + p.stack + p.contribution, 0),
            initial,
          );
      }
      assert.ok(h.complete, `game ${game} with ${seats} seats did not finish`);
      assert.equal(
        h.players.reduce((sum, p) => sum + p.stack, 0),
        initial,
        `lost chips in game ${game} with ${seats} seats`,
      );
      assert.equal(h.turnSeat, null);
    }
  }
});
