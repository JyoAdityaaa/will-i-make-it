// Everything the main site decides, with no page code. The form and the assistant both use
// this one object, so they always give the same answer.
import { findProblems, toMinutes, toTime } from "../shared/past-runs.js";
import { DAYS_NEEDED, findSafer, listedGap, replay, usualLeaving } from "../shared/replay.js";
import { addDays, clock, dateLabel, dateProblem, todayInIndia, weekday } from "../shared/dates.js";
import { findPlaces } from "../shared/places.js";

export const PARTNERS = {
  railway: { name: "Rail Records", reads: "past arrival times" },
  bus: { name: "Bus Records", reads: "bus times and past leaving times" },
};
export const MOST_SEATS = 6;
export const SHORTEST_CHANGE = 5;
export const LONGEST_CHANGE = 120;
const WAIT_MS = 15000;
const DAY = 24 * 60;
/** A station this near the destination means the traveller may not need the bus. */
const DIRECT_KM = 4;
/** Without a chosen train, the first one that arrives after this is shown. */
const MORNING = 6 * 60;

const distance = ([, , lat, lon], [, lat2, lon2]) =>
  Math.hypot(lat - lat2, (lon - lon2) * Math.cos((lat * Math.PI) / 180)) * 111;

export class TripPlanner extends EventTarget {
  /** `places` is places.json, `sites` the partners' addresses, `readJson` fetches one file. */
  constructor(places, sites, { readJson = TripPlanner.readJson, now = () => new Date() } = {}) {
    super();
    this.places = places;
    this.sites = sites;
    this.readJson = readJson;
    this.now = now;
    this.stations = places.stations.map(([code, name, changes]) => ({ code, name, changes }));
    this.destinations = places.destinations.map(([name, lat, lon, buses], index) => ({ name, lat, lon, buses, index,
      total: Object.values(buses).reduce((sum, n) => sum + n, 0) }));
    this.allowed = new Set();
    this.files = new Map();
    this.trip = {
      from: null, to: null, change: null, // a station code, a destination name, a station code
      train: null, bus: null,
      date: addDays(todayInIndia(now()), 1),
      changeMinutes: null, // null means worked out from how far the bus stop is
      seats: 2,
    };
    this.options = null; // { trains, buses } once the partners' records are read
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

  // Places ---------------------------------------------------------------------------

  station(code = this.trip.from) {
    return this.stations.find((station) => station.code === code);
  }

  destination(name = this.trip.to) {
    return this.destinations.find((place) => place.name === name);
  }

  changeName(code = this.trip.change) {
    return this.places.changes.find(([own]) => own === code)?.[1];
  }

  searchStations(typed, limit) {
    return findPlaces(this.stations, typed, { limit, weight: ({ changes }) => changes.length });
  }

  searchDestinations(typed, limit) {
    return findPlaces(this.destinations, typed, { limit, weight: ({ total }) => total });
  }

  /** Of the stations a name may mean, the first with a way to the place. */
  bestStart(starts, to) {
    return starts.find(({ code }) => this.changesFor(code, to).length) ?? starts[0];
  }

  /**
   * The stations where this trip can change from train to bus, best first: the train goes
   * there directly, little of the way is left by bus, and many buses go on.
   */
  changesFor(from, to) {
    const start = this.station(from);
    const end = this.destination(to);
    if (!start || !end) return [];
    return start.changes.filter((index) => end.buses[index] && this.places.changes[index][0] !== from)
      .map((index) => {
        const place = this.places.changes[index];
        return { code: place[0], name: place[1], buses: end.buses[index], km: Math.round(distance(place, [0, end.lat, end.lon])) };
      })
      .sort((a, b) => a.km + 100 / Math.sqrt(a.buses) - (b.km + 100 / Math.sqrt(b.buses)))
      .slice(0, 8);
  }

  /** A station close to the destination that the train already goes to, or undefined. */
  directStation(from = this.trip.from, to = this.trip.to) {
    const end = this.destination(to);
    const near = this.station(from).changes.map((index) => this.places.changes[index])
      .map((place) => ({ code: place[0], name: place[1], km: distance(place, [0, end.lat, end.lon]) }));
    return near.filter(({ code, km }) => km <= DIRECT_KM && code !== from).sort((a, b) => a.km - b.km)[0];
  }

  // The trip ------------------------------------------------------------------------

  /** Why these values can't be used, or "" when they can. Changes nothing. */
  problem(change) {
    const next = { ...this.trip, ...change };
    if (!this.station(next.from)) return "Choose the station you start from.";
    if (!this.destination(next.to)) return "Choose where the bus should take you.";
    const changes = this.changesFor(next.from, next.to);
    if (!changes.length) {
      return `I have no direct train from ${this.station(next.from).name} to a station with a direct bus to ${next.to}. Try a bigger station.`;
    }
    if (change.change && !changes.some(({ code }) => code === change.change)) return "Choose a station from the list to change at.";
    if (next.changeMinutes !== null && !(Number.isInteger(next.changeMinutes)
      && next.changeMinutes >= SHORTEST_CHANGE && next.changeMinutes <= LONGEST_CHANGE)) {
      return `Time to change must be ${SHORTEST_CHANGE} to ${LONGEST_CHANGE} minutes.`;
    }
    if (!Number.isInteger(next.seats) || next.seats < 1 || next.seats > MOST_SEATS) return `Choose 1 to ${MOST_SEATS} seats.`;
    return dateProblem(next.date, this.now());
  }

  /** Change the trip. Anything that could change the answer clears it. */
  setTrip(change) {
    const reason = this.problem(change);
    if (reason) return { ok: false, reason };
    const next = { ...this.trip, ...change };
    const moved = next.from !== this.trip.from || next.to !== this.trip.to;
    if (moved && !change.change) next.change = this.changesFor(next.from, next.to)[0].code;
    const same = (...keys) => keys.every((key) => next[key] === this.trip[key]);
    if (!same("from", "to", "change", "date")) {
      this.options = null;
      if (!change.train) next.train = null;
      if (!change.bus) next.bus = null;
      if (!same("from", "to", "change") && change.changeMinutes === undefined) next.changeMinutes = null;
    } else if (!same("train") && !change.bus) {
      next.bus = null; // the next bus after the new train
    }
    if (!same("from", "to", "change", "date", "train", "bus", "changeMinutes")) {
      this.answer = null;
      this.checks += 1;
    }
    if (!same("change", "bus", "date", "seats")) this.hold = null;
    this.trip = next;
    this.changed();
    return { ok: true };
  }

  train(id = this.trip.train) {
    return this.options?.trains.find(({ service }) => service === id);
  }

  bus(id = this.trip.bus) {
    return this.options?.buses.find(({ service }) => service === id);
  }

  /** Minutes to get from the train to this bus. */
  minutesFor(bus) {
    return this.trip.changeMinutes ?? bus.change;
  }

  // The answer ----------------------------------------------------------------------

  async records(partner, place) {
    const url = `${this.sites[partner]}/data/${place}.json`;
    if (!this.files.has(url)) {
      let file;
      try {
        file = await this.readJson(url);
      } catch (error) {
        console.warn("Could not read a partner's records", error);
        throw new Error(`${PARTNERS[partner].name} didn't answer, so there is no result. Try again in a minute.`);
      }
      if (findProblems(file).length) {
        throw new Error(`${PARTNERS[partner].name} sent records this page can't read, so there is no result.`);
      }
      this.files.set(url, file);
    }
    return this.files.get(url);
  }

  /** The trains from the start that arrive on this trip, on the weekday they run. */
  trainsFor(railway, { from, date }) {
    return railway.services.flatMap((train) => {
      const call = train.from.find(([code]) => code === from);
      if (!call) return [];
      const leaves = toMinutes(train.scheduled) - call[1];
      const daysOnTheWay = -Math.floor(leaves / DAY);
      if (!train.on.includes(String(weekday(addDays(date, daysOnTheWay))))) return [];
      return [{ ...train, leaves: toTime(((leaves % DAY) + DAY) % DAY), daysOnTheWay }];
    });
  }

  /** Read both partners' records and list what runs on this trip. */
  async load(check) {
    const { change, to } = this.trip;
    const [railway, stand] = await Promise.all([this.records("railway", change), this.records("bus", change)]);
    if (check !== this.checks) return;
    const place = stand.places.indexOf(to);
    this.options = {
      trains: this.trainsFor(railway, this.trip),
      buses: stand.services.filter((bus) => bus.to.includes(place)),
      credits: [railway.source, stand.source],
      updated: railway.updated,
    };
  }

  /** The date the bus leaves: later than the train's when the trip goes past midnight. */
  busDate(train = this.train(), bus = this.bus()) {
    const nextDay = toMinutes(bus.scheduled) < toMinutes(train.scheduled);
    return addDays(this.trip.date, train.daysOnTheWay + (nextDay ? 1 : 0));
  }

  /** The first bus a traveller would plan on after this train. */
  nextBus(train) {
    const gaps = this.options.buses.map((bus) => ({ bus, gap: listedGap(train, bus) }));
    const enough = gaps.filter(({ bus, gap }) => gap >= this.minutesFor(bus));
    return (enough.length ? enough : gaps).sort((a, b) => a.gap - b.gap)[0]?.bus;
  }

  /**
   * Answer the trip on the page: how many past days it worked, and a safer trip if it is
   * not Safe. Refuses until the visitor has allowed both partners.
   */
  async check() {
    const reason = this.problem({});
    if (reason) return { ok: false, reason };
    const missing = this.missing();
    if (missing.length) {
      return { ok: false, needsPermission: missing,
        reason: `The visitor has not allowed ${missing.map((p) => PARTNERS[p].name).join(" or ")} yet, so there is no result.` };
    }
    const check = ++this.checks;
    try {
      if (!this.options) await this.load(check);
    } catch (error) {
      return { ok: false, reason: error.message };
    }
    if (check !== this.checks) return { ok: false, stale: true, reason: "The trip changed during the check. Check it again." };
    const { trains, buses } = this.options;
    if (!trains.length) {
      return { ok: false, reason: `No train I have records for runs from ${this.station().name} to ${this.changeName()} on ${dateLabel(this.trip.date)}. Try another date or another station to change at.` };
    }
    const known = trains.filter(({ days }) => Object.keys(days).length >= DAYS_NEEDED);
    const first = this.train() || known.find(({ scheduled }) => toMinutes(scheduled) >= MORNING) || known[0] || trains[0];
    const second = this.bus() || this.nextBus(first);
    if (!second) return { ok: false, reason: `Bus Records lists no bus from ${this.changeName()} to ${this.trip.to} today.` };
    this.trip = { ...this.trip, train: first.service, bus: second.service };
    const minutesFor = (bus) => this.minutesFor(bus);
    const result = replay({ first, second, changeMinutes: minutesFor(second) });
    const safer = result.verdict === "safe" ? null : findSafer({ firsts: trains, seconds: buses, minutesFor, result });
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

  /**
   * Check the trip a sentence describes: names instead of codes, and a train or bus by its
   * time. Anything left out keeps the page's value. A refusal puts the page back as it was.
   */
  async request({ from, to, changeAt, train, bus, date, minutesToChange, seats }) {
    const missing = this.missing();
    if (missing.length) return this.check(); // refuses, and changes nothing
    const { trip, options, answer, hold } = this;
    const refuse = (reason) => {
      Object.assign(this, { trip, options, answer, hold });
      this.checks += 1;
      this.changed();
      return { ok: false, reason };
    };
    const change = {};
    if (to) change.to = this.searchDestinations(to, 1)[0]?.name ?? null;
    if (from) change.from = this.bestStart(this.searchStations(from, 6), change.to ?? trip.to)?.code ?? null;
    if (from && !change.from) return refuse(`I have no station called "${from}".`);
    if (to && !change.to) return refuse(`I know no direct bus to a place called "${to}".`);
    if (changeAt) {
      const list = this.changesFor(change.from ?? trip.from, change.to ?? trip.to);
      change.change = findPlaces(list, changeAt, { limit: 1 })[0]?.code;
      if (!change.change) return refuse(`This trip can't change at "${changeAt}". It can change at ${list.map(({ name }) => name).join(", ")}.`);
    }
    if (date) change.date = date;
    if (seats !== undefined) change.seats = seats;
    if (minutesToChange !== undefined) change.changeMinutes = minutesToChange;
    const saved = this.setTrip(change);
    if (!saved.ok) return refuse(saved.reason);
    let checked = await this.check();
    if (!checked.ok) return refuse(checked.reason);
    if (train) {
      const found = this.matchTrain(train);
      if (!found) {
        return refuse(`No train at ${train} that day. The trains leave at ${this.options.trains.slice(0, 12)
          .map(({ service, leaves }) => `${clock(leaves)} (${service})`).join(", ")}.`);
      }
      this.setTrip({ train: found.service });
      checked = await this.check();
    }
    if (bus) {
      const found = this.matchBus(bus);
      if (!found) return refuse(`No bus at ${bus} from ${this.changeName()} to ${this.trip.to}. The last one leaves at ${clock(this.matchBus("last").scheduled)}.`);
      this.setTrip({ bus: found.service });
      checked = await this.check();
    }
    return checked.ok ? checked : refuse(checked.reason);
  }

  /** Match "16:30" or a train number to a train of this trip, and "19:15" or "last" to a bus. */
  matchTrain(asked) {
    const { trains } = this.options;
    return trains.find(({ service }) => service === asked) || TripPlanner.nearest(trains, asked, "leaves");
  }

  matchBus(asked) {
    const { buses } = this.options;
    if (asked === "last") return [...buses].sort((a, b) => toMinutes(b.scheduled) - toMinutes(a.scheduled))[0];
    return buses.find(({ service }) => service === asked) || TripPlanner.nearest(buses, asked, "scheduled");
  }

  /** The service within 20 minutes of the time a person gave. */
  static nearest(list, time, key) {
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
    const apart = (item) => {
      const gap = Math.abs(toMinutes(item[key]) - toMinutes(time.padStart(5, "0")));
      return Math.min(gap, DAY - gap);
    };
    const best = [...list].sort((a, b) => apart(a) - apart(b))[0];
    return best && apart(best) <= 20 ? best : undefined;
  }

  describe(train, bus) {
    return {
      train: `${train.service} ${train.name}`, trainLeaves: clock(train.leaves), trainDue: `${clock(train.scheduled)}${train.daysOnTheWay ? `, ${dateLabel(addDays(this.trip.date, train.daysOnTheWay))}` : ""}`,
      bus: `${bus.name} bus from ${bus.stop}`, busId: bus.service, busLeaves: clock(bus.scheduled), busDate: this.busDate(train, bus),
      busStopKmFromStation: bus.km, minutesToChange: this.minutesFor(bus),
    };
  }

  /** The page's state as plain data. */
  state() {
    const today = todayInIndia(this.now());
    const { trip, answer } = this;
    const count = ({ caught, counted, label, cancelled, secondRecorded, secondFrom }) => ({ answer: label, daysCaught: caught, daysCounted: counted,
      ...(cancelled.length ? { trainCancelledOnDays: cancelled.length, lastCancelled: dateLabel(cancelled.at(-1)) } : {}),
      daysWithRealBusTimes: secondRecorded, otherDaysUse: secondFrom === "records" ? "the bus's usual leaving time" : "the bus timetable" });
    const known = trip.from && trip.to;
    const direct = known && this.directStation();
    return {
      dataNote: "Real past records from unofficial open sources. Not live, and not from a railway or bus company.",
      covers: "Trains from anywhere in the records to stations in and around Andhra Pradesh, then APSRTC buses",
      today: { date: today, label: dateLabel(today) },
      nextDays: Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).map((date) => ({ date, label: dateLabel(date) })),
      recordsAllowed: Object.fromEntries(Object.keys(PARTNERS).map((p) => [p, this.allowed.has(p)])),
      trip: known ? { from: this.station().name, changeAt: this.changeName(), to: trip.to, date: trip.date, dateLabel: dateLabel(trip.date),
        ...(answer ? this.describe(this.train(), this.bus()) : {}), seats: trip.seats } : "No trip chosen yet",
      ...(this.options ? { trainsThatDay: this.options.trains.slice(0, 12).map(({ service, name, leaves, scheduled }) =>
        ({ number: service, name, leaves: clock(leaves), due: clock(scheduled) })) } : {}),
      result: answer ? count(answer.result) : null,
      saferTrip: answer?.safer ? { ...this.describe(this.train(answer.safer.first), this.bus(answer.safer.second)), ...count(answer.safer) } : null,
      ...(direct ? { note: `Direct trains also stop at ${direct.name} station, close to ${trip.to}, so a bus may not be needed.` } : {}),
      hold: this.hold,
      partnerPages: { railway: `${this.sites.railway}/${known ? `?at=${trip.change}` : ""}`, bus: `${this.sites.bus}/${known ? `?at=${trip.change}` : ""}` },
    };
  }

  /** For the assistant: the places a visitor's words mean, and where to change. */
  findRoute({ from, to }) {
    const starts = this.searchStations(from, 6);
    const ends = this.searchDestinations(to, 4);
    if (!starts.length) return { ok: false, reason: `I have no station called "${from}".` };
    if (!ends.length) return { ok: false, reason: `I know no direct bus to a place called "${to}".` };
    const start = this.bestStart(starts, ends[0].name);
    const changes = this.changesFor(start.code, ends[0].name);
    if (!changes.length) return { ok: false, reason: this.problem({ from: start.code, to: ends[0].name, change: null }) };
    const direct = this.directStation(start.code, ends[0].name);
    return { ok: true, from: start.name, to: ends[0].name, changeAt: changes[0].name,
      otherChanges: changes.slice(1, 5).map(({ name, km, buses }) => ({ name, kmFromDestination: km, busesADay: buses })),
      similarNames: { from: starts.filter((other) => other !== start).map(({ name }) => name), to: ends.slice(1).map(({ name }) => name) },
      ...(direct ? { note: `Direct trains also stop at ${direct.name} station, close to ${ends[0].name}.` } : {}) };
  }

  /** How the bus time on days without a record was chosen, for the page. */
  usualBusTime(bus) {
    const usual = usualLeaving(bus);
    return { ...usual, time: clock(toTime(toMinutes(bus.scheduled) + Math.max(usual.minutes, -toMinutes(bus.scheduled)))) };
  }
}
