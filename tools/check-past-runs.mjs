#!/usr/bin/env node
// Checks past-runs.json files. Usage: node tools/check-past-runs.mjs <file> [...]
import { readFileSync } from "node:fs";
import { findProblems } from "../shared/past-runs.js";

const paths = process.argv.slice(2);
if (!paths.length) {
  console.error("Usage: node tools/check-past-runs.mjs <past-runs.json> [...]");
  process.exit(2);
}
let failed = false;
for (const path of paths) {
  let problems;
  let file;
  try {
    file = JSON.parse(readFileSync(path, "utf8"));
    problems = findProblems(file);
  } catch (error) {
    problems = [error.message];
  }
  if (problems.length) {
    failed = true;
    console.log(`FAIL ${path}`);
    for (const problem of problems) console.log(`  - ${problem}`);
  } else {
    console.log(`PASS ${path}: ${file.runs.length} runs, ${file.sample ? "sample data" : "real records"}`);
  }
}
process.exit(failed ? 1 : 0);
