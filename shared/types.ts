export type Suit = "s" | "h" | "c" | "d";
export interface Card {
  rank: number;
  suit: Suit;
}
export type Difficulty = "dreamy" | "gentle" | "sharp";
export type Personality = "cautious" | "balanced" | "aggressive";
export type Street = "preflop" | "flop" | "turn" | "river" | "showdown";
export type Action =
  | { type: "fold" | "check" | "call" | "allin" }
  | { type: "raise"; amount: number };
export interface LegalActions {
  canCheck: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  canAllIn: boolean;
}
export interface PlayerInput {
  id: string;
  name: string;
  seat: number;
  stack: number;
}
export interface HandPlayer extends PlayerInput {
  startStack: number;
  cards: Card[];
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  contribution: number;
  acted: boolean;
  reopenAt: number;
  lastAction: string;
}
export interface PotResult {
  amount: number;
  eligible: string[];
  winners: string[];
}
export interface Winner {
  id: string;
  amount: number;
  handName: string;
  bestCards: Card[];
}
export interface HandLog {
  text: string;
  id: number;
}
export interface Hand {
  id: number;
  revision: number;
  players: HandPlayer[];
  deck: Card[];
  board: Card[];
  street: Street;
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  bigBlind: number;
  currentBet: number;
  minRaise: number;
  turnSeat: number | null;
  complete: boolean;
  pots: PotResult[];
  winners: Winner[];
  logs: HandLog[];
  initialTotal: number;
  totalPot: number;
  revealed: boolean;
  refunded: Record<string, number>;
}
export interface PublicHandPlayer {
  id: string;
  seat: number;
  stack: number;
  cards: Card[] | null;
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  contribution: number;
  lastAction: string;
}
export interface HandView {
  id: number;
  revision: number;
  players: PublicHandPlayer[];
  board: Card[];
  street: Street;
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  currentBet: number;
  minRaise: number;
  turnSeat: number | null;
  complete: boolean;
  pot: number;
  pots: PotResult[];
  winners: Winner[];
  logs: HandLog[];
  legal: LegalActions | null;
  myHandName: string | null;
}
export interface UserView {
  id: string;
  name: string;
  tokens: number;
  base: number;
}
export interface SeatView {
  id: string;
  name: string;
  seat: number;
  stack: number;
  ready: boolean;
  connected: boolean;
  isBot: boolean;
  difficulty?: Difficulty;
  personality?: Personality;
}
export interface RoomView {
  code: string;
  mode: "pve" | "pvp";
  capacity: number;
  base: number;
  hostId: string;
  status: "waiting" | "playing" | "between" | "ended";
  seats: SeatView[];
  spectators: { id: string; name: string }[];
  hand: HandView | null;
  handNumber: number;
  turnDeadline: number | null;
  pausedUntil: number | null;
  message: string;
  version: number;
}
export interface StateMessage {
  type: "state";
  user: UserView;
  room: RoomView | null;
}
export interface Challenge {
  challengeId: string;
  prompt: string;
  amount: number;
}
export interface ClientCommand {
  id: string;
  type: string;
  payload?: Record<string, unknown>;
}
export const BASES = [100, 1000, 10000] as const;
export const DIFFICULTIES: Record<Difficulty, string> = {
  dreamy: "恍惚",
  gentle: "温和",
  sharp: "凌厉",
};
export const PERSONALITIES: Record<Personality, string> = {
  cautious: "谨慎",
  balanced: "平衡",
  aggressive: "激进",
};
export const STREETS: Record<Street, string> = {
  preflop: "翻牌前",
  flop: "翻牌",
  turn: "转牌",
  river: "河牌",
  showdown: "摊牌",
};
export function formatTokens(n: number): string {
  const abs = Math.abs(n);
  const format = (v: number) => Number(v.toFixed(2)).toString();
  return abs >= 1e6
    ? format(n / 1e6) + "M"
    : abs >= 1e3
      ? format(n / 1e3) + "K"
      : String(n);
}
