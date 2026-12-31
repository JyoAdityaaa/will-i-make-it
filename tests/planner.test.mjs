import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BusStand } from "../dist/bus/js/bus-stand.js";
import { RailRecords } from "../dist/railway/js/rail-records.js";
import { TripPlanner } from "../dist/main/js/trip-planner.js";
import { PlaceRecords } from "../dist/bus/shared/place-records.js";
import { dateLabel, dateProblem, todayInIndia } from "../shared/dates.js";
import { places, railway, stand as standFile } from "./fixture.mjs";

const NOW = new Date("2027-01-12T06:30:00Z"); // 12 noon in India, a Tuesday
const SITES = { railway: "https://rail.example", bus: "https://bus.example" };
const FILES = { "https://rail.example/data/MID.json": railway, "https://bus.example/data/MID.json": standFile };
function planner(change = {}, { allow = true } = {}) {
  const asked = [];
  const readJson = async (url) => {
    asked.push(url);
    const file = { ...FILES, ...change }[url];
    if (!file) throw new Error("down");
    return file;
  };
  const trip = Object.assign(new TripPlanner(places, SITES, { readJson, now: () => NOW }), { asked });
  if (allow) for (const partner of ["railway", "bus"]) trip.allow(partner);
  return trip;
}
const ROUTE = { from: "ALP", to: "Hill" };

test("nothing is read from a partner before permission", async () => {
  const trip = planner({}, { allow: false });
  trip.setTrip(ROUTE);
  trip.allowHost("rail.example");
  trip.allowHost("evil.example");
  const checked = await trip.check();
  assert.deepEqual(checked.needsPermission, ["bus"]);
  assert.equal((await trip.request({ from: "Alpha", to: "Hill" })).ok, false);
  assert.deepEqual(trip.asked, []);
});

test("any start and place give a trip: the station to change at, a train, a bus and an answer", async () => {
  const trip = planner();
  assert.equal(trip.setTrip(ROUTE).ok, true);
  assert.equal(trip.trip.change, "MID", "nearer to the place than Far Town");
  assert.equal((await trip.check()).ok, true);
  const { trip: about, result } = trip.state();
  assert.deepEqual([about.train, about.busLeaves, about.minutesToChange], ["10001 Noon Express", "4:00 PM", 20]);
  assert.deepEqual([result.answer, result.daysCaught, result.daysCounted], ["Safe", 10, 10]);
  assert.equal(trip.asked.length, 2, "one small file from each partner");
  await trip.request({ train: "16:30", bus: "last" });
  assert.equal(trip.state().result.answer, "Risky");
  assert.equal(trip.asked.length, 2, "a new question about the same station reads nothing again");
  await trip.useSafer();
  assert.equal(trip.state().result.answer, "Safe");
  assert.equal(trip.state().saferTrip, null);
});

test("a sentence's names and times are matched, and a refusal changes nothing", async () => {
  const trip = planner();
  assert.equal((await trip.request({ from: "alfa", to: "Hill", train: "10002", bus: "19:10", seats: 3 })).ok, true);
  assert.equal(trip.trip.bus, "B1915");
  const before = structuredClone(trip.trip);
  for (const [bad, words] of [[{ from: "qqqq" }, /no station/], [{ to: "qqqq" }, /no direct bus/], [{ train: "03:00" }, /No train at 03:00/],
    [{ bus: "12:00" }, /last one leaves at 7:15 PM/], [{ from: "Beta", to: "Hill", date: "2027-02-20" }, /30 days/], [{ changeAt: "Nowhere" }, /can change at Middle/]]) {
    assert.match((await trip.request(bad)).reason, words);
    assert.deepEqual(trip.trip, before);
    assert.ok(trip.answer);
  }
});

test("a night train and the next morning's bus get the right dates", async () => {
  const trip = planner();
  await trip.request({ from: "Alpha", to: "Hill", train: "23:00", date: "2027-01-15" });
  assert.equal(trip.trip.train, "10003");
  assert.equal(trip.busDate(), "2027-01-16");
  assert.match(trip.state().trip.trainDue, /Sat 16 Jan/);
});

test("a train is offered only on the days it runs", async () => {
  const trip = planner();
  await trip.request({ from: "Alpha", to: "Hill", date: "2027-01-13" });
  assert.equal(trip.options.trains.some(({ service }) => service === "10004"), false);
  await trip.request({ date: "2027-01-18" });
  assert.equal(trip.options.trains.some(({ service }) => service === "10004"), true);
  await trip.request({ train: "10004" });
  assert.equal(trip.state().result.answer, "Not enough records");
});

test("a changed trip drops an old answer, and an old check can't overwrite a new trip", async () => {
  const trip = planner();
  trip.setTrip(ROUTE);
  const slow = trip.check();
  trip.setTrip({ date: "2027-01-20" });
  assert.equal((await slow).stale, true);
  assert.equal(trip.answer, null);
});

test("a partner that is down or sends bad records gives no result", async () => {
  for (const [file, words] of [[undefined, /didn't answer/], [{ version: 9 }, /can't read/]]) {
    const trip = planner({ "https://bus.example/data/MID.json": file });
    trip.setTrip(ROUTE);
    assert.match((await trip.check()).reason, words);
    assert.equal(trip.answer, null);
  }
});

