// What other sites' assistants may use here. The reads return the facts the public page
// shows, so every site may ask. Only the main demo site may start a hold, and the visitor
// confirms it in this site's own window.
import { HOLD_INPUT, registerBusReads, stand } from "../bus-actions.js";
import { askToHold } from "../js/hold-form.js";
import { SITES } from "../js/sites.js";

async function hold(request, context) {
  const found = await stand.find(request);
  if (!found.ok) return found;
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = new URL("../styles.css", import.meta.url).href;
  document.head.append(style);
  document.title = "Practice seat hold, Bus Records";
  document.body.className = "hold-window site";
  const brand = document.createElement("header");
  brand.textContent = "Bus Records";
  const box = document.createElement("main");
  document.body.append(brand, box);
  return askToHold(box, stand, found.booking, new URL(context.callerOrigin).host);
}

export function registerActions(actions) {
  registerBusReads(actions, { availability: "bridge", callerOrigins: ["*"] });
  actions.register({
    name: "hold_seats",
    description: "Make a practice seat hold on one bus. No real seat is kept. Call it only when asked to hold seats, with the station, bus, destination, date and number of seats. A window opens on this site, where the visitor confirms, so never ask for a name. It returns once the visitor has answered there: ok true with the reference means the seats are held, ok false gives the reason. No payment.",
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: [SITES.main],
    confirmsInWindow: true,
    inputSchema: HOLD_INPUT,
    execute: hold,
  });
}
