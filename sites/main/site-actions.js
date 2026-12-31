// What the agents can do on this page. Each action calls the same planner as the form.
import { planner } from "./js/page.js";
import { LONGEST_CHANGE, MOST_SEATS } from "./js/trip-planner.js";

const ids = (list) => list.map(({ service }) => service);
const TRIP = {
  train: { type: "string", enum: ids(planner.route.trains), description: "Train id from get_trip." },
  bus: { type: "string", enum: ids(planner.route.buses), description: "Bus id from get_trip. The last bus unless the visitor names another." },
  date: { type: "string", format: "date", description: "Travel date as YYYY-MM-DD, worked out from today in get_trip. Leave out if not given." },
  minutesToChange: { type: "integer", minimum: 1, maximum: 600, description: `Minutes from the train to the bus, 5 to ${LONGEST_CHANGE}. Leave out unless the visitor gives it.` },
  seats: { type: "integer", minimum: 1, maximum: 50, description: `People travelling, at most ${MOST_SEATS}. Leave out if not given.` },
};

function change({ minutesToChange, ...rest }) {
  return { ...rest, ...(minutesToChange === undefined ? {} : { changeMinutes: minutesToChange }) };
}

export function registerActions(actions) {
  actions.register({
    name: "get_trip",
    description: "Read the trip on the page, its last answer and hold, the trains and buses with their ids, today's date, which partner records the visitor has allowed, and the partners' page links. Changes nothing. Call it first in every turn.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => planner.state(),
  });
  actions.register({
    name: "check_trip",
    description: "Work out whether the visitor reaches the bus, by counting past days, and show the answer on the page. Call it only when the visitor asks whether a trip works. Returns the answer (Safe, Risky, Don't plan on it or Not enough records), days caught, days counted, and a safer trip if there is one. Refuses until the visitor has allowed both partners' records.",
    effect: "write",
    inputSchema: { type: "object", additionalProperties: false, required: ["train", "bus"], properties: TRIP },
    execute: async (args) => {
      // Refuse before touching the visitor's trip.
      if (planner.missing().length) return planner.check();
      const saved = planner.setTrip(change(args));
      if (!saved.ok) return saved;
      const checked = await planner.check();
      if (!checked.ok) return checked;
      const { trip, result, saferTrip } = planner.state();
      return { ok: true, sampleData: true, trip, result, saferTrip };
    },
  });
  actions.register({
    name: "set_trip",
    description: "Change the trip card on the page: train, bus, date, minutes to change or seats. Call it only when the visitor asks for a change or accepts a safer trip. Give only what changes. Holds nothing. Returns the new trip and its answer, if the records are allowed.",
    effect: "write",
    inputSchema: { type: "object", additionalProperties: false, properties: TRIP },
    execute: async (args) => {
      const saved = planner.setTrip(change(args));
      if (!saved.ok) return saved;
      if (!planner.answer && !planner.missing().length) await planner.check();
      const { trip, result, saferTrip } = planner.state();
      return { ok: true, trip, result, saferTrip };
    },
  });
}
