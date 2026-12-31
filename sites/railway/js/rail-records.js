// The railway records. The page, the assistant and other sites all use this class.
import { summarise, toMinutes, toTime } from "../shared/past-runs.js";
import { clock } from "../shared/dates.js";
import { PlaceRecords } from "../shared/place-records.js";
import { findPlaces } from "../shared/places.js";

const DAY = 24 * 60;
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MOST_LISTED = 12;
export const NOTE = "Real past records from an unofficial open source. Not live, and not run by any railway.";

export class RailRecords {
  constructor(places) {
    this.places = places;
  }

  static async load() {
    return new RailRecords(await PlaceRecords.load(new URL("../", import.meta.url)));
  }

  /** The trains recorded at a station, soonest first, only those from `from` when it is given. */
  async trains(at, from = "") {
    const found = await this.places.at(at);
    if (!found.ok) return found;
    const { station, file } = found;
    const starts = [...new Set(file.services.flatMap((train) => train.from.map(([code]) => code)))]
      .map((code) => ({ code, name: file.names[code] ?? code }));
    const start = from ? starts.find(({ code }) => code === from.toUpperCase()) || findPlaces(starts, from, { limit: 1 })[0] : null;
    if (from && !start) return { ok: false, reason: `No recorded train goes directly from ${from} to ${station.name}.` };
    const trains = file.services.flatMap((train) => {
      const call = start && train.from.find(([code]) => code === start.code);
      if (start && !call) return [];
      const leaves = call && toTime((((toMinutes(train.scheduled) - call[1]) % DAY) + DAY) % DAY);
      return [{ ...train, leaves }];
    });
    return { ok: true, station, start, trains, updated: file.updated, source: file.source };
  }

  static runs(on) {
    return on.length === 7 ? "every day" : [...on].map((day) => DAY_NAMES[day - 1]).join(", ");
  }

  /** For the assistant: the trains to a station. */
  async findTrains({ at, from }) {
    const found = await this.trains(at, from);
    if (!found.ok) return found;
    const { station, start, trains, updated } = found;
    return {
      ok: true, note: NOTE, at: station.name, ...(start ? { from: start.name } : {}), recordsUpTo: updated, total: trains.length,
      trains: trains.slice(0, MOST_LISTED).map((train) => ({ train: train.service, name: train.name,
        ...(train.leaves ? { leaves: clock(train.leaves) } : {}), due: clock(train.scheduled), arrivesOn: RailRecords.runs(train.on),
        recordedDays: Object.keys(train.days).length })),
      ...(trains.length > MOST_LISTED ? { more: "Only the first ones are listed. Give the starting station to narrow the list." } : {}),
    };
  }

  /** For the assistant: how late one train arrived. */
  async pastArrivals({ at, train }) {
    const found = await this.trains(at);
    if (!found.ok) return found;
    const service = found.trains.find((item) => item.service === train.trim());
    if (!service) return { ok: false, reason: `No records for train ${train} at ${found.station.name}.` };
    const summary = summarise(service);
    const warnings = [NOTE];
    if (summary.days < 7) warnings.push(`Only ${summary.days} days of records. Too few to judge a connection.`);
    if (summary.cancelled) warnings.push(`Cancelled on ${summary.cancelled} of ${summary.days} recorded days.`);
    return { ok: true, recordSet: `${train} at ${found.station.code}`, name: service.name, place: found.station.name,
      due: clock(service.scheduled), recordsUpTo: found.updated, ...summary, warnings };
  }
}
