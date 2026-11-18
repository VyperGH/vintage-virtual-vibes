// Integration smoke test for the channel points -> color pipeline:
// createRedemptionHandler + sceneRunner + mocked Govee/Twitch APIs.
// Run with: node test/redemption.test.mjs

import assert from "node:assert/strict";
import { createSceneRunner } from "../src/sceneRunner.js";
import { createRedemptionHandler } from "../src/redemptionHandler.js";

const calls = [];
global.fetch = async (url, opts) => {
  const u = url.toString();
  calls.push({ url: u, method: opts?.method, body: opts?.body ? JSON.parse(opts.body) : undefined });

  if (u.includes("openapi.api.govee.com/router/api/v1/device/control")) {
    return jsonResponse(200, { code: 200, message: "success", payload: {} });
  }
  if (u.includes("api.twitch.tv/helix/channel_points/custom_rewards/redemptions")) {
    return jsonResponse(200, { data: [{ id: "redemption-1" }] });
  }
  throw new Error("Unexpected fetch in test: " + u);
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const sceneRunner = createSceneRunner({
  goveeApiKey: "test-key",
  devices: {
    lamp: { sku: "H6072", id: "AA:BB:CC:DD:EE:FF:00:11", idleScene: { name: "Idle", paramId: 1, id: 1 }, scenes: {} },
    hexLights: { sku: "H7052", id: "11:22:33:44:55:66:77:88", idleScene: { name: "Idle", paramId: 2, id: 2 }, scenes: {} },
  },
  minDelayMs: 5,
});

const handleRedemption = createRedemptionHandler({
  channelPointColor: { rewardTitle: "Change Light Color", devices: [] }, // [] -> all devices
  sceneRunner,
  clientId: "test-client",
  getAccessToken: () => "test-token",
  refreshAccessToken: async () => {
    throw new Error("refresh should not be needed in this test");
  },
  log: () => {},
  warn: () => {},
  error: (...a) => console.error("[handler error]", ...a),
});

function redemptionEvent({ rewardTitle, userInput, id }) {
  return {
    id,
    broadcaster_user_id: "999",
    user_name: "viewer1",
    user_input: userInput,
    reward: { id: "reward-abc", title: rewardTitle },
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  // 1. Matching reward, valid named color -> should set color on BOTH devices, then FULFILL.
  const r1 = await handleRedemption(redemptionEvent({ rewardTitle: "Change Light Color", userInput: "hotpink", id: "r1" }));
  await sleep(50);
  assert.equal(r1.handled, true);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.rgb, { r: 255, g: 105, b: 180 });

  const colorCalls = calls.filter((c) => c.url.includes("device/control"));
  assert.equal(colorCalls.length, 2, `expected 2 color-set calls (one per device), got ${colorCalls.length}`);
  for (const c of colorCalls) {
    assert.equal(c.body.payload.capability.type, "devices.capabilities.color_setting");
    assert.equal(c.body.payload.capability.instance, "colorRgb");
    // hotpink = FF69B4 = 16738740
    assert.equal(c.body.payload.capability.value, 0xff69b4);
  }
  console.log("PASS: matching reward with valid color sets colorRgb on every configured device");

  const statusCalls = calls.filter((c) => c.url.includes("redemptions"));
  assert.equal(statusCalls.length, 1);
  assert.equal(new URL(statusCalls[0].url).searchParams.get("id"), "r1");
  assert.equal(statusCalls[0].body.status, "FULFILLED");
  console.log("PASS: successful color redemption marked FULFILLED");

  calls.length = 0;

  // 2. Matching reward, garbage input -> should CANCEL (refund), and NOT touch Govee.
  const r2 = await handleRedemption(redemptionEvent({ rewardTitle: "Change Light Color", userInput: "asdfasdf not a color", id: "r2" }));
  await sleep(20);
  assert.equal(r2.handled, true);
  assert.equal(r2.ok, false);
  assert.equal(calls.filter((c) => c.url.includes("device/control")).length, 0, "should not call Govee for unparseable color");
  const cancelCall = calls.find((c) => c.url.includes("redemptions"));
  assert.ok(cancelCall, "expected an Update Redemption Status call");
  assert.equal(cancelCall.body.status, "CANCELED");
  console.log("PASS: unparseable color input is CANCELED (auto-refunded) and never reaches Govee");

  calls.length = 0;

  // 3. A redemption for a DIFFERENT reward entirely -> completely ignored, no calls at all.
  const r3 = await handleRedemption(redemptionEvent({ rewardTitle: "Skip Song", userInput: "whatever", id: "r3" }));
  await sleep(20);
  assert.equal(r3.handled, false);
  assert.equal(calls.length, 0, "should make zero API calls for a reward this app doesn't own");
  console.log("PASS: redemptions of other rewards are left completely untouched");

  calls.length = 0;

  // 4. A 403 from Twitch (reward not owned by this app's Client-Id) should
  //    be caught and logged with a clear, actionable message instead of a
  //    raw stack trace — and should NOT be retried like a 401 would be.
  const originalFetch = global.fetch;
  global.fetch = async (url, opts) => {
    const u = url.toString();
    if (u.includes("openapi.api.govee.com/router/api/v1/device/control")) {
      return jsonResponse(200, { code: 200, message: "success", payload: {} });
    }
    if (u.includes("api.twitch.tv/helix/channel_points/custom_rewards/redemptions")) {
      return jsonResponse(403, {
        error: "Forbidden",
        status: 403,
        message: "The ID in the Client-Id header must match the client ID used to create the custom reward, or the broadcaster doesn't have partner or affiliate status.",
      });
    }
    throw new Error("Unexpected fetch in test: " + u);
  };

  const errors = [];
  const handleRedemptionWith403 = createRedemptionHandler({
    channelPointColor: { rewardTitle: "Change Light Color", devices: [] },
    sceneRunner,
    clientId: "test-client",
    getAccessToken: () => "test-token",
    refreshAccessToken: async () => {
      throw new Error("refresh should not be needed for a 403 — only 401 should trigger a refresh");
    },
    log: () => {},
    warn: () => {},
    error: (...a) => errors.push(a.join(" ")),
  });

  const r4 = await handleRedemptionWith403(redemptionEvent({ rewardTitle: "Change Light Color", userInput: "hotpink", id: "r4" }));
  await sleep(50);
  assert.equal(r4.handled, true);
  assert.equal(r4.ok, true, "the color itself should still apply successfully even though the Twitch bookkeeping call 403s");
  assert.equal(errors.length, 1, "expected exactly one logged error for the 403");
  assert.match(errors[0], /npm run create-reward/, "the 403 error message should point at the fix");
  console.log("PASS: a 403 marking a redemption is caught, logged with an actionable fix, and doesn't block the color change");

  global.fetch = originalFetch;

  console.log("\nALL REDEMPTION TESTS PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("REDEMPTION TEST FAILED:", err);
  process.exit(1);
});
