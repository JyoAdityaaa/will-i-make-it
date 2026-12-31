// Replays a connection on past days and counts how often it was caught.
// Plain code does all the counting. The AI never sees or changes these numbers.
import { toMinutes, toTime } from "./past-runs.js";

export const DAYS_SHOWN = 10;
export const DAYS_NEEDED = 7;

export const VERDICTS = {
  safe: "Safe",
  risky: "Risky",
  avoid: "Don't plan on it",
  unknown: "Not enough records",
};

function byDate(runs, leg, event) {
  const found = new Map();
  for (const run of runs) {
    if (run.service === leg.service && run.place === leg.place && run.event === event) {
      found.set(run.date, run);
    }
  }
  return found;
}

function replayDay(date, first, second, changeMinutes, cutoff) {
  const day = { date };
  if (first.status === "ran") {
    day.arrived = first.actual;
    day.ready = toTime(toMinutes(first.actual) + changeMinutes);
  }
  if (second.status === "ran") day.left = second.actual;

  if (first.status === "cancelled") return { ...day, caught: false, reason: "first-cancelled" };
  if (second.status === "cancelled") return { ...day, caught: false, reason: "second-cancelled" };

  const left = toMinutes(second.actual);
  if (toMinutes(day.ready) > left) return { ...day, caught: false, reason: "too-late" };
  if (cutoff && left + cutoff.minutesAfterDeparture > toMinutes(cutoff.closes)) {
    return { ...day, caught: false, reason: "gate-closed" };
  }
  return { ...day, caught: true, reason: "caught" };
}

/** Turn a count into a verdict. Whole numbers only, so 9 of 10 is always Safe. */
export function verdictFor(caught, days) {
  if (days < DAYS_NEEDED) return "unknown";
  if (caught * 10 >= days * 9) return "safe";
  if (caught * 10 >= days * 6) return "risky";
  return "avoid";
}

/**
 * Replay one connection on the latest past days that both operators have records for.
 *
 * `first` is { service, place } of the arrival. `second` is { service, place, cutoff } of
 * the departure, where cutoff is an optional gate: { closes, minutesAfterDeparture }.
 * A day with a missing or unknown record is left out and never counted either way.
 */
export function replay({ firstRuns, secondRuns, first, second, changeMinutes }) {
  if (!Number.isInteger(changeMinutes) || changeMinutes < 0 || changeMinutes > 600) {
    throw new RangeError("changeMinutes must be a whole number from 0 to 600.");
  }
  const arrivals = byDate(firstRuns, first, "arrival");
  const departures = byDate(secondRuns, second, "departure");
  const days = [...arrivals.keys()]
    .filter((date) => departures.has(date))
    .filter((date) => {
      const pair = [arrivals.get(date), departures.get(date)];
      // A cancellation settles the day, even when the other record is unknown.
      return pair.some((run) => run.status === "cancelled")
        || pair.every((run) => run.status === "ran");
    })
    .sort()
    .slice(-DAYS_SHOWN)
    .map((date) =>
      replayDay(date, arrivals.get(date), departures.get(date), changeMinutes, second.cutoff));

  const caught = days.filter((day) => day.caught).length;
  const verdict = verdictFor(caught, days.length);
  return { first: first.service, second: second.service, changeMinutes, days, caught,
    counted: days.length, verdict, label: VERDICTS[verdict] };
}

/**
 * Find the trip to suggest in place of `result`: the latest-leaving first leg with a Safe
 * onward service, so the traveller changes their plan as little as possible, and then the
 * onward service that leaves soonest. Returns null when nothing is Safe.
 *
 * `firsts` items are { service, place, departs }. `seconds` items are
 * { service, place, departs, cutoff }.
 */
export function findSafer({ firstRuns, secondRuns, firsts, seconds, changeMinutes, result }) {
  const safe = [];
  for (const first of firsts) {
    for (const second of seconds) {
      if (first.service === result.first && second.service === result.second) continue;
      const found = replay({ firstRuns, secondRuns, first, second, changeMinutes });
      if (found.verdict === "safe") {
        safe.push({ found, firstLeaves: toMinutes(first.departs), secondLeaves: toMinutes(second.departs) });
      }
    }
  }
  safe.sort((a, b) => b.firstLeaves - a.firstLeaves || a.secondLeaves - b.secondLeaves);
  return safe.length ? safe[0].found : null;
}
