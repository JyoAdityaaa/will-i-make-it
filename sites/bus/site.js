import { AssistantMount } from "./common/assistant-mount.js";
import { stand } from "./bus-actions.js";
import { typed } from "./site-actions.js";

await new AssistantMount({
  greeting: "I can tell you when the sample buses leave, how late they left on past days, and hold seats for you. Try: When is the last bus to Srisailam?",
  dialogs: {
    hold_seats: {
      title: "Hold these seats?",
      sentence: "We keep them for you until the time below. You can release them under My holds.",
      confirm: "Hold seats",
      decline: "Don't hold",
      field: "Name for the hold (optional). The chat never sees it.",
      details: (request) => {
        const refusal = stand.problem(request);
        return refusal ? { refusal } : stand.describe(request);
      },
    },
  },
  onField: (action, text) => { typed.name = text; },
}).start();
