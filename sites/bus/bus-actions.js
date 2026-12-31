// The reads this site offers. The page's own assistant and other sites get the same ones.
import { BusStand, MOST_SEATS } from "./js/bus-stand.js";

export const stand = await BusStand.load();

/** What a hold needs. No name: the visitor types it in this site's own window. */
export const HOLD_INPUT = {
  type: "object",
  additionalProperties: false,
  required: ["bus", "date", "seats"],
  properties: {
    bus: { type: "string", enum: stand.ids(), description: "Bus id from find_buses." },
    date: { type: "string", format: "date", description: "Travel date as YYYY-MM-DD." },
    seats: { type: "integer", minimum: 1, maximum: 50, description: `Number of seats, from the visitor. At most ${MOST_SEATS} per hold.` },
  },
};

/** Register both reads. `extra` adds the fields the bridge needs, such as callerOrigins. */
export function registerBusReads(actions, extra = {}) {
  actions.register({
    name: "find_buses",
    description: "List the buses from Markapur bus stand to Srisailam with their ids, leaving times and seats left, the forest gate hours, and today's date. Changes nothing. Call it first, to match the bus the visitor means to its id.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => stand.findBuses(),
    ...extra,
  });
  actions.register({
    name: "get_past_departures",
    description: "Read how one bus left on its recorded past days: the record set's name, the number of days, average and most minutes late, cancelled days and warnings. Changes nothing. Call it when asked for a bus's past departures or how late it leaves.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["bus"],
      properties: { bus: { type: "string", enum: stand.ids(), description: "Bus id from find_buses." } },
    },
    execute: ({ bus }) => stand.pastDepartures(bus),
    ...extra,
  });
}
