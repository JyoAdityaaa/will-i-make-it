// The hold form. It shows in this site's page, in the window other sites open, and in the
// window an assistant on another site opens. The name typed here never leaves this site.

const make = (tag, text = "", className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};

/**
 * Show the hold in `box` and wait for the visitor.
 *
 * `caller` is the host that asked, or "" on this site's own page. Resolves with the
 * stand's result, or { ok: false, reason } when the visitor cancels.
 */
export function askToHold(box, stand, request, caller = "") {
  return new Promise((resolve) => {
    const title = make("h1", request.seats === 1 ? "Hold 1 seat?" : `Hold ${request.seats} seats?`);
    title.tabIndex = -1;
    const parts = [title];
    if (caller) parts.push(make("p", `${caller} asked for this. It gets only the reference, never your name.`, "muted"));
    const list = make("dl", "", "facts");
    for (const [label, value] of Object.entries(stand.describe(request))) {
      list.append(make("dt", label), make("dd", value));
    }
    const form = make("form");
    const label = make("label", "Name for the hold (optional)");
    const input = make("input");
    Object.assign(input, { type: "text", name: "name", maxLength: 60, autocomplete: "name" });
    label.append(input);
    const problem = make("p", "", "problem");
    problem.setAttribute("role", "alert");
    const confirm = make("button", request.seats === 1 ? "Hold 1 seat" : `Hold ${request.seats} seats`, "button");
    const cancel = make("button", "Don't hold", "button quiet");
    cancel.type = "button";
    const row = make("div", "", "row");
    row.append(confirm, cancel);
    form.append(label, problem, row);
    parts.push(list, form);

    let done = false;
    const finish = (result, heading, text) => {
      done = true;
      const end = make("h1", heading);
      end.tabIndex = -1;
      const lines = [end, make("p", text)];
      if (result.ok) lines.splice(1, 0, make("p", result.reference, "reference"));
      box.replaceChildren(...lines);
      end.focus();
      resolve(result);
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (done) return;
      const result = stand.hold(request, input.value);
      if (!result.ok) {
        problem.textContent = result.reason;
        return;
      }
      finish(result, "Seats held", `${result.busName}, ${result.dateLabel}. Held until ${result.heldUntil}. This is a demo hold, not a ticket.`);
    });
    cancel.addEventListener("click", () => {
      if (!done) finish({ ok: false, reason: "The visitor chose not to hold. No seat is held." }, "No seat held", "You can close this window.");
    });
    box.replaceChildren(...parts);
    title.focus();
  });
}
