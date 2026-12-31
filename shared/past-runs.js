// The past-runs.json format: what really happened to scheduled services on past days.
// It works for any scheduled transport, so nothing here is about buses or trains only.

export const MODES = ["train", "bus", "ferry", "metro", "tram", "flight"];
export const EVENTS = ["arrival", "departure"];
export const STATUSES = ["ran", "cancelled", "unknown"];

const TIME = /^([0-3]\d|4[0-7]):([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Turn "19:32" into minutes after midnight of the service date. Hours go up to 47, so
 * "24:10" is ten past midnight on the next day.
 */
export function toMinutes(time) {
  const match = TIME.exec(time);
  if (!match) throw new RangeError(`Not a time such as 19:32: ${time}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Turn minutes after midnight back into "19:32". */
export function toTime(minutes) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function isDate(text) {
  if (typeof text !== "string" || !DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

const isText = (value) => typeof value === "string" && value.trim() !== "";
const isTime = (value) => typeof value === "string" && TIME.test(value);

/**
 * List every problem in a past-runs file. An empty list means the file is valid.
 */
export function findProblems(file) {
  if (file === null || typeof file !== "object" || Array.isArray(file)) {
    return ["The file must be a JSON object."];
  }
  const problems = [];
  if (file.version !== 1) problems.push("version must be 1.");
  if (typeof file.sample !== "boolean") {
    problems.push("sample must be true for invented data, or false for real records.");
  }
  if (!isText(file.source)) problems.push("source must say where the records come from.");
  if (!Array.isArray(file.runs)) return [...problems, "runs must be a list."];

  const seen = new Set();
  file.runs.forEach((run, index) => {
    const add = (text) => problems.push(`runs[${index}]: ${text}`);
    if (run === null || typeof run !== "object") return add("must be an object.");
    if (!isText(run.service)) add("service is missing.");
    if (!isText(run.place)) add("place is missing.");
    if (!MODES.includes(run.mode)) add(`mode must be one of ${MODES.join(", ")}.`);
    if (!EVENTS.includes(run.event)) add(`event must be one of ${EVENTS.join(", ")}.`);
    if (!STATUSES.includes(run.status)) add(`status must be one of ${STATUSES.join(", ")}.`);
    if (!isDate(run.date)) add("date must be a real date such as 2026-12-20.");
    if (!isTime(run.scheduled)) add("scheduled must be a time such as 19:15.");
    if (run.status === "ran" && !isTime(run.actual)) add("a run that ran needs an actual time.");
    if (run.status !== "ran" && run.actual !== undefined) {
      add("only a run that ran can have an actual time.");
    }
    const key = [run.service, run.place, run.event, run.date].join("|");
    if (seen.has(key)) add("this service, place, event and date appear twice.");
    seen.add(key);
  });
  return problems;
}

/** How late one service ran, counted over every recorded day. */
export function summarise(runs, service) {
  const own = runs.filter((run) => run.service === service);
  const late = own.filter((run) => run.status === "ran")
    .map((run) => toMinutes(run.actual) - toMinutes(run.scheduled));
  return {
    days: own.length,
    cancelled: own.filter((run) => run.status === "cancelled").length,
    averageMinutesLate: late.length ? Math.round(late.reduce((sum, n) => sum + n, 0) / late.length) : null,
    mostMinutesLate: late.length ? Math.max(...late) : null,
  };
}
