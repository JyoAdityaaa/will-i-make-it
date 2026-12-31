import { SITES } from "./sites.js";
import { MOST_SEATS, PARTNERS, TripPlanner } from "./trip-planner.js";
import { addDays, clock, dateLabel, todayInIndia } from "../shared/dates.js";
import { toMinutes } from "../shared/past-runs.js";

const $ = (selector) => document.querySelector(selector);
const make = (tag, text = "", className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};
const button = (text, className, onClick) => {
  const element = make("button", text, `button ${className}`);
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
};
const seatsText = (seats) => `${seats} ${seats === 1 ? "seat" : "seats"}`;

const REASONS = {
  caught: "Caught the bus",
  "too-late": "Missed the bus",
  "first-cancelled": "Train cancelled",
  "second-cancelled": "Bus cancelled",
  "gate-closed": "Forest gate closed",
};

const response = await fetch(new URL("../route.json", import.meta.url));
export const planner = new TripPlanner(await response.json(), SITES);

class Page {
  start() {
    this.form = $("#trip-form");
    const { train, bus, date, changeMinutes, seats } = this.form.elements;
    train.replaceChildren(...planner.route.trains.map(({ service, name, arrives }) => new Option(`${name}, due ${clock(arrives)}`, service)));
    bus.replaceChildren(...planner.route.buses.map(({ service, name }) => new Option(name, service)));
    const today = todayInIndia();
    Object.assign(date, { min: today, max: addDays(today, 30) });
    seats.max = MOST_SEATS;
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.saveForm()) this.check();
    });
    this.form.addEventListener("change", () => this.saveForm());
    changeMinutes.addEventListener("input", () => {
      $("#change-value").textContent = `${changeMinutes.value} min`;
    });
    planner.addEventListener("change", () => this.show());
    window.addEventListener("message", (event) => this.holdAnswer(event));
    this.show();
  }

  /** Move the form into the trip. Keeps an answer on screen in step with the slider. */
  saveForm() {
    const { train, bus, date, changeMinutes, seats } = this.form.elements;
    const hadAnswer = Boolean(planner.answer);
    const saved = planner.setTrip({ train: train.value, bus: bus.value, date: date.value,
      changeMinutes: changeMinutes.valueAsNumber, seats: seats.valueAsNumber });
    $("#form-problem").textContent = saved.ok ? "" : saved.reason;
    if (saved.ok && hadAnswer && !planner.answer) this.check();
    return saved.ok;
  }

  async check() {
    if (planner.missing().length) return this.askPermission();
    this.message("Counting past days…");
    const checked = await planner.check();
    if (!checked.ok && !checked.stale) this.message(checked.reason);
  }

  message(text) {
    $("#answer-body").replaceChildren(make("p", text, "status"));
  }

  /** One question per partner, before this page reads anything from it. */
  askPermission() {
    const [partner] = planner.missing();
    if (!partner) return this.check();
    const { name, reads } = PARTNERS[partner];
    const title = make("h3", `Ask ${name}?`);
    title.tabIndex = -1;
    const row = make("div", "", "row");
    row.append(
      button("Allow", "", () => {
        planner.allow(partner);
        this.askPermission();
      }),
      button("Not now", "quiet", () => this.message(`I can't check this trip without the records from ${name}. Press Check my trip to try again.`)),
    );
    const card = make("div", "", "permission");
    card.append(title, make("p", `This page will read ${reads} from ${new URL(SITES[partner]).host}. It sends nothing about you. You won't be asked again until you reload.`), row);
    $("#answer-body").replaceChildren(card);
    title.focus();
  }

  show() {
    const { elements } = this.form;
    for (const [name, value] of Object.entries(planner.trip)) {
      if (document.activeElement !== elements[name] || name !== "seats") elements[name].value = value;
    }
    $("#change-value").textContent = `${planner.trip.changeMinutes} min`;
    if (planner.answer) this.showAnswer(planner.answer);
    else if (!$("#answer-body .permission")) $("#answer-body").replaceChildren($("#answer-empty").content.cloneNode(true));
    this.showCard();
  }

  showAnswer({ result, safer }) {
    const box = make("div", "", `answer ${result.verdict}`);
    const verdict = make("h2", result.label, "verdict");
    const unknown = result.verdict === "unknown";
    const line = make("p", unknown
      ? `There are only ${result.counted} past days with records for both. I need at least 7 to answer.`
      : `You would have caught the bus on ${result.caught} of the last ${result.counted} recorded days.`, "lead");
    box.append(verdict, line);
    if (result.days.length) box.append(this.dayPicker(result));
    if (safer) box.append(this.saferCard(safer));
    else if (result.verdict !== "safe") {
      box.append(make("p", "No trip on this route was caught on 9 of 10 days with this much time to change. Consider staying the night at Markapur."));
    }
    $("#answer-body").replaceChildren(box);
  }

  /** One column per past day: when you reach the bus stand against when the bus left. */
  dayPicker({ days, changeMinutes }) {
    const box = make("div", "", "days");
    const times = days.flatMap(({ ready, left }) => [ready, left]).filter(Boolean).map(toMinutes);
    const low = Math.min(...times);
    const span = Math.max(...times) - low || 1;
    const place = (time) => `${6 + ((toMinutes(time) - low) / span) * 82}%`;
    const strip = make("div", "", "strip");
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "Past days. Choose one to see its times.");
    const detail = make("p", "", "day-detail");
    detail.setAttribute("aria-live", "polite");
    const columns = days.map((day) => {
      const column = make("button", "", `day ${day.caught ? "caught" : "missed"}`);
      column.type = "button";
      column.setAttribute("aria-label", `${dateLabel(day.date)}: ${REASONS[day.reason]}`);
      const lane = make("span", "", "lane");
      for (const [kind, time] of [["you", day.ready], ["bus", day.left]]) {
        if (!time) continue;
        const mark = make("span", "", kind);
        mark.style.top = place(time);
        lane.append(mark);
      }
      if (day.ready && day.left) {
        const gap = make("span", "", "gap");
        const [a, b] = [day.ready, day.left].sort();
        gap.style.top = place(a);
        gap.style.height = `calc(${place(b)} - ${place(a)})`;
        lane.prepend(gap);
      }
      column.append(lane, make("span", day.caught ? "✓" : "✗", "tick"), make("span", String(Number(day.date.slice(8))), "date num"));
      column.addEventListener("click", () => {
        for (const other of columns) other.setAttribute("aria-pressed", String(other === column));
        const parts = [`${dateLabel(day.date)}.`];
        if (day.arrived) parts.push(`Train arrived ${clock(day.arrived)}, so you reach the bus at ${clock(day.ready)}.`);
        if (day.left) parts.push(`The bus left at ${clock(day.left)}.`);
        parts.push(`${REASONS[day.reason]}.`);
        detail.textContent = parts.join(" ");
      });
      return column;
    });
    strip.append(...columns);
    const key = make("p", "", "key");
    key.append(make("span", "", "you"), make("span", `You reach the bus, ${changeMinutes} min after the train`),
      make("span", "", "bus"), make("span", "The bus leaves"));
    const missed = days.findIndex((day) => !day.caught);
    box.append(key, strip, detail);
    columns[Math.max(missed, 0)].click();
    return box;
  }

  saferCard(safer) {
    const card = make("div", "", "safer");
    const text = make("div");
    text.append(make("h3", `Safer: ${planner.train(safer.first).name}, then ${planner.bus(safer.second).name}`),
      make("p", `Caught on ${safer.caught} of ${safer.counted} recorded days.`));
    card.append(text, button("Use this trip", "", async () => {
      const checked = await planner.useSafer();
      if (!checked.ok) return this.message(checked.reason);
      const verdict = $("#answer-body .verdict");
      verdict.tabIndex = -1;
      verdict.focus();
    }));
    return card;
  }

  showCard() {
    const { trip, hold } = planner;
    const facts = {
      Train: `${planner.train().name}, due ${clock(planner.train().arrives)}`,
      Bus: planner.bus().name,
      Date: dateLabel(trip.date),
      Seats: String(trip.seats),
    };
    $("#card-facts").replaceChildren(...Object.entries(facts).flatMap(([label, value]) => [make("dt", label), make("dd", value)]));
    const end = $("#card-end");
    if (hold) {
      const link = make("a", "Open My holds on the bus site");
      link.href = `${SITES.bus}/#holds-title`;
      link.target = "_blank";
      link.rel = "noopener";
      end.replaceChildren(make("p", hold.reference, "reference"),
        make("p", `${seatsText(hold.seats)} held until ${hold.heldUntil}. This is a demo hold, not a ticket.`), link);
      return;
    }
    if (this.holding) return;
    const ready = planner.answer !== null;
    const start = button(`Hold ${seatsText(trip.seats)}`, "", () => this.openHold());
    start.disabled = !ready;
    end.replaceChildren(start, make("p", ready
      ? "Opens Demo Bus Stand's own window. You confirm there. Nothing to pay."
      : "Check the trip first.", "muted"));
  }

  /** Open the bus site's own hold window. Only that site can hold a seat. */
  openHold() {
    const { bus, date, seats } = planner.trip;
    const query = new URLSearchParams({ bus, date, seats });
    const popup = window.open(`${SITES.bus}/hold.html?${query}`, "_blank", "popup,width=560,height=680");
    if (!popup) return this.holdMessage("Your browser blocked the window. Allow pop-ups for this page, then try again.");
    this.holding = popup;
    this.holdMessage("Confirm in the Demo Bus Stand window.");
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (!popup.closed) return;
      // Give an answer already on its way a moment to arrive.
      clearInterval(this.watch);
      setTimeout(() => {
        if (this.holding !== popup) return;
        this.holding = null;
        this.holdMessage("The window closed without an answer, so I can't confirm the hold. Check My holds on the bus site before you try again.");
      }, 400);
    }, 400);
  }

  holdAnswer({ origin, source, data }) {
    if (origin !== SITES.bus || !this.holding || source !== this.holding || data?.type !== "demo-bus-stand-hold") return;
    this.holding = null;
    clearInterval(this.watch);
    const { result } = data;
    if (result?.ok === true && /^DB-[A-Z0-9]{4}$/.test(result.reference)) planner.held(result);
    else this.holdMessage(String(result?.reason || "The bus site gave no reason. No seat is confirmed."));
  }

  holdMessage(text) {
    const again = button("Hold seats", "quiet", () => this.openHold());
    const status = make("p", text);
    status.setAttribute("role", "status");
    $("#card-end").replaceChildren(status, ...(this.holding ? [] : [again]));
  }
}

export const page = new Page();
page.start();
