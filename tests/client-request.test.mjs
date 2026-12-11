import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const compiled = ts.transpileModule(await readFile(new URL("../lib/client-request.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { ClientRequestError, requestJson } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));

test("a stalled mutation times out without being replayed and an explicit later request can succeed", async t => {
  let signal;
  const fetch = t.mock.method(globalThis, "fetch", (_path, init) => {
    signal = init.signal;
    return new Promise(() => {});
  });
  await assert.rejects(requestJson("/api/assessment", { method: "PATCH", body: '{"version":2}' }, 10), error => {
    assert.ok(error instanceof ClientRequestError);
    assert.equal(error.code, "REQUEST_TIMEOUT");
    return true;
  });
  assert.equal(signal.aborted, true);
  assert.equal(fetch.mock.callCount(), 1, "an uncertain mutation must never be automatically replayed");
  fetch.mock.mockImplementation(async () => Response.json({ version: 3 }));
  assert.deepEqual(await requestJson("/api/assessment"), { version: 3 });
  assert.equal(fetch.mock.callCount(), 2);
});

test("the timeout also bounds a response whose JSON body never finishes", async t => {
  let signal;
  t.mock.method(globalThis, "fetch", async (_path, init) => {
    signal = init.signal;
    return { ok: true, status: 200, json: () => new Promise(() => {}) };
  });
  await assert.rejects(requestJson("/api/admin/assessments", {}, 10), error => error.code === "REQUEST_TIMEOUT");
  assert.equal(signal.aborted, true);
});

test("caller cancellation stops the request and a pre-cancelled call does not start one", async t => {
  let signal;
  const fetch = t.mock.method(globalThis, "fetch", (_path, init) => {
    signal = init.signal;
    return new Promise(() => {});
  });
  const controller = new AbortController();
  const request = requestJson("/api/admin/assessments", { signal: controller.signal });
  controller.abort();
  await assert.rejects(request, error => error.name === "AbortError");
  assert.equal(signal.aborted, true);
  await assert.rejects(requestJson("/api/admin/assessments", { signal: controller.signal }), error => error.name === "AbortError");
  assert.equal(fetch.mock.callCount(), 1);
});

test("HTTP authentication failures retain their status even when the response is not JSON", async t => {
  const fetch = t.mock.method(globalThis, "fetch");
  for (const response of [
    Response.json({ error: "انتهت الجلسة", code: "AUTH_REQUIRED" }, { status: 401 }),
    new Response("Sign in", { status: 401 }),
    Response.json({ error: { message: "غير مخول" }, code: "ADMIN_REQUIRED" }, { status: 403 }),
  ]) {
    fetch.mock.mockImplementation(async () => response);
    await assert.rejects(requestJson("/api/admin/assessments"), error => {
      assert.ok(error instanceof ClientRequestError);
      assert.equal(error.status, response.status);
      assert.equal(error.code, response.status === 401 ? "AUTH_REQUIRED" : "ADMIN_REQUIRED");
      return true;
    });
  }
});

test("malformed success responses and network failures remain explicit errors", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("<html>Unavailable</html>"));
  await assert.rejects(requestJson("/api/assessment"), error => error.code === "INVALID_RESPONSE");
  fetch.mock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(requestJson("/api/assessment"), error => error.code === "NETWORK_ERROR");
  assert.equal(fetch.mock.callCount(), 2);
});
