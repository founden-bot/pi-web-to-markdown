import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("../skills/web-to-markdown/scripts/read.mjs", import.meta.url));
const page = "https://example.org/Docs";
const ok = { success: true, data: { content: "# Result" } };

// Exercise the executable in a clean process. The transport records request shape only.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "web-markdown-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, "pages");
  const list = join(dir, "input");
  const stub = join(dir, "stub.mjs");
  const log = join(dir, "requests");
  writeFileSync(stub, `
    import { appendFileSync } from "node:fs";
    const replies = JSON.parse(process.env.REPLIES);
    globalThis.fetch = async (target, init) => {
      const { headers, body, redirect } = init;
      appendFileSync("requests", JSON.stringify({ target, redirect, body: JSON.parse(body),
        agent: headers["User-Agent"], keyed: "Authorization" in headers,
        auth: headers.Authorization === "Bearer fake-example", id: headers["Idempotency-Key"]
      }) + "\\n");
      const reply = replies.shift();
      if (!reply) throw new Error("Unexpected request");
      return Response.json(reply, {status: reply.status ?? 200});
    };
  `);
  function run(args, replies = [], key = "fake-example") {
    writeFileSync(log, "");
    const result = spawnSync(process.execPath, ["--import", stub, script, ...args], {
      encoding: "utf8", cwd: dir, env: { REPLIES: JSON.stringify(replies), SUPRSONIC_API_KEY: key },
    });
    const requests = readFileSync(log, "utf8").split("\n").filter(Boolean).map(s => JSON.parse(s));
    assert.ok(!result.stderr.includes("fake-example") && !result.stdout.includes("fake-example"));
    return { ...result, requests };
  }
  return { target, list, run };
}

test("a free preview sends no credentials even with an API key available", t => {
  const { run } = fixture(t);
  const r = run([page + "#read"], [{ success: true, data: { markdown: "Text", truncated: true, thin: true } }]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.requests, [{target: "https://suprsonic.ai/v1/scrape/preview", body: {url:page},
    keyed: false, auth: false, agent: "pi-web-to-markdown", redirect: "error"}]);
  assert.ok(r.stdout.includes(page) && r.stdout.includes("Text") && r.stdout.includes("truncated"));
  assert.ok(r.stderr.includes("Little text") && r.stderr.includes("workflow=web-scrape"));
});

test("a failed preview never upgrades to a paid call or writes an empty document", t => {
  const { run, target } = fixture(t);
  const r = run([page, "--out", target], [{ success: false, code: "needs_browser" }]);
  assert.equal(r.status, 1);
  assert.deepEqual(readdirSync(target), []);
  assert.equal(r.requests.length, 1);
  assert.ok(r.stderr.includes("JavaScript"));
});

test("invalid inputs and missing authorization fail before the first request", t => {
  const { run, list, target } = fixture(t);
  writeFileSync(list, page + "\nfile:///local");
  for (const args of [
    ["--paid", "fast", "--out", target, "--file", list], ["--file", list, "--out", target],
    ["https://user:pass@example.org"], [page, page], ["--paid", "unknown", page],
  ]) {
    const r = run(args);
    assert.equal(r.status, 1);
    assert.equal(r.requests.length, 0);
  }
  const r = run(["--paid", "fast", page], [], "");
  assert.equal(r.requests.length, 0);
  assert.ok(r.stderr.includes("/get-api-key"));
});

test("a batch preserves URL case, coalesces fragments and skips completed pages on resume", t => {
  const { run, target, list } = fixture(t);
  writeFileSync(list, [page, page+"#title", page.toLowerCase(), page+"?v=2"].join("\r\n"));
  const args = ["--paid", "fast", "--file", list, "--out", target];
  const a = run(args, [ok, {status:402, error:{payment_url:"https://suprsonic.ai/api/subscription/pack-pay/private-test"}}]);
  assert.equal(a.status, 1);
  assert.ok(!a.stderr.includes("private-test") && a.stderr.includes("/plans"));
  assert.equal(a.requests.length, 2);
  assert.equal(readdirSync(target).length, 1);
  const b = run(args, [ok, ok]);
  assert.equal(b.status, 0, b.stderr);
  assert.deepEqual(b.requests.map(r => r.body.url), [page.toLowerCase(), page+"?v=2"]);
  assert.ok(b.requests.every(r => r.auth && r.id && r.body.mode === "fast" && r.target === "https://suprsonic.ai/v1/scrape"));
  assert.equal(b.requests[0].id, a.requests[1].id);
  assert.notEqual(b.requests[0].id, a.requests[0].id);
  assert.equal(readdirSync(target).length, 3);
  assert.equal(run(args).requests.length, 0);
  const c = run(["--paid", "standard", "--out", target, page], [ok]);
  assert.notEqual(c.requests[0].id, a.requests[0].id);
  assert.equal(c.requests[0].body.mode, "standard");
  assert.equal(readdirSync(target).length, 4);
});

test("a page failure stays visible while subsequent successes are saved", t => {
  const { run, target, list } = fixture(t);
  writeFileSync(list, [page,page+"/works"].join("\n"));
  const r = run(["--file",list,"--out",target,"--paid","standard"], [{success:false},ok]);
  assert.equal(r.status, 1);
  const files = readdirSync(target);
  assert.equal(files.length, 1);
  assert.equal(readFileSync(join(target,files[0]),"utf8"), "Source: <"+page+"/works>\n\n# Result\n");
});

test("auth, rate limit, and server failures stop the batch", t => {
  const { run, list, target } = fixture(t);
  writeFileSync(list, [page, page+"/next"].join("\n"));
  for (const status of [401,403,429,503]) {
    const r = run(["--file",list,"--out",target,"--paid","standard"], [{status},ok]);
    assert.equal(r.status, 1);
    assert.equal(r.requests.length, 1);
  }
});
