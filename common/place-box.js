// A text box that suggests places while you type. Follows the ARIA combobox pattern.
let count = 0;

export class PlaceBox {
  /**
   * `input` is the text box. `search(typed)` returns items with a `name`. `choose(item)` is
   * called with the picked item, or null when the text no longer matches one.
   */
  constructor(input, { search, choose, note = () => "" }) {
    Object.assign(this, { input, search, choose, note, items: [], active: -1 });
    count += 1;
    this.list = document.createElement("ul");
    this.list.id = `places-${count}`;
    this.list.className = "places";
    this.list.setAttribute("role", "listbox");
    this.list.hidden = true;
    input.after(this.list);
    for (const [name, value] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false",
      "aria-controls": this.list.id, autocomplete: "off" })) input.setAttribute(name, value);
    input.addEventListener("input", () => this.suggest());
    input.addEventListener("keydown", (event) => this.key(event));
    input.addEventListener("blur", () => this.settle());
    // Keep the focus in the box while an option is pressed.
    this.list.addEventListener("pointerdown", (event) => event.preventDefault());
  }

  suggest() {
    this.choose(null);
    this.items = this.search(this.input.value);
    this.list.replaceChildren(...this.items.map((item, index) => {
      const option = document.createElement("li");
      option.id = `${this.list.id}-${index}`;
      option.setAttribute("role", "option");
      option.append(item.name);
      const note = this.note(item);
      if (note) {
        const small = document.createElement("small");
        small.textContent = note;
        option.append(small);
      }
      option.addEventListener("click", () => this.pick(item));
      return option;
    }));
    this.open(this.items.length > 0);
    this.move(this.items.length ? 0 : -1);
  }

  open(yes) {
    this.list.hidden = !yes;
    this.input.setAttribute("aria-expanded", String(yes));
    if (!yes) this.input.removeAttribute("aria-activedescendant");
  }

  move(index) {
    this.active = index;
    [...this.list.children].forEach((option, i) => option.setAttribute("aria-selected", String(i === index)));
    if (index < 0) return;
    const option = this.list.children[index];
    this.input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  key(event) {
    if (this.list.hidden) return;
    const last = this.items.length - 1;
    if (event.key === "ArrowDown") this.move(this.active >= last ? 0 : this.active + 1);
    else if (event.key === "ArrowUp") this.move(this.active <= 0 ? last : this.active - 1);
    else if (event.key === "Enter") this.pick(this.items[this.active]);
    else if (event.key === "Escape") this.open(false);
    else return;
    event.preventDefault();
  }

  pick(item) {
    this.input.value = item.name;
    this.items = [];
    this.open(false);
    this.choose(item);
  }

  /** Leaving the box takes the first suggestion, so a typed name is enough. */
  settle() {
    if (!this.list.hidden && this.items.length && this.input.value.trim()) this.pick(this.items[Math.max(this.active, 0)]);
    this.open(false);
  }
}
