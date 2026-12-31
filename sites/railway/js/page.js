import { records } from "../rail-actions.js";
import { RailRecords } from "./rail-records.js";
import { PlaceBox } from "../common/place-box.js";
import { clock, dateLabel } from "../shared/dates.js";
import { summarise, toMinutes } from "../shared/past-runs.js";

const $ = (selector) => document.querySelector(selector);
const FIRST = 12;
const make = (tag, text = "", className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};
const late = (minutes) => (minutes > 0 ? `${minutes} min late` : minutes < 0 ? `${-minutes} min early` : "On time");

class Page {
  start() {
    new PlaceBox($("#station"), { search: (typed) => records.places.search(typed), choose: (station) => station && this.open(station.code) });
    $("#more").addEventListener("click", () => this.list(this.trains.length));
    const asked = new URLSearchParams(location.search).get("at");
    return this.open(records.places.find(asked || "MRK") ? asked || "MRK" : "MRK");
  }

  async open(code) {
    const found = await records.trains(code);
    $("#problem").textContent = found.ok ? "" : found.reason;
    if (!found.ok) return;
    this.trains = found.trains;
    $("#station").value = found.station.name;
    $("#board-title").textContent = `Trains arriving at ${found.station.name}`;
    $("#file").href = `data/${found.station.code}.json`;
    $("#updated").textContent = `Records up to ${dateLabel(found.updated)}. Source: ${found.source}`;
    this.list(FIRST);
    this.show(this.trains.reduce((best, train) => (Object.keys(train.days).length > Object.keys(best.days).length ? train : best)));
  }

  list(count) {
    $("#board tbody").replaceChildren(...this.trains.slice(0, count).map((train) => {
      const row = make("tr");
      const button = make("button", "Past arrivals");
      button.type = "button";
      button.dataset.train = train.service;
      button.setAttribute("aria-label", `Past arrivals of ${train.service} ${train.name}`);
      button.addEventListener("click", () => {
        this.show(train);
        $("#past-title").focus();
      });
      const last = make("td");
      last.append(button);
      row.append(make("td", clock(train.scheduled), "num"), make("td", `${train.service} ${train.name}`),
        make("td", RailRecords.runs(train.on)), last);
      return row;
    }));
    $("#more").hidden = count >= this.trains.length;
    $("#more").textContent = `Show all ${this.trains.length} trains`;
    this.mark();
  }

  mark() {
    for (const button of document.querySelectorAll("#board button")) {
      button.setAttribute("aria-pressed", String(button.dataset.train === this.shown));
    }
  }

  show(train) {
    this.shown = train.service;
    const { days, cancelled, usualMinutesLate, mostMinutesLate } = summarise(train);
    $("#past-title").textContent = `${train.service} ${train.name}: past arrivals`;
    $("#past-summary").textContent = usualMinutesLate === null ? "It has no recorded arrivals."
      : `Usually ${late(usualMinutesLate).toLowerCase()} over ${days} recorded days. The latest was ${late(mostMinutesLate).toLowerCase()}.`
        + (cancelled ? ` Cancelled on ${cancelled} of them.` : "") + (days < 7 ? " That is too few days to judge a connection." : "");
    $("#past tbody").replaceChildren(...Object.entries(train.days).reverse().map(([date, actual]) => {
      const row = make("tr");
      const ran = actual !== "cancelled";
      row.append(make("td", dateLabel(date)), make("td", clock(train.scheduled), "num"), make("td", ran ? clock(actual) : "–", "num"),
        make("td", ran ? late(toMinutes(actual) - toMinutes(train.scheduled)) : "Cancelled"));
      return row;
    }));
    this.mark();
  }
}

await new Page().start();
