import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findProblems, toMinutes, toTime } from "../shared/past-runs.js";
import { findSafer, replay, verdictFor } from "../shared/replay.js";

const load = (path) => JSON.parse(readFileSync(new URL(`../sites/${path}`, import.meta.url), "utf8"));
const rail = load("railway/past-runs.json");
const bus = load("bus/past-runs.json");
const trains = load("railway/services.json").services;
const buses = load("bus/services.json").services;
const pick = (list, service) => list.find((item) => item.service === service);
const demo = (train, busName, changeMinutes = 25) => replay({
  firstRuns: rail.runs, secondRuns: bus.runs, first: pick(trains, train),
  second: pick(buses, busName), changeMinutes,
});

// Small made-up runs for the edge cases.
const DATES = Array.from({ length: 12 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
const make = (event, times) => times.map((time, i) => ({
  service: "s", mode: "ferry", place: "p", event, date: DATES[i], scheduled: "10:00",
  ...(time === "x" ? { status: "cancelled" } : time === "?" ? { status: "unknown" } : { status: "ran", actual: time }),
}));
const edge = (arrivals, departures, cutoff, changeMinutes = 10) => replay({
  firstRuns: make("arrival", arrivals), secondRuns: make("departure", departures),
  first: { service: "s", place: "p" }, second: { service: "s", place: "p", cutoff }, changeMinutes,
});
const fill = (n, value) => Array(n).fill(value);

test("the report's ten days give 7 of 10, Risky, with days 3, 6 and 9 missed", () => {
  const result = demo("evening-train", "last-bus");
  assert.equal(result.caught, 7);
  assert.equal(result.counted, 10);
  assert.equal(result.label, "Risky");
  assert.deepEqual(result.days.flatMap((day, i) => (day.caught ? [] : [i + 1])), [3, 6, 9]);
  assert.deepEqual(result.days[0], { date: "2026-12-20", arrived: "18:42", ready: "19:07",
    left: "19:32", caught: true, reason: "caught" });
});

test("35 minutes to change gives 5 of 10, Don't plan on it", () => {
  const result = demo("evening-train", "last-bus", 35);
  assert.equal(result.caught, 5);
  assert.equal(result.label, "Don't plan on it");
});

test("the safer trip is the 1:00 PM train with the 4:30 PM bus, 10 of 10", () => {
  const safer = findSafer({ firstRuns: rail.runs, secondRuns: bus.runs, firsts: trains,
    seconds: buses, changeMinutes: 25, result: demo("evening-train", "last-bus") });
  assert.equal(safer.first, "afternoon-train");
  assert.equal(safer.second, "afternoon-bus");
  assert.equal(safer.caught, 10);
});

test("no safer trip gives null, not a weak suggestion", () => {
  const only = [pick(trains, "night-train")];
  const result = demo("night-train", "last-bus");
  assert.equal(result.caught, 0);
  assert.equal(findSafer({ firstRuns: rail.runs, secondRuns: bus.runs, firsts: only,
    seconds: buses, changeMinutes: 25, result }), null);
});

test("a new bus with four days of records gives Not enough records", () => {
  const result = demo("afternoon-train", "new-bus");
  assert.equal(result.counted, 4);
  assert.equal(result.label, "Not enough records");
});

test("verdict limits", () => {
  const cases = [[10, 10, "safe"], [9, 10, "safe"], [8, 10, "risky"], [6, 10, "risky"],
    [5, 10, "avoid"], [0, 10, "avoid"], [7, 7, "safe"], [6, 7, "risky"], [6, 6, "unknown"], [0, 0, "unknown"]];
  for (const [caught, days, verdict] of cases) assert.equal(verdictFor(caught, days), verdict, `${caught}/${days}`);
});

test("arriving exactly as it leaves counts as caught, one minute later does not", () => {
  assert.equal(edge(fill(10, "10:00"), fill(10, "10:10")).caught, 10);
  assert.equal(edge(fill(10, "10:01"), fill(10, "10:10")).caught, 0);
});

test("a cancelled service counts as missed", () => {
  const first = edge(["x", ...fill(9, "10:00")], fill(10, "10:30"));
  assert.equal(first.caught, 9);
  assert.equal(first.days[0].reason, "first-cancelled");
  assert.equal(edge(fill(10, "10:00"), ["x", ...fill(9, "10:30")]).days[0].reason, "second-cancelled");
  assert.equal(edge(["?", ...fill(9, "10:00")], ["x", ...fill(9, "10:30")]).days[0].reason, "second-cancelled");
});

test("an unknown or missing day is left out, not counted as caught or missed", () => {
  assert.equal(edge(["?", ...fill(9, "10:00")], fill(10, "10:30")).counted, 9);
  assert.equal(edge(fill(8, "10:00"), fill(10, "10:30")).counted, 8);
});

test("a departure that reaches the gate after it closes counts as missed", () => {
  const gate = { closes: "21:00", minutesAfterDeparture: 50 };
  assert.equal(edge(fill(10, "19:00"), fill(10, "20:10"), gate).caught, 10);
  assert.equal(edge(fill(10, "19:00"), fill(10, "20:11"), gate).days[0].reason, "gate-closed");
});

test("only the latest ten days count", () => {
  const result = edge([...fill(2, "12:00"), ...fill(10, "10:00")], fill(12, "10:30"));
  assert.equal(result.caught, 10);
  assert.equal(result.days[0].date, "2026-11-03");
});

test("times after midnight work", () => {
  assert.equal(edge(fill(10, "23:55"), fill(10, "24:10")).caught, 10);
  assert.equal(toTime(toMinutes("24:10")), "24:10");
});

test("a bad change time is refused", () => {
  for (const bad of [-1, 2.5, "25", NaN, 601]) assert.throws(() => demo("evening-train", "last-bus", bad), RangeError);
});

test("both sample files are valid and labelled as invented", () => {
  for (const file of [rail, bus]) {
    assert.deepEqual(findProblems(file), []);
    assert.equal(file.sample, true);
    assert.match(file.source, /Invented/);
  }
});

test("the format check names each problem", () => {
  const good = rail.runs[0];
  const one = (change) => findProblems({ version: 1, sample: true, source: "x", runs: [{ ...good, ...change }] });
  assert.match(one({ mode: "horse" })[0], /mode/);
  assert.match(one({ date: "2026-02-30" })[0], /date/);
  assert.match(one({ actual: "9:5" })[0], /actual/);
  assert.match(one({ status: "cancelled" })[0], /only a run that ran/);
  assert.match(findProblems({ version: 1, sample: true, source: "x", runs: [good, good] })[0], /twice/);
  assert.equal(findProblems(null).length, 1);
});
