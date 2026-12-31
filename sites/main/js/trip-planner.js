// Everything the main site decides, with no page code. The form and the assistant both use
// this one object, so they always give the same answer.
import { findProblems } from "../shared/past-runs.js";
import { findSafer, replay } from "../shared/replay.js";
import { addDays, clock, dateLabel, dateProblem, todayInIndia } from "../shared/dates.js";

export const PARTNERS = {
  railway: { name: "Demo Railway Records", reads: "past arrival times" },
  bus: { name: "Demo Bus Stand", reads: "past leaving times" },
};
export const MOST_SEATS = 6;
const WAIT_MS = 15000;

/** The trip's change is at most this long, in minutes. */
export const LONGEST_CHANGE = 90;

export class TripPlanner extends EventTarget {
  /** `route` is route.json, `sites` the partners' addresses, `readJson` fetches one file. */
  constructor(route, sites, { readJson = TripPlanner.readJson, now = () => new Date() } = {}) {
    super();
    this.route = route;
    this.sites = sites;
    this.readJson = readJson;
    this.now = now;
    this.allowed = new Set();
    this.files = new Map();
    this.trip = {
      train: "evening-train",
      bus: "last-bus",
      date: addDays(todayInIndia(now()), 1),
      changeMinutes: route.changeMinutes,
      seats: 2,
    };
    this.answer = null; // { result, safer }
    this.hold = null; // { reference, ... } once the bus site confirms one
    this.checks = 0;
  }

