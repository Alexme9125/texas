import { randomInt, randomUUID } from "node:crypto";
import { BASES, DIFFICULTIES, PERSONALITIES } from "../shared/types.js";
import type {
  Action,
  Challenge,
  ClientCommand,
  Difficulty,
  Hand,
  Personality,
  RoomView,
  SeatView,
  StateMessage,
} from "../shared/types.js";
import {
  act,
  createHand,
  legalActions,
  nextSeat,
  publicHand,
} from "./engine.js";
import { chooseBotAction } from "./ai.js";
import { Store } from "./store.js";

interface Member {
  id: string;
  seat: number | null;
  ready: boolean;
  disconnectedAt: number | null;
}
interface Bot {
  id: string;
  name: string;
  seat: number;
  stack: number;
  difficulty: Difficulty;
  personality: Personality;
}
interface Room {
  code: string;
  mode: "pve" | "pvp";
  capacity: number;
  base: number;
  hostId: string;
  status: RoomView["status"];
  members: Map<string, Member>;
  bots: Bot[];
  hand: Hand | null;
  lastSettled: Hand | null;
  handNumber: number;
  dealerSeat: number | null;
  turnDeadline: number | null;
  pausedUntil: number | null;
  botAt: number | null;
  message: string;
  version: number;
}
interface Relief {
  id: string;
  userId: string;
  room: string;
  answer: number;
  prompt: string;
  amount: number;
  expires: number;
}
type Sink = (state: StateMessage) => void;
export type CommandResult =
  | { type: "ack"; id: string; ok: true; data?: unknown }
  | { type: "ack"; id: string; ok: false; error: string };
const botNames = ["听澜", "见山", "晚风", "北屿", "一川", "青禾", "初夏"];
function fail(message: string): never {
  throw new Error(message);
}
const integer = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

