// Throwaway smoke test for the Custom Reward helpers in src/twitchApi.js
// (used by scripts/create-reward.js to fix the "Client-Id must match" 403).
// Run with: node test/twitchApi.test.mjs

import assert from "node:assert/strict";
import { getCustomRewards, createCustomReward } from "../src/twitchApi.js";

const originalFetch = global.fetch;

async function testGetCustomRewards() {
  global.fetch = async (url, opts) => {
    const u = url.toString();
    assert.ok(u.startsWith("https://api.twitch.tv/helix/channel_points/custom_rewards"));
    assert.equal(new URL(u).searchParams.get("broadcaster_id"), "999");
    assert.equal(opts.headers["Client-Id"], "test-client");
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    return new Response(
      JSON.stringify({ data: [{ id: "abc", title: "Change Light Color", cost: 500 }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const rewards = await getCustomRewards({ clientId: "test-client", accessToken: "test-token", broadcasterId: "999" });
  assert.equal(rewards.length, 1);
  assert.equal(rewards[0].title, "Change Light Color");
  console.log("PASS: getCustomRewards lists existing rewards");
}

async function testCreateCustomReward() {
  global.fetch = async (url, opts) => {
    const u = url.toString();
    assert.equal(opts.method, "POST");
    assert.equal(new URL(u).searchParams.get("broadcaster_id"), "999");
    const body = JSON.parse(opts.body);
    assert.equal(body.title, "Change Light Color");
    assert.equal(body.cost, 500);
    assert.equal(body.is_user_input_required, true, "must require text input, or there's nothing to parse a color from");
    return new Response(
      JSON.stringify({ data: [{ id: "new-reward-id", title: "Change Light Color", cost: 500 }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const reward = await createCustomReward({
    clientId: "test-client",
    accessToken: "test-token",
    broadcasterId: "999",
    title: "Change Light Color",
    cost: 500,
    prompt: "Type a color name or hex code!",
  });
  assert.equal(reward.id, "new-reward-id");
  console.log("PASS: createCustomReward posts the right payload and returns the created reward");
}

async function testCreateCustomRewardThrowsWithStatus() {
  global.fetch = async () =>
    new Response(
      JSON.stringify({ error: "Forbidden", status: 403, message: "some other 403" }),
      { status: 403, headers: { "content-type": "application/json" } }
    );

  await assert.rejects(
    createCustomReward({ clientId: "c", accessToken: "t", broadcasterId: "999", title: "x", cost: 1, prompt: "p" }),
    (err) => {
      assert.equal(err.status, 403);
      return true;
    }
  );
  console.log("PASS: createCustomReward throws an Error with .status set on failure");
}

await testGetCustomRewards();
await testCreateCustomReward();
await testCreateCustomRewardThrowsWithStatus();

global.fetch = originalFetch;
console.log("\nALL TWITCH API TESTS PASSED");
