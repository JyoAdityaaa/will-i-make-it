// Uses the three built sites in Chrome, as a visitor would. A fixed script stands in for the
// AI model, so no key is needed and nothing leaves this computer.
// Usage: npm run build && node tests/browser.mjs [screenshot folder]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const SITES = JSON.parse(readFileSync(new URL("../sites.config.json", import.meta.url), "utf8")).local;
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(Date.now() + 864e5);

// The scripted model ------------------------------------------------------------------
const call = (name, args = {}) => ({ name, args });
/** The next step of each agent, from the tools it has already used in this run. */
const SCRIPT = {
  trip_guide(used, text) {
    if (/hold/i.test(text)) {
      if (!used.length) return call("website_get_trip");
      if (used.length === 1) return call("demo_bus_stand", { request: `Hold 2 seats on the 4:30 PM bus on ${tomorrow}` });
      return used.at(-1).content;
    }
    if (/switch/i.test(text)) {
      return used.length ? used.at(-1).content : call("trip_checker", { request: "Change to the 1:00 PM train and the 4:30 PM bus" });
    }
    return [call("website_get_trip"),
      call("demo_railway_records", { request: "Past arrivals of the 4:30 PM train" }),
      call("demo_bus_stand", { request: "Past departures of the 7:15 PM bus" }),
      call("trip_checker", { request: "Check the 4:30 PM train and the 7:15 PM bus for 2 people" }),
    ][used.length] ?? used.at(-1).content;
  },
  trip_checker: (used, text) => (/change/i.test(text)
    ? [call("website_set_trip", { train: "afternoon-train", bus: "afternoon-bus" })]
    : [call("website_get_trip"), call("website_check_trip", { train: "evening-train", bus: "last-bus", seats: 2 })]
  )[used.length] ?? used.at(-1).content,
  rail_records: (used) => [call("website_find_trains"), call("website_get_past_arrivals", { train: "evening-train" })][used.length] ?? used.at(-1).content,
  bus_desk: (used, text) => [call("website_find_buses"), /hold/i.test(text)
    ? call("website_hold_seats", { bus: "afternoon-bus", date: tomorrow, seats: 2 })
    : call("website_get_past_departures", { bus: "last-bus" })][used.length] ?? used.at(-1).content,
};
const WHO = [["You are the trip guide", "trip_guide"], ["You check and change the trip", "trip_checker"],
  ["You are the records desk", "rail_records"], ["You are the desk of Demo Bus Stand", "bus_desk"]];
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
const server = spawn(process.execPath, [new URL("../tools/serve.mjs", import.meta.url).pathname], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve) => {
  let seen = "";
  server.stdout.on("data", (data) => {
    seen += data;
    if (seen.trim().split("\n").length === 3) resolve();
  });
});
const browser = await chromium.launch({ timeout: 30000, executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const problems = [];
let partnerCalls = [];

async function visit(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(8000);
  partnerCalls = [];
  context.on("request", (request) => {
    if ([SITES.railway, SITES.bus].some((site) => request.url().startsWith(site))) partnerCalls.push(request.url());
  });
  context.on("console", (message) => {
    if (message.type() === "error" && !/agent-manifest\.json|favicon\.ico/.test(message.text() + message.location().url)) problems.push(`${message.text()} ${message.location().url}`);
  });
  context.on("weberror", (error) => problems.push(error.error().message));
  const page = await context.newPage();
  await page.goto(SITES.main);
  await page.locator("#trip-form option").first().waitFor({ state: "attached" });
  return { context, page };
}
const shot = (page, name, options) => shots && page.screenshot({ path: `${shots}/${name}.png`, ...options });
const tests = [];
const test = (name, run) => tests.push([name, run]);

async function checkWithForm(page) {
  await page.getByRole("button", { name: "Check my trip" }).click();
  await page.locator(".permission").getByRole("button", { name: "Allow" }).click();
  await page.locator(".permission").getByRole("button", { name: "Allow" }).click();
  await page.locator(".verdict").waitFor();
}

// Tests ---------------------------------------------------------------------------------
test("the form asks each partner's permission, then answers 7 of 10 with a safer trip", async () => {
  const { context, page } = await visit();
  await page.waitForFunction(() => !document.querySelector("#assistant-status").textContent.startsWith("Connecting"));
  assert.equal(await page.locator("#card").isVisible(), false, "the seat extra waits for an answer");
  await shot(page, "1-start");
  await page.getByRole("button", { name: "Check my trip" }).click();
  await page.getByRole("heading", { name: "Ask Demo Railway Records?" }).waitFor();
  assert.deepEqual(partnerCalls, [], "no partner is contacted before permission");
  await shot(page, "2-permission");
  await page.getByRole("button", { name: "Not now" }).click();
  assert.match(await page.locator("#answer").innerText(), /can't check this trip/);
  assert.deepEqual(partnerCalls, []);
  await checkWithForm(page);
  assert.equal(await page.locator(".verdict").innerText(), "Risky");
  assert.match(await page.locator(".lead").innerText(), /7 of the last 10/);
  assert.equal(await page.locator(".day.missed").count(), 3);
  assert.match(await page.locator(".safer").innerText(), /1:00 PM train[\s\S]*10 of 10/);
  await shot(page, "3-answer", { fullPage: true });
  // The change slider.
  await page.locator('[name="changeMinutes"]').focus();
  for (const step of ["ArrowRight", "ArrowRight"]) await page.keyboard.press(step);
  await page.getByText("5 of the last 10").waitFor();
  assert.equal(await page.locator(".verdict").innerText(), "Don't plan on it");
  // Too few records.
  await page.locator('[name="bus"]').selectOption("new-bus");
  await page.getByText("only 4 past days").waitFor();
  await context.close();
});

test("the safer trip is used and held in the bus site's own window", async () => {
  const { context, page } = await visit();
  await checkWithForm(page);
  await page.getByRole("button", { name: "Use this trip" }).click();
  await page.getByText("10 of the last 10").waitFor();
  assert.equal(await page.locator(".verdict").innerText(), "Safe");
  const [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Hold 2 seats" }).click()]);
  await popup.getByLabel("Name for the hold").fill("Test Person");
  await shot(popup, "4-hold-window");
  await popup.getByRole("button", { name: "Hold 2 seats" }).click();
  const reference = await popup.locator(".reference").innerText();
  assert.match(reference, /^DB-[A-Z0-9]{4}$/);
  await page.locator("#card .reference").waitFor();
  assert.equal(await page.locator("#card .reference").innerText(), reference);
  assert.doesNotMatch(await page.locator("body").innerText(), /Test Person/);
  await shot(page, "5-held", { fullPage: true });
  await popup.close();
  const stand = await context.newPage();
  await stand.goto(SITES.bus);
  await stand.getByText(reference).waitFor();
  assert.match(await stand.locator("#holds").innerText(), /2 seats, for Test Person/);
  await shot(stand, "6-bus-site", { fullPage: true });
  await stand.getByRole("button", { name: /Release seats/ }).click();
  await stand.getByText("No seats held").waitFor();
  await context.close();
});

test("closing the hold window or a full bus never shows a hold", async () => {
  const { context, page } = await visit();
  await checkWithForm(page);
  let [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Hold 2 seats" }).click()]);
  await popup.getByRole("button", { name: "Don't hold" }).waitFor();
  await popup.close();
  await page.getByText("I can't confirm the hold").waitFor();
  await page.locator('[name="seats"]').fill("4");
  await page.keyboard.press("Tab");
  [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Hold 4 seats" }).click()]);
  await page.getByText("only 3 seats left").waitFor();
  assert.equal(await page.locator("#card .reference").count(), 0);
  await context.close();
});

test("a partner that is down gives no result", async () => {
  const { context, page } = await visit();
  await context.route(`${SITES.bus}/past-runs.json`, (route) => route.abort());
  await page.getByRole("button", { name: "Check my trip" }).click();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.getByText("Demo Bus Stand didn't answer").waitFor();
  problems.length = 0; // the blocked file is logged on purpose
  await context.close();
});

test("in chat, four agents on three sites check, switch and hold", async () => {
  const { context, page } = await visit();
  await page.locator("#ns-key").waitFor({ state: "attached" });
  await page.evaluate(() => { for (const part of document.querySelectorAll("#agent-app details")) part.open = true; });
  await page.locator("#ns-key").fill("sk-test-fake-key-for-tests");
  await page.locator("#ns-router").fill("http://localhost:11434/v1");
  await page.locator("#ns-model").fill(MODEL);
  await page.locator("#ns-apply").click();
  await page.getByText("Tell me your train and your bus").waitFor();
  const say = async (text) => {
    await page.locator("#ns-input").fill(text);
    await page.locator("#ns-send").click();
  };
  const allow = async (name) => {
    const card = page.locator(".ns-consent", { hasText: name }).last();
    await card.getByRole("button", { name: "Allow", exact: true }).click();
  };
  await say("I'm taking the 4:30 train tomorrow, then the last bus to Srisailam, two of us. Will I make it?");
  await page.locator(".ns-consent", { hasText: "Demo Railway Records" }).waitFor();
  assert.deepEqual(partnerCalls.filter((url) => !url.endsWith("favicon.svg")), [], "nothing is sent before Allow");
  await page.locator("#agent-app").scrollIntoViewIfNeeded();
  await shot(page, "7-chat-permission");
  await allow("Demo Railway Records");
  await allow("Demo Bus Stand");
  await page.locator(".verdict").waitFor();
  assert.equal(await page.locator(".verdict").innerText(), "Risky");
  await page.locator("#ns-msgs").getByText(/daysCaught.*7/).last().waitFor();
  const agents = new Set(requests.map(({ messages }) => WHO.find(([words]) => JSON.stringify(messages[0]).includes(words))[1]));
  assert.equal(agents.size, 4);
  await say("Yes, switch.");
  await page.getByText("10 of the last 10").waitFor();
  await page.waitForFunction(() => !document.querySelector("#ns-send").disabled);
  await say("Hold the seats");
  await allow("Demo Bus Stand");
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
  assert.ok(requests.every((body) => !JSON.stringify(body).includes('"runs":[')), "past times never reach the AI");
  assert.ok(partnerCalls.every((url) => !url.includes("sk-test")));
  await shot(page, "9-chat-done", { fullPage: true });
  await context.close();
});

test("phone width shows no sideways scroll on any site", async () => {
  const { context, page } = await visit({ width: 375, height: 800 });
  await checkWithForm(page);
  await shot(page, "10-phone", { fullPage: true });
  for (const url of [null, SITES.railway, SITES.bus]) {
    if (url) await page.goto(url);
    await page.waitForLoadState("networkidle");
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(extra <= 0, `${url || "main"} is ${extra}px too wide`);
  }
  await context.close();
});

const only = process.env.ONLY;
let failed = 0;
for (const [name, run] of tests.filter(([name]) => !only || name.includes(only))) {
  problems.length = 0;
  try {
    await run();
    assert.deepEqual(problems, [], "no errors in the console");
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}\n${error.stack}\n${problems.join("\n")}`);
    for (const context of browser.contexts()) {
      if (shots) await context.pages()[0]?.screenshot({ path: `${shots}/fail.png`, fullPage: true });
      await context.close();
    }
  }
}
await browser.close();
server.kill();
router.close();
process.exit(failed ? 1 : 0);
