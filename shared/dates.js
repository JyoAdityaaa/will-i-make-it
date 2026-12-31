// Dates in India time, because every trip in this demo is in India.

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in India, such as "2027-01-12". */
export function todayInIndia(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

/** The time in India as minutes after midnight. */
export function minutesInIndia(now = new Date()) {
  const text = new Intl.DateTimeFormat("en-GB",
    { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(now);
  const [hours, minutes] = text.split(":").map(Number);
  return hours * 60 + minutes;
}

export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The day of the week, from 1 for Monday to 7 for Sunday. */
export function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** "Sat 16 Jan 2027". */
export function dateLabel(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB",
    { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .formatToParts(new Date(`${date}T00:00:00Z`)).map(({ type, value }) => [type, value]));
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}`;
}

/** Why a travel date is not allowed, or "" when it is fine. */
export function dateProblem(date, now = new Date(), daysAhead = 30) {
  if (typeof date !== "string" || !DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))
    || addDays(date, 0) !== date) return "Choose a real travel date.";
  const today = todayInIndia(now);
  if (date < today) return "That date has passed. Choose today or later.";
  if (date > addDays(today, daysAhead)) return `Choose a date within the next ${daysAhead} days.`;
  return "";
}

/** "18:39" as "6:39 PM". Times past midnight, such as "24:10", say "next day". */
export function clock(time) {
  const [hours, minutes] = time.split(":").map(Number);
  const hour = hours % 24;
  return `${hour % 12 || 12}:${String(minutes).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}${hours > 23 ? " next day" : ""}`;
}
