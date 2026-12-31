import { AssistantMount } from "./common/assistant-mount.js";
import { SITES } from "./js/sites.js";
import { planner } from "./js/page.js";

const HELD = /"ok":true,"reference":"(DB-[A-Z0-9]{4})"/;

/**
 * Show a hold made in chat on the trip card. It comes from the bus site's own answer to the
 * runtime, not from the agent's words, so the reference is never retyped by an AI.
 */
async function noticeHold({ phase, kind, tool, args, resultPreview }) {
  if (phase !== "end" || kind !== "tool" || tool !== "website_hold_seats") return;
  const reference = HELD.exec(resultPreview || "")?.[1];
  if (!reference) return;
  const { bus, date, seats } = args;
  planner.setTrip({ bus, date, seats });
  planner.held({ reference, bus, date, seats, heldUntil: "30 minutes before the bus leaves" });
  if (!planner.answer && !planner.missing().length) await planner.check();
}

await new AssistantMount({
  greeting: "Tell me your train and your bus, and I'll say whether you'd reach the bus. Try: I'm taking the 4:30 train on Saturday, then the last bus to Srisailam. Will I make it?",
  onAllowed: (host) => planner.allowHost(host),
  onTrace: noticeHold,
}).start();