test("bad trip values are refused and change nothing", () => {
  const trip = planner();
  trip.setTrip(ROUTE);
  const before = structuredClone(trip.trip);
  for (const bad of [{ from: "x" }, { to: "x" }, { from: "ZED" }, { change: "x" }, { seats: 0 }, { seats: 7 }, { changeMinutes: 4 },
    { changeMinutes: NaN }, { date: "2027-01-11" }, { date: "2027-02-12" }, { date: "2027-02-30" }]) {
    assert.equal(trip.setTrip(bad).ok, false, JSON.stringify(bad));
  }
  assert.deepEqual(trip.trip, before);
  assert.equal(trip.setTrip({ date: "2027-02-11" }).ok, true);
});

test("dates use India time", () => {
  assert.equal(todayInIndia(new Date("2027-01-12T18:29:00Z")), "2027-01-12");
  assert.equal(todayInIndia(new Date("2027-01-12T18:30:00Z")), "2027-01-13");
  assert.equal(dateLabel("2027-01-16"), "Sat 16 Jan 2027");
  assert.equal(dateProblem("2027-01-12", NOW), "");
});

// The partner sites -------------------------------------------------------------------
class Memory {
  items = new Map();
  getItem(key) { return this.items.get(key) ?? null; }
  setItem(key, value) { this.items.set(key, value); }
}
const records = (file) => new PlaceRecords([["MID", "Middle"]], async (name) => {
  if (name !== "MID") throw new Error("none");
  return file;
});
const desk = (storage = new Memory(), now = NOW) => new BusStand(records(standFile), { storage, now: () => now });
const WANT = { station: "Middle", to: "Hill", bus: "B1915", date: "2027-01-13", seats: 2 };

test("the railway site lists trains and their past arrivals for any station", async () => {
  const rail = new RailRecords(records(railway));
  const found = await rail.findTrains({ at: "middle", from: "Alpha" });
  assert.equal(found.total, 4);
  assert.equal(found.trains.find(({ train }) => train === "10002").leaves, "4:30 PM");
  const past = await rail.pastArrivals({ at: "MID", train: "10002" });
  assert.deepEqual([past.days, past.usualMinutesLate, past.mostMinutesLate], [10, 9, 50]);
  assert.equal(JSON.stringify(past).includes("2026-12-20"), false, "single days never reach the AI");
  assert.match((await rail.findTrains({ at: "qqqq" })).reason, /No records/);
  assert.match((await rail.pastArrivals({ at: "MID", train: "99999" })).reason, /No records for train/);
});

test("the bus site lists buses to a place", async () => {
  const found = await desk().findBuses({ station: "MID", to: "hill", after: "15:00" });
  assert.deepEqual(found.buses.map(({ bus }) => bus), ["B1600", "B1915"]);
  assert.equal(found.lastBus.bus, "B1915");
  assert.match((await desk().findBuses({ station: "MID", to: "qqqq" })).reason, /No bus/);
});

test("a practice hold is saved with its name on the bus site only", async () => {
  const stand = desk();
  const { booking } = await stand.find(WANT);
  const held = stand.hold(booking, "  Asha ");
  assert.match(held.reference, /^DB-[A-Z0-9]{4}$/);
  assert.equal(held.heldUntil, "6:45 PM, Wed 13 Jan 2027");
  assert.equal(JSON.stringify(held).includes("Asha"), false);
  assert.equal(stand.holds()[0].name, "Asha");
  stand.release(held.reference);
  assert.equal(stand.holds().length, 0);
});

test("a hold is refused when it is late, too big or can't be saved", async () => {
  assert.equal((await desk().find({ ...WANT, date: "2027-01-12" })).ok, true);
  const late = desk(new Memory(), new Date("2027-01-12T13:15:00Z")); // 6:45 PM in India
  assert.match((await late.find({ ...WANT, date: "2027-01-12" })).reason, /too late/);
  assert.match((await desk().find({ ...WANT, seats: 7 })).reason, /1 to 6/);
  assert.match((await desk().find({ ...WANT, bus: "x" })).reason, /Choose a bus/);
  const { booking } = await desk().find(WANT);
  assert.match(desk(null).hold(booking).reason, /No seat is held/);
});

test("the published files fit together", () => {
  const load = (path) => JSON.parse(readFileSync(new URL(`../dist/${path}`, import.meta.url), "utf8"));
  const main = load("main/places.json");
  const codes = main.changes.map(([code]) => code);
  for (const site of ["railway", "bus"]) assert.deepEqual(load(`${site}/data/stations.json`).map(([code]) => code).sort(), [...codes].sort());
  for (const code of ["MRK", "TPTY", "SUP"].filter((code) => codes.includes(code))) {
    const file = load(`bus/data/${code}.json`);
    const index = codes.indexOf(code);
    const counts = new Map(file.places.map((name, i) => [name, file.services.filter(({ to }) => to.includes(i)).length]));
    for (const [name, , , buses] of main.destinations) if (buses[index]) assert.equal(counts.get(name), buses[index], `${code} to ${name}`);
  }
});
