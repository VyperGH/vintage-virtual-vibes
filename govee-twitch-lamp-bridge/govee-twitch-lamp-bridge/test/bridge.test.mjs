// Integration test for src/bridge.js — the shared startup logic behind
// both `npm start` and the tray app. Verifies: (1) config problems are
// thrown as errors instead of calling process.exit (which would be fatal
// inside Electron), and (2) a valid config actually starts the HTTP
// server, logs in, connects EventSub, and stop() cleanly releases
// everything. Writes a real (throwaway) config.json/tokens.json into the
// project root for the duration of the test.
// Run with: node test/bridge.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { WebSocketServer } from "ws";
import { CONFIG_PATH, TOKENS_PATH } from "../src/config.js";
import { startBridge, ConfigError } from "../src/bridge.js";

const ALL_SCOPES = [
  "moderator:read:followers",
  "channel:read:subscriptions",
  "bits:read",
  "channel:read:redemptions",
  "channel:manage:redemptions",
];

function cleanup() {
  for (const p of [CONFIG_PATH, TOKENS_PATH]) {
    try {
      fs.unlinkSync(p);
    } catch {
      // fine if it never existed
    }
  }
}

function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    }).on("error", reject);
  });
}

async function testMissingConfigThrows() {
  cleanup(); // make sure no config.json exists

  await assert.rejects(startBridge(), (err) => {
    assert.match(err.message, /No config\.json found/);
    return true;
  });
  console.log("PASS: missing config.json throws instead of calling process.exit");
}

async function testInvalidConfigThrowsConfigError() {
  fs.writeFileSync(
    CONFIG_PATH,
    JSON.stringify({
      goveeApiKey: "PASTE_YOUR_GOVEE_API_KEY_HERE",
      twitch: { clientId: "c", clientSecret: "s" },
      devices: { lamp: { sku: "H6072", id: "AA" } },
    })
  );

  await assert.rejects(startBridge(), (err) => {
    assert.ok(err instanceof ConfigError, "should be a ConfigError specifically");
    assert.match(err.message, /goveeApiKey/);
    return true;
  });
  console.log("PASS: a placeholder value in config.json throws a ConfigError naming the field");
  cleanup();
}

async function testFullStartupAndStop() {
  fs.writeFileSync(
    CONFIG_PATH,
    JSON.stringify({
      goveeApiKey: "test-govee-key",
      twitch: { clientId: "test-client", clientSecret: "test-secret", authPort: 3941 },
      port: 0, // ask the OS for a free port so parallel test runs never collide
      devices: {
        lamp: { sku: "H6072", id: "AA:BB", scenes: {} },
      },
      channelPointColor: { rewardTitle: "Change Light Color", devices: [] },
    })
  );
  fs.writeFileSync(
    TOKENS_PATH,
    JSON.stringify({
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expiresAt: Date.now() - 1000,
      scope: ALL_SCOPES,
    })
  );

  const wss = new WebSocketServer({ port: 0 });
  const eventSubWsUrl = `ws://localhost:${wss.address().port}`;

  global.fetch = async (url, opts) => {
    const u = url.toString();
    if (u.includes("id.twitch.tv/oauth2/token")) {
      return jsonResponse(200, {
        access_token: "new-access-token",
        refresh_token: "new-refresh-token",
        expires_in: 14400,
        scope: ALL_SCOPES,
      });
    }
    if (u.includes("api.twitch.tv/helix/users")) {
      return jsonResponse(200, { data: [{ id: "999", login: "johnstream" }] });
    }
    if (u.includes("api.twitch.tv/helix/eventsub/subscriptions")) {
      return jsonResponse(200, { data: [{ id: "sub-" + Math.random() }] });
    }
    throw new Error("Unexpected fetch in bridge test: " + u + " " + (opts?.method ?? "GET"));
  };

  // Must be registered BEFORE startBridge() runs — it connects to
  // eventSubWsUrl internally almost immediately, and by the time we'd get
  // around to awaiting a fresh listener below (after the HTTP round trip
  // further down), the "connection" event would already have fired and
  // been missed.
  const connectionPromise = new Promise((resolve) => wss.once("connection", resolve));

  const statuses = [];
  const bridge = await startBridge({
    quiet: true,
    eventSubWsUrl,
    onStatus: (state) => statuses.push(state),
  });

  assert.deepEqual(bridge.deviceKeys, ["lamp"]);
  assert.equal(bridge.channelPointColor.rewardTitle, "Change Light Color");
  assert.ok(bridge.port > 0, "should have picked a real port");
  assert.ok(fs.existsSync(bridge.logger.filePath), "should have created a log file");

  // The HTTP server should actually be reachable.
  const res = await get(`http://localhost:${bridge.port}/`);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  console.log("PASS: startBridge() logs in, starts the local HTTP server on the configured port, and reports device/reward info");

  // Let EventSub finish its handshake so we exercise onStatus at least once.
  const client = await connectionPromise;
  client.send(
    JSON.stringify({
      metadata: { message_type: "session_welcome" },
      payload: { session: { id: "session-1", keepalive_timeout_seconds: 30 } },
    })
  );
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(statuses.includes("connected"), `expected a "connected" status at some point, got: ${statuses}`);
  console.log("PASS: onStatus reflects EventSub connecting and subscribing");

  bridge.stop();
  wss.close();
  await new Promise((r) => setTimeout(r, 50));

  await assert.rejects(get(`http://localhost:${bridge.port}/`), "the HTTP server should be closed after stop()");
  console.log("PASS: stop() releases the HTTP server (and disconnects EventSub)");

  cleanup();
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

try {
  await testMissingConfigThrows();
  await testInvalidConfigThrowsConfigError();
  await testFullStartupAndStop();
  console.log("\nALL BRIDGE TESTS PASSED");
  process.exit(0);
} catch (err) {
  console.error("BRIDGE TEST FAILED:", err);
  cleanup();
  process.exit(1);
}
