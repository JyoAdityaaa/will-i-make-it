// What other sites' assistants may use here. The reads return the facts the public page
// shows, so every site may ask. Only the main demo site may start a hold, and the visitor
// confirms it in this site's own window.
import { HOLD_INPUT, registerBusReads, stand } from "../bus-actions.js";
import { askToHold } from "../js/hold-form.js";
import { SITES } from "../js/sites.js";

function hold(request, context) {
  const reason = stand.problem(request);
  if (reason) return { ok: false, reason };
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = new URL("../styles.css", import.meta.url).href;
  document.head.append(style);
  document.title = "Hold seats, Demo Bus Stand";
  document.body.className = "hold-window site";
  const brand = document.createElement("header");
  brand.textContent = "Demo Bus Stand";
  const box = document.createElement("main");
  document.body.append(brand, box);
  return askToHold(box, stand, request, new URL(context.callerOrigin).host);
}

export function registerActions(actions) {
  registerBusReads(actions, { availability: "bridge", callerOrigins: ["*"] });
  actions.register({
    name: "hold_seats",
    description: "Hold seats on one bus. Call it only when asked to hold seats, with the bus, the date and the number of seats. A window opens on this site, where the visitor confirms, so never ask for a name. It returns once the visitor has answered there: ok true with the reference means the seats are held, ok false gives the reason. No payment.",
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: [SITES.main],
    confirmsInWindow: true,
    inputSchema: HOLD_INPUT,
    execute: hold,
  });
}
