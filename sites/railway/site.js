import { AssistantMount } from "./common/assistant-mount.js";

await new AssistantMount({
  greeting: "I can tell you when the sample trains run and how late they arrived on past days. Try: How late is the 4:30 train usually?",
}).start();
