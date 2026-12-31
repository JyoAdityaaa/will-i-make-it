import { RailRecords } from "./rail-records.js";
import { clock } from "../shared/dates.js";
import { dateLabel } from "../shared/dates.js";
import { toMinutes } from "../shared/past-runs.js";

const records = await RailRecords.load();
const board = document.querySelector("#board tbody");
const past = document.querySelector("#past tbody");

const cell = (text, className = "") => {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
};

function lateness({ status, scheduled, actual }) {
  if (status === "cancelled") return "Cancelled";
  const minutes = toMinutes(actual) - toMinutes(scheduled);
  return minutes ? `${minutes} min late` : "On time";
}

function show(train) {
  const summary = records.pastArrivals(train);
  document.querySelector("#past-title").textContent = `${summary.name}: past arrivals at ${summary.place}`;
  document.querySelector("#past-summary").textContent =
    `${summary.averageMinutesLate} minutes late on average over ${summary.days} sample days. The latest was ${summary.mostMinutesLate} minutes late.`
    + (summary.cancelled ? ` Cancelled on ${summary.cancelled} of them.` : "");
  past.replaceChildren(...records.days(train).map((run) => {
    const row = document.createElement("tr");
    row.append(cell(dateLabel(run.date)), cell(clock(run.scheduled), "num"),
      cell(run.actual ? clock(run.actual) : "–", "num"), cell(lateness(run)));
    return row;
  }));
  for (const button of board.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.train === train));
  }
}

board.replaceChildren(...records.services.services.map(({ service, name, departs, arrives }) => {
  const row = document.createElement("tr");
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.train = service;
  button.textContent = "Past arrivals";
  button.setAttribute("aria-label", `Past arrivals of the ${name}`);
  button.addEventListener("click", () => show(service));
  const last = cell("");
  last.append(button);
  row.append(cell(clock(departs), "num"), cell(records.services.to), cell(clock(arrives), "num"), last);
  return row;
}));

const asked = new URLSearchParams(location.search).get("train");
show(records.ids().includes(asked) ? asked : "evening-train");
