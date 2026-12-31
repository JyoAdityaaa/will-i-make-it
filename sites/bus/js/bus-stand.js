// The bus demo's data and seat holds. The page, the hold window, the assistant and other
// sites all use this class, so every way of holding a seat follows the same rules.
import { summarise, toMinutes, toTime } from "../shared/past-runs.js";
import { clock, dateLabel, dateProblem, minutesInIndia, todayInIndia } from "../shared/dates.js";

const DATA = new URL("../", import.meta.url);
const KEY = "demo-bus-stand-holds-v1";
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RELEASE_MINUTES = 30;
export const MOST_SEATS = 6;

export class BusStand {
  constructor(services, pastRuns, { storage, now = () => new Date() } = {}) {
    this.services = services;
    this.pastRuns = pastRuns;
    this.storage = storage;
    this.now = now;
  }

  static async load() {
    const read = async (name) => {
      const response = await fetch(new URL(name, DATA));
      if (!response.ok) throw new Error(`${name} answered ${response.status}.`);
      return response.json();
    };
    let storage = null;
    try {
      storage = globalThis.localStorage;
    } catch {
      // Storage is blocked. Holding a seat then refuses with a reason.
    }
    return new BusStand(await read("services.json"), await read("past-runs.json"), { storage });
  }

  ids() {
    return this.services.services.map(({ service }) => service);
  }

  bus(id) {
    return this.services.services.find(({ service }) => service === id);
  }

  findBuses() {
    const { from, to, source, gate, services } = this.services;
    const today = todayInIndia(this.now());
    return {
      sampleData: source,
      from,
      to,
      gate,
      today: { date: today, label: dateLabel(today) },
      mostSeatsPerHold: MOST_SEATS,
      buses: services.map(({ service, name, departs, seatsLeft }) =>
        ({ bus: service, name, leaves: clock(departs), runs: "every day", seatsLeft })),
    };
  }

  days(bus) {
    return this.pastRuns.runs.filter((run) => run.service === bus);
  }

  pastDepartures(bus) {
    const summary = summarise(this.pastRuns.runs, bus);
    const warnings = ["Invented sample data, not real bus times.", this.services.gate];
    if (summary.days < 7) warnings.push(`Only ${summary.days} days of records. Too few to judge a connection.`);
    if (summary.cancelled) warnings.push(`Cancelled on ${summary.cancelled} of ${summary.days} recorded days.`);
    return { recordSet: bus, name: this.bus(bus).name, place: this.services.from, ...summary, warnings };
  }

  /** The holds saved in this browser, soonest first. */
  holds() {
    try {
      const list = JSON.parse(this.storage.getItem(KEY) || "[]");
      const today = todayInIndia(this.now());
      return (Array.isArray(list) ? list : [])
        .filter((hold) => hold.date >= today && this.bus(hold.bus))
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

  seatsLeft(bus, date) {
    return this.holds().filter((hold) => hold.bus === bus && hold.date === date)
      .reduce((left, hold) => left - hold.seats, this.bus(bus).seatsLeft);
  }

  /** Why a hold is not possible, or "" when it is. Changes nothing. */
  problem({ bus, date, seats }) {
    const found = this.bus(bus);
    if (!found) return "Choose a bus from the list.";
    const wrongDate = dateProblem(date, this.now());
    if (wrongDate) return wrongDate;
    if (date === todayInIndia(this.now())
      && minutesInIndia(this.now()) >= toMinutes(found.departs) - RELEASE_MINUTES) {
      return `It is too late to hold seats on today's ${found.name}.`;
    }
    if (!Number.isInteger(seats) || seats < 1 || seats > MOST_SEATS) {
      return `Choose 1 to ${MOST_SEATS} seats.`;
    }
    const left = this.seatsLeft(bus, date);
    if (seats > left) {
      return left > 0
        ? `The ${found.name} has only ${left} ${left === 1 ? "seat" : "seats"} left on ${dateLabel(date)}.`
        : `The ${found.name} is full on ${dateLabel(date)}.`;
    }
    return "";
  }

  /** What a hold says, for the window, the dialog and the receipt. */
  describe({ bus, date, seats }) {
    const { name, departs } = this.bus(bus);
    return {
      Bus: name,
      Route: `${this.services.from} to ${this.services.to}`,
      Date: dateLabel(date),
      Seats: String(seats),
      "Held until": `${clock(toTime(toMinutes(departs) - RELEASE_MINUTES))} that day`,
      Price: "Nothing to pay. This is a demo hold, not a ticket.",
    };
  }

  hold(request, name = "") {
    const reason = this.problem(request);
    if (reason) return { ok: false, reason };
    const all = this.holds();
    let reference;
    do {
      const picks = crypto.getRandomValues(new Uint8Array(4));
      reference = `DB-${[...picks].map((n) => LETTERS[n % LETTERS.length]).join("")}`;
    } while (all.some((hold) => hold.reference === reference));
    const { bus, date, seats } = request;
    if (!this.save([...all, { reference, bus, date, seats, name: name.trim().slice(0, 60) }])) {
      return { ok: false, reason: "This browser blocks storage, so the hold could not be saved. No seat is held." };
    }
    const about = this.describe(request);
    return { ok: true, reference, bus, date, seats, busName: about.Bus, dateLabel: about.Date, heldUntil: about["Held until"] };
  }

  release(reference) {
    return this.save(this.holds().filter((hold) => hold.reference !== reference));
  }
}
