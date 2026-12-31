// The reads this site offers. The page's own assistant and other sites get the same ones.
import { BusStand, MOST_SEATS } from "./js/bus-stand.js";

export const stand = await BusStand.load();

const STATION = { type: "string", minLength: 2, maxLength: 60, description: "The railway station the bus leaves from or near, by name or code, such as Markapur Road." };
const TO = { type: "string", minLength: 2, maxLength: 80, description: "Where the bus should go, such as Srisailam." };
const BUS = { type: "string", minLength: 3, maxLength: 60, description: "Bus id exactly as in find_buses or in the request." };

/** What a hold needs. No name: the visitor types it in this site's own window. */
export const HOLD_INPUT = {
  type: "object",
  additionalProperties: false,
  required: ["station", "to", "bus", "date", "seats"],
  properties: {
    station: STATION,
    to: TO,
    bus: BUS,
    date: { type: "string", format: "date", description: "Travel date as YYYY-MM-DD." },
    seats: { type: "integer", minimum: 1, maximum: 50, description: `Number of seats, from the visitor. At most ${MOST_SEATS} per hold.` },
  },
};

/** Register both reads. `extra` adds the fields the bridge needs, such as callerOrigins. */
export function registerBusReads(actions, extra = {}) {
  actions.register({
    name: "find_buses",
    description: "List the APSRTC buses that leave near one station for one place, with their ids, stops, leaving times, the last bus and today's date. Changes nothing. Call it first, to match the bus the visitor means to its id.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["station", "to"],
      properties: { station: STATION, to: TO,
        after: { type: "string", description: "Only buses from this time on, 24-hour, such as 18:30. Leave out for the whole day." } },
    },
    execute: (request) => stand.findBuses(request),
    ...extra,
  });
  actions.register({
    name: "get_past_departures",
    description: "Read how one bus left on its recorded past days: the record set's name, the number of days, usual and most minutes late and warnings. Changes nothing. Call it when asked for a bus's past departures or how late it leaves.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["station", "bus"], properties: { station: STATION, bus: BUS } },
    execute: (request) => stand.pastDepartures(request),
    ...extra,
  });
}
