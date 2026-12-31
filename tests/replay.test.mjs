import test from "node:test";
import assert from "node:assert/strict";
import { findProblems, median, summarise, toMinutes, toTime } from "../shared/past-runs.js";
import { findSafer, replay, usualLeaving, verdictFor } from "../shared/replay.js";
import { findPlaces } from "../shared/places.js";
import { days, fill, railway, stand } from "./fixture.mjs";

const pick = (file, service) => file.services.find((item) => item.service === service);
const edge = (arrivals, departures, { listed = "10:00", leaves = "10:00", changeMinutes = 10 } = {}) => replay({
  first: { service: "a", scheduled: listed, days: days(arrivals) }, second: { service: "b", scheduled: leaves, days: days(departures) }, changeMinutes });

test("real bus times are used where known, and the usual time on other days", () => {
  const second = pick(stand, "B1915");
  assert.deepEqual(usualLeaving(second), { minutes: 5, from: "records" });
  const result = replay({ first: pick(railway, "10002"), second, changeMinutes: 20 });
  assert.equal(result.counted, 10);
  assert.equal(result.secondRecorded, 3);
  // Ready at 19:35 (day 3), 19:40 (day 6) and 19:50 (day 9), against a usual 19:20.
  assert.deepEqual(result.days.flatMap((day, i) => (day.caught ? [] : [i + 1])), [3, 6, 9]);
  assert.equal(result.label, "Risky");
  assert.deepEqual(result.days[0], { date: "2026-12-20", arrived: "18:42", ready: 1142, estimated: false, left: 1172, caught: true, reason: "caught" });
  assert.equal(result.days[2].estimated, true);
});

test("fewer than three bus records means the timetable is used", () => {
  const result = edge(fill(10, "10:00"), ["10:40", "10:40"], { leaves: "10:05" });
  assert.equal(result.secondFrom, "timetable");
  assert.equal(result.caught, 2);
});

test("the safer trip changes the plan least and is always Safe", () => {
  const [firsts, seconds] = [railway.services, stand.services];
  const minutesFor = (bus) => bus.change;
  const result = replay({ first: pick(railway, "10002"), second: pick(stand, "B1915"), changeMinutes: 20 });
  const safer = findSafer({ firsts, seconds, minutesFor, result });
  assert.deepEqual([safer.first, safer.second, safer.verdict], ["10001", "B1600", "safe"]);
  const night = replay({ first: pick(railway, "10003"), second: pick(stand, "B1915"), changeMinutes: 20 });
  assert.equal(findSafer({ firsts: [pick(railway, "10003")], seconds, minutesFor, result: night }), null, "a 6 hour wait is not suggested");
});

test("verdict limits", () => {
  const cases = [[10, 10, "safe"], [9, 10, "safe"], [8, 10, "risky"], [6, 10, "risky"], [41, 45, "safe"], [40, 45, "risky"],
    [5, 10, "avoid"], [0, 10, "avoid"], [7, 7, "safe"], [6, 7, "risky"], [6, 6, "unknown"], [0, 0, "unknown"]];
  for (const [caught, all, verdict] of cases) assert.equal(verdictFor(caught, all), verdict, `${caught}/${all}`);
});

test("arriving exactly as it leaves counts as caught, one minute later does not", () => {
  assert.equal(edge(fill(10, "10:00"), fill(10, "10:10")).caught, 10);
  assert.equal(edge(fill(10, "10:01"), fill(10, "10:10")).caught, 0);
});

test("a cancelled service counts as missed, and a day with no train record is left out", () => {
  const first = edge(["cancelled", ...fill(9, "10:00")], fill(10, "10:30"));
  assert.equal(first.caught, 9);
  assert.equal(first.days[0].reason, "first-cancelled");
  assert.deepEqual(first.cancelled, ["2026-12-20"]);
  assert.equal(edge(fill(10, "10:00"), ["cancelled", ...fill(9, "10:30")]).days[0].reason, "second-cancelled");
  assert.equal(edge([null, ...fill(9, "10:00")], fill(10, "10:30")).counted, 9);
});

test("a bus listed earlier in the day than the train is the next day's bus", () => {
  const result = edge(fill(10, "23:50"), fill(10, "05:10"), { listed: "23:40", leaves: "05:00" });
  assert.equal(result.nextDay, true);
  assert.equal(result.caught, 10);
  assert.equal(result.secondRecorded, 9, "the last day has no record of the next morning");
  assert.equal(edge(fill(10, "29:30"), fill(10, "05:10"), { listed: "23:40", leaves: "05:00" }).caught, 0);
});

test("times after midnight work", () => {
  assert.equal(edge(fill(10, "23:55"), fill(10, "24:10"), { listed: "23:50", leaves: "23:58" }).caught, 10);
  assert.equal(toTime(toMinutes("24:10")), "24:10");
});

test("a bad change time is refused", () => {
  for (const bad of [-1, 2.5, "25", NaN, 601]) assert.throws(() => edge(fill(10, "10:00"), [], { changeMinutes: bad }), RangeError);
});

test("the usual lateness is the middle value, so one very late day does not move it", () => {
  assert.equal(median([1, 2, 300]), 2);
  assert.deepEqual(summarise({ scheduled: "10:00", days: days(["10:05", "15:00", "10:03", "cancelled"]) }),
    { days: 4, cancelled: 1, usualMinutesLate: 5, mostMinutesLate: 300 });
});

test("the format check names each problem", () => {
  assert.deepEqual(findProblems(railway), []);
  assert.deepEqual(findProblems(stand), []);
  const one = (change) => findProblems({ ...stand, services: [{ ...stand.services[1], ...change }] });
  assert.match(one({ scheduled: "9:5" })[0], /scheduled/);
  assert.match(one({ days: { "2026-02-30": "10:00" } })[0], /date/);
  assert.match(one({ days: { "2026-02-20": "9:5" } })[0], /time/);
  assert.match(findProblems({ ...stand, mode: "horse" })[0], /mode/);
  assert.match(findProblems({ ...stand, services: [stand.services[0], stand.services[0]] })[0], /twice/);
  assert.equal(findProblems(null).length, 1);
});

test("places are found by how they sound", () => {
  const list = ["Srisailam", "Sri City", "Mantralayam", "Vijayawada"].map((name) => ({ name }));
  for (const [typed, name] of [["srishailam", "Srisailam"], ["Mantralaym", "Mantralayam"], ["vijaywada", "Vijayawada"]]) {
    assert.equal(findPlaces(list, typed, {})[0]?.name, name, typed);
  }
  assert.deepEqual(findPlaces(list, "qqqq", {}), []);
});
