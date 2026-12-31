#!/usr/bin/env node
// Checks past-runs files. Usage: node tools/check-past-runs.mjs <file or folder> [...]
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { findProblems } from "../shared/past-runs.js";

const paths = process.argv.slice(2).flatMap((name) => (statSync(name).isDirectory()
  ? readdirSync(name).filter((file) => file.endsWith(".json") && file !== "stations.json").map((file) => path.join(name, file)) : [name]));
if (!paths.length) {
  console.error("Usage: node tools/check-past-runs.mjs <file or folder> [...]");
  process.exit(2);
}
let failed = 0;
let services = 0;
let days = 0;
for (const name of paths) {
  let problems;
  try {
    const file = JSON.parse(readFileSync(name, "utf8"));
    problems = findProblems(file);
    services += file.services?.length ?? 0;
    for (const service of file.services ?? []) days += Object.keys(service.days ?? {}).length;
  } catch (error) {
    problems = [error.message];
  }
  if (!problems.length) continue;
  failed += 1;
  console.log(`FAIL ${name}`);
  for (const problem of problems.slice(0, 10)) console.log(`  - ${problem}`);
}
console.log(`${paths.length - failed} of ${paths.length} files are valid: ${services} services, ${days} recorded days.`);
process.exit(failed ? 1 : 0);
