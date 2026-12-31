// The reads this site offers. The page's own assistant and other sites get the same ones.
import { RailRecords } from "./js/rail-records.js";

const records = await RailRecords.load();

/** Register both reads. `extra` adds the fields the bridge needs, such as callerOrigins. */
export function registerRailActions(actions, extra = {}) {
  actions.register({
    name: "find_trains",
    description: "List the trains from Guntur to Markapur Road with their ids, planned times and days. Changes nothing. Call it first, to match the train the visitor means to its id.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => records.findTrains(),
    ...extra,
  });
  actions.register({
    name: "get_past_arrivals",
    description: "Read how one train arrived at Markapur Road on its recorded past days: the record set's name, the number of days, average and most minutes late, cancelled days and warnings. Changes nothing. Call it when asked how late a train runs or for its past arrivals.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["train"],
      properties: {
        train: { type: "string", enum: records.ids(), description: "Train id from find_trains." },
      },
    },
    execute: ({ train }) => records.pastArrivals(train),
    ...extra,
  });
}
