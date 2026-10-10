import type {
  Action,
  Difficulty,
  Hand,
  Personality,
  Card,
} from "../shared/types.js";
import { createDeck, evaluate } from "./cards.js";
import { legalActions } from "./engine.js";

/** All simulations use only this bot's hole cards and public information.
 * The hidden server deck and opponents' real hole cards are deliberately never read. */
export function chooseBotAction(
  hand: Hand,
  id: string,
  difficulty: Difficulty,
  personality: Personality,
): Action {
  const p = hand.players.find((p) => p.id === id)!,
    legal = legalActions(hand, id);
  if (!legal) throw new Error("机器人尚未轮到");
  const opponents = hand.players.filter((o) => o.id !== id && !o.folded).length;
  const bias =
    personality === "cautious"
      ? -0.08
      : personality === "aggressive"
        ? 0.07
        : 0;
  const [a, b] = p.cards.map((c) => c.rank).sort((x, y) => y - x);
  const paired = a === b,
    suited = p.cards[0].suit === p.cards[1].suit;
  const preflop = Math.min(
    0.95,
    0.17 +
      (a + b - 4) / 42 +
      (paired ? 0.2 : 0) +
      (suited ? 0.035 : 0) +
      (a - b <= 2 ? 0.025 : 0),
  );
  let equity: number;
  if (difficulty === "dreamy")
    equity = Math.max(
      0.02,
      Math.min(
        0.95,
        preflop + (Math.random() - 0.5) * 0.65 - (opponents - 1) * 0.04,
      ),
    );
  else {
    const known = new Set(
      [...p.cards, ...hand.board].map((c) => `${c.rank}${c.suit}`),
    );
    const unknown = createDeck().filter(
      (c) => !known.has(`${c.rank}${c.suit}`),
    );
    const samples = difficulty === "sharp" ? 130 : 45;
    let value = 0;
    for (let trial = 0; trial < samples; trial++) {
      const pool = [...unknown];
      let cursor = 0;
      const draw = (): Card => {
        const j = cursor + Math.floor(Math.random() * (pool.length - cursor));
        [pool[cursor], pool[j]] = [pool[j], pool[cursor]];
        return pool[cursor++];
      };
      const board = [...hand.board];
      while (board.length < 5) board.push(draw());
      const own = evaluate([...p.cards, ...board]).score;
      let beaten = false,
        ties = 1;
      for (let i = 0; i < opponents; i++) {
        const score = evaluate([draw(), draw(), ...board]).score;
        if (score > own) beaten = true;
        else if (score === own) ties++;
      }
      if (!beaten) value += 1 / ties;
    }
    equity = value / samples;
    if (difficulty === "gentle")
      equity = Math.max(0, Math.min(1, equity + (Math.random() - 0.5) * 0.15));
  }
  const pot = hand.players.reduce((sum, x) => sum + x.contribution, 0);
  const price = legal.callAmount / Math.max(1, pot + legal.callAmount);
  const pressure = legal.callAmount / Math.max(1, p.stack);
  const aggression =
    personality === "aggressive"
      ? 0.28
      : personality === "cautious"
        ? 0.06
        : 0.15;
  const bluff =
    Math.random() < aggression * (difficulty === "sharp" ? 1 : 0.55) &&
    pressure < 0.16;
  const advantage = equity + bias;
  const raiseThreshold = Math.max(0.3, 1 / (opponents + 1) + 0.16);
  if (
    legal.canRaise &&
    (advantage > raiseThreshold || bluff) &&
    Math.random() < (advantage > 0.7 ? 0.9 : 0.55)
  ) {
    const fraction =
      personality === "aggressive"
        ? 0.8
        : personality === "cautious"
          ? 0.4
          : 0.6;
    let target =
      hand.currentBet +
      Math.max(
        hand.minRaise,
        Math.round(
          ((pot + legal.callAmount) * fraction) /
            Math.max(1, hand.bigBlind / 2),
        ) *
          (hand.bigBlind / 2),
      );
    if (hand.street === "preflop" && hand.currentBet === hand.bigBlind)
      target = hand.bigBlind * (personality === "aggressive" ? 4 : 3);
    if (advantage > 0.82 || legal.maxRaiseTo <= legal.minRaiseTo * 1.25)
      target = legal.maxRaiseTo;
    target = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, target));
    return { type: "raise", amount: target };
  }
  if (legal.canCheck) return { type: "check" };
  const caution =
    difficulty === "dreamy" ? -0.1 : difficulty === "gentle" ? 0.005 : 0.025;
  if (
    advantage < price + caution &&
    Math.random() > (difficulty === "dreamy" ? 0.35 : 0.08)
  )
    return { type: "fold" };
  if (
    hand.street === "preflop" &&
    difficulty !== "dreamy" &&
    preflop + bias < 0.46 &&
    legal.callAmount > hand.bigBlind * 2
  )
    return { type: "fold" };
  return { type: "call" };
}
