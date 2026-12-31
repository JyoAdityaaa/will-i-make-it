// The reads this site offers. The page's own assistant and other sites get the same ones.
import { RailRecords } from "./js/rail-records.js";

export const records = await RailRecords.load();
const AT = { type: "string", minLength: 2, maxLength: 60, description: "The station where the train arrives, by name or code, such as Markapur Road." };

/** Register both reads. `extra` adds the fields the bridge needs, such as callerOrigins. */
export function registerRailActions(actions, extra = {}) {
  actions.register({
    name: "find_trains",
    description: "List the recorded trains that arrive at one station, with their numbers, times and days. Changes nothing. Call it first, to match the train the visitor means to its number. Give the starting station too when it is known.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["at"],
      properties: { at: AT, from: { type: "string", minLength: 2, maxLength: 60, description: "The station where the traveller gets on, by name or code. Leave out if not given." } },
    },
    execute: (request) => records.findTrains(request),
    ...extra,
  });
  actions.register({
    name: "get_past_arrivals",
    description: "Read how one train arrived at one station on its recorded past days: the record set's name, the number of days, usual and most minutes late, cancelled days and warnings. Changes nothing. Call it when asked how late a train runs or for its past arrivals.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["at", "train"],
      properties: { at: AT, train: { type: "string", description: "Train number from find_trains." } },
    },
    execute: (request) => records.pastArrivals(request),
    ...extra,
  });
}
