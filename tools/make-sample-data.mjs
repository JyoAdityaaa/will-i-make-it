// Writes the invented records of the two demo partner sites. Run: npm run data
// Nothing here comes from a railway or a bus company.
import { writeFileSync } from "node:fs";

const DATES = Array.from({ length: 10 }, (_, i) => `2026-12-${20 + i}`);
const NOTE = "Invented demo data. Not real times. Do not travel with it.";
const X = null; // cancelled

const TRAINS = [
  { service: "afternoon-train", name: "1:00 PM train", departs: "13:00", arrives: "15:17",
    actual: ["15:20", "15:31", "15:17", "15:42", "15:25", "15:19", "15:38", "15:28", "15:51", "15:22"] },
  { service: "evening-train", name: "4:30 PM train", departs: "16:30", arrives: "18:39",
    actual: ["18:42", "18:58", "19:21", "18:51", "19:04", "19:12", "18:45", "19:08", "19:34", "18:39"] },
  { service: "night-train", name: "6:05 PM train", departs: "18:05", arrives: "20:14",
    actual: ["20:20", "20:41", "20:14", X, "20:33", "20:52", "20:19", "20:27", "20:38", "20:16"] },
];
const BUSES = [
  { service: "afternoon-bus", name: "4:30 PM bus", departs: "16:30", seatsLeft: 14,
    actual: ["16:34", "16:41", "16:30", "16:52", "16:38", "16:33", "16:47", "16:36", "16:58", "16:31"] },
  { service: "new-bus", name: "5:15 PM bus (new)", departs: "17:15", seatsLeft: 20,
    actual: ["17:18", "17:22", "17:15", "17:29"] },
  { service: "last-bus", name: "7:15 PM bus (last bus)", departs: "19:15", seatsLeft: 3,
    actual: ["19:32", "19:40", "19:30", "19:22", "19:41", "19:26", "19:18", "19:52", "19:37", "19:28"] },
];

function runs(list, mode, event, place, planned) {
  return list.flatMap((item) => {
    const dates = DATES.slice(-item.actual.length);
    return item.actual.map((actual, i) => ({
      service: item.service, mode, date: dates[i], place, event, scheduled: item[planned],
      ...(actual === X ? { status: "cancelled" } : { actual, status: "ran" }),
    }));
  });
}
const save = (path, data) =>
  writeFileSync(new URL(`../sites/${path}`, import.meta.url), `${JSON.stringify(data, null, 2)}\n`);
const file = (list) => ({ version: 1, sample: true, source: NOTE, runs: list });

save("railway/past-runs.json", file(runs(TRAINS, "train", "arrival", "markapur-road", "arrives")));
save("bus/past-runs.json", file(runs(BUSES, "bus", "departure", "markapur-stand", "departs")));
const railServices = {
  sample: true, source: NOTE, from: "Guntur", to: "Markapur Road", place: "markapur-road",
  services: TRAINS.map(({ actual, ...rest }) => ({ ...rest, place: "markapur-road" })),
};
const busServices = {
  sample: true, source: NOTE, from: "Markapur bus stand", to: "Srisailam", place: "markapur-stand",
  gate: "The forest road closes at 9:00 PM and opens at 6:00 AM.",
  services: BUSES.map(({ actual, ...rest }) => ({
    ...rest, place: "markapur-stand", cutoff: { closes: "21:00", minutesAfterDeparture: 50 },
  })),
};
save("railway/services.json", railServices);
save("bus/services.json", busServices);

// The main site knows only the planned times, so its form works before any partner is
// asked. Past times stay on the partner sites.
const planned = ({ service, name, departs, arrives }) => ({ service, name, departs, arrives });
save("main/route.json", {
  sample: true, source: NOTE, from: railServices.from, change: "Markapur Road", to: busServices.to,
  changeMinutes: 25,
  trains: TRAINS.map(planned), buses: BUSES.map(planned),
});
