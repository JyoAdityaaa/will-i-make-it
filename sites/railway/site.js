import { AssistantMount } from "./common/assistant-mount.js";

await new AssistantMount({
  greeting: "I can tell you which trains stop at a station and how late they arrived on past days. Try: How late is train 17261 at Markapur Road?",
}).start();
