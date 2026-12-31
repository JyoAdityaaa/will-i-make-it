#!/usr/bin/env node
// Serves the three built sites on this computer, on three addresses, with the same
// _headers a static host would send. Usage: node tools/serve.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".hocon": "text/plain" };
const urls = JSON.parse(readFileSync(path.join(ROOT, "sites.config.json"), "utf8")).local;

function readHeaders(file) {
  const rules = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.startsWith("/")) rules.push([line.trim(), []]);
    else if (line.trim()) rules.at(-1)[1].push(line.trim().split(/:\s*(.*)/s).slice(0, 2));
  }
  return (url) => rules.filter(([rule]) => rule === url || (rule.endsWith("/*") && url.startsWith(rule.slice(0, -1)))).flatMap(([, lines]) => lines);
}

for (const [name, url] of Object.entries(urls)) {
  const folder = path.join(ROOT, "dist", name);
  if (!existsSync(folder)) throw new Error("Run npm run build first.");
  const headersFor = readHeaders(path.join(folder, "_headers"));
  const { port } = new URL(url);
  const server = createServer(async (request, response) => {
    const asked = decodeURIComponent(new URL(request.url, url).pathname);
    const file = path.join(folder, asked.endsWith("/") ? `${asked}index.html` : asked);
    if (!file.startsWith(folder + path.sep) || path.basename(file) === "_headers") return response.writeHead(404).end();
    try {
      const body = await readFile(file);
      for (const [key, value] of headersFor(asked)) response.setHeader(key, value);
      const type = TYPES[path.extname(file)] || "application/octet-stream";
      response.writeHead(200, { "Content-Type": /text|json|svg/.test(type) ? `${type}; charset=utf-8` : type, "Cache-Control": "no-store" });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    }
  });
  server.listen(Number(port), "127.0.0.1", () => console.log(`${name}: ${url}/`));
}