export class RoomManager {
  private rooms = new Map<string, Room>();
  private membership = new Map<string, string>();
  private connections = new Map<string, Set<Sink>>();
  private relief = new Map<string, Relief>();
  private commands = new Map<string, Map<string, CommandResult>>();
  constructor(
    readonly store: Store,
    private now: () => number = Date.now,
  ) {}
  hasRoom(id: string): boolean {
    return this.membership.has(id);
  }
  state(id: string): StateMessage {
    return { type: "state", user: this.store.user(id), room: this.view(id) };
  }
  connect(id: string, sink: Sink): () => void {
    const sinks = this.connections.get(id) ?? new Set<Sink>();
    sinks.add(sink);
    this.connections.set(id, sinks);
    let room = this.find(id);
    if (room) {
      const disconnectedAt = room.members.get(id)!.disconnectedAt;
      if (disconnectedAt !== null && this.now() >= disconnectedAt + 30000) {
        this.leave(room, id);
        room = undefined;
      }
    }
    if (room) {
      const member = room.members.get(id)!;
      if (member.disconnectedAt !== null) {
        member.disconnectedAt = null;
        this.updatePause(room, true);
        this.changed(room);
      } else sink(this.state(id));
    } else sink(this.state(id));
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      sinks.delete(sink);
      if (sinks.size) return;
      this.connections.delete(id);
      const current = this.find(id);
      if (current) {
        current.members.get(id)!.disconnectedAt = this.now();
        this.updatePause(current);
        this.changed(current);
      }
    };
  }
  refresh(id: string): void {
    const room = this.find(id);
    if (room) this.changed(room);
    else this.emit(id);
  }
  command(id: string, command: ClientCommand): CommandResult {
    let cache = this.commands.get(id);
    if (!cache) {
      cache = new Map();
      this.commands.set(id, cache);
    }
    const previous = cache.get(command.id);
    if (previous) return previous;
    let result: CommandResult;
    try {
      const data = this.execute(id, command.type, command.payload ?? {});
      result = {
        type: "ack",
        id: command.id,
        ok: true,
        ...(data === undefined ? {} : { data }),
      };
    } catch (error) {
      result = {
        type: "ack",
        id: command.id,
        ok: false,
        error: error instanceof Error ? error.message : "操作失败，请稍后重试",
      };
    }
    cache.set(command.id, result);
    if (cache.size > 128) cache.delete(cache.keys().next().value!);
    return result;
  }
  private find(id: string): Room | undefined {
    const code = this.membership.get(id);
    return code ? this.rooms.get(code) : undefined;
  }
  private require(id: string): Room {
    return this.find(id) ?? fail("请先加入一个房间");
  }
  private connected(id: string): boolean {
    return !!this.connections.get(id)?.size;
  }
  private emit(id: string): void {
    const state = this.state(id);
    for (const sink of this.connections.get(id) ?? []) {
      try {
        sink(state);
      } catch {
        /* closed transport */
      }
    }
  }
  private changed(room: Room): void {
    room.version++;
    for (const id of room.members.keys()) this.emit(id);
  }
  private seats(room: Room): SeatView[] {
    const hand = room.status === "playing" ? room.hand : null;
    const stack = (id: string, fallback: number) =>
      hand?.players.find((player) => player.id === id)?.stack ?? fallback;
    const humans: SeatView[] = [...room.members.values()]
      .filter((member) => member.seat !== null)
      .map((member) => {
        const user = this.store.user(member.id);
        return {
          id: user.id,
          name: user.name,
          seat: member.seat!,
          stack: stack(user.id, user.tokens),
          ready: member.ready,
          connected: this.connected(user.id),
          isBot: false,
        };
      });
    return [
      ...humans,
      ...room.bots.map((bot) => ({
        ...bot,
        stack: stack(bot.id, bot.stack),
        ready: true,
        connected: true,
        isBot: true,
      })),
    ].sort((a, b) => a.seat - b.seat);
  }
  view(id: string): RoomView | null {
    const room = this.find(id);
    if (!room) return null;
    return {
      code: room.code,
      mode: room.mode,
      capacity: room.capacity,
      base: room.base,
      hostId: room.hostId,
      status: room.status,
      seats: this.seats(room),
      spectators: [...room.members.values()]
        .filter((member) => member.seat === null)
        .map((member) => ({
          id: member.id,
          name: this.store.user(member.id).name,
        })),
      hand: room.hand ? publicHand(room.hand, id) : null,
      handNumber: room.handNumber,
      turnDeadline: room.turnDeadline,
      pausedUntil: room.pausedUntil,
      message: room.message,
      version: room.version,
    };
  }
  private execute(
    id: string,
    type: string,
    payload: Record<string, unknown>,
  ): unknown {
    if (type === "room.create") {
      if (this.hasRoom(id)) fail("你已经在一个房间里，请先离开");
      if (payload.mode !== "pve" && payload.mode !== "pvp")
        fail("请选择练习或好友牌局");
      if (!integer(payload.capacity, 2, 8)) fail("房间人数须为 2 至 8 人");
      if (!BASES.includes(payload.base as (typeof BASES)[number]))
        fail("请选择有效底注");
      const difficulty = payload.difficulty ?? "gentle";
      if (
        typeof difficulty !== "string" ||
        !Object.hasOwn(DIFFICULTIES, difficulty)
      )
        fail("请选择有效的 AI 难度");
      const personalities = payload.personalities ?? [];
      if (
        !Array.isArray(personalities) ||
        personalities.length > 7 ||
        personalities.some(
          (value) =>
            typeof value !== "string" || !Object.hasOwn(PERSONALITIES, value),
        )
      )
        fail("请选择有效的 AI 风格");
      const user = this.store.user(id);
      if (user.tokens <= 0) fail("请先补充筹码再创建房间");
      let code: string;
      do {
        code = String(randomInt(100000, 1000000));
      } while (this.rooms.has(code));
      const room: Room = {
        code,
        mode: payload.mode,
        capacity: payload.capacity as number,
        base: payload.base as number,
        hostId: id,
        status: "waiting",
        members: new Map([
          [
            id,
            {
              id,
              seat: 0,
              ready: true,
              disconnectedAt: this.connected(id) ? null : this.now(),
            },
          ],
        ]),
        bots: [],
        hand: null,
        lastSettled: null,
        handNumber: 0,
        dealerSeat: null,
        turnDeadline: null,
        pausedUntil: null,
        botAt: null,
        message:
          payload.mode === "pve"
            ? "练习牌桌已就绪，点击开始发牌"
            : "邀请好友输入房间号，准备后即可开始",
        version: 0,
      };
      if (room.mode === "pve")
        for (let seat = 1; seat < room.capacity; seat++)
          room.bots.push({
            id: `bot:${code}:${seat}`,
            name: botNames[seat - 1],
            seat,
            stack: room.base * 100,
            difficulty: difficulty as Difficulty,
            personality: (personalities[seat - 1] ?? "balanced") as Personality,
          });
      this.rooms.set(code, room);
      this.membership.set(id, code);
      this.changed(room);
      return { code };
    }
    if (type === "room.join") {
      if (this.hasRoom(id)) fail("你已经在一个房间里，请先离开");
      const code = typeof payload.code === "string" ? payload.code.trim() : "";
      const room = this.rooms.get(code);
      if (!room || room.mode !== "pvp")
        fail("找不到好友房间，请检查六位房间号");
      if (room.status === "ended") fail("这场牌局已结束，请创建新房间");
      const seat = this.store.user(id).tokens > 0 ? this.freeSeat(room) : null;
      room.members.set(id, {
        id,
        seat,
        ready: false,
        disconnectedAt: this.connected(id) ? null : this.now(),
      });
      this.membership.set(id, code);
      this.updatePause(room);
      this.changed(room);
      return { code, spectator: seat === null };
    }
    const room = this.require(id);
    const member = room.members.get(id)!;
    switch (type) {
      case "room.leave":
        this.leave(room, id);
        return;
      case "room.sit": {
        if (member.seat !== null) fail("你已经坐在牌桌上");
        if (room.status === "ended") fail("这场牌局已结束，请创建新房间");
        if (this.store.user(id).tokens <= 0) fail("请先领取救济筹码");
        const free = this.freeSeat(room);
        const seat = payload.seat === undefined ? free : payload.seat;
        if (
          seat === null ||
          !integer(seat, 0, room.capacity - 1) ||
          this.seats(room).some((other) => other.seat === seat)
        )
          fail("这个座位已有人，请选择空位");
        member.seat = seat as number;
        member.ready = false;
        this.updatePause(room);
        this.changed(room);
        return;
      }
      case "room.stand":
        if (room.status === "playing") fail("本手进行中，请等结算后离座");
        if (member.seat === null) fail("你已经在旁观");
        member.seat = null;
        member.ready = false;
        if (
          room.status !== "ended" &&
          this.seats(room).filter((seat) => seat.stack > 0).length < 2
        )
          room.status = "waiting";
        room.message = "可选择空位入座，准备后由房主开始下一手";
        this.changed(room);
        return;
      case "room.ready":
        if (member.seat === null) fail("请先入座");
        if (typeof payload.ready !== "boolean") fail("准备状态无效");
        if (room.status === "playing") fail("请等本手结束再调整准备状态");
        member.ready = payload.ready;
        this.changed(room);
        return;
      case "room.start":
        this.start(room, id);
        return;
      case "hand.act": {
        if (room.status !== "playing" || !room.hand)
          fail("当前没有正在进行的牌局");
        if (room.pausedUntil !== null) fail("有玩家断线，牌局已暂停");
        if (
          payload.handId !== room.hand.id ||
          payload.revision !== room.hand.revision
        )
          fail("牌局已更新，请按当前局面操作");
        if (!room.hand.players.some((player) => player.id === id))
          fail("你将从下一手开始参与");
        const action = payload.action;
        if (!action || typeof action !== "object" || Array.isArray(action))
          fail("操作无效");
        const input = action as Record<string, unknown>;
        if (
          !["fold", "check", "call", "allin", "raise"].includes(
            String(input.type),
          ) ||
          (input.type === "raise" &&
            !integer(input.amount, 1, Number.MAX_SAFE_INTEGER))
        )
          fail("操作无效");
        act(room.hand, id, input as Action);
        this.afterAction(room);
        this.changed(room);
        return;
      }
      case "relief.question": {
        this.reliefEligible(room, member);
        const kind = randomInt(3);
        let a: number;
        let b: number;
        let answer: number;
        let prompt: string;
        if (kind === 2) {
          a = randomInt(1, 10);
          b = randomInt(1, 10);
          answer = a * b;
          prompt = `${a} × ${b} = ?`;
        } else {
          a = randomInt(0, 21);
          b = randomInt(0, kind === 0 ? 21 - a : a + 1);
          answer = kind === 0 ? a + b : a - b;
          prompt = `${a} ${kind === 0 ? "+" : "−"} ${b} = ?`;
        }
        const challenge: Relief = {
          id: randomUUID(),
          userId: id,
          room: room.code,
          answer,
          prompt,
          amount: room.base * 20,
          expires: this.now() + 300000,
        };
        this.relief.set(id, challenge);
        return {
          challengeId: challenge.id,
          prompt,
          amount: challenge.amount,
        } satisfies Challenge;
      }
      case "relief.answer": {
        this.reliefEligible(room, member);
        const challenge = this.relief.get(id);
        if (
          !challenge ||
          challenge.id !== payload.challengeId ||
          challenge.room !== room.code ||
          challenge.expires <= this.now()
        )
          fail("题目已过期，请领取新题目");
        this.relief.delete(id);
        if (
          typeof payload.answer !== "number" ||
          payload.answer !== challenge.answer
        )
          fail("答案不正确，请领取新题目再试");
        this.store.grant(id, challenge.amount);
        room.message = "救济筹码已到账，准备后可继续参与";
        this.changed(room);
        return { amount: challenge.amount };
      }
      default:
        fail("未知操作");
    }
  }
  private freeSeat(room: Room): number | null {
    const occupied = new Set(this.seats(room).map((seat) => seat.seat));
    for (let seat = 0; seat < room.capacity; seat++)
      if (!occupied.has(seat)) return seat;
    return null;
  }
  private reliefEligible(room: Room, member: Member): void {
    if (member.seat === null) fail("请先入座再领取救济");
    if (room.status === "playing") fail("请等本手结算后再领取救济");
    if (this.store.user(member.id).tokens !== 0) fail("筹码归零后才可领取救济");
  }
  private start(room: Room, id: string): void {
    if (room.hostId !== id) fail("只有房主可以开始发牌");
    if (room.status === "playing") fail("本手尚未结束");
    if (room.status === "ended") fail("这场牌局已结束，请创建新房间");
    const players = this.seats(room).filter((seat) => seat.stack > 0);
    if (players.length < 2) fail("至少需要两名有筹码的玩家");
    if (players.some((seat) => !seat.isBot && (!seat.ready || !seat.connected)))
      fail("请等待所有入座玩家连接并准备");
    const dealerSeat =
      room.dealerSeat === null
        ? players[0].seat
        : nextSeat(players, room.dealerSeat);
    const hand = createHand({
      id: room.handNumber + 1,
      players: players.map(({ id, name, seat, stack }) => ({
        id,
        name,
        seat,
        stack,
      })),
      dealerSeat,
      bigBlind: room.base,
    });
    room.handNumber++;
    room.dealerSeat = dealerSeat;
    room.hand = hand;
    room.status = "playing";
    room.message = "牌局进行中";
    this.updatePause(room);
    this.afterAction(room);
    this.changed(room);
  }
  private afterAction(room: Room): void {
    const hand = room.hand!;
    if (hand.complete) {
      this.store.settle(
        hand.players
          .filter((player) => !player.id.startsWith("bot:"))
          .map((player) => ({ id: player.id, tokens: player.stack })),
      );
      for (const bot of room.bots) {
        const player = hand.players.find((player) => player.id === bot.id);
        if (player) bot.stack = player.stack;
      }
      room.lastSettled = hand;
      room.status = "between";
      room.turnDeadline = null;
      room.botAt = null;
      room.pausedUntil = null;
      room.message = "本手已结算，可离座或领取救济；准备好后由房主开始下一手";
    } else this.scheduleTurn(room);
  }
  private scheduleTurn(room: Room): void {
    if (room.pausedUntil !== null) {
      room.turnDeadline = null;
      room.botAt = null;
      return;
    }
    room.turnDeadline = this.now() + 25000;
    const player = room.hand?.players.find(
      (player) => player.seat === room.hand?.turnSeat,
    );
    room.botAt =
      player && room.bots.some((bot) => bot.id === player.id)
        ? this.now() + randomInt(700, 1201)
        : null;
  }
  private updatePause(room: Room, reconnect = false): void {
    if (room.status !== "playing") {
      room.pausedUntil = null;
      return;
    }
    const deadlines = [...room.members.values()]
      .filter(
        (member) => member.seat !== null && member.disconnectedAt !== null,
      )
      .map((member) => member.disconnectedAt! + 30000);
    const wasPaused = room.pausedUntil !== null;
    room.pausedUntil = deadlines.length ? Math.min(...deadlines) : null;
    if (room.pausedUntil !== null) {
      room.turnDeadline = null;
      room.botAt = null;
      room.message = "有玩家断线，等待重连（最多 30 秒）";
    } else if (wasPaused || reconnect) {
      room.message = "玩家已重连，牌局继续";
      this.scheduleTurn(room);
    }
  }
  private leave(room: Room, id: string): void {
    const member = room.members.get(id);
    if (!member) return;
    if (member.seat !== null) {
      room.status = "ended";
      room.hand = room.lastSettled;
      room.turnDeadline = null;
      room.botAt = null;
      room.pausedUntil = null;
      room.message =
        "有玩家离开，牌局已结束；未结算筹码已退回，可离开后重新开局";
    }
    room.members.delete(id);
    this.membership.delete(id);
    this.relief.delete(id);
    if (room.hostId === id)
      room.hostId =
        [...room.members.keys()].find((other) => this.connected(other)) ??
        room.members.keys().next().value ??
        "";
    if (!room.members.size) this.rooms.delete(room.code);
    else {
      this.updatePause(room);
      this.changed(room);
    }
    this.emit(id);
  }
  tick(): void {
    const now = this.now();
    for (const [id, challenge] of this.relief)
      if (challenge.expires <= now) this.relief.delete(id);
    for (const room of [...this.rooms.values()]) {
      for (const member of [...room.members.values()])
        if (
          member.disconnectedAt !== null &&
          now >= member.disconnectedAt + 30000
        )
          this.leave(room, member.id);
      if (
        !this.rooms.has(room.code) ||
        room.status !== "playing" ||
        room.pausedUntil !== null ||
        !room.hand
      )
        continue;
      const player = room.hand.players.find(
        (player) => player.seat === room.hand!.turnSeat,
      );
      if (!player) continue;
      const bot = room.bots.find((bot) => bot.id === player.id);
      try {
        let action: Action | null = null;
        if (bot && room.botAt !== null && now >= room.botAt)
          action = chooseBotAction(
            room.hand,
            bot.id,
            bot.difficulty,
            bot.personality,
          );
        else if (!bot && room.turnDeadline !== null && now >= room.turnDeadline)
          action = legalActions(room.hand, player.id)?.canCheck
            ? { type: "check" }
            : { type: "fold" };
        if (action) {
          act(room.hand, player.id, action);
          this.afterAction(room);
          this.changed(room);
        }
      } catch (error) {
        console.error(
          "牌局自动操作失败:",
          error instanceof Error ? error.message : "unknown",
        );
        this.leave(room, room.hostId);
      }
    }
  }
}
