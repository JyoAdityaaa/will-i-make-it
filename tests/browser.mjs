// Uses the three built sites in Chrome, as a visitor would. A fixed script stands in for the
// AI model, so no key is needed and nothing leaves this computer.
// The past times come from the built files, so the counts are read from the page, not fixed here.
// Usage: npm run build && node tests/browser.mjs [screenshot folder]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const SITES = JSON.parse(readFileSync(new URL("../sites.config.json", import.meta.url), "utf8")).local;
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const TRAIN = "17261"; // Guntur to Markapur Road at about 4:30 PM

// The scripted model ------------------------------------------------------------------
const call = (name, args = {}) => ({ name, args });
/** The next step of each agent, from the tools it has already used in this run. */
const SCRIPT = {
  trip_guide(used, text) {
    if (/hold/i.test(text)) {
      if (!used.length) return call("website_get_trip");
      if (used.length > 1) return used.at(-1).content;
      const { trip } = JSON.parse(used[0].content).result ?? JSON.parse(used[0].content);
      return call("demo_bus_stand", { request: `Hold 2 seats, bus ${trip.busId}, Markapur Road to Srisailam, ${trip.busDate}` });
    }
    if (/switch/i.test(text)) {
      return used.length ? used.at(-1).content : call("trip_checker", { request: "Use the safer trip" });
    }
    return [call("website_get_trip"),
      call("website_find_route", { from: "guntur", to: "srishailam" }),
      call("demo_railway_records", { request: "How late does the 4:30 PM train from Guntur usually reach Markapur Road?" }),
      call("demo_bus_stand", { request: "When do buses leave Markapur Road for Srisailam after 6 PM?" }),
      call("trip_checker", { request: "Check Guntur to Srisailam, the 4:30 PM train and the 7:15 PM bus, for 2 people" }),
    ][used.length] ?? used.at(-1).content;
  },
  trip_checker: (used, text) => (/safer/i.test(text)
    ? [call("website_use_safer_trip")]
    : [call("website_get_trip"), call("website_check_trip", { from: "Guntur", to: "Srisailam", train: "16:30", bus: "19:15", seats: 2 })]
  )[used.length] ?? used.at(-1).content,
  rail_records: (used) => [call("website_find_trains", { at: "Markapur Road", from: "Guntur" }),
    call("website_get_past_arrivals", { at: "Markapur Road", train: TRAIN })][used.length] ?? used.at(-1).content,
  bus_desk: (used, text) => (/hold/i.test(text)
    ? [call("website_hold_seats", { station: "Markapur Road", to: "Srisailam", bus: /bus (\S+?),/.exec(text)?.[1], date: /(\d{4}-\d\d-\d\d)/.exec(text)?.[1], seats: 2 })]
    : [call("website_find_buses", { station: "Markapur Road", to: "Srisailam", after: "18:00" })])[used.length] ?? used.at(-1).content,
};
const WHO = [["You are the trip guide", "trip_guide"], ["You check and change the trip", "trip_checker"],
  ["You are the records desk", "rail_records"], ["You are the desk of Bus Records", "bus_desk"]];
const requests = [];
const MODEL = "test-model";

