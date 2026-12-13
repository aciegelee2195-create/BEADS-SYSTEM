import test from "node:test"
import assert from "node:assert/strict"
import { requestJson } from "../src/http.ts"

const noWait = async () => {}

test("login recovers after a temporary network failure", async () => {
  let calls = 0
  const fetcher: typeof fetch = async () => {
    if (++calls === 1) throw new TypeError("Failed to fetch")
    return Response.json({ token: "test-session" })
  }
  const data = await requestJson("/api/auth/login", { method: "POST" }, fetcher, noWait)
  assert.deepEqual(data, { token: "test-session" })
  assert.equal(calls, 2)
})

test("login retries an HTML gateway response during server restart", async () => {
  let calls = 0
  const fetcher: typeof fetch = async () => ++calls < 3
    ? new Response("Server restarting", { status: 503 }) : Response.json({ ok: true })
  assert.deepEqual(await requestJson("/api/auth/login", { method: "POST" }, fetcher, noWait), { ok: true })
  assert.equal(calls, 3)
})

test("wrong passwords and account restrictions are returned without retrying", async () => {
  for (const status of [401, 403]) {
    let calls = 0
    const fetcher: typeof fetch = async () => {
      calls++
      return Response.json({ error: "Use the correct account" }, { status })
    }
    await assert.rejects(requestJson("/api/auth/login", { method: "POST" }, fetcher, noWait), /Use the correct account/)
    assert.equal(calls, 1)
  }
})

test("failed purchases and registrations are never replayed", async () => {
  for (const url of ["/api/orders", "/api/auth/register"]) {
    let calls = 0
    const fetcher: typeof fetch = async () => { calls++; throw new TypeError("Failed to fetch") }
    await assert.rejects(requestJson(url, { method: "POST" }, fetcher, noWait), /Could not connect to MiniLikha/)
    assert.equal(calls, 1)
  }
})

test("permanent network failure has a bounded retry count and clear message", async () => {
  let calls = 0
  const fetcher: typeof fetch = async () => { calls++; throw new TypeError("Failed to fetch") }
  await assert.rejects(requestJson("/api/auth/login", { method: "POST" }, fetcher, noWait), /Could not connect to MiniLikha/)
  assert.equal(calls, 3)
})

test("an HTML success response cannot be mistaken for a signed-in session", async () => {
  const fetcher: typeof fetch = async () => new Response("<html>App shell</html>")
  await assert.rejects(requestJson("/api/auth/login", { method: "POST" }, fetcher, noWait), /unexpected response/)
})
