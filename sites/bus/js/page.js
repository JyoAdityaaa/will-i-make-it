import { stand } from "../bus-actions.js";
import { BusStand, DAYS_AHEAD, MOST_SEATS } from "./bus-stand.js";
import { askToHold } from "./hold-form.js";
import { PlaceBox } from "../common/place-box.js";
import { addDays, clock, dateLabel, todayInIndia } from "../shared/dates.js";
import { findPlaces } from "../shared/places.js";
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
  async start() {
    new PlaceBox($("#station"), { search: (typed) => stand.places.search(typed), choose: (station) => station && this.open(station.code) });
    new PlaceBox($("#to"), {
      search: (typed) => findPlaces(this.names, typed, {}),
      choose: (place) => place && this.open(this.station.code, place.name),
    });
    $("#to").addEventListener("change", () => {
      if (!$("#to").value.trim()) this.open(this.station.code);
    });
    $("#more").addEventListener("click", () => this.list(this.buses.length));
    const form = $("#hold-form");
    const today = todayInIndia();
    Object.assign(form.elements.date, { min: today, max: addDays(today, DAYS_AHEAD), value: addDays(today, 1) });
    form.elements.seats.max = MOST_SEATS;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.reviewHold();
    });
    window.addEventListener("storage", () => this.showHolds());
    this.showHolds();
    const params = new URLSearchParams(location.search);
    await this.open(params.get("at") || "MRK", params.get("to") || "") || await this.open("MRK");
  }

  /** Show the buses near a station, only those to one place when it is given. */
  async open(code, to = "") {
    const found = await stand.buses(code, to);
    $("#problem").textContent = found.ok ? "" : found.reason;
    if (!found.ok) return false;
    Object.assign(this, { station: found.station, place: found.place, buses: found.buses, goesTo: found.goesTo });
    this.names = (await stand.places.at(found.station.code)).file.places.map((name) => ({ name }));
    $("#station").value = found.station.name;
    $("#to").value = found.place ?? "";
    $("#board-title").textContent = `Buses near ${found.station.name} station${found.place ? ` to ${found.place}` : ""}`;
    $("#file").href = `data/${found.station.code}.json`;
    $("#updated").textContent = `Source: ${found.source}`;
    $("#hold-form").elements.bus.replaceChildren(...this.buses.map((bus) =>
      new Option(`${clock(bus.scheduled)} ${bus.name} to ${this.place ?? this.goesTo(bus)}`, bus.service)));
    this.list(FIRST);
    this.showPast(this.buses.reduce((best, bus) => (Object.keys(bus.days).length > Object.keys(best.days).length ? bus : best)));
    return true;
  }

  list(count) {
    $("#board tbody").replaceChildren(...this.buses.slice(0, count).map((bus) => {
      const row = make("tr");
      const button = make("button", "Past departures");
      button.type = "button";
      button.dataset.bus = bus.service;
      button.setAttribute("aria-label", `Past departures of the ${clock(bus.scheduled)} ${bus.name}`);
      button.addEventListener("click", () => {
        this.showPast(bus);
        $("#past-title").focus();
      });
      const last = make("td");
      last.append(button);
      row.append(make("td", clock(bus.scheduled), "num"), make("td", `${bus.name} to ${this.goesTo(bus)}`),
        make("td", `${bus.stop}, ${bus.km} km from the station`), last);
      return row;
    }));
    $("#more").hidden = count >= this.buses.length;
    $("#more").textContent = `Show all ${this.buses.length} buses`;
    this.mark();
  }

  mark() {
    for (const button of document.querySelectorAll("#board button")) {
      button.setAttribute("aria-pressed", String(button.dataset.bus === this.shown));
    }
  }

  showPast(bus) {
    this.shown = bus.service;
    const { days, usualMinutesLate } = summarise(bus);
    $("#past-title").textContent = `${clock(bus.scheduled)} ${bus.name}: past departures`;
    $("#past-summary").textContent = days ? `Usually left ${late(usualMinutesLate).toLowerCase()} over ${days} recorded ${days === 1 ? "day" : "days"}.`
      + (days < 3 ? " That is too few, so the timetable is used instead." : "") : "No real leaving times were recorded for this bus. Only its timetable is known.";
    $("#past").hidden = !days;
    $("#past tbody").replaceChildren(...Object.entries(bus.days).reverse().map(([date, actual]) => {
      const row = make("tr");
      row.append(make("td", dateLabel(date)), make("td", clock(bus.scheduled), "num"),
        make("td", clock(actual), "num"), make("td", late(toMinutes(actual) - toMinutes(bus.scheduled))));
      return row;
    }));
    this.mark();
  }

  async reviewHold() {
    const { bus, date, seats } = $("#hold-form").elements;
    const found = await stand.find({ station: this.station.code, to: this.place, bus: bus.value, date: date.value, seats: seats.valueAsNumber });
    $("#hold-problem").textContent = found.ok ? "" : found.reason;
    if (!found.ok) return;
    const dialog = make("dialog", "", "hold-dialog");
    const box = make("div");
    dialog.append(box);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    const result = await askToHold(box, stand, found.booking);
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
      const about = BusStand.describe(hold);
      const text = make("div");
      text.append(make("strong", hold.reference, "reference"),
        make("p", `${about.Bus}, ${about.Route}, ${about.Date}, ${hold.seats} ${hold.seats === 1 ? "seat" : "seats"}${hold.name ? `, for ${hold.name}` : ""}`),
        make("p", `Held until ${about["Held until"]}`, "muted"));
      const release = make("button", "Remove hold", "button quiet");
      release.type = "button";
      release.setAttribute("aria-label", `Remove practice hold ${hold.reference}`);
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
await page.start();