const router = createServer(async (request, response) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  if (request.method === "OPTIONS") return response.writeHead(204, cors).end();
  if (!request.url.endsWith("/chat/completions")) {
    return response.writeHead(200, { ...cors, "content-type": "application/json" })
      .end(JSON.stringify({ data: [{ id: MODEL }] }));
  }
  let text = "";
  for await (const part of request) text += part;
  const body = JSON.parse(text);
  requests.push(body);
  const system = body.messages.filter(({ role }) => role === "system").map(({ content }) => content).join("\n");
  const agent = WHO.find(([words]) => system.includes(words))[1];
  const lastUser = body.messages.findLastIndex(({ role }) => role === "user");
  const used = body.messages.slice(lastUser).filter(({ role }) => role === "tool");
  const next = SCRIPT[agent](used, JSON.stringify(body.messages[lastUser].content));
  const message = typeof next === "string" ? { content: next }
    : { tool_calls: [{ index: 0, id: `call_${requests.length}`, type: "function",
      function: { name: next.name, arguments: JSON.stringify(next.args) } }] };
  const chunk = (delta, reason = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`;
  response.writeHead(200, { ...cors, "content-type": "text/event-stream" });
  response.end(chunk({ role: "assistant", ...message }) + chunk({}, message.tool_calls ? "tool_calls" : "stop") + "data: [DONE]\n\n");
});
// The address of a model on this computer, which the page's security policy allows.
await new Promise((resolve) => router.listen(11434, "127.0.0.1", resolve));

// Set up --------------------------------------------------------------------------------
const server = spawn(process.execPath, [fileURLToPath(new URL("../tools/serve.mjs", import.meta.url))], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve) => {
  let seen = "";
  server.stdout.on("data", (data) => {
    seen += data;
    if (seen.trim().split("\n").length === 3) resolve();
  });
});
// Set CHROME to use a browser from another place.
const chrome = [process.env.CHROME, "/usr/bin/google-chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((file) => file && existsSync(file));
if (!chrome) throw new Error("No Chrome found. Set CHROME to its full path.");
const browser = await chromium.launch({ timeout: 30000, executablePath: chrome, args: process.platform === "linux" ? ["--no-sandbox"] : [] });

async function visit(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(8000);
  const partnerCalls = [];
  const problems = [];
  context.on("request", (request) => {
    if ([SITES.railway, SITES.bus].some((site) => request.url().startsWith(site))) partnerCalls.push(request.url());
  });
  context.on("console", (message) => {
    if (message.type() === "error" && !/agent-manifest\.json|favicon\.ico/.test(message.text() + message.location().url)) problems.push(`${message.text()} ${message.location().url}`);
  });
  context.on("weberror", (error) => problems.push(error.error().message));
  const page = await context.newPage();
  await page.goto(SITES.main);
  await page.locator(".chip").first().waitFor();
  Object.assign(context, { problems });
  return { context, page, partnerCalls, problems };
}
const shot = (page, name, options) => shots && page.screenshot({ path: `${shots}/${name}.png`, ...options });
const tests = [];
const test = (name, run) => tests.push([name, run]);

/** End a test: nothing may have gone wrong in the console. */
async function done(context) {
  assert.deepEqual(context.problems, [], "no errors in the console");
  await context.close();
}

const allowBoth = async (page) => {
  await page.locator(".permission").getByRole("button", { name: "Allow" }).click();
  await page.locator(".permission").getByRole("button", { name: "Allow" }).click();
  await page.locator(".verdict").waitFor();
};

async function type(page, from, to) {
  await page.getByLabel("Train from").fill(from);
  await page.getByLabel("Going to, by bus").fill(to);
  await page.keyboard.press("Enter");
}

/** Guntur to Srisailam with the 4:30 PM train and the 7:15 PM bus, a trip with a real risk. */
async function riskyTrip(page) {
  await type(page, "guntur", "srishailam");
  await page.getByRole("button", { name: "Check my trip" }).click();
  await allowBoth(page);
  await page.locator('[name="train"]').selectOption(TRAIN);
  const bus = await page.locator('[name="bus"] option', { hasText: "7:15 PM" }).first().getAttribute("value");
  await page.locator('[name="bus"]').selectOption(bus);
  await page.locator(".verdict").waitFor();
}
/** The days caught and counted, as the page says them. */
const counts = async (page) => /on (\d+) of (\d+)/.exec(await page.locator(".lead").innerText()).slice(1).map(Number);

// Tests ---------------------------------------------------------------------------------
test("any two places: the form asks each partner's permission, then counts real days", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await page.waitForFunction(() => !document.querySelector("#assistant-status").textContent.startsWith("Connecting"));
  assert.equal(await page.locator("#card").isVisible(), false, "the seat extra waits for an answer");
  await shot(page, "1-start");
  await page.getByRole("button", { name: "Check my trip" }).click();
  await page.getByText("Choose the station you start from").waitFor();
  await page.getByLabel("Train from").fill("gunt");
  await page.getByRole("option", { name: /Guntur Junction/ }).waitFor();
  await shot(page, "2-typing");
  await type(page, "guntur", "srishailam");
  assert.equal(await page.getByLabel("Going to, by bus").inputValue(), "Srisailam", "another spelling is understood");
  assert.match(await page.locator('[name="change"] option:checked').innerText(), /Markapur Road/);
  await page.getByRole("button", { name: "Check my trip" }).click();
  await page.getByRole("heading", { name: "Ask Rail Records?" }).waitFor();
  assert.deepEqual(partnerCalls, [], "no partner is contacted before permission");
  await shot(page, "3-permission");
  await page.getByRole("button", { name: "Not now" }).click();
  assert.match(await page.locator("#answer").innerText(), /can't check this trip/);
  assert.deepEqual(partnerCalls, []);
  await page.getByRole("button", { name: "Check my trip" }).click();
  await allowBoth(page);
  await page.locator('[name="train"]').selectOption(TRAIN);
  await page.locator('[name="bus"]').selectOption(await page.locator('[name="bus"] option', { hasText: "7:15 PM" }).first().getAttribute("value"));
  assert.equal(partnerCalls.length, 2, "one file from each partner, and none again for another train");
  const [caught, counted] = await counts(page);
  assert.ok(counted >= 30, `${counted} days`);
  assert.equal(await page.locator(".day").count(), counted);
  assert.equal(await page.locator(".day.caught").count(), caught);
  await shot(page, "4-answer", { fullPage: true });
  // With less time needed, more days work.
  await page.locator('[name="changeMinutes"]').focus();
  await page.keyboard.press("Home");
  await page.waitForFunction((before) => !document.querySelector(".lead").textContent.includes(`on ${before} of`), caught);
  assert.ok((await counts(page))[0] > caught);
  // Another place, with no new question.
  await type(page, "secunderabad", "tirumala");
  await page.locator(".verdict").waitFor();
  assert.match(await page.locator(".legs").innerText(), /Tirumala/);
  assert.equal(partnerCalls.length, 4);
  await done(context);
});

test("an example chip works, and a route with no direct way says so", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await page.getByRole("button", { name: /Visakhapatnam Junction to Araku/ }).click();
  await allowBoth(page);
  assert.match(await page.locator(".legs").innerText(), /Araku/);
  await type(page, "Hyderabad Deccan", "Mahanandi");
  await page.getByText("I have no direct train from Hyderabad Deccan").waitFor();
  await done(context);
});

test("the safer trip is used and a practice hold is made in the bus site's own window", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await riskyTrip(page);
  await page.getByRole("button", { name: "Use this trip" }).click();
  await page.waitForFunction(() => document.querySelector(".verdict")?.textContent === "Safe");
  const [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Hold 2 seats" }).click()]);
  await popup.getByLabel("Name for the hold").fill("Test Person");
  await shot(popup, "5-hold-window");
  await popup.getByRole("button", { name: "Hold 2 seats" }).click();
  const reference = await popup.locator(".reference").innerText();
  assert.match(reference, /^DB-[A-Z0-9]{4}$/);
  await page.locator("#card .reference").waitFor();
  assert.equal(await page.locator("#card .reference").innerText(), reference);
  assert.doesNotMatch(await page.locator("body").innerText(), /Test Person/);
  await popup.close();
  const stand = await context.newPage();
  await stand.goto(SITES.bus);
  await stand.getByText(reference).waitFor();
  assert.match(await stand.locator("#holds").innerText(), /2 seats, for Test Person/);
  await shot(stand, "6-bus-site", { fullPage: true });
  await stand.getByRole("button", { name: /Remove practice hold/ }).click();
  await stand.getByText("No holds in this browser").waitFor();
  await done(context);
});

test("closing the hold window never shows a hold", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await riskyTrip(page);
  const [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Hold 2 seats" }).click()]);
  await popup.getByRole("button", { name: "Don't hold" }).waitFor();
  await popup.close();
  await page.getByText("I can't confirm the hold").waitFor();
  assert.equal(await page.locator("#card .reference").count(), 0);
  await done(context);
});

test("a partner that is down gives no result", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await context.route(`${SITES.bus}/data/*.json`, (route) => route.abort());
  await type(page, "guntur", "srisailam");
  await page.getByRole("button", { name: "Check my trip" }).click();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.getByText("Bus Records didn't answer").waitFor();
  problems.length = 0; // the blocked file is logged on purpose
  await done(context);
});

test("the record sites show any station", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await page.goto(`${SITES.railway}/?at=TPTY`);
  await page.getByRole("heading", { name: "Trains arriving at Tirupati" }).waitFor();
  await page.getByLabel("Station").fill("nandyal");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: /Trains arriving at Nandyal/ }).waitFor();
  await shot(page, "7-railway-site", { fullPage: true });
  await page.goto(`${SITES.bus}/?at=TPTY`);
  await page.getByLabel("Going to (optional)").fill("tirumala");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Buses near Tirupati station to Tirumala" }).waitFor();
  await done(context);
});

test("in chat, four agents on three sites check, switch and hold", async () => {
  const { context, page, partnerCalls, problems } = await visit();
  await page.locator("#ns-key").waitFor({ state: "attached" });
  await page.evaluate(() => { for (const part of document.querySelectorAll("#agent-app details")) part.open = true; });
  await page.locator("#ns-key").fill("sk-test-fake-key-for-tests");
  await page.locator("#ns-router").fill("http://localhost:11434/v1");
  await page.locator("#ns-model").fill(MODEL);
  await page.locator("#ns-apply").click();
  await page.getByText("Tell me where you start").waitFor();
  const say = async (text) => {
    await page.locator("#ns-input").fill(text);
    await page.locator("#ns-send").click();
  };
  const allow = async (name) => {
    const card = page.locator(".ns-consent", { hasText: name }).last();
    await card.getByRole("button", { name: "Allow", exact: true }).click();
  };
  await say("I'm taking the 4:30 PM train from Guntur tomorrow, then the 7:15 PM bus to Srisailam, two of us. Will I make it?");
  await page.locator(".ns-consent", { hasText: "Rail Records" }).waitFor();
  assert.deepEqual(partnerCalls.filter((url) => !url.endsWith("favicon.svg")), [], "nothing is sent before Allow");
  await page.locator("#agent-app").scrollIntoViewIfNeeded();
  await shot(page, "7-chat-permission");
  await allow("Rail Records");
  await allow("Bus Records");
  await page.locator(".verdict").waitFor();
  const [caught] = await counts(page);
  await page.locator("#ns-msgs").getByText(new RegExp(`daysCaught\\D*${caught}\\D`)).last().waitFor();
  const agents = new Set(requests.map(({ messages }) => WHO.find(([words]) => JSON.stringify(messages[0]).includes(words))[1]));
  assert.equal(agents.size, 4);
  await say("Yes, switch.");
  await page.waitForFunction(() => document.querySelector(".verdict")?.textContent === "Safe");
  await page.waitForFunction(() => !document.querySelector("#ns-send").disabled);
  await say("Hold the seats");
  await allow("Bus Records");
  const [popup] = await Promise.all([context.waitForEvent("page"),
    page.locator("#agent-app, dialog").getByRole("button", { name: /^Open/ }).last().click()]);
  await popup.getByLabel("Name for the hold").fill("Secret Name");
  await shot(popup, "8-chat-hold-window");
  await popup.getByRole("button", { name: "Hold 2 seats" }).click();
  await page.locator("#card .reference").waitFor();
  await page.waitForTimeout(500);
  const reference = await page.locator("#card .reference").innerText();
  assert.match(await page.locator("#ns-msgs").innerText(), new RegExp(reference));
  assert.doesNotMatch(JSON.stringify(requests), /Secret Name/, "the name never reaches the AI");
  assert.ok(requests.every((body) => !/"days":\{|2026-1[0-2]-\d\d\W+\d\d:\d\d/.test(JSON.stringify(body).replaceAll("\\", ""))), "single past days never reach the AI");
  assert.ok(partnerCalls.every((url) => !url.includes("sk-test")));
  await shot(page, "9-chat-done", { fullPage: true });
  await done(context);
});

test("phone width shows no sideways scroll on any site", async () => {
  const { context, page, partnerCalls, problems } = await visit({ width: 375, height: 800 });
  await riskyTrip(page);
  await shot(page, "10-phone", { fullPage: true });
  for (const url of [null, SITES.railway, SITES.bus]) {
    if (url) await page.goto(url);
    await page.waitForLoadState("networkidle");
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(extra <= 0, `${url || "main"} is ${extra}px too wide`);
  }
  await done(context);
});

const only = process.env.ONLY;
let failed = 0;
const waiting = tests.filter(([name]) => !only || name.includes(only));
/** Tests don't share a browser context, so three can run at once. */
async function lane() {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [name, run] = next;
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${name}\n${error.stack}`);
    }
  }
}
await Promise.all([lane(), lane(), lane()]);
await browser.close();
server.kill();
router.close();
process.exit(failed ? 1 : 0);
