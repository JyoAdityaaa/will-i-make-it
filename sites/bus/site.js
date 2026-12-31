import { AssistantMount } from "./common/assistant-mount.js";
import { stand } from "./bus-actions.js";
import { BusStand } from "./js/bus-stand.js";
import { typed } from "./site-actions.js";

await new AssistantMount({
  greeting: "I can tell you which APSRTC buses leave near a station and how late they left on past days. Try: When is the last bus from Markapur Road to Srisailam?",
  dialogs: {
    hold_seats: {
      title: "Make this practice hold?",
      sentence: "This is a practice hold on a demo site. No real seat is kept. You can remove it under Practice holds.",
      confirm: "Hold seats",
      decline: "Don't hold",
      field: "Name for the hold (optional). The chat never sees it.",
      details: async (request) => {
        const found = await stand.find(request);
        return found.ok ? BusStand.describe(found.booking) : { refusal: found.reason };
      },
    },
  },
  onField: (action, text) => { typed.name = text; },
}).start();
