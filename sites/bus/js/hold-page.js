// The window the main site opens from its "Hold seats" button. It sends back only the
// reference and the trip, and only to the main site.
import { stand } from "../bus-actions.js";
import { askToHold } from "./hold-form.js";
import { SITES } from "./sites.js";

const params = new URLSearchParams(location.search);
const request = { ...Object.fromEntries(params), seats: Number(params.get("seats")) };
const box = document.querySelector("main");
const found = await stand.find(request);
const tell = (result) => window.opener?.postMessage({ type: "demo-bus-stand-hold", result }, SITES.main);

if (found.ok) {
  tell(await askToHold(box, stand, found.booking, window.opener ? new URL(SITES.main).host : ""));
} else {
  const title = document.createElement("h1");
  title.textContent = "These seats can't be held";
  const text = document.createElement("p");
  text.textContent = found.reason;
  box.replaceChildren(title, text);
  tell({ ok: false, reason: found.reason });
}
