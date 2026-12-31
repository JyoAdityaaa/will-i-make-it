// The bus records and the demo seat holds. The page, the hold window, the assistant and
// other sites all use this class, so every way of holding a seat follows the same rules.
import { summarise, toMinutes, toTime } from "../shared/past-runs.js";
import { addDays, clock, dateLabel, dateProblem, minutesInIndia, todayInIndia } from "../shared/dates.js";
import { PlaceRecords } from "../shared/place-records.js";
import { findPlaces } from "../shared/places.js";

const KEY = "demo-bus-stand-holds-v2";
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RELEASE_MINUTES = 30;
/** Two more days than the main site, for trips where the bus leaves after the train's date. */
export const DAYS_AHEAD = 33;
const MOST_LISTED = 12;
export const MOST_SEATS = 6;
export const NOTE = "Real timetable and past records from an unofficial open source. Not live, and not run by APSRTC.";

export class BusStand {
  constructor(places, { storage, now = () => new Date() } = {}) {
    this.places = places;
    this.storage = storage;
    this.now = now;
  }

  static async load() {
    let storage = null;
    try {
      storage = globalThis.localStorage;
    } catch {
      // Storage is blocked. Holding a seat then refuses with a reason.
    }
    return new BusStand(await PlaceRecords.load(new URL("../", import.meta.url)), { storage });
  }

  /** The buses that leave from near a station, only those to `to` when it is given. */
  async buses(at, to = "") {
    const found = await this.places.at(at);
    if (!found.ok) return found;
    const { station, file } = found;
    const place = to ? file.places.indexOf(to) >= 0 ? to
      : findPlaces(file.places.map((name) => ({ name })), to, { limit: 1 })[0]?.name : null;
    if (to && !place) return { ok: false, reason: `No bus on the timetable goes directly from ${station.name} to ${to}.` };
    const index = file.places.indexOf(place);
    return { ok: true, station, place, updated: file.updated, source: file.source,
      buses: place ? file.services.filter((bus) => bus.to.includes(index)) : file.services,
      goesTo: (bus) => file.places[bus.to.at(-1)] };
  }

  /** For the assistant: the buses from a station to a place. */
  async findBuses({ station: at, to, after }) {
    if (after && !/^([01]\d|2[0-3]):[0-5]\d$/.test(after)) return { ok: false, reason: "Give the time as 24-hour, such as 18:30." };
    const found = await this.buses(at, to);
    if (!found.ok) return found;
    const { station, place, buses, updated } = found;
    const today = todayInIndia(this.now());
    const later = after ? buses.filter(({ scheduled }) => toMinutes(scheduled) >= toMinutes(after)) : buses;
    const last = buses.at(-1);
    return {
      ok: true, note: NOTE, station: station.name, to: place, today: { date: today, label: dateLabel(today) }, recordsUpTo: updated,
      busesADay: buses.length, lastBus: last && this.line(last), mostSeatsPerHold: MOST_SEATS,
      buses: later.slice(0, MOST_LISTED).map((bus) => this.line(bus)),
      ...(later.length > MOST_LISTED ? { more: "Only the first ones are listed. Give a later time to see more." } : {}),
    };
  }

  line({ service, name, scheduled, stop, km, days }) {
    return { bus: service, kind: name, leaves: clock(scheduled), from: stop, kmFromStation: km, recordedDays: Object.keys(days).length };
  }

  /** For the assistant: how late one bus left. */
  async pastDepartures({ station: at, bus }) {
    const found = await this.buses(at);
    if (!found.ok) return found;
    const service = found.buses.find((item) => item.service === bus);
    if (!service) return { ok: false, reason: `No bus ${bus} at ${found.station.name}.` };
    const summary = summarise(service);
    const warnings = [NOTE];
    if (summary.days < 3) warnings.push(`Only ${summary.days} days of real leaving times. The timetable is used for the other days.`);
    return { ok: true, recordSet: `${bus} at ${found.station.code}`, name: `${clock(service.scheduled)} ${service.name}`, place: service.stop, ...summary, warnings };
  }

  // Demo holds -------------------------------------------------------------------------

  /** The holds saved in this browser, soonest first. */
  holds() {
    try {
      const list = JSON.parse(this.storage.getItem(KEY) || "[]");
      const today = todayInIndia(this.now());
      return (Array.isArray(list) ? list : []).filter((hold) => hold.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date));
    } catch {
      return [];
    }
  }

  save(holds) {
    try {
      this.storage.setItem(KEY, JSON.stringify(holds));
      return true;
    } catch {
      return false;
    }
  }

  /** Look up what a hold asks for. Returns { ok: true, booking } or the reason it can't be held. */
  async find({ station: at, bus, to, date, seats }) {
    const no = (reason) => ({ ok: false, reason });
    const found = await this.buses(at ?? "", to ?? "");
    if (!found.ok) return found;
    const service = found.buses.find((item) => item.service === bus);
    if (!service) return no("Choose a bus from the list.");
    const wrongDate = dateProblem(date, this.now(), DAYS_AHEAD);
    if (wrongDate) return no(wrongDate);
    if (date === todayInIndia(this.now()) && minutesInIndia(this.now()) >= toMinutes(service.scheduled) - RELEASE_MINUTES) {
      return no(`It is too late to hold seats on today's ${clock(service.scheduled)} bus.`);
    }
    if (!Number.isInteger(seats) || seats < 1 || seats > MOST_SEATS) return no(`Choose 1 to ${MOST_SEATS} seats.`);
    return { ok: true, booking: { station: found.station.code, bus, busName: `${clock(service.scheduled)} ${service.name} bus`,
      route: `${service.stop} to ${found.place ?? found.goesTo(service)}`, scheduled: service.scheduled, date, seats } };
  }

  /** What a hold says, for the window, the dialog and the receipt. */
  static describe({ busName, route, date, seats, scheduled }) {
    const until = toMinutes(scheduled) - RELEASE_MINUTES;
    const day = until < 0 ? addDays(date, -1) : date;
    return {
      Bus: busName,
      Route: route,
      Date: dateLabel(date),
      Seats: String(seats),
      "Held until": `${clock(toTime((until + 1440) % 1440))}, ${dateLabel(day)}`,
      Price: "Nothing to pay. This is a practice hold on a demo site. No real seat is kept.",
    };
  }

  hold(booking, name = "") {
    const all = this.holds();
    let reference;
    do {
      const picks = crypto.getRandomValues(new Uint8Array(4));
      reference = `DB-${[...picks].map((n) => LETTERS[n % LETTERS.length]).join("")}`;
    } while (all.some((hold) => hold.reference === reference));
    if (!this.save([...all, { ...booking, reference, name: name.trim().slice(0, 60) }])) {
      return { ok: false, reason: "This browser blocks storage, so the hold could not be saved. No seat is held." };
    }
    const about = BusStand.describe(booking);
    const { bus, date, seats } = booking;
    return { ok: true, reference, demo: true, bus, date, seats, busName: about.Bus, dateLabel: about.Date, heldUntil: about["Held until"] };
  }

  release(reference) {
    return this.save(this.holds().filter((hold) => hold.reference !== reference));
  }
}
