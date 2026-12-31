#!/usr/bin/env node
// Answers real trips from the files on this computer, with no request to any website.
// Usage: npm run build && node tools/try-trips.mjs "Guntur > Srisailam" "Vijayawada > Tirumala > 16:30 > last"
// The parts are: start > place > train (optional) > bus (optional).
import { readFileSync } from "node:fs";
import { TripPlanner } from "../dist/main/js/trip-planner.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../dist/${path}`, import.meta.url), "utf8"));
const sites = { railway: "https://railway.local", bus: "https://bus.local" };
const readJson = async (url) => read(`${new URL(url).host.split(".")[0]}${new URL(url).pathname}`);

for (const line of process.argv.slice(2)) {
  const [from, to, train, bus] = line.split(">").map((part) => part.trim());
  const planner = new TripPlanner(read("main/places.json"), sites, { readJson });
  planner.allow("railway");
  planner.allow("bus");
  const checked = await planner.request({ from, to, ...(train ? { train } : {}), ...(bus ? { bus } : {}) });
  console.log(`\n${line}`);
  if (!checked.ok) {
    console.log(`  ${checked.reason}`);
    continue;
  }
  const { trip, result, saferTrip, note } = planner.state();
  const say = (about, count) => `${about.train}, ${about.trainLeaves}, due ${about.trainDue}; ${about.bus}, ${about.busLeaves} (${about.minutesToChange} min to change): ${count.answer}, ${count.daysCaught} of ${count.daysCounted} (${count.daysWithRealBusTimes} real bus days, then ${count.otherDaysUse})`;
  console.log(`  ${trip.from} to ${trip.to}, change at ${trip.changeAt}, ${trip.dateLabel}`);
  console.log(`  ${say(trip, result)}`);
  console.log(`  Safer: ${saferTrip ? say(saferTrip, saferTrip) : "none needed or none found"}`);
  if (note) console.log(`  ${note}`);
}
