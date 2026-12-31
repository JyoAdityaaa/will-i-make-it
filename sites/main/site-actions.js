// What the agents can do on this page. Each action calls the same planner as the form.
import { planner } from "./js/page.js";
import { LONGEST_CHANGE, MOST_SEATS } from "./js/trip-planner.js";

const PLACE = { type: "string", minLength: 2, maxLength: 80 };
const TIME = "24-hour time such as 16:30";
const TRIP = {
  from: { ...PLACE, description: "Station where the visitor gets on the train, as they said it. Leave out to keep the page's." },
  to: { ...PLACE, description: "Place the bus should reach, as they said it. Leave out to keep the page's." },
  changeAt: { ...PLACE, description: "Station to change at, only if the visitor names one." },
  train: { type: "string", description: `The train's number, or its leaving time as a ${TIME}. Leave out if not given.` },
  bus: { type: "string", minLength: 4, maxLength: 60, description: `The bus's leaving time as a ${TIME}, or "last" for the last bus. Leave out if not given.` },
  date: { type: "string", format: "date", description: "Date the train leaves, as YYYY-MM-DD, worked out from today in get_trip. Leave out if not given." },
  minutesToChange: { type: "integer", minimum: 1, maximum: 600, description: `Minutes from the train to the bus, 5 to ${LONGEST_CHANGE}. Leave out unless the visitor gives it.` },
  seats: { type: "integer", minimum: 1, maximum: 50, description: `People travelling, at most ${MOST_SEATS}. Leave out if not given.` },
};

function answer(checked) {
  if (!checked.ok) return checked;
  const { dataNote, trip, result, saferTrip, note } = planner.state();
  return { ok: true, dataNote, trip, result, saferTrip, ...(note ? { note } : {}) };
}

export function registerActions(actions) {
  actions.register({
    name: "get_trip",
    description: "Read the trip on the page, its last answer and hold, today's date, which partner records the visitor has allowed, and the partners' page links. Changes nothing. Call it first in every turn.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => planner.state(),
  });
  actions.register({
    name: "find_route",
    description: "Find the station to change at between a starting station and a place reached by bus, with the exact names this site uses and similar names. Changes nothing. Call it when the visitor names a start and a destination.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["from", "to"],
      properties: { from: { ...PLACE, description: "Starting railway station, as the visitor said it." }, to: { ...PLACE, description: "Destination, as the visitor said it." } } },
    execute: (request) => planner.findRoute(request),
  });
  actions.register({
    name: "check_trip",
    description: "Put a trip on the page and work out whether the visitor reaches the bus, by counting past days. Call it when the visitor asks whether a trip works or changes the trip. Give only what the visitor said; the page keeps the rest. Returns the answer (Safe, Risky, Don't plan on it or Not enough records), days caught, days counted, and a safer trip if there is one. Refuses until the visitor has allowed both partners' records.",
    effect: "write",
    inputSchema: { type: "object", additionalProperties: false, properties: TRIP },
    execute: async (request) => answer(await planner.request(request)),
  });
  actions.register({
    name: "use_safer_trip",
    description: "Switch the page to the safer trip from the last answer. Call it only when the visitor accepts it. Holds nothing. Returns the new trip and its answer.",
    effect: "write",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => (planner.answer?.safer ? answer(await planner.useSafer()) : { ok: false, reason: "There is no safer trip on the page to switch to." }),
  });
}
