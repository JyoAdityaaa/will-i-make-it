// Replays a connection on past days and counts how often it was caught.
// Plain code does all the counting. The AI never sees or changes these numbers.
import { lateness, median, toMinutes } from "./past-runs.js";
import { addDays } from "./dates.js";

export const DAYS_NEEDED = 7;
/** With fewer recorded days than this, the onward service's listed time is used. */
export const DAYS_FOR_USUAL = 3;
/** A safer trip never waits longer than this at the change, in minutes. */
export const LONGEST_WAIT = 240;
const DAY = 24 * 60;

export const VERDICTS = {
  safe: "Safe",
  risky: "Risky",
  avoid: "Don't plan on it",
  unknown: "Not enough records",
};

/** Turn a count into a verdict. Whole numbers only, so 9 of 10 is always Safe. */
export function verdictFor(caught, days) {
  if (days < DAYS_NEEDED) return "unknown";
  if (caught * 10 >= days * 9) return "safe";
  if (caught * 10 >= days * 6) return "risky";
  return "avoid";
}

/** Minutes from the first service's listed arrival to the second's listed departure. */
export function listedGap(first, second) {
  return (toMinutes(second.scheduled) - toMinutes(first.scheduled) + DAY) % DAY;
}

/** When the onward service usually leaves, against its listed time, and how we know. */
export function usualLeaving(second) {
  const late = lateness(second);
  return late.length < DAYS_FOR_USUAL ? { minutes: 0, from: "timetable" } : { minutes: median(late), from: "records" };
}

/**
 * Replay one connection on every recorded day of the first service.
 *
 * On a day with a record of the onward service, its real leaving time is used. On other
 * days its usual leaving time is used, and the day is marked `estimated`. A day the first
 * service has no record for is left out and never counted either way.
 */
export function replay({ first, second, changeMinutes }) {
  if (!Number.isInteger(changeMinutes) || changeMinutes < 0 || changeMinutes > 600) {
    throw new RangeError("changeMinutes must be a whole number from 0 to 600.");
  }
  // A listed time earlier in the day than the arrival means the next day's service.
  const nextDay = toMinutes(second.scheduled) < toMinutes(first.scheduled);
  const usual = usualLeaving(second);
  const days = Object.keys(first.days).sort().map((date) => {
    const arrived = first.days[date];
    const real = second.days[nextDay ? addDays(date, 1) : date];
    if (arrived === "cancelled") return { date, caught: false, reason: "first-cancelled" };
    const ready = toMinutes(arrived) + changeMinutes;
    const day = { date, arrived, ready, estimated: real === undefined || real === "cancelled" };
    if (real === "cancelled") return { ...day, estimated: false, caught: false, reason: "second-cancelled" };
    day.left = (real === undefined ? toMinutes(second.scheduled) + usual.minutes : toMinutes(real)) + (nextDay ? DAY : 0);
    return { ...day, caught: ready <= day.left, reason: ready <= day.left ? "caught" : "too-late" };
  });
  const caught = days.filter((day) => day.caught).length;
  const cancelled = days.filter(({ reason }) => reason === "first-cancelled").map(({ date }) => date);
  const verdict = verdictFor(caught, days.length);
  return { first: first.service, second: second.service, changeMinutes, nextDay, days, caught, counted: days.length, cancelled,
    secondRecorded: days.filter(({ estimated, left }) => left !== undefined && !estimated).length,
    secondFrom: usual.from, verdict, label: VERDICTS[verdict] };
}

/**
 * Find the trip to suggest in place of `result`: the Safe one that changes the traveller's
 * plan least. That is the first service nearest in time to the one they chose, starting
 * with that same service, and then the onward service that leaves soonest.
 *
 * `minutesFor(second)` gives the time to change. Returns null when nothing is Safe.
 */
export function findSafer({ firsts, seconds, minutesFor, result }) {
  const chosen = toMinutes(firsts.find(({ service }) => service === result.first).scheduled);
  const apart = (first) => Math.abs(toMinutes(first.scheduled) - chosen);
  for (const first of [...firsts].sort((a, b) => apart(a) - apart(b))) {
    const onward = seconds.map((second) => ({ second, gap: listedGap(first, second) }))
      .filter(({ second, gap }) => gap >= minutesFor(second) && gap <= LONGEST_WAIT)
      .sort((a, b) => a.gap - b.gap);
    for (const { second } of onward) {
      if (first.service === result.first && second.service === result.second) continue;
      const found = replay({ first, second, changeMinutes: minutesFor(second) });
      if (found.verdict === "safe") return found;
    }
  }
  return null;
}
