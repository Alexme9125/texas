import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

// Uses separate real cookie jars and the real WebSocket server. No mocked actions.
const url = process.env.QA_URL || "http://127.0.0.1:5173";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
await mkdir("artifacts", { recursive: true });
const checks = [],
  errors = [];
async function player(width = 390, height = 844) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const result = { context, page, state: null };
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", async (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
    else if (/\/api\/(profile|reset)$/.test(r.url())) {
      const data = await r.json();
      if (result.state) result.state = { ...result.state, user: data.user };
    }
  });
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      const m = JSON.parse(String(payload));
      if (m.type === "state") result.state = m;
    }),
  );
  await page.goto(url);
  await page.waitForFunction(
    () => !document.querySelector(".start-practice")?.disabled,
  );
  await state(result, (s) => !!s?.user);
  return result;
}
async function state(p, predicate) {
  const until = Date.now() + 8000;
  while (!predicate(p.state)) {
    assert(Date.now() < until, `State timed out: ${JSON.stringify(p.state)}`);
    await p.page.waitForTimeout(30);
  }
  return p.state;
}
const click = (p, name) =>
  p.page.getByRole("button", { name, exact: true }).click();
async function reset(p, complete = true) {
  await click(p, "重置 Tokens");
  await p.page
    .getByRole("heading", { name: "臭牌篓子来重置Token啦？", exact: true })
    .waitFor();
  await click(p, "确认");
  await p.page
    .getByRole("heading", { name: "这么说你承认你是臭牌篓子喽？", exact: true })
    .waitFor();
  await click(p, complete ? "我就是臭牌篓子，给我重置吧" : "我不是臭牌篓子！");
  await p.page.locator("dialog").waitFor({ state: "hidden" });
}
async function leave(p) {
  await click(p, "设置与更多操作");
  await p.page
    .locator("dialog")
    .getByRole("button", { name: "离开房间", exact: true })
    .click();
  await p.page
    .locator("dialog")
    .getByRole("button", { name: "离开房间", exact: true })
    .click();
  await state(p, (s) => !s.room);
}
async function create(p, capacity) {
  await click(p, "创建房间");
  await p.page.locator("#room-size").selectOption(String(capacity));
  await click(p, "创建牌桌");
  await state(p, (s) => !!s.room);
  return p.state.room.code;
}
async function join(p, code) {
  await p.page.locator("#room-code-input").fill(code);
  await click(p, "加入");
  await state(p, (s) => s.room?.code === code);
}
async function noOverflow(p, label) {
  assert.equal(
    await p.page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    label,
  );
}
try {
  const a = await player();
  await noOverflow(a, "mobile home");
  await a.page.screenshot({
    path: "artifacts/home-mobile-light.png",
    fullPage: true,
    animations: "disabled",
  });
  await click(a, "切换深色模式");
  await click(a, "切换现代牌面字体");
  await a.page.reload();
  await a.page.waitForFunction(
    () => !document.querySelector(".start-practice")?.disabled,
  );
  assert.equal(await a.page.locator("html").getAttribute("data-theme"), "dark");
  assert.equal(
    await a.page.locator("html").getAttribute("data-card-font"),
    "modern",
  );
  await a.page.screenshot({
    path: "artifacts/home-mobile-dark.png",
    fullPage: true,
    animations: "disabled",
  });
  await a.page.getByRole("button", { name: "1K", exact: true }).click();
  await state(a, (s) => s.user.base === 1000);
  assert.equal(a.state.user.tokens, 10000);
  await click(a, "重置 Tokens");
  await click(a, "取消");
  assert.equal(a.state.user.tokens, 10000);
  await reset(a, false);
  assert.equal(a.state.user.tokens, 10000);
  await reset(a);
  await state(a, (s) => s.user.tokens === 100000);
  await click(a, "100");
  await state(a, (s) => s.user.base === 100);
  await reset(a);
  await state(a, (s) => s.user.tokens === 10000);
  checks.push(
    "Theme/font persist; base changes preserve balance; both reset cancellations and exact two-step reset work",
  );
  for (const width of [320, 375, 768, 1440]) {
    await a.page.setViewportSize({ width, height: 900 });
    await noOverflow(a, `home width ${width}`);
  }
  await a.page.setViewportSize({ width: 390, height: 844 });
  const b = await player(),
    c = await player(1440, 1024);
  const code = await create(a, 2);
  await join(b, code);
  await join(c, code);
  assert.equal(c.state.room.seats.length, 2);
  assert.equal(c.state.room.spectators.length, 1);
  await c.page.getByText("你正在旁观", { exact: true }).waitFor();
  await click(b, "我准备好了");
  await click(a, "开始发牌");
  await state(a, (s) => s.room.status === "playing");
  await state(c, (s) => !!s.room.hand);
  assert(c.state.room.hand.players.every((p) => p.cards === null));
  assert.equal(await c.page.locator(".seat .card-front").count(), 0);
  checks.push(
    "Room code joins independent accounts; full table becomes spectator; opponents and spectators receive no private cards",
  );
  let actor =
    a.state.room.hand.turnSeat ===
    a.state.room.seats.find((s) => s.id === a.state.user.id).seat
      ? a
      : b;
  await state(actor, (s) => !!s.room.hand.legal);
  await actor.page.waitForFunction(
    (min) => {
      const input = document.querySelector("#bet-amount");
      return input && !input.disabled && Number(input.value) === min;
    },
    Math.min(
      actor.state.room.hand.legal.minRaiseTo,
      actor.state.room.hand.legal.maxRaiseTo,
    ),
  );
  const initial = Number(await actor.page.locator("#bet-amount").inputValue());
  await click(actor, "+50");
  assert.equal(
    Number(await actor.page.locator("#bet-amount").inputValue()),
    initial + 50,
  );
  await click(actor, "+100");
  assert.equal(
    Number(await actor.page.locator("#bet-amount").inputValue()),
    initial + 150,
  );
  await actor.page.locator("#bet-amount").fill("1");
  assert.equal(await actor.page.locator(".raise-button").isDisabled(), true);
  await actor.page.locator(".bet-slider").fill("500");
  assert.equal(await actor.page.locator("#bet-amount").inputValue(), "500");
  checks.push("Quick +50/+100, numeric validation and slider stay in sync");
  let loser;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt) {
      await click(b, "我准备好了");
      await click(a, "下一手");
      await state(a, (s) => s.room.status === "playing");
      actor =
        a.state.room.hand.turnSeat ===
        a.state.room.seats.find((s) => s.id === a.state.user.id).seat
          ? a
          : b;
    }
    await state(actor, (s) => !!s.room.hand.legal);
    await click(actor, "全押");
    await actor.page.locator(".raise-button").click();
    await click(actor, "确认全押");
    const other = actor === a ? b : a;
    await state(other, (s) => !!s.room.hand.legal);
    await other.page.locator(".call-button").click();
    await click(other, "确认全押");
    await state(a, (s) => s.room.status === "between");
    await state(b, (s) => s.room.status === "between");
    assert.equal(a.state.user.tokens + b.state.user.tokens, 20000);
    loser = [a, b].find((p) => p.state.user.tokens === 0);
    if (loser) break;
  }
  assert(loser, "Expected a non-tied showdown in eight attempts");
  await loser.page.locator('.seat.is-self .seat-info').click();
  assert.equal(await loser.page.locator('.inspect-cards .card-front').count(), 2);
  await click(loser, '关闭对话框');
  await loser.page.screenshot({
    path: "artifacts/bust-settlement-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await click(loser, "领取救济");
  await loser.page.locator(".math-question").waitFor();
  const prompt = await loser.page.locator(".math-question").innerText();
  const nums = prompt.match(/\d+/g).map(Number);
  const answer = prompt.includes("+")
    ? nums[0] + nums[1]
    : /[×*]/.test(prompt)
      ? nums[0] * nums[1]
      : nums[0] - nums[1];
  await loser.page.locator("#math-answer").fill(String(answer));
  await click(loser, "提交答案");
  await state(loser, (s) => s.user.tokens === 2000);
  checks.push(
    "Real all-in showdown conserves 20K; busted player solves server-issued arithmetic and receives 20 BB",
  );
  await click(b, "站起旁观");
  await state(b, (s) => s.room.spectators.some((x) => x.id === s.user.id));
  await click(c, "找个空位坐下");
  await state(c, (s) => s.room.seats.some((x) => x.id === s.user.id));
  await click(c, "我准备好了");
  await click(a, "下一手");
  await state(a, (s) => s.room.status === "playing");
  await leave(b);
  assert.equal(a.state.room.status, "playing");
  await leave(c);
  await state(a, (s) => s.room.status === "ended");
  checks.push(
    "Between-hand standing and spectator seating work; spectator exit preserves the game; seated exit ends the game",
  );
  await leave(a);
  await a.page.getByRole("button", { name: "8", exact: true }).click();
  await click(a, "凌厉");
  await a.page.getByLabel("听澜的人格").selectOption("aggressive");
  await click(a, "开始练习");
  await state(a, (s) => s.room?.status === "playing");
  assert.equal(a.state.room.seats.length, 8);
  assert.equal(a.state.room.seats[1].difficulty, "sharp");
  assert.equal(a.state.room.seats[1].personality, "aggressive");
  await noOverflow(a, "eight-seat mobile PVE");
  await a.page.screenshot({
    path: "artifacts/pve-eight-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  checks.push(
    "Eight-player PVE uses selected difficulty and per-bot personality",
  );
  assert.deepEqual(errors, []);
  await leave(a);
  await writeFile(
    "artifacts/browser-checks.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors }));
} finally {
  await browser.close();
}
