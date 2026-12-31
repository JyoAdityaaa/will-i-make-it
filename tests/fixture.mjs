// A tiny made-up network for the tests: Alpha to Middle by train, then a bus to Hill.
const DATES = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 20).padStart(2, "0")}`);
export const days = (times) => Object.fromEntries(times.map((time, i) => [DATES[i], time]).filter(([, time]) => time));
export const fill = (n, value) => Array(n).fill(value);
const ABOUT = { version: 2, sample: true, source: "Made up for tests", place: "MID", placeName: "Middle", updated: "2026-12-29" };

export const places = {
  updated: "2026-12-29",
  changes: [["MID", "Middle", 16, 80], ["FAR", "Far Town", 16.5, 80]],
  stations: [["ALP", "Alpha Junction", [0, 1]], ["BET", "Beta", [1]], ["ZED", "Zed", []]],
  destinations: [["Hill", 16.1, 80.1, { 0: 3, 1: 2 }], ["Lake", 17, 81, { 1: 1 }]],
};
export const railway = { ...ABOUT, mode: "train", event: "arrival", names: { ALP: "Alpha Junction" }, services: [
  { service: "10001", name: "Noon Express", scheduled: "15:00", on: "1234567", from: [["ALP", 120]], days: days(fill(10, "15:05")) },
  { service: "10002", name: "Evening Express", scheduled: "18:40", on: "1234567", from: [["ALP", 130]],
    days: days(["18:42", "18:50", "19:15", "18:45", "18:40", "19:20", "18:55", "18:41", "19:30", "18:48"]) },
  { service: "10003", name: "Night Express", scheduled: "00:30", on: "1234567", from: [["ALP", 90]], days: days(fill(10, "00:35")) },
  { service: "10004", name: "Monday Special", scheduled: "17:00", on: "1", from: [["ALP", 60]], days: days(["17:00", "17:10"]) },
] };
export const stand = { ...ABOUT, mode: "bus", event: "departure", places: ["Hill", "Village"], services: [
  { service: "B0700", name: "Express", scheduled: "07:00", stop: "Middle Stand", km: 1, change: 20, to: [0], days: {} },
  { service: "B1600", name: "Express", scheduled: "16:00", stop: "Middle Stand", km: 1, change: 20, to: [1, 0], days: days(["16:05", "16:02", null, "16:00"]) },
  { service: "B1915", name: "Express", scheduled: "19:15", stop: "Middle Stand", km: 1, change: 20, to: [0], days: days(["19:32", "19:18", null, "19:20"]) },
] };
