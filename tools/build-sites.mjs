#!/usr/bin/env node
// Builds the three sites into dist/<name>/. Usage: node tools/build-sites.mjs [local|live]
//
// Each site gets its own files, the shared code, the runtime and its agent network. The
// addresses come from sites.config.json, because each site names the others. The agent
// files are written and checked by the agentify-website skill's own build script.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseHocon } from "../vendor/agentify-website/runtime/hocon.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const VENDOR = path.join(ROOT, "vendor/agentify-website");
const TEXT = /\.(html|js|json|hocon|css)$/;
const PROTOCOL = "nsdeploy"; // the protocol name in the runtime's README

const SITES = {
  railway: { network: "demo_railway_records", front: "rail_records", brand: "Demo Railway Records",
    primary: "#1b4a9c", tools: ["find_trains", "get_past_arrivals"], partners: [] },
  bus: { network: "demo_bus_stand", front: "bus_desk", brand: "Demo Bus Stand",
    primary: "#12633a", tools: ["find_buses", "get_past_departures", "hold_seats"], partners: [] },
  main: { network: "will_i_make_that_bus", front: "trip_guide", brand: "Will I Make That Bus?",
    primary: "#17150f", tools: ["get_trip", "check_trip", "set_trip"], partners: ["railway", "bus"] },
};

const which = process.argv[2] || "local";
const urls = JSON.parse(readFileSync(path.join(ROOT, "sites.config.json"), "utf8"))[which];
if (!urls) {
  console.error(`sites.config.json has no "${which}" addresses.`);
  process.exit(2);
}
for (const [name, url] of Object.entries(urls)) {
  if (new URL(url).origin !== url) throw new Error(`${name} must be an origin with no path: ${url}`);
}
if (new Set(Object.values(urls)).size !== 3) throw new Error("The three sites need three different origins.");

const rules = JSON.parse(readFileSync(path.join(ROOT, "common/network-rules.json"), "utf8"));
const section = readFileSync(path.join(ROOT, "common/assistant-section.html"), "utf8");
const addresses = { MAIN: urls.main, RAILWAY: urls.railway, BUS: urls.bus };
const fill = (text, values) =>
  Object.entries(values).reduce((done, [key, value]) => done.replaceAll(`@@${key}@@`, value), text);

function manifest(site, network) {
  const { front, brand, primary, tools, partners } = site;
  const { description, sample_queries } = network.metadata;
  return {
    brand,
    networks: [{ name: site.network, front_man: front, hocon: `./${site.network}.network.json`,
      description, tags: ["agentified-website"], sample_queries }],
    llm_router: { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" },
    allowed_peers: partners.map((partner) => urls[partner]),
    peer_policy: { mode: "closed", deny_origins: [], note: partners.length
      ? "Calls only the partner sites in allowed_peers, after the visitor agrees, plus page-local actions."
      : "Local agents and page-local actions only." },
    agent_mcp: { protocol: `${PROTOCOL}-agent-mcp/v1`, network: site.network, front_man: front, available: false,
      reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary },
    linking: { protocol: `${PROTOCOL}-link/v1`,
      exports: [{ network: site.network, front_man: front, aliases: [site.network, front], url: site.network }],
      imports: [], link_updates: { mode: "browser-local" } },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true,
      direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: tools },
  };
}

/** Response headers, in the _headers format of Netlify and Cloudflare Pages. */
function headers(site) {
  const open = ["/agent-manifest.json", `/${site.network}.network.json`, "/links.json", "/agent-mcp.json",
    `/.well-known/${PROTOCOL}.json`, `/.well-known/${PROTOCOL}-agent.json`,
    ...(site.partners.length ? [] : ["/past-runs.json", "/services.json"])];
  const partners = site.partners.map((partner) => urls[partner]).join(" ");
  // https: in connect-src lets a visitor choose any AI provider.
  const policy = ["default-src 'self'", "script-src 'self'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:", `connect-src 'self' https: http://localhost:11434 ${partners}`.trim(),
    `frame-src 'self' ${partners}`.trim(), "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join("; ");
  const pages = ["/", "/index.html", ...(site.network === "demo_bus_stand" ? ["/hold", "/hold.html"] : [])];
  return [
    ["/*", "X-Content-Type-Options: nosniff", "Referrer-Policy: strict-origin-when-cross-origin"],
    ...open.map((file) => [file, "Access-Control-Allow-Origin: *"]),
    ["/runtime/sandbox-worker.js", "Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'"],
    ...pages.map((page) => [page, `Content-Security-Policy: ${policy}`]),
  ].map(([file, ...lines]) => [file, ...lines.map((line) => `  ${line}`)].join("\n")).join("\n") + "\n";
}

for (const [name, site] of Object.entries(SITES)) {
  const out = path.join(ROOT, "dist", name);
  rmSync(out, { recursive: true, force: true });
  cpSync(path.join(ROOT, "sites", name), out, { recursive: true });
  cpSync(path.join(ROOT, "shared"), path.join(out, "shared"), { recursive: true });
  cpSync(path.join(VENDOR, "runtime"), path.join(out, "runtime"), { recursive: true });
  for (const file of ["base.css", "assistant.css", "assistant-mount.js", "fonts"]) {
    cpSync(path.join(ROOT, "common", file), path.join(out, "common", file), { recursive: true });
  }
  const words = JSON.parse(readFileSync(path.join(out, "assistant.json"), "utf8"));
  rmSync(path.join(out, "assistant.json"));
  const own = readdirSync(out, { recursive: true }).filter((file) => TEXT.test(file) && !file.startsWith("runtime"));
  for (const file of own) {
    const full = path.join(out, file);
    const before = readFileSync(full, "utf8");
    const after = fill(fill(before, { ...rules, ASSISTANT: fill(section, words).trimEnd() }), addresses);
    if (/@@[A-Z_]+@@/.test(after)) throw new Error(`${name}/${file} still has an unfilled @@ mark.`);
    if (after !== before) writeFileSync(full, after);
  }
  const hocon = path.join(out, `${site.network}.hocon`);
  const write = (file, data) => writeFileSync(path.join(out, file), `${JSON.stringify(data, null, 2)}\n`);
  write("agent-manifest.json", manifest(site, parseHocon(readFileSync(hocon, "utf8"))));
  write("links.json", { version: 1, networks: { [site.network]: {} } });
  writeFileSync(path.join(out, "_headers"), headers(site));
  // A static host such as GitHub Pages would otherwise drop the .well-known folder.
  writeFileSync(path.join(out, ".nojekyll"), "");
  console.log(`\n== ${name}: ${urls[name]}`);
  execFileSync(process.execPath, [path.join(VENDOR, "scripts/build_network.mjs"), hocon,
    "--manifest", path.join(out, "agent-manifest.json")], { stdio: "inherit" });
  if (!existsSync(path.join(out, "bridge/action-bridge.html"))) throw new Error("The bridge was not written.");
}
