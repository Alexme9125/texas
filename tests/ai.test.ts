import test from "node:test";
import assert from "node:assert/strict";
import { chooseBotAction } from "../server/ai.js";
import { createDeck } from "../server/cards.js";
import { act, createHand, legalActions, publicHand } from "../server/engine.js";
import type { Action, Difficulty, Hand, Personality } from "../shared/types.js";

const difficulties: Difficulty[] = ["dreamy", "gentle", "sharp"];
const personalities: Personality[] = ["cautious", "balanced", "aggressive"];

function rng(seed: number): () => number {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}
function withRandom<T>(random: () => number, operation: () => T): T {
  const previous = Math.random;
  Math.random = random;
  try {
    return operation();
  } finally {
    Math.random = previous;
  }
}
function hand(stacks: number[], seed: number): Hand {
  const random = rng(seed);
  const deck = createDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return createHand({
    id: seed,
    players: stacks.map((stack, seat) => ({
      id: `p${seat}`,
      name: `Bot ${seat}`,
      seat,
      stack,
    })),
    dealerSeat: 0,
    bigBlind: 100,
    deck,
  });
}
function assertLegal(h: Hand, id: string, action: Action): void {
  const legal = legalActions(h, id);
  assert.ok(legal);
  switch (action.type) {
    case "check":
      assert.ok(legal.canCheck);
      break;
    case "call":
      assert.ok(legal.callAmount > 0);
      break;
    case "fold":
      break;
    case "allin":
      assert.ok(legal.canAllIn);
      break;
    case "raise":
      assert.ok(legal.canRaise);
      assert.ok(Number.isSafeInteger(action.amount));
      assert.ok(
        action.amount > h.currentBet && action.amount <= legal.maxRaiseTo,
      );
      assert.ok(
        action.amount >= legal.minRaiseTo || action.amount === legal.maxRaiseTo,
        "short raise must exhaust stack",
      );
      break;
    default:
      assert.fail("unknown bot action");
  }
}

for (const difficulty of difficulties) {
  for (const personality of personalities) {
    test(`${difficulty}/${personality} plays legal seeded hands including short stacks`, () => {
      const random = rng(
        0x7ba327 +
          difficulties.indexOf(difficulty) * 100 +
          personalities.indexOf(personality),
      );
      let decisions = 0;
      for (const [game, stacks] of [
        [1200, 1000, 850],
        [175, 60, 325],
      ].entries()) {
        const h = hand(stacks, 0x4ed76 + game);
        const total = stacks.reduce((sum, n) => sum + n, 0);
        withRandom(random, () => {
          for (let steps = 0; !h.complete && steps < 200; steps++) {
            assert.notEqual(h.turnSeat, null);
            const p = h.players.find((p) => p.seat === h.turnSeat)!;
            const before = JSON.stringify(h);
            const action = chooseBotAction(h, p.id, difficulty, personality);
            assert.equal(
              JSON.stringify(h),
              before,
              "choosing an action must not mutate the hand",
            );
            assertLegal(h, p.id, action);
            act(h, p.id, action);
            decisions++;
            assert.ok(
              h.players.every(
                (p) => Number.isSafeInteger(p.stack) && p.stack >= 0,
              ),
            );
            if (!h.complete)
              assert.equal(
                h.players.reduce((sum, p) => sum + p.stack + p.contribution, 0),
                total,
              );
          }
        });
        assert.ok(
          h.complete,
          "bot play must finish within a bounded number of actions",
        );
        assert.equal(
          h.players.reduce((sum, p) => sum + p.stack, 0),
          total,
        );
      }
      assert.ok(decisions >= 2, "combination was exercised");
    });
  }
}

function alternateHiddenCards(original: Hand, viewerId: string): Hand {
  const alternate = structuredClone(original);
  const others = alternate.players.filter((p) => p.id !== viewerId);
  const pool = [...others.flatMap((p) => p.cards), ...alternate.deck].reverse();
  for (const p of others) p.cards = pool.splice(0, 2);
  alternate.deck = pool;
  assert.notDeepEqual(
    alternate.players.filter((p) => p.id !== viewerId).map((p) => p.cards),
    original.players.filter((p) => p.id !== viewerId).map((p) => p.cards),
  );
  assert.notDeepEqual(alternate.deck, original.deck);
  assert.deepEqual(
    publicHand(alternate, viewerId),
    publicHand(original, viewerId),
    "hidden alteration must preserve every visible field",
  );
  return alternate;
}

test("all nine bot configurations ignore real opponent hole cards and server deck", () => {
  const preflop = hand([1200, 1000, 850], 0x12794);
  const flop = structuredClone(preflop);
  while (flop.street === "preflop") {
    const p = flop.players.find((p) => p.seat === flop.turnSeat)!;
    const legal = legalActions(flop, p.id)!;
    act(flop, p.id, { type: legal.canCheck ? "check" : "call" });
  }
  assert.equal(flop.street, "flop");
  for (const h of [preflop, flop]) {
    const id = h.players.find((p) => p.seat === h.turnSeat)!.id;
    const alternate = alternateHiddenCards(h, id);
    for (const difficulty of difficulties) {
      for (const personality of personalities) {
        const sequenceSeed = 0x33ea57;
        const originalAction = withRandom(rng(sequenceSeed), () =>
          chooseBotAction(h, id, difficulty, personality),
        );
        const alternateAction = withRandom(rng(sequenceSeed), () =>
          chooseBotAction(alternate, id, difficulty, personality),
        );
        assert.deepEqual(
          alternateAction,
          originalAction,
          `${difficulty}/${personality} used hidden information on ${h.street}`,
        );
        assertLegal(h, id, originalAction);
      }
    }
  }
});
