import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const build = resolve(process.argv[2]);
const rust = join(build, "rust-target");
const planBytes = readFileSync(join(rust, "plan.json"));
const plan = JSON.parse(planBytes);
const upstream = pathToFileURL(resolve("scripts/build/rust/units.ts"));
const { buildRustGraph, linkedRlibs } = await import(upstream.href);
const graph = buildRustGraph(plan, rust);
const libraries = linkedRlibs(graph);

assert.equal(graph.root.pkg.name, "bun_runtime");
assert.ok(libraries.length > 0);
const query = readFileSync(join(build, "link-query.txt"), "utf8");
const directInputs = new Set(query.split("\n")
  .filter(line => /^ {4}\S/.test(line))
  .map(line => line.trim()));

const inputs = libraries.map(unit => {
  const output = relative(build, unit.output);
  assert.ok(directInputs.has(output) || directInputs.has(unit.output), `Link input missing: ${output}`);
  const { name, version, source, license } = unit.pkg;
  return { name, version, source, license, archive: output };
});

assert.equal(new Set(inputs.map(input => input.archive)).size, inputs.length);
console.log(`Rust plan SHA-256: ${createHash("sha256").update(planBytes).digest("hex")}`);
console.log(`Verified ${inputs.length} planned Rust libraries on the Bun link edge.`);
for (const input of inputs) console.log(`DESK_RUST_LINK_INPUT ${JSON.stringify(input)}`);
