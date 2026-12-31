import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BusStand } from "../dist/bus/js/bus-stand.js";
import { TripPlanner } from "../dist/main/js/trip-planner.js";
import { dateLabel, dateProblem, todayInIndia } from "../shared/dates.js";

const load = (path) => JSON.parse(readFileSync(new URL(`../dist/${path}`, import.meta.url), "utf8"));
const NOW = new Date("2027-01-12T06:30:00Z"); // 12 noon in India
const SITES = { railway: "https://rail.example", bus: "https://bus.example" };
const FILES = {
  "https://rail.example/past-runs.json": load("railway/past-runs.json"),
  "https://rail.example/services.json": load("railway/services.json"),
  "https://bus.example/past-runs.json": load("bus/past-runs.json"),
  "https://bus.example/services.json": load("bus/services.json"),
};
function planner(change = {}) {
  const asked = [];
  const readJson = async (url) => {
    asked.push(url);
    const file = { ...FILES, ...change }[url];
    if (!file) throw new Error("down");
    return file;
  };
  return Object.assign(new TripPlanner(load("main/route.json"), SITES, { readJson, now: () => NOW }), { asked });
}
class Memory {
  items = new Map();
  getItem(key) { return this.items.get(key) ?? null; }
  setItem(key, value) { this.items.set(key, value); }
}
const stand = (storage = new Memory(), now = NOW) =>
  new BusStand(load("bus/services.json"), load("bus/past-runs.json"), { storage, now: () => now });
const WANT = { bus: "last-bus", date: "2027-01-13", seats: 2 };

test("nothing is read from a partner before permission", async () => {
  const trip = planner();
  trip.allowHost("rail.example");
  trip.allowHost("evil.example");
  const checked = await trip.check();
  assert.equal(checked.ok, false);
  assert.deepEqual(checked.needsPermission, ["bus"]);
  assert.deepEqual(trip.asked, []);
});

test("the planner answers, suggests and switches", async () => {
  const trip = planner();
  trip.allow("railway");
  trip.allow("bus");
  assert.equal((await trip.check()).ok, true);
  assert.deepEqual(trip.state().result, { answer: "Risky", daysCaught: 7, daysCounted: 10 });
  assert.equal(trip.state().saferTrip.train, "afternoon-train");
  await trip.useSafer();
  assert.equal(trip.state().result.answer, "Safe");
  assert.equal(trip.state().saferTrip, null);
});

test("a changed trip drops an old answer, and an old check can't overwrite a new trip", async () => {
  const trip = planner();
  trip.allow("railway");
  trip.allow("bus");
  const slow = trip.check();
  trip.setTrip({ train: "night-train" });
  assert.equal((await slow).stale, true);
  assert.equal(trip.answer, null);
});

test("a partner that is down or sends bad records gives no result", async () => {
  for (const [file, words] of [[undefined, /didn't answer/], [{ version: 9 }, /can't read/]]) {
    const trip = planner({ "https://bus.example/past-runs.json": file });
    trip.allow("railway");
    trip.allow("bus");
    assert.match((await trip.check()).reason, words);
    assert.equal(trip.answer, null);
  }
});

test("bad trip values are refused and change nothing", () => {
  const trip = planner();
  const before = structuredClone(trip.trip);
  for (const bad of [{ train: "x" }, { bus: "x" }, { seats: 0 }, { seats: 7 }, { changeMinutes: 4 }, { changeMinutes: NaN },
    { date: "2027-01-11" }, { date: "2027-02-12" }, { date: "2027-02-30" }]) {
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

test("a hold takes seats, and releasing gives them back", () => {
  const desk = stand();
  const held = desk.hold(WANT, "  Asha ");
  assert.equal(held.ok, true);
  assert.match(held.reference, /^DB-[A-Z0-9]{4}$/);
  assert.equal(JSON.stringify(held).includes("Asha"), false);
  assert.equal(desk.holds()[0].name, "Asha");
  assert.match(desk.hold(WANT).reason, /only 1 seat left/);
  assert.equal(desk.hold({ ...WANT, seats: 1 }).ok, true);
  assert.match(desk.problem({ ...WANT, seats: 1 }), /full/);
  assert.equal(desk.problem({ ...WANT, date: "2027-01-14" }), "");
  desk.release(held.reference);
  assert.equal(desk.seatsLeft(WANT.bus, WANT.date), 2);
});

test("a hold is refused when it is late, too big or can't be saved", () => {
  assert.equal(stand().problem({ ...WANT, date: "2027-01-12" }), "");
  const late = stand(new Memory(), new Date("2027-01-12T13:15:00Z")); // 6:45 PM in India
  assert.match(late.problem({ ...WANT, date: "2027-01-12" }), /too late/);
  assert.match(stand().problem({ ...WANT, seats: 7 }), /1 to 6/);
  assert.match(stand().problem({ ...WANT, bus: "x" }), /Choose a bus/);
  assert.match(stand(null).hold(WANT).reason, /No seat is held/);
});

test("the main site's planned times match the partners' own", () => {
  const route = load("main/route.json");
  for (const [mine, theirs] of [[route.trains, FILES["https://rail.example/services.json"]], [route.buses, FILES["https://bus.example/services.json"]]]) {
    assert.deepEqual(mine.map(({ service, name, departs }) => [service, name, departs]),
      theirs.services.map(({ service, name, departs }) => [service, name, departs]));
  }
});
