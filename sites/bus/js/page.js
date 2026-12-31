import { stand } from "../bus-actions.js";
import { MOST_SEATS } from "./bus-stand.js";
import { askToHold } from "./hold-form.js";
import { addDays, clock, dateLabel, todayInIndia } from "../shared/dates.js";
import { toMinutes } from "../shared/past-runs.js";

const $ = (selector) => document.querySelector(selector);
const make = (tag, text = "", className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};

class Page {
  start() {
    $("#gate").textContent = stand.services.gate;
    $("#board tbody").replaceChildren(...stand.services.services.map((bus) => this.boardRow(bus)));
    const form = $("#hold-form");
    form.elements.bus.replaceChildren(...stand.services.services.map(({ service, name }) => new Option(name, service)));
    const today = todayInIndia();
    Object.assign(form.elements.date, { min: today, max: addDays(today, 30), value: addDays(today, 1) });
    form.elements.seats.max = MOST_SEATS;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.reviewHold();
    });
    window.addEventListener("storage", () => this.showHolds());
    const asked = new URLSearchParams(location.search).get("bus");
    this.showPast(stand.ids().includes(asked) ? asked : "last-bus");
    this.showHolds();
  }

  boardRow({ service, name, departs, seatsLeft }) {
    const row = make("tr");
    const button = make("button", "Past departures");
    button.type = "button";
    button.dataset.bus = service;
    button.setAttribute("aria-label", `Past departures of the ${name}`);
    button.addEventListener("click", () => this.showPast(service));
    const last = make("td");
    last.append(button);
    row.append(make("td", clock(departs), "num"), make("td", stand.services.to), make("td", String(seatsLeft), "num"), last);
    return row;
  }

  showPast(bus) {
    const summary = stand.pastDepartures(bus);
    $("#past-title").textContent = `${summary.name}: past departures`;
    $("#past-summary").textContent = `Left ${summary.averageMinutesLate} minutes late on average over ${summary.days} sample days.`
      + (summary.days < 7 ? " That is too few days to judge a connection." : "");
    $("#past tbody").replaceChildren(...stand.days(bus).map((run) => {
      const minutes = toMinutes(run.actual) - toMinutes(run.scheduled);
      const row = make("tr");
      row.append(make("td", dateLabel(run.date)), make("td", clock(run.scheduled), "num"),
        make("td", clock(run.actual), "num"), make("td", minutes ? `${minutes} min late` : "On time"));
      return row;
    }));
    for (const button of document.querySelectorAll("#board button")) {
      button.setAttribute("aria-pressed", String(button.dataset.bus === bus));
    }
  }

  async reviewHold() {
    const { bus, date, seats } = $("#hold-form").elements;
    const request = { bus: bus.value, date: date.value, seats: seats.valueAsNumber };
    const reason = stand.problem(request);
    $("#hold-problem").textContent = reason;
    if (reason) return;
    const dialog = make("dialog", "", "hold-dialog");
    const box = make("div");
    dialog.append(box);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    const result = await askToHold(box, stand, request);
    if (!result.ok) return dialog.close();
    this.showHolds();
    const close = make("button", "Close", "button");
    close.type = "button";
    close.addEventListener("click", () => dialog.close());
    box.append(close);
  }

  showHolds() {
    const holds = stand.holds();
    $("#no-holds").hidden = holds.length > 0;
    $("#holds").replaceChildren(...holds.map((hold) => {
      const item = make("li");
      const about = stand.describe(hold);
      const text = make("div");
      text.append(make("strong", hold.reference, "reference"),
        make("p", `${about.Bus}, ${about.Date}, ${hold.seats} ${hold.seats === 1 ? "seat" : "seats"}${hold.name ? `, for ${hold.name}` : ""}`),
        make("p", `Held until ${about["Held until"]}`, "muted"));
      const release = make("button", "Release seats", "button quiet");
      release.type = "button";
      release.setAttribute("aria-label", `Release seats held as ${hold.reference}`);
      release.addEventListener("click", () => {
        stand.release(hold.reference);
        this.showHolds();
        $("#holds-title").focus();
      });
      item.append(text, release);
      return item;
    }));
  }
}

export const page = new Page();
page.start();
