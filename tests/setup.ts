import * as fc from "fast-check";

const runs = Number(process.env["FC_RUNS"] ?? 200);
const seed = process.env["FC_SEED"] ? Number(process.env["FC_SEED"]) : undefined;

fc.configureGlobal({
  numRuns: runs,
  ...(seed !== undefined ? { seed } : {}),
  verbose: true, // prints seed on failure
});
