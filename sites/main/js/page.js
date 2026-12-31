import { SITES } from "./sites.js";
import { MOST_SEATS, PARTNERS, TripPlanner } from "./trip-planner.js";
import { addDays, clock, dateLabel, todayInIndia } from "../shared/dates.js";
import { toTime } from "../shared/past-runs.js";
import { PlaceBox } from "../common/place-box.js";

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
const EXAMPLES = [["GNT", "Srisailam"], ["SC", "Tirumala"], ["VSKP", "Araku"], ["TPTY", "Mantralayam"], ["SBC", "Lepakshi"]];
const minutesClock = (minutes) => clock(toTime(minutes));
const seatsText = (seats) => `${seats} ${seats === 1 ? "seat" : "seats"}`;

const REASONS = {
  caught: "Caught the bus",
  "too-late": "Missed the bus",
  "first-cancelled": "Train cancelled",
  "second-cancelled": "Bus cancelled",
};

const response = await fetch(new URL("../places.json", import.meta.url));
export const planner = new TripPlanner(await response.json(), SITES);

class Page {
  start() {
    this.form = $("#trip-form");
    this.places = { from: null, to: null }; // what the two boxes hold, before they make a trip
    const { from, to, date, changeMinutes, seats } = this.form.elements;
    const shorter = (name) => name.replace(/ \(.*/, "");
    new PlaceBox(from, {
      search: (typed) => planner.searchStations(typed), note: ({ code }) => code,
      choose: (station) => this.choosePlace("from", station?.code),
    });
    new PlaceBox(to, {
      search: (typed) => planner.searchDestinations(typed), note: ({ total }) => `${total} ${total === 1 ? "bus" : "buses"} a day from railway stations`,
      choose: (place) => this.choosePlace("to", place?.name),
    });
    const today = todayInIndia();
    Object.assign(date, { min: today, max: addDays(today, 30) });
    seats.max = MOST_SEATS;
    const empty = $("#answer-empty").content;
    empty.querySelector("#examples").replaceChildren(...EXAMPLES.filter(([code, name]) => planner.changesFor(code, name).length)
      .map(([code, name]) => {
        const chip = make("button", `${shorter(planner.station(code).name)} to ${name}`, "chip");
        chip.type = "button";
        Object.assign(chip.dataset, { from: code, to: name });
        return chip;
      }));
    $("#answer-body").addEventListener("click", ({ target }) => {
      if (!target.matches(".chip")) return;
      const { from: code, to: name } = target.dataset;
      this.places = { from: code, to: name };
      if (this.save({ from: code, to: name })) this.check();
    });
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!planner.trip.from || this.places.from !== planner.trip.from || this.places.to !== planner.trip.to) {
        const missing = this.places.from ? "Choose where the bus should take you, from the list." : "Choose the station you start from, from the list.";
        if (!this.places.from || !this.places.to) return this.problem(missing);
        if (!this.save({ ...this.places })) return;
      }
      this.check();
    });
    this.form.addEventListener("change", ({ target }) => {
      if (["change", "train", "bus", "date"].includes(target.name)) this.save({ [target.name]: target.value });
      if (target.name === "changeMinutes") this.save({ changeMinutes: target.valueAsNumber });
    });
    seats.addEventListener("change", () => this.save({ seats: seats.valueAsNumber })); // It sits outside the form, on the seat card.
    changeMinutes.addEventListener("input", () => {
      $("#change-value").textContent = `${changeMinutes.value} min`;
    });
    planner.addEventListener("change", () => this.show());
    window.addEventListener("message", (event) => this.holdAnswer(event));
    this.show();
  }

  problem(text) {
    $("#form-problem").textContent = text;
  }

  /** A picked place. Both together make a trip. */
  choosePlace(box, value) {
    this.places[box] = value ?? null;
    if (this.places.from && this.places.to) this.save({ ...this.places });
  }

  /** Move a change into the trip. Keeps an answer on screen in step with the form. */
  save(change) {
    const hadAnswer = Boolean(planner.answer);
    // The date can be set before the places are.
    if (!planner.trip.from && !change.from) {
      if (change.date) planner.trip.date = change.date;
      return false;
    }
    const saved = planner.setTrip(change);
    this.problem(saved.ok ? "" : saved.reason);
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
    const { trip, options } = planner;
    const { elements } = this.form;
    elements.date.value = trip.date;
    if (document.activeElement !== elements.seats) elements.seats.value = trip.seats;
    const known = Boolean(trip.from);
    if (known) {
      this.places = { from: trip.from, to: trip.to };
      elements.from.value = planner.station().name;
      elements.to.value = trip.to;
      elements.change.replaceChildren(...planner.changesFor(trip.from, trip.to).map(({ code, name, km, buses }) =>
        new Option(`${name} (${km} km away, ${buses} ${buses === 1 ? "bus" : "buses"} a day)`, code)));
      elements.change.value = trip.change;
    }
    $("#route").hidden = !known;
    const ready = Boolean(options && trip.train && trip.bus);
    $("#services").hidden = !ready;
    if (ready) {
      elements.train.replaceChildren(...[...options.trains].sort((a, b) => a.leaves.localeCompare(b.leaves)).map(({ service, name, leaves }) => new Option(`${clock(leaves)}, ${service} ${name}`, service)));
      elements.bus.replaceChildren(...options.buses.map(({ service, name, scheduled, stop }) => new Option(`${clock(scheduled)}, ${name} from ${stop}`, service)));
      elements.train.value = trip.train;
      elements.bus.value = trip.bus;
      const minutes = planner.minutesFor(planner.bus());
      elements.changeMinutes.value = minutes;
      $("#change-value").textContent = `${minutes} min`;
    }
    if (planner.answer) this.showAnswer(planner.answer);
    else if (!$("#answer-body .permission")) $("#answer-body").replaceChildren(known ? this.readyCard() : $("#answer-empty").content.cloneNode(true));
    this.showCard();
  }

  readyCard() {
    const { trip } = planner;
    const box = make("div", "", "empty");
    box.append(make("h2", `Train to ${planner.changeName()}, then a bus to ${trip.to}`),
      make("p", "Press Check my trip. I'll ask the two record sites for their past times, with your permission, and count the days."));
    return box;
  }

  showAnswer({ result, safer }) {
    const box = make("div", "", `answer ${result.verdict}`);
    const verdict = make("h2", result.label, "verdict");
    const unknown = result.verdict === "unknown";
    const [train, bus] = [planner.train(result.first), planner.bus(result.second)];
    const line = make("p", unknown
      ? `There are only ${result.counted} past days of records for this train. I need at least 7 to answer.`
      : `You would have caught the bus on ${result.caught} of ${result.counted} recorded days.`, "lead");
    box.append(verdict, line, this.legs(train, bus));
    const { cancelled } = result;
    if (cancelled.length >= 3) {
      box.append(make("p", `This train was cancelled on ${cancelled.length} of these days, last on ${dateLabel(cancelled.at(-1))}. Check that it is running before you book.`, "warning"));
    }
    if (result.days.length) box.append(this.dayPicker(result, bus));
    if (safer) box.append(this.saferCard(safer));
    else if (result.verdict !== "safe") {
      box.append(make("p", `I found no trip that day that was caught on 9 of every 10 days with a wait under 4 hours. Try more time, another station to change at, or a night's stay at ${planner.changeName()}.`));
    }
    const { note } = planner.state();
    if (note) box.append(make("p", note, "muted"));
    $("#answer-body").replaceChildren(box);
  }

  /** The two parts of the trip in words. */
  legs(train, bus) {
    const { trip } = planner;
    const about = planner.describe(train, bus);
    const list = make("ol", "", "legs");
    const leg = (time, text, detail) => {
      const item = make("li");
      item.append(make("strong", time, "num"), make("span", text), make("small", detail, "muted"));
      list.append(item);
    };
    leg(about.trainLeaves, `${train.service} ${train.name} from ${planner.station().name}`, `Due at ${planner.changeName()} ${about.trainDue}`);
    leg(about.busLeaves, `${bus.name} bus to ${trip.to}`,
      `From ${bus.stop}, ${bus.km} km from the station. ${dateLabel(about.busDate)}`);
    return list;
  }

  /** One column per past day: when you reach the bus stop against when the bus left. */
  dayPicker({ days, changeMinutes, secondRecorded, secondFrom }, bus) {
    const box = make("div", "", "days");
    // One very late day must not flatten the others, so the scale stops 90 minutes either side of the bus.
    const leaving = days.map(({ left }) => left).filter(Number.isFinite);
    const [first, last] = [Math.min(...leaving), Math.max(...leaving)];
    const times = days.flatMap(({ ready, left }) => [ready, left]).filter(Number.isFinite).map((time) => Math.min(Math.max(time, first - 90), last + 90));
    const low = Math.min(...times);
    const span = Math.max(...times) - low || 1;
    const place = (time) => 6 + Math.min(Math.max((time - low) / span, 0), 1) * 82;
    const strip = make("div", "", "strip");
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "Past days. Choose one to see its times.");
    const detail = make("p", "", "day-detail");
    detail.setAttribute("aria-live", "polite");
    const usual = planner.usualBusTime(bus);
    const guess = secondFrom === "records" ? `its usual leaving time, ${usual.time}` : `its timetable, ${usual.time}`;
    const columns = days.map((day) => {
      const column = make("button", "", `day ${day.caught ? "caught" : "missed"}`);
      column.type = "button";
      column.setAttribute("aria-label", `${dateLabel(day.date)}: ${REASONS[day.reason]}`);
      const lane = make("span", "", "lane");
      for (const [kind, time] of [["you", day.ready], [day.estimated ? "bus guess" : "bus", day.left]]) {
        if (time === undefined) continue;
        const mark = make("span", "", kind);
        mark.style.top = `${place(time)}%`;
        lane.append(mark);
      }
      if (day.ready !== undefined && day.left !== undefined) {
        const gap = make("span", "", "gap");
        const [a, b] = [place(day.ready), place(day.left)].sort((x, y) => x - y);
        gap.style.top = `${a}%`;
        gap.style.height = `${b - a}%`;
        lane.prepend(gap);
      }
      column.append(lane, make("span", day.caught ? "✓" : "✗", "tick"), make("span", String(Number(day.date.slice(8))), "date num"));
      column.addEventListener("click", () => {
        for (const other of columns) other.setAttribute("aria-pressed", String(other === column));
        const parts = [`${dateLabel(day.date)}.`];
        if (day.arrived) parts.push(`Train arrived ${clock(day.arrived)}, so you reach the bus at ${minutesClock(day.ready)}.`);
        if (day.left !== undefined) parts.push(day.estimated ? `No bus record that day, so I used ${guess}.` : `The bus really left at ${minutesClock(day.left)}.`);
        parts.push(`${REASONS[day.reason]}.`);
        detail.textContent = parts.join(" ");
      });
      return column;
    });
    strip.append(...columns);
    const key = make("p", "", "key");
    key.append(make("span", "", "you"), make("span", `You reach the bus, ${changeMinutes} min after the train`),
      make("span", "", "bus"), make("span", "The bus leaves"));
    if (secondRecorded < days.length) key.append(make("span", "", "bus guess"), make("span", secondFrom === "records" ? "Its usual time" : "Its timetable time"));
    const missed = days.findLastIndex((day) => !day.caught);
    const known = make("p", secondRecorded
      ? `The train times are real on every day. The bus's real leaving time is known on ${secondRecorded} of them.`
      : "The train times are real on every day. This bus has no real leaving times on these days, so they use its timetable.", "muted");
    box.append(key, strip, detail, known);
    columns.at(missed < 0 ? -1 : missed).click();
    // Newest days first in view, once the strip is on the page.
    requestAnimationFrame(() => {
      strip.scrollLeft = strip.scrollWidth;
    });
    return box;
  }

  saferCard(safer) {
    const card = make("div", "", "safer");
    const text = make("div");
    text.append(make("h3", `Safer: ${clock(planner.train(safer.first).leaves)} train, then the ${clock(planner.bus(safer.second).scheduled)} bus`),
      make("p", `${safer.first} ${planner.train(safer.first).name}. Caught on ${safer.caught} of ${safer.counted} recorded days.`));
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
    $("#card").hidden = !(planner.answer || hold || this.holding);
    if (planner.answer) $("#card-trip").textContent = `${clock(planner.bus().scheduled)} bus to ${trip.to}, ${dateLabel(planner.busDate())}`;
    const end = $("#card-end");
    if (hold) {
      const link = make("a", "See it on the bus site");
      link.href = `${SITES.bus}/#holds-title`;
      link.target = "_blank";
      link.rel = "noopener";
      end.replaceChildren(make("p", hold.reference, "reference"),
        make("p", `${seatsText(hold.seats)} held until ${hold.heldUntil}. This is a practice hold. No real seat is kept.`), link);
      return;
    }
    if (this.holding) return;
    if (!planner.answer) return end.replaceChildren();
    end.replaceChildren(button(`Hold ${seatsText(trip.seats)}`, "quiet", () => this.openHold()),
      make("p", "Shows how a bus site could hold a seat. Opens the Bus Records window, where you confirm. No real seat, nothing to pay.", "muted"));
  }

  /** Open the bus site's own hold window. Only that site can hold a seat. */
  openHold() {
    const { change: station, to, bus, seats } = planner.trip;
    const query = new URLSearchParams({ station, to, bus, date: planner.busDate(), seats });
    const popup = window.open(`${SITES.bus}/hold.html?${query}`, "_blank", "popup,width=560,height=680");
    if (!popup) return this.holdMessage("Your browser blocked the window. Allow pop-ups for this page, then try again.");
    this.holding = popup;
    this.holdMessage("Confirm in the Bus Records window.");
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (!popup.closed) return;
      // Give an answer already on its way a moment to arrive.
      clearInterval(this.watch);
      setTimeout(() => {
        if (this.holding !== popup) return;
        this.holding = null;
        this.holdMessage("The window closed without an answer, so I can't confirm the hold. Check Practice holds on the bus site before you try again.");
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
