// Mounts the chat assistant in a page. Based on templates/site.js in the agentify-website
// skill (Apache 2.0). Changed: each site passes its own words as options, a dialog can
// hold one optional text field, and the page learns which partners the visitor allowed.

export class AssistantMount {
  /**
   * `options`: greeting; dialogs, by irreversible action: { title, sentence, confirm,
   * decline, field, details(args) }, where details returns, or resolves to,
   * readable details or { refusal }; onField(action, text); onAllowed(host); onTrace(event).
   */
  constructor(options) {
    this.options = { dialogs: {}, ...options };
  }

  async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", document.baseURI).href;
    try {
      const { boot } = await import(new URL("runtime/index.js", siteBase).href);
      const { engine, trace } = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      this.defaultReview = engine.onActionConfirm;
      engine.onActionConfirm = (items) => this.review(items);
      this.defaultConsent = engine.onConsent;
      engine.onConsent = (info) => this.consent(info);
      if (this.options.onTrace) {
        trace.addEventListener("event", ({ detail }) => this.options.onTrace(detail));
      }
      const needsKey = !engine.mockLLM && !engine.publisherFundedLLM
        && (!engine.byokKey || engine.byokKey === "demo");
      status.textContent = needsKey
        ? "The chat needs your own AI key. Add it in AI model settings below. Everything else on this page works without one."
        : "Assistant connected to this page.";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (!needsKey && first) first.textContent = this.options.greeting;
      return engine;
    } catch (error) {
      status.textContent = "The assistant could not load. You can still use the rest of this page.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /** Ask before an irreversible action. A partner's action gets the runtime's own dialog. */
  async review(items) {
    const isOwn = (item) => item.origin === location.origin && Object.hasOwn(this.options.dialogs, item.action);
    if (items.length > 1 && items.some(isOwn)) {
      throw new Error("Nothing ran. Ask the assistant to do one action at a time.");
    }
    let confirmed;
    if (items.length === 1 && isOwn(items[0])) {
      const item = items[0];
      const words = this.options.dialogs[item.action];
      const details = await words.details(item.arguments);
      if (details.refusal) throw new Error(details.refusal);
      const answer = await AssistantMount.openDialog(words, details, item);
      confirmed = answer.confirmed;
      if (confirmed) this.options.onField?.(item.action, answer.text);
    } else {
      confirmed = await this.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /** Show the runtime's consent card before a partner is contacted. */
  async consent(info) {
    const answer = this.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    if (decision === "allow" || decision === "always") this.options.onAllowed?.(info.peerOrigin);
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static focusConsentCard() {
    const card = [...document.querySelectorAll("#ns-msgs .ns-consent")].at(-1);
    const title = card?.querySelector(".ns-consent-title");
    if (!title) return;
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    // Someone typing in the page's own form keeps their focus.
    if (active && active !== document.body && !active.closest("#agent-app")) return;
    title.tabIndex = -1;
    title.focus();
  }

  static openDialog(words, details, item) {
    return new Promise((resolve) => {
      const make = (tag, text = "", className = "") => {
        const element = document.createElement(tag);
        element.textContent = text;
        if (className) element.className = className;
        return element;
      };
      const dialog = make("dialog", "", "assistant-review");
      dialog.setAttribute("aria-labelledby", "assistant-review-title");
      const heading = make("h2", words.title);
      heading.id = "assistant-review-title";
      // Start on the heading, so a stray Enter confirms nothing.
      heading.tabIndex = -1;
      heading.autofocus = true;
      const list = make("dl");
      for (const [label, value] of Object.entries(details)) {
        list.append(make("dt", label), make("dd", String(value)));
      }
      dialog.append(heading, make("p", words.sentence), list);
      let input = null;
      if (words.field) {
        const label = make("label", words.field, "assistant-field");
        input = make("input");
        input.type = "text";
        input.maxLength = 60;
        label.append(input);
        dialog.append(label);
      }
      const exact = make("details");
      exact.append(make("summary", "Technical details"),
        make("pre", `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`));
      const confirm = make("button", words.confirm);
      const decline = make("button", words.decline, "assistant-decline");
      confirm.addEventListener("click", () => dialog.close("confirm"));
      decline.addEventListener("click", () => dialog.close("decline"));
      dialog.addEventListener("close", () => {
        dialog.remove();
        resolve({ confirmed: dialog.returnValue === "confirm", text: input ? input.value.trim() : "" });
      });
      dialog.append(exact, confirm, decline);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}
