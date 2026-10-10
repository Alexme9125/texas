import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Store } from "../server/store.js";
import { RoomManager } from "../server/rooms.js";
import type { Action, Challenge } from "../shared/types.js";
import { createApp } from "../server/index.js";
import { WebSocket } from "ws";
import { once } from "node:events";

function setup() {
  const store = new Store(":memory:");
  let time = 1000;
  const rooms = new RoomManager(store, () => time);
  const users = [
    store.createSession(),
    store.createSession(),
    store.createSession(),
  ];
  const disconnects = users.map(({ user }) => rooms.connect(user.id, () => {}));
  const command = (
    index: number,
    type: string,
    payload: Record<string, unknown> = {},
    id = randomUUID(),
  ) => rooms.command(users[index].user.id, { id, type, payload });
  const view = (index = 0) => rooms.view(users[index].user.id)!;
  const create = (mode = "pvp", capacity = 3) => {
    assert.equal(
      command(0, "room.create", {
        mode,
        capacity,
        base: 100,
        difficulty: "gentle",
        personalities: [],
      }).ok,
      true,
    );
    return view().code;
  };
  const join = (index: number, code: string) =>
    assert.equal(command(index, "room.join", { code }).ok, true);
  const start = () => {
    for (const seat of view().seats)
      if (!seat.isBot) {
        const index = users.findIndex(({ user }) => user.id === seat.id);
        assert.equal(command(index, "room.ready", { ready: true }).ok, true);
      }
    assert.equal(command(0, "room.start").ok, true);
  };
  return {
    store,
    rooms,
    users,
    disconnects,
    command,
    view,
    create,
    join,
    start,
    advance: (ms: number) => {
      time += ms;
      rooms.tick();
    },
    elapse: (ms: number) => {
      time += ms;
    },
  };
}

test("session secrets restore persistent profiles and settlements are atomic", () => {
  const store = new Store(":memory:");
  const first = store.createSession();
  const second = store.createSession();
  assert.deepEqual(store.session(first.secret), first.user);
  assert.equal(store.session("bad"), null);
  assert.throws(() =>
    store.settle([
      { id: first.user.id, tokens: 1 },
      { id: "missing", tokens: 999 },
    ]),
  );
  assert.equal(store.user(first.user.id).tokens, 10000);
  store.settle([
    { id: first.user.id, tokens: 9500 },
    { id: second.user.id, tokens: 10500 },
  ]);
  assert.equal(store.session(first.secret)!.tokens, 9500);
  store.close();
});

test("new seats wait for the next hand; seated departure aborts without charging wallets", () => {
  const s = setup();
  const code = s.create();
  s.join(1, code);
  s.start();
  const initial = s.view();
  assert.equal(initial.status, "playing");
  s.join(2, code);
  assert.equal(s.view(2).seats.length, 3);
  assert.equal(
    s.view(2).hand!.players.some((player) => player.id === s.users[2].user.id),
    false,
  );
  assert.equal(s.command(2, "room.stand").ok, false);
  assert.equal(s.command(1, "room.leave").ok, true);
  assert.equal(s.view().status, "ended");
  assert.equal(s.view().hand, null);
  for (const { user } of s.users)
    assert.equal(s.store.user(user.id).tokens, 10000);
  assert.equal(s.command(0, "room.start").ok, false);
  s.store.close();
});

test("last socket pauses a live hand, reconnect resets deadline, timeout refunds and transfers host", () => {
  const s = setup();
  const code = s.create();
  s.join(1, code);
  s.start();
  const secondTab = s.rooms.connect(s.users[0].user.id, () => {});
  s.disconnects[0]();
  assert.equal(s.view().pausedUntil, null);
  secondTab();
  assert.equal(s.view().pausedUntil, 31000);
  assert.equal(s.view().turnDeadline, null);
  s.advance(20000);
  const reconnect = s.rooms.connect(s.users[0].user.id, () => {});
  assert.equal(s.view().pausedUntil, null);
  assert.equal(s.view().turnDeadline, 46000);
  reconnect();
  s.advance(30000);
  assert.equal(s.rooms.view(s.users[0].user.id), null);
  assert.equal(s.view(1).status, "ended");
  assert.equal(s.view(1).hostId, s.users[1].user.id);
  assert.equal(s.store.user(s.users[0].user.id).tokens, 10000);
  s.store.close();
});

test("spectator departure and timeout do not stop the active hand", () => {
  const s = setup();
  const code = s.create("pvp", 2);
  s.join(1, code);
  s.join(2, code);
  s.start();
  assert.equal(s.view(2).spectators[0].id, s.users[2].user.id);
  s.disconnects[2]();
  s.advance(30000);
  // The human turn expires while the spectator disconnect is removed, so the hand may settle normally.
  assert.notEqual(s.view().status, "ended");
  assert.equal(s.rooms.view(s.users[2].user.id), null);
  s.store.close();
});

test("reconnecting after the grace period cannot bypass a pending timeout tick", () => {
  const s = setup();
  const code = s.create();
  s.join(1, code);
  s.start();
  s.disconnects[0]();
  s.elapse(30000);
  s.rooms.connect(s.users[0].user.id, () => {});
  assert.equal(s.rooms.view(s.users[0].user.id), null);
  assert.equal(s.view(1).status, "ended");
  assert.equal(s.store.user(s.users[0].user.id).tokens, 10000);
  s.store.close();
});

