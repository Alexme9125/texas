// Deterministic public-state fixture for visual comparison only.
// Real room commands and settlement are exercised separately against the server.
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const baseURL = process.env.QA_URL || "http://127.0.0.1:5173";
const out = "artifacts";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const names = ["你", "一川", "晚风", "见山", "初夏", "听澜", "北屿", "青禾"];
const stacks = [9700, 4600, 12300, 8400, 6200, 5100, 8800, 7900];
const contributions = [300, 300, 200, 300, 300, 400, 600, 0];
const user = { id: "visual-0", name: "你", tokens: 10000, base: 100 };
const seats = names.map((name, seat) => ({
  id: `visual-${seat}`,
  name,
  seat,
  stack: stacks[seat],
  ready: true,
  connected: true,
  isBot: false,
}));
function fixture(capacity = 8) {
  const used = seats.slice(0, capacity);
  return {
    code: "286519",
    mode: "pvp",
    capacity,
    base: 100,
    hostId: user.id,
    status: "playing",
    seats: used,
    spectators: [
      { id: "watch-1", name: "小满" },
      { id: "watch-2", name: "木木" },
    ],
    handNumber: 12,
    turnDeadline: Date.now() + 18000,
    pausedUntil: null,
    message: "",
    version: 1,
    hand: {
      id: 12,
      revision: 17,
      street: "flop",
      dealerSeat: capacity > 4 ? 4 : 0,
      sbSeat: capacity > 5 ? 5 : 1,
      bbSeat: capacity > 6 ? 6 : 0,
      turnSeat: 0,
      players: used.map((s) => ({
        id: s.id,
        seat: s.seat,
        stack: s.stack,
        cards:
          s.seat === 0
            ? [
                { rank: 13, suit: "s" },
                { rank: 12, suit: "s" },
              ]
            : null,
        folded: s.seat === 2 || s.seat === 7,
        allIn: false,
        streetBet: s.seat === 5 ? 100 : s.seat === 6 ? 300 : 0,
        contribution: contributions[s.seat],
        lastAction: "",
      })),
      board: [
        { rank: 12, suit: "h" },
        { rank: 7, suit: "c" },
        { rank: 2, suit: "d" },
      ],
      currentBet: 300,
      minRaise: 200,
      complete: false,
      pot: 2400,
      pots: [],
      winners: [],
      logs: [{ id: 1, text: "北屿 加注至 300" }],
      legal: {
        canCheck: false,
        callAmount: 300,
        canRaise: true,
        minRaiseTo: 500,
        maxRaiseTo: 9700,
        canAllIn: true,
      },
      myHandName: "一对",
    },
  };
}
const report = [];
try {
  for (const spec of [
    {
      name: "home-desktop-light",
      width: 1487,
      height: 1058,
      theme: "light",
      home: true,
    },
    {
      name: "home-desktop-dark",
      width: 1487,
      height: 1058,
      theme: "dark",
      home: true,
    },
    {
      name: "room-desktop-dark",
      width: 1487,
      height: 1059,
      theme: "dark",
      capacity: 8,
    },
    {
      name: "room-desktop-light",
      width: 1487,
      height: 1059,
      theme: "light",
      capacity: 8,
    },
    {
      name: "room-mobile-light",
      width: 390,
      height: 844,
      theme: "light",
      capacity: 8,
    },
    {
      name: "room-mobile-dark",
      width: 390,
      height: 844,
      theme: "dark",
      capacity: 8,
    },
    {
      name: "room-small-phone",
      width: 320,
      height: 640,
      theme: "light",
      capacity: 8,
    },
    {
      name: "room-tablet",
      width: 768,
      height: 1024,
      theme: "dark",
      capacity: 6,
    },
    {
      name: "room-landscape",
      width: 844,
      height: 390,
      theme: "dark",
      capacity: 2,
    },
    ...[3, 4, 5, 7].map((capacity) => ({
      name: `room-mobile-${capacity}-seats`,
      width: 390,
      height: 844,
      theme: "light",
      capacity,
    })),
  ]) {
    const page = await browser.newPage({
      viewport: { width: spec.width, height: spec.height },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(
      (theme) => localStorage.setItem("river-theme", theme),
      spec.theme,
    );
    const state = {
      type: "state",
      user,
      room: spec.home ? null : fixture(spec.capacity),
    };
    await page.route("**/api/session", (route) =>
      route.fulfill({ json: state }),
    );
    await page.routeWebSocket("**/ws", (ws) => ws.send(JSON.stringify(state)));
    await page.goto(baseURL);
    await page
      .locator(spec.home ? ".home-modes" : ".community-cards")
      .waitFor();
    await page.waitForTimeout(900);
    const geometry = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      actions: [...document.querySelectorAll(".action-buttons button")].map(
        (e) => e.getBoundingClientRect().toJSON(),
      ),
      backs: [...document.querySelectorAll(".seat-cards .card-back")].map(
        (e) => ({
          rect: e.getBoundingClientRect().toJSON(),
          styles: {
            opacity: getComputedStyle(e).opacity,
            display: getComputedStyle(e).display,
            visibility: getComputedStyle(e).visibility,
            contentVisibility: getComputedStyle(e).contentVisibility,
            clip: getComputedStyle(e).clip,
            scale: getComputedStyle(e).scale,
            zIndex: getComputedStyle(e).zIndex,
          },
          parent: e.parentElement.outerHTML.slice(0, 80),
        }),
      ),
      seats: [...document.querySelectorAll(".seat-info")].map((e) =>
        e.getBoundingClientRect().toJSON(),
      ),
      oversized: [...document.querySelectorAll("body *")]
        .filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5)
        .map((e) => ({
          tag: e.tagName,
          cls: e.className,
          width: e.getBoundingClientRect().width,
          right: e.getBoundingClientRect().right,
        }))
        .slice(0, 15),
    }));
    assert.equal(geometry.overflow, false, `${spec.name}: horizontal overflow`);
    assert.deepEqual(errors, [], `${spec.name}: page errors`);
    await page.screenshot({
      path: `${out}/${spec.name}.png`,
      fullPage: true,
      animations: "disabled",
    });
    report.push({ ...spec, ...geometry, errors });
    await page.close();
  }
  await writeFile(
    `${out}/visual-geometry.json`,
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      report.map(({ name, overflow, errors }) => ({ name, overflow, errors })),
    ),
  );
} finally {
  await browser.close();
}
