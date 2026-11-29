#!/usr/bin/env node
/**
 * fetch-data.mjs
 * Downloads the UCI Heart Disease (Cleveland) processed dataset, converts it
 * to a human-readable CSV with a binary `disease` outcome, and writes
 * `public/data/heart-cleveland.csv` plus `public/data/CITATION.md`.
 *
 * On any failure the script exits non-zero and never deletes or overwrites a
 * previously fetched heart-cleveland.csv (the new file is built fully in
 * memory / a temp file before being moved into place).
 *
 * Windows-safe: uses only node:https, node:fs, node:path, node:url built-ins
 * (plus papaparse). No curl, no bash redirection.
 */

import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Papa from "papaparse";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const dataDir = path.join(root, "public", "data");
const csvPath = path.join(dataDir, "heart-cleveland.csv");
const citationPath = path.join(dataDir, "CITATION.md");
const tmpPath = path.join(dataDir, "heart-cleveland.csv.tmp");

const CLEVELAND_URL =
  "https://archive.ics.uci.edu/ml/machine-learning-databases/heart-disease/processed.cleveland.data";

// Column order of the headerless processed.cleveland.data file, per the UCI
// "heart-disease.names" feature description.
const COLUMNS = [
  "age",
  "sex",
  "cp",
  "trestbps",
  "chol",
  "fbs",
  "restecg",
  "thalach",
  "exang",
  "oldpeak",
  "slope",
  "ca",
  "thal",
  "num",
];

const CITATION_MD = `# Dataset Citation

## UCI Heart Disease (Cleveland)

Janosi, A., Steinbrunn, W., Pfisterer, M., & Detrano, R. (1988).
Heart Disease. UCI Machine Learning Repository.
https://doi.org/10.24432/C52P4X

## License

This dataset is licensed under the Creative Commons Attribution 4.0
International (CC BY 4.0) license:

https://creativecommons.org/licenses/by/4.0/

Under this license you are free to:

- Share — copy and redistribute the material in any medium or format for any
  purpose, even commercially.
- Adapt — remix, transform, and build upon the material for any purpose, even
  commercially.

The licensor cannot revoke these freedoms as long as you follow the license
terms.

Under the following terms:

- Attribution — You must give appropriate credit, provide a link to the
  license, and indicate if changes were made. You may do so in any reasonable
  manner, but not in any way that suggests the licensor endorses you or your
  use.
- No additional restrictions — You may not apply legal terms or technological
  measures that legally restrict others from doing anything the license
  permits.

No warranties are given. The license may not give you permissions necessary
for your intended use. For the full legal code, see:

https://creativecommons.org/licenses/by/4.0/legalcode

## Note on this file

\`heart-cleveland.csv\` was generated from the UCI "processed Cleveland" file by
\`scripts/fetch-data.mjs\` (columns renamed, a binary \`disease\` outcome column
added as \`num > 0\`). Missing values are kept as the character \`?\` and are
dropped later by the engine's complete-case filter.
`;

/**
 * Download a text resource over HTTPS, following redirects (up to 5).
 * Rejects with a descriptive Error on network / HTTP failure.
 */
function downloadText(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { "User-Agent": "necronomogram-fetch-data/0.1 (Node.js)" } },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;

        if (status >= 300 && status < 400 && location) {
          res.resume(); // drain
          if (redirectsLeft <= 0) {
            reject(new Error(`Too many redirects while downloading ${url}`));
            return;
          }
          const next = new URL(location, url).toString();
          downloadText(next, redirectsLeft - 1).then(resolve, reject);
          return;
        }

        if (status !== 200) {
          res.resume(); // drain
          reject(
            new Error(
              `Download failed: HTTP ${status} for ${url}`
            )
          );
          return;
        }

        const chunks = [];
        res.setEncoding("utf8");
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve(chunks.join("")));
        res.on("error", (err) =>
          reject(new Error(`Download stream error: ${err.message}`))
        );
      }
    );
    req.on("error", (err) =>
      reject(new Error(`Network error downloading ${url}: ${err.message}`))
    );
    req.setTimeout(30_000, () => {
      req.destroy(
        new Error(`Timeout downloading ${url} (30s without response)`)
      );
    });
  });
}

/**
 * Convert the raw headerless Cleveland text into a CSV string with a header,
 * human-readable column names, and an added `disease` column (num > 0).
 * `?` missing-value markers are kept as-is.
 */
function convert(raw) {
  const parsed = Papa.parse(raw, {
    header: false,
    skipEmptyLines: "greedy",
  });

  if (parsed.errors.length > 0) {
    const first = parsed.errors[0];
    throw new Error(
      `CSV parse error at line ${first.row}: ${first.message}`
    );
  }

  const rows = parsed.data.filter(
    (fields) => Array.isArray(fields) && fields.length === COLUMNS.length
  );

  if (rows.length === 0) {
    throw new Error(
      "No valid data rows found in the downloaded Cleveland file"
    );
  }

  const out = [COLUMNS.concat("disease").join(",")];
  for (const fields of rows) {
    const values = fields.map((v) =>
      v === null || v === undefined ? "?" : String(v).trim() || "?"
    );
    const num = Number(values[COLUMNS.length - 1]); // last original column
    const disease = Number.isFinite(num) && num > 0 ? "1" : "0";
    out.push(values.concat(disease).join(","));
  }
  return out.join("\n") + "\n";
}

function fail(message) {
  console.error(`fetch-data: ERROR: ${message}`);
  console.error(
    "No files were modified; any previously fetched heart-cleveland.csv is intact."
  );
  process.exit(1);
}

async function main() {
  console.log(`fetch-data: downloading ${CLEVELAND_URL} ...`);
  let raw;
  try {
    raw = await downloadText(CLEVELAND_URL);
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
    return;
  }
  console.log(`fetch-data: downloaded ${raw.length} bytes.`);

  let csv;
  try {
    csv = convert(raw);
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
    return;
  }
  console.log(`fetch-data: converted ${csv.split("\n").length - 2} data rows.`);

  // Only now — after a fully successful download and conversion — do we
  // touch the filesystem. The CSV is written to a temp file first and then
  // atomically renamed, so a previously fetched file is never destroyed
  // mid-write.
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmpPath, csv, "utf8");
    fs.renameSync(tmpPath, csvPath);
  } catch (err) {
    // Best-effort temp cleanup; the original file (if any) is untouched.
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
    fail(
      `Could not write ${csvPath}: ${
        err && err.message ? err.message : String(err)
      }`
    );
    return;
  }

  try {
    fs.writeFileSync(citationPath, CITATION_MD, "utf8");
  } catch (err) {
    // The CSV is already in place; a citation failure is still an error.
    fail(
      `Download succeeded but writing ${citationPath} failed: ${
        err && err.message ? err.message : String(err)
      }`
    );
    return;
  }

  console.log(`fetch-data: wrote ${path.relative(root, csvPath)}`);
  console.log(`fetch-data: wrote ${path.relative(root, citationPath)}`);
  console.log("fetch-data: done.");
}

main().catch((err) => {
  fail(err && err.message ? err.message : String(err));
});