test("completed hands settle human balances once, and the next dealer rotates", () => {
  const s = setup();
  const code = s.create("pvp", 2);
  s.join(1, code);
  s.start();
  const hand = s.view().hand!;
  const initialDealer = hand.dealerSeat;
  const player = hand.players.find((player) => player.seat === hand.turnSeat)!;
  const index = s.users.findIndex(({ user }) => user.id === player.id);
  const id = randomUUID();
  const payload = {
    handId: hand.id,
    revision: hand.revision,
    action: { type: "fold" } satisfies Action,
  };
  assert.equal(s.command(index, "hand.act", payload, id).ok, true);
  assert.equal(s.view().status, "between");
  const total = s.users
    .slice(0, 2)
    .reduce((sum, { user }) => sum + s.store.user(user.id).tokens, 0);
  assert.equal(total, 20000);
  const settled = s.users
    .slice(0, 2)
    .map(({ user }) => s.store.user(user.id).tokens);
  assert.equal(s.command(index, "hand.act", payload, id).ok, true);
  assert.deepEqual(
    s.users.slice(0, 2).map(({ user }) => s.store.user(user.id).tokens),
    settled,
  );
  assert.equal(s.command(0, "room.start").ok, true);
  assert.notEqual(s.view().hand!.dealerSeat, initialDealer);
  s.store.close();
});

test("relief is private, answer-specific, one-use, and cannot be requested during a hand", () => {
  const s = setup();
  s.create("pve", 2);
  s.store.settle([{ id: s.users[0].user.id, tokens: 0 }]);
  const result = s.command(0, "relief.question");
  assert.equal(result.ok, true);
  const challenge = (result as { data: Challenge }).data;
  assert.equal(challenge.amount, 2000);
  assert.equal("answer" in challenge, false);
  assert.equal(JSON.stringify(s.view()).includes(challenge.challengeId), false);
  const parts = challenge.prompt.split(" ");
  const a = Number(parts[0]);
  const b = Number(parts[2]);
  const answer = parts[1] === "+" ? a + b : parts[1] === "−" ? a - b : a * b;
  assert.equal(
    s.command(0, "relief.answer", {
      challengeId: challenge.challengeId,
      answer: answer + 1,
    }).ok,
    false,
  );
  assert.equal(
    s.command(0, "relief.answer", {
      challengeId: challenge.challengeId,
      answer,
    }).ok,
    false,
  );
  const next = s.command(0, "relief.question") as { ok: true; data: Challenge };
  const p = next.data.prompt.split(" ");
  const x = Number(p[0]);
  const y = Number(p[2]);
  const answer2 = p[1] === "+" ? x + y : p[1] === "−" ? x - y : x * y;
  assert.equal(
    s.command(0, "relief.answer", {
      challengeId: next.data.challengeId,
      answer: answer2,
    }).ok,
    true,
  );
  assert.equal(s.store.user(s.users[0].user.id).tokens, 2000);
  assert.equal(
    s.command(0, "relief.answer", {
      challengeId: next.data.challengeId,
      answer: answer2,
    }).ok,
    false,
  );
  s.start();
  assert.equal(s.command(0, "relief.question").ok, false);
  s.store.close();
});

test("practice rooms remain private and bot stacks use the configured base", () => {
  const s = setup();
  s.store.settle([{ id: s.users[0].user.id, tokens: 12345 }]);
  const code = s.create("pve", 3);
  assert.equal(s.command(1, "room.join", { code }).ok, false);
  assert.equal(s.view().seats[1].stack, 10000);
  assert.equal(
    s.command(0, "room.create", { mode: "pve", capacity: 2, base: 100 }).ok,
    false,
  );
  s.store.close();
});

test("HTTP cookies restore rooms, membership protects profile/reset, and WS rejects other origins", async () => {
  const app = createApp({ store: new Store(":memory:") });
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const address = app.server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const initial = await fetch(`${base}/api/session`);
    const setCookie = initial.headers.get("set-cookie")!;
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(setCookie.includes("SameSite=Strict"));
    const cookie = setCookie.split(";")[0];
    const session = (await initial.json()) as {
      user: { id: string; tokens: number };
    };
    const restored = await fetch(`${base}/api/session`, {
      headers: { Cookie: cookie },
    });
    assert.equal(
      ((await restored.json()) as typeof session).user.id,
      session.user.id,
    );
    const ws = new WebSocket(base.replace("http:", "ws:") + "/ws", {
      headers: { Cookie: cookie, Origin: base },
    });
    await once(ws, "open");
    const ack = new Promise<{ ok: boolean }>((resolve) =>
      ws.on("message", (data) => {
        const result = JSON.parse(data.toString()) as {
          type: string;
          ok: boolean;
        };
        if (result.type === "ack") resolve(result);
      }),
    );
    ws.send(
      JSON.stringify({
        id: "create-test",
        type: "room.create",
        payload: { mode: "pve", capacity: 2, base: 100, difficulty: "gentle" },
      }),
    );
    assert.equal((await ack).ok, true);
    const roomSession = await fetch(`${base}/api/session`, {
      headers: { Cookie: cookie },
    });
    assert.ok(((await roomSession.json()) as { room: unknown }).room);
    for (const [endpoint, method, payload] of [
      ["profile", "PATCH", { base: 1000 }],
      ["reset", "POST", { confirm: true }],
    ] as const) {
      const response = await fetch(`${base}/api/${endpoint}`, {
        method,
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 400);
    }
    const bad = new WebSocket(base.replace("http:", "ws:") + "/ws", {
      headers: { Cookie: cookie, Origin: "https://other.example" },
    });
    const failure = await new Promise<string>((resolve) =>
      bad.on("error", (error) => resolve(error.message)),
    );
    assert.match(failure, /403/);
    const rename = await fetch(`${base}/api/profile`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "  晚风  " }),
    });
    assert.equal(rename.status, 200);
    assert.equal(
      ((await rename.json()) as { user: { name: string } }).user.name,
      "晚风",
    );
    ws.terminate();
  } finally {
    await app.close();
  }
});