  static async readJson(url) {
    const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(WAIT_MS) });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.json();
  }

  changed() {
    this.dispatchEvent(new Event("change"));
  }

  // Permission ----------------------------------------------------------------------

  /** Remember that the visitor allowed a partner, until the page is reloaded. */
  allow(partner) {
    this.allowed.add(partner);
    this.changed();
  }

  /** The same, from the host the chat's permission card names. */
  allowHost(host) {
    for (const partner of Object.keys(PARTNERS)) {
      if (new URL(this.sites[partner]).host === host) this.allow(partner);
    }
  }

  /** The partners that still need the visitor's permission. */
  missing() {
    return Object.keys(PARTNERS).filter((partner) => !this.allowed.has(partner));
  }

  // The trip ------------------------------------------------------------------------

  train(id = this.trip.train) {
    return this.route.trains.find(({ service }) => service === id);
  }

  bus(id = this.trip.bus) {
    return this.route.buses.find(({ service }) => service === id);
  }

  /** Why these values can't be used, or "" when they can. Changes nothing. */
  problem(change) {
    const next = { ...this.trip, ...change };
    if (!this.train(next.train)) return "Choose a train from the list.";
    if (!this.bus(next.bus)) return "Choose a bus from the list.";
    if (!Number.isInteger(next.changeMinutes) || next.changeMinutes < 5 || next.changeMinutes > LONGEST_CHANGE) {
      return `Time to change must be 5 to ${LONGEST_CHANGE} minutes.`;
    }
    if (!Number.isInteger(next.seats) || next.seats < 1 || next.seats > MOST_SEATS) {
      return `Choose 1 to ${MOST_SEATS} seats.`;
    }
    return dateProblem(next.date, this.now());
  }

  /** Change the trip. A new train, bus or change time clears the old answer. */
  setTrip(change) {
    const reason = this.problem(change);
    if (reason) return { ok: false, reason };
    const next = { ...this.trip, ...change };
    const same = (...keys) => keys.every((key) => next[key] === this.trip[key]);
    if (!same("train", "bus", "changeMinutes")) {
      this.answer = null;
      this.checks += 1;
    }
    if (!same("bus", "date", "seats")) this.hold = null;
    this.trip = next;
    this.changed();
    return { ok: true };
  }

  // The answer ----------------------------------------------------------------------

  async read(partner, name) {
    const url = `${this.sites[partner]}/${name}`;
    if (!this.files.has(url)) this.files.set(url, await this.readJson(url));
    return this.files.get(url);
  }

  async records(partner) {
    let runs;
    let services;
    try {
      [runs, services] = await Promise.all([
        this.read(partner, "past-runs.json"), this.read(partner, "services.json"),
      ]);
    } catch (error) {
      console.warn("Could not read a partner's records", error);
      throw new Error(`${PARTNERS[partner].name} didn't answer, so there is no result. Try again in a minute.`);
    }
    if (findProblems(runs).length || !Array.isArray(services?.services)) {
      throw new Error(`${PARTNERS[partner].name} sent records this page can't read, so there is no result.`);
    }
    return { runs: runs.runs, services: services.services };
  }

  /**
   * Answer the trip on the page: how many past days it worked, and a safer trip if it is
   * not Safe. Refuses until the visitor has allowed both partners.
   */
  async check() {
    const missing = this.missing();
    if (missing.length) {
      return { ok: false, needsPermission: missing,
        reason: `The visitor has not allowed ${missing.map((p) => PARTNERS[p].name).join(" or ")} yet, so there is no result.` };
    }
    const check = ++this.checks;
    const { train, bus, changeMinutes } = this.trip;
    let railway;
    let stand;
    try {
      [railway, stand] = await Promise.all([this.records("railway"), this.records("bus")]);
    } catch (error) {
      return { ok: false, reason: error.message };
    }
    if (check !== this.checks) return { ok: false, stale: true, reason: "The trip changed during the check. Check it again." };
    const first = railway.services.find(({ service }) => service === train);
    const second = stand.services.find(({ service }) => service === bus);
    if (!first || !second) return { ok: false, reason: "A partner no longer lists this train or bus, so there is no result." };
    const records = { firstRuns: railway.runs, secondRuns: stand.runs, changeMinutes };
    const result = replay({ ...records, first, second });
    const safer = result.verdict === "safe" ? null
      : findSafer({ ...records, firsts: railway.services, seconds: stand.services, result });
    this.answer = { result, safer };
    this.changed();
    return { ok: true };
  }

  /** Switch to the safer trip and answer it. */
  async useSafer() {
    const { first: train, second: bus } = this.answer.safer;
    this.setTrip({ train, bus });
    return this.check();
  }

  /** Record a hold the bus site confirmed. */
  held(hold) {
    this.hold = hold;
    this.changed();
  }

  // For the assistant -----------------------------------------------------------------

  /** The page's state as plain data. */
  state() {
    const today = todayInIndia(this.now());
    const about = (trip) => ({
      train: trip.train, trainName: this.train(trip.train).name, trainDue: clock(this.train(trip.train).arrives),
      bus: trip.bus, busName: this.bus(trip.bus).name, busLeaves: clock(this.bus(trip.bus).departs),
    });
    const list = (items) => items.map(({ service, name, arrives }) =>
      ({ id: service, name, ...(arrives ? { due: clock(arrives) } : {}) }));
    const count = ({ caught, counted, label }) => ({ answer: label, daysCaught: caught, daysCounted: counted });
    return {
      sampleData: this.route.source,
      route: `Train from ${this.route.from} to ${this.route.change}, then bus to ${this.route.to}`,
      today: { date: today, label: dateLabel(today) },
      nextDays: Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).map((date) => ({ date, label: dateLabel(date) })),
      trains: list(this.route.trains),
      buses: list(this.route.buses),
      recordsAllowed: Object.fromEntries(Object.keys(PARTNERS).map((p) => [p, this.allowed.has(p)])),
      trip: { ...about(this.trip), date: this.trip.date, dateLabel: dateLabel(this.trip.date),
        minutesToChange: this.trip.changeMinutes, seats: this.trip.seats },
      result: this.answer ? count(this.answer.result) : null,
      saferTrip: this.answer?.safer
        ? { ...about({ train: this.answer.safer.first, bus: this.answer.safer.second }), ...count(this.answer.safer) } : null,
      hold: this.hold,
      partnerPages: { railway: `${this.sites.railway}/`, bus: `${this.sites.bus}/` },
    };
  }
}
