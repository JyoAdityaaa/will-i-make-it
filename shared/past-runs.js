// The past-runs format, version 2: what really happened to scheduled services at one place.
// It works for any scheduled transport, so nothing here is about buses or trains only.

export const MODES = ["train", "bus", "ferry", "metro", "tram", "flight"];
export const EVENTS = ["arrival", "departure"];

const TIME = /^([0-3]\d|4[0-7]):([0-5]\d)$/;
const LISTED = /^([01]\d|2[0-3]):[0-5]\d$/;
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
  if (!DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

const isText = (value) => typeof value === "string" && value.trim() !== "";

/** List every problem in a past-runs file. An empty list means the file is valid. */
export function findProblems(file) {
  if (file === null || typeof file !== "object" || Array.isArray(file)) return ["The file must be a JSON object."];
  const problems = [];
  if (file.version !== 2) problems.push("version must be 2.");
  if (typeof file.sample !== "boolean") problems.push("sample must be true for invented data, or false for real records.");
  if (!isText(file.source)) problems.push("source must say where the records come from.");
  if (!isText(file.place) || !isText(file.placeName)) problems.push("place and placeName are needed.");
  if (!MODES.includes(file.mode)) problems.push(`mode must be one of ${MODES.join(", ")}.`);
  if (!EVENTS.includes(file.event)) problems.push(`event must be one of ${EVENTS.join(", ")}.`);
  if (!Array.isArray(file.services)) return [...problems, "services must be a list."];
  const seen = new Set();
  file.services.forEach((item, index) => {
    const add = (text) => problems.push(`services[${index}]: ${text}`);
    if (item === null || typeof item !== "object") return add("must be an object.");
    if (!isText(item.service)) add("service is missing.");
    else if (seen.has(item.service)) add("this service appears twice.");
    seen.add(item.service);
    if (!isText(item.name)) add("name is missing.");
    if (typeof item.scheduled !== "string" || !LISTED.test(item.scheduled)) add("scheduled must be a time such as 19:15.");
    if (item.days === null || typeof item.days !== "object" || Array.isArray(item.days)) return add("days must be an object.");
    for (const [date, actual] of Object.entries(item.days)) {
      if (!isDate(date)) add(`${date} is not a date such as 2026-12-20.`);
      if (actual !== "cancelled" && !(typeof actual === "string" && TIME.test(actual))) {
        add(`${date} needs a time such as 19:32, or "cancelled".`);
      }
    }
  });
  return problems;
}

/** The middle value, so one very late day does not move it. */
export function median(numbers) {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/** Minutes late on every recorded day that it ran. Early is below zero. */
export function lateness({ scheduled, days }) {
  return Object.values(days).filter((actual) => actual !== "cancelled")
    .map((actual) => toMinutes(actual) - toMinutes(scheduled));
}

/** How late one service ran, counted over every recorded day. */
export function summarise(service) {
  const late = lateness(service);
  return {
    days: Object.keys(service.days).length,
    cancelled: Object.values(service.days).filter((actual) => actual === "cancelled").length,
    usualMinutesLate: median(late),
    mostMinutesLate: late.length ? Math.max(...late) : null,
  };
}
