#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";

const origin = "https://suprsonic.ai";
const product = "pi-web-to-markdown";
const campaign = "utm_source=" + product + "&utm_medium=cli";
const batch = origin + "/batch?workflow=web-scrape&" + campaign;
const keyPage = origin + "/get-api-key?" + campaign;
const help = `pi-web-to-markdown <public-url> [--out folder]
  Free preview of one static page. No key is read.
pi-web-to-markdown --paid fast|standard <public-url> [--out folder]
pi-web-to-markdown --paid fast|standard --file urls.txt --out folder
  The full API uses SUPRSONIC_API_KEY and spends credits or prepaid balance
  on success. Use standard for JavaScript. Supply one public URL per line.
  Rerun with the same folder and mode to skip saved pages.
Browser batch: ${batch}`;

function inputs(lines) {
  const unique = new Set();
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const url = URL.canParse(line) ? new URL(line) : null;
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        !url.hostname.includes(".") || url.hostname.endsWith(".localhost")) {
      throw new Error("Expected a public HTTP(S) URL without credentials at line " + (i + 1));
    }
    url.hash = "";
    unique.add(url.href);
  }
  if (!unique.size) throw new Error("Supply a public URL. See --help for usage.");
  return [...unique];
}

const hash = text => createHash("sha256").update(text).digest("hex");

async function destination(folder, body, mode) {
  const filename = join(folder, mode + "-" + hash(body) + ".md");
  try {
    const info = await lstat(filename);
    if (!info.isFile() || !info.size) throw new Error("Inspect the existing output at " + filename);
    return { filename, saved: true };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return { filename, saved: false };
}

// The final name only appears once the entire response has been written.
// A competing run cannot replace a finished page.
async function save(filename, markdown) {
  const temp = filename + "." + randomUUID() + ".tmp";
  await writeFile(temp, markdown, { flag: "wx" });
  try {
    await link(temp, filename);
  } finally {
    await unlink(temp);
  }
}

function topUp(error) {
  // A signed checkout belongs only in the customer's own interactive terminal.
  const link = error?.payment_url;
  if (process.stderr.isTTY && typeof link === "string" && URL.canParse(link)) {
    const url = new URL(link);
    if (url.origin === origin && !url.username && !url.password && url.pathname.startsWith("/api/subscription/pack-pay/")) {
      return url.href;
    }
  }
  return origin + "/plans?" + campaign;
}

async function convert(url, paid, key, output) {
  const mode = paid || "preview";
  const body = JSON.stringify(paid ? { url, mode, output: "markdown", main_content_only: true } : { url });
  const file = output && await destination(output.folder, body, mode);
  if (file?.saved) {
    console.error("Already saved:", file.filename);
    return true;
  }
  const headers = { "Content-Type": "application/json", "User-Agent": product };
  if (paid) {
    headers.Authorization = "Bearer " + key;
    // The server retains successful requests under the same key for 24 hours.
    if (output) headers["Idempotency-Key"] = hash(product + ":" + output.id + ":" + body);
  }
  const endpoint = paid ? "/v1/scrape" : "/v1/scrape/preview";
  const response = await fetch(origin + endpoint, { method: "POST", redirect: "error", headers, body })
    .catch(() => { throw new Error("No response from Suprsonic. Check usage before repeating a paid request."); });
  if (response.status === 401 || response.status === 403) throw new Error("Check your API access. " + keyPage);
  if (response.status === 429) throw new Error("Rate limit reached. Try later or review your options at " + batch);
  const result = await response.json().catch(() => null);
  if (response.status === 402) throw new Error("Insufficient funds. Review your options at " + topUp(result?.error));
  if (!result || response.status >= 500) throw new Error("No usable response from Suprsonic (HTTP " + response.status + ").");
  const data = result.data;
  const text = paid ? data?.content : data?.markdown;
  if (!response.ok || result.success !== true || typeof text !== "string" || !text.trim()) {
    console.error(result.code === "needs_browser" ? "This page may need JavaScript rendering." : "No Markdown returned.",
      "HTTP", response.status, paid ? origin + "/apis/scrape?" + campaign : batch);
    return false;
  }
  const notes = [];
  if (data.thin) notes.push("Little text was found. Check the source before relying on this result.");
  if (data.truncated) notes.push("The preview was truncated.");
  for (const note of notes) console.error(note);
  const document = ["Source: <" + url + ">", ...notes, stripVTControlCharacters(text)].join("\n\n") + "\n";
  if (file) {
    await save(file.filename, document);
    console.error("Saved:", file.filename);
  } else {
    process.stdout.write(document);
  }
  if (!paid) console.error("Free preview. For a list of URLs:", batch);
  return true;
}

async function main() {
  let args;
  try {
    args = parseArgs({ allowPositionals: true, options: {
      help: { type: "boolean", short: "h" }, file: { type: "string" },
      paid: { type: "string" }, out: { type: "string" },
    } });
  } catch {
    throw new Error(help);
  }
  const { values: { help: show, paid, file, out }, positionals } = args;
  if (show) return console.log(help);
  if (paid !== undefined && !["fast", "standard"].includes(paid)) throw new Error(help);
  if (file !== undefined ? (!file || !out || !paid || positionals.length) : positionals.length !== 1) throw new Error(help);
  const urls = inputs(file ? (await readFile(file, "utf8")).split("\n") : positionals);
  const key = paid && process.env.SUPRSONIC_API_KEY?.trim();
  if (paid && !key) throw new Error("Set SUPRSONIC_API_KEY in your environment. " + keyPage);
  let output;
  if (out) {
    await mkdir(out, { recursive: true });
    const dir = await stat(out, { bigint: true });
    output = { folder: out, id: [dir.dev, dir.ino, dir.birthtimeNs].join(":") };
  }
  for (const [index, url] of urls.entries()) {
    if (file) console.error("Page", index + 1, "of", urls.length);
    if (!await convert(url, paid, key, output)) process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
