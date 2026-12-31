// What this page's own assistant can do.
import { HOLD_INPUT, registerBusReads, stand } from "./bus-actions.js";
import { page } from "./js/page.js";

/** The name typed in the confirmation dialog. It stays on this page. */
export const typed = { name: "" };

export function registerActions(actions) {
  registerBusReads(actions);
  actions.register({
    name: "hold_seats",
    description: "Hold seats on one bus. Call it only when the visitor asks to hold seats, with the bus, the date and the number of seats. A dialog asks the visitor to confirm, so do not ask in chat, and never ask for a name. Returns ok true with the reference, or ok false with the reason. No payment.",
    effect: "irreversible",
    inputSchema: HOLD_INPUT,
    execute: (request) => {
      const result = stand.hold(request, typed.name);
      typed.name = "";
      page.showHolds();
      return result;
    },
  });
}
