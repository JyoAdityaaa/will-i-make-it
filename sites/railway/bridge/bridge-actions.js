// What other sites' assistants may read here. These are the facts the public page shows,
// so every site may ask.
import { registerRailActions } from "../rail-actions.js";

export const registerActions = (actions) =>
  registerRailActions(actions, { availability: "bridge", callerOrigins: ["*"] });
