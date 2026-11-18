// Not part of the shipped project — a throwaway integration smoke test to
// verify the EventSub client + multi-device scene runner pipeline works
// end to end against a fake Twitch WebSocket + mocked Govee/Twitch HTTP
// APIs. Run with: node test/smoke.test.mjs

import assert from "node:assert/strict";
import { WebSocketServer } from "ws";
import { startEventSub } from "../src/twitchEventSub.js";
import { createSceneRunner } from "../src/sceneRunner.js";

const calls = [];
const originalFetch = global.fetch;

global.fetch = async (url, opts) => {
  const u = url.toString();
  calls.push({ url: u, method: opts?.method, body: opts?.body ? JSON.parse(opts.body) : undefined });

  if (u.includes("api.twitch.tv/helix/eventsub/subscriptions")) {
    return jsonResponse(200, { data: [{ id: "sub-" + Math.random() }] });
  }
  if (u.includes("openapi.api.govee.com/router/api/v1/device/control")) {
    return jsonResponse(200, { code: 200, message: "success", payload: {} });
  }
  throw new Error("Unexpected fetch in test: " + u);
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function main() {
  const wss = new WebSocketServer({ port: 0 });
  const port = wss.address().port;
  const wsUrl = `ws://localhost:${port}`;

  const receivedEvents = [];

  // Two devices: the lamp reacts to both cheer and follow; the hex lights
  // only have a "follow" scene configured (subscribe has no scene on
  // either device, to test the "nothing configured" path too).
  const sceneRunner = createSceneRunner({
    goveeApiKey: "test-key",
    devices: {
      lamp: {
        sku: "H6072",
        id: "AA:BB:CC:DD:EE:FF:00:11",
        idleScene: { name: "Idle", paramId: 1, id: 1 },
        scenes: {
          cheer: { name: "Fireworks", paramId: 30, id: 40, revertAfterMs: 0 },
          follow: { name: "Sunrise", paramId: 10, id: 20, revertAfterMs: 0 },
        },
      },
      hexLights: {
        sku: "H7052",
        id: "11:22:33:44:55:66:77:88",
        idleScene: { name: "Idle", paramId: 2, id: 2 },
        scenes: {
          follow: { name: "Rainbow", paramId: 50, id: 60, revertAfterMs: 0 },
        },
      },
    },
    minDelayMs: 10,
  });

  const handle = startEventSub({
    clientId: "test-client",
    accessToken: "test-token",
    userId: "123",
    wsUrl,
    onStatus: (msg) => console.log("[status]", msg),
    onEvent: (key, event) => {
      receivedEvents.push(key);
      sceneRunner.trigger(key, { label: key });
    },
  });

  const client = await new Promise((resolve) => wss.on("connection", resolve));

  // 1. Send session_welcome, as Twitch would.
  client.send(
    JSON.stringify({
      metadata: { message_type: "session_welcome" },
      payload: { session: { id: "session-123", keepalive_timeout_seconds: 30 } },
    })
  );

  // Give the client a moment to POST all 6 subscription requests.
  await sleep(100);

  const subCalls = calls.filter((c) => c.url.includes("eventsub/subscriptions"));
  assert.equal(subCalls.length, 7, `expected 7 subscription calls, got ${subCalls.length}`);
  console.log("PASS: subscribed to all 7 event types (6 alerts + channel points redemption)");

  // 2. Cheer — only the lamp has a scene for this.
  client.send(
    JSON.stringify({
      metadata: { message_type: "notification" },
      payload: {
        subscription: { type: "channel.cheer" },
        event: { user_name: "testviewer", bits: 500, is_anonymous: false },
      },
    })
  );

  // 3. Gifted-sub-driven channel.subscribe (should be SKIPPED entirely by the EventSub layer).
  client.send(
    JSON.stringify({
      metadata: { message_type: "notification" },
      payload: {
        subscription: { type: "channel.subscribe" },
        event: { user_name: "giftrecipient", tier: "1000", is_gift: true },
      },
    })
  );

  // 4. Organic channel.subscribe — reaches sceneRunner, but NEITHER device has a scene for it.
  client.send(
    JSON.stringify({
      metadata: { message_type: "notification" },
      payload: {
        subscription: { type: "channel.subscribe" },
        event: { user_name: "newsub", tier: "1000", is_gift: false },
      },
    })
  );

  // 5. Follow — BOTH devices have a scene for this; both should fire.
  client.send(
    JSON.stringify({
      metadata: { message_type: "notification" },
      payload: {
        subscription: { type: "channel.follow" },
        event: { user_name: "newfollower" },
      },
    })
  );

  await sleep(150);

  assert.deepEqual(
    receivedEvents,
    ["cheer", "subscribe", "follow"],
    `unexpected event sequence: ${receivedEvents}`
  );
  console.log("PASS: cheer fired, gifted channel.subscribe was correctly skipped, organic subscribe and follow fired");

  const goveeCalls = calls.filter((c) => c.url.includes("device/control"));
  assert.equal(
    goveeCalls.length,
    3,
    `expected 3 Govee control calls (cheer→lamp, follow→lamp, follow→hexLights), got ${goveeCalls.length}`
  );

  const skuCounts = {};
  for (const c of goveeCalls) {
    skuCounts[c.body.payload.sku] = (skuCounts[c.body.payload.sku] ?? 0) + 1;
  }
  assert.equal(skuCounts["H6072"], 2, "lamp should get 2 calls (cheer + follow)");
  assert.equal(skuCounts["H7052"], 1, "hex lights should get 1 call (follow only)");
  console.log("PASS: each device only reacted to the events it has scenes configured for, both fired together on follow");

  handle.stop();
  wss.close();
  global.fetch = originalFetch;
  console.log("\nALL SMOKE TESTS PASSED");
  process.exit(0);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((err) => {
  console.error("SMOKE TEST FAILED:", err);
  process.exit(1);
});
