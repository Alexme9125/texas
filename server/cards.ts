import { randomInt } from "node:crypto";
import type { Card, Suit } from "../shared/types.js";

export function createDeck(): Card[] {
  return (["s", "h", "c", "d"] as Suit[]).flatMap((suit) =>
    Array.from({ length: 13 }, (_, i) => ({ rank: i + 2, suit })),
  );
}
export function shuffleDeck(deck: Card[] = createDeck()): Card[] {
  const shuffled = deck.map((c) => ({ ...c }));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
export interface EvaluatedHand {
  score: number;
  name: string;
  bestCards: Card[];
}
const names = [
  "高牌",
  "一对",
  "两对",
  "三条",
  "顺子",
  "同花",
  "葫芦",
  "四条",
  "同花顺",
];
function five(cards: Card[]): EvaluatedHand {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const counts = new Map<number, number>();
  ranks.forEach((r) => counts.set(r, (counts.get(r) ?? 0) + 1));
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const unique = [...counts.keys()].sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const straight =
    unique.length === 5
      ? unique[0] - unique[4] === 4
        ? unique[0]
        : unique.join(",") === "14,5,4,3,2"
          ? 5
          : 0
      : 0;
  let category = 0,
    kickers: number[] = ranks;
  if (straight && flush) {
    category = 8;
    kickers = [straight];
  } else if (groups[0][1] === 4) {
    category = 7;
    kickers = groups.map((g) => g[0]);
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    category = 6;
    kickers = groups.map((g) => g[0]);
  } else if (flush) category = 5;
  else if (straight) {
    category = 4;
    kickers = [straight];
  } else if (groups[0][1] === 3) {
    category = 3;
    kickers = groups.map((g) => g[0]);
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    category = 2;
    kickers = groups.map((g) => g[0]);
  } else if (groups[0][1] === 2) {
    category = 1;
    kickers = groups.map((g) => g[0]);
  }
  const score = [
    category,
    ...kickers,
    ...Array(5 - kickers.length).fill(0),
  ].reduce((v, r) => v * 15 + r, 0);
  return {
    score,
    name: category === 8 && straight === 14 ? "皇家同花顺" : names[category],
    bestCards: [...cards].sort((a, b) => b.rank - a.rank),
  };
}
/** Standard Hold'em: any best five of five to seven cards, including playing the board. */
export function evaluate(cards: Card[]): EvaluatedHand {
  if (cards.length < 5 || cards.length > 7) throw new Error("需要五至七张牌");
  let best: EvaluatedHand | null = null;
  for (let a = 0; a < cards.length - 4; a++)
    for (let b = a + 1; b < cards.length - 3; b++)
      for (let c = b + 1; c < cards.length - 2; c++)
        for (let d = c + 1; d < cards.length - 1; d++)
          for (let e = d + 1; e < cards.length; e++) {
            const candidate = five([
              cards[a],
              cards[b],
              cards[c],
              cards[d],
              cards[e],
            ]);
            if (!best || candidate.score > best.score) best = candidate;
          }
  return best!;
}
