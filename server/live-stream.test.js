import test from "node:test"
import assert from "node:assert/strict"
import { subscribeLiveStream } from "../src/live-stream.js"

test("live stream closes failed connections, backs off, reconnects, and cleans up", () => {
  const sources = [], timers = []
  const env = {
    create: () => { const source = { closed: false, close() { this.closed = true } }; sources.push(source); return source },
    setTimer: (fn, delay) => { const timer = { fn, delay, cleared: false }; timers.push(timer); return timer },
    clearTimer: timer => { timer.cleared = true },
  }
  let opens = 0, errors = 0, messages = 0
  const stop = subscribeLiveStream("/api/stream", { onOpen: () => opens++, onError: () => errors++, onMessage: () => messages++ }, env)
  sources[0].onerror()
  assert.equal(sources[0].closed, true)
  assert.equal(timers[0].delay, 5000)
  timers[0].fn()
  sources[1].onerror()
  assert.equal(timers[1].delay, 10000)
  timers[1].fn()
  sources[2].onopen()
  sources[2].onmessage({ data: "{}" })
  assert.equal(opens, 1)
  assert.equal(errors, 2)
  assert.equal(messages, 1)
  sources[2].onerror()
  assert.equal(timers[2].delay, 5000)
  stop()
  assert.equal(timers[2].cleared, true)
  timers[2].fn()
  assert.equal(sources.length, 3)
})
