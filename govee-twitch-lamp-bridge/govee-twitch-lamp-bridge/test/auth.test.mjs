// Throwaway smoke test for the Twitch auth flow: the common-case refresh
// path, AND the scope-upgrade path (a saved login from before this version
// added channel points scopes should trigger a fresh login instead of
// silently running with insufficient permissions).
// Run with: node test/auth.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKENS_PATH = path.join(__dirname, "..", "tokens.json");
const realFetch = globalThis.fetch; // needed to actually hit our own local loopback server below — global.fetch gets mocked per-scenario
const ALL_SCOPES = [
  "moderator:read:followers",
  "channel:read:subscriptions",
  "bits:read",
  "channel:read:redemptions",
  "channel:manage:redemptions",
];

function writeTokens(scope) {
  fs.writeFileSync(
    TOKENS_PATH,
    JSON.stringify({
      accessToken: "old-access-token",
      refreshToken: "old-refresh-token",
      expiresAt: Date.now() - 1000,
      scope,
    })
  );
}

// --- Scenario 1: saved login already has every required scope -> just refresh, no browser flow. ---
async function testRefreshWithFullScopes() {
  writeTokens(ALL_SCOPES);

  global.fetch = async (url, opts) => {
    const u = url.toString();
    if (u.includes("id.twitch.tv/oauth2/token")) {
      const body = new URLSearchParams(opts.body);
      assert.equal(body.get("grant_type"), "refresh_token");
      assert.equal(body.get("refresh_token"), "old-refresh-token");
      return new Response(
        JSON.stringify({
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_in: 14400,
          scope: ALL_SCOPES,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u.includes("api.twitch.tv/helix/users")) {
      assert.equal(opts.headers.Authorization, "Bearer new-access-token");
      return new Response(JSON.stringify({ data: [{ id: "999", login: "johnstream" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected fetch: " + u);
  };

  // Fresh module instance isn't needed — ensureAuthenticated has no top-level state.
  const { ensureAuthenticated } = await import("../src/twitchAuth.js");

  const tokens = await ensureAuthenticated({
    clientId: "client",
    clientSecret: "secret",
    redirectUri: "http://localhost:3939/auth/callback",
    port: 3939,
  });

  assert.equal(tokens.accessToken, "new-access-token");
  assert.equal(tokens.userId, "999");
  assert.equal(tokens.login, "johnstream");

  const onDisk = JSON.parse(fs.readFileSync(TOKENS_PATH, "utf8"));
  assert.equal(onDisk.accessToken, "new-access-token");
  assert.equal(onDisk.refreshToken, "new-refresh-token");

  console.log("PASS: refresh flow updates tokens.json and skips the browser login when all required scopes are present");
}

// --- Scenario 2: saved login is missing a newly-required scope -> must fall through to a fresh login. ---
async function testForcesReloginOnMissingScope() {
  writeTokens(["moderator:read:followers", "channel:read:subscriptions", "bits:read"]); // pre-channel-points scopes

  global.fetch = async (url, opts) => {
    const u = url.toString();
    if (u.includes("id.twitch.tv/oauth2/token")) {
      const body = new URLSearchParams(opts.body);
      if (body.get("grant_type") === "refresh_token") {
        // Twitch would actually still succeed here (refresh doesn't grant new
        // scopes) — the app must notice the scope gap itself and re-login.
        return new Response(
          JSON.stringify({
            access_token: "refreshed-but-insufficient",
            refresh_token: "old-refresh-token",
            expires_in: 14400,
            scope: ["moderator:read:followers", "channel:read:subscriptions", "bits:read"],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (body.get("grant_type") === "authorization_code") {
        assert.equal(body.get("code"), "test-auth-code");
        return new Response(
          JSON.stringify({
            access_token: "brand-new-access-token",
            refresh_token: "brand-new-refresh-token",
            expires_in: 14400,
            scope: ALL_SCOPES,
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
    }
    if (u.includes("api.twitch.tv/helix/users")) {
      assert.equal(opts.headers.Authorization, "Bearer brand-new-access-token");
      return new Response(JSON.stringify({ data: [{ id: "999", login: "johnstream" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected fetch: " + u);
  };

  const { ensureAuthenticated } = await import("../src/twitchAuth.js");

  // ensureAuthenticated will start a local HTTP server on port 3940 waiting
  // for the OAuth redirect. Simulate the browser completing that redirect
  // shortly after the server comes up.
  setTimeout(() => {
    realFetch("http://localhost:3940/auth/callback?code=test-auth-code").catch((err) =>
      console.error("simulated browser redirect failed:", err.message)
    );
  }, 200);

  const tokens = await ensureAuthenticated({
    clientId: "client",
    clientSecret: "secret",
    redirectUri: "http://localhost:3940/auth/callback",
    port: 3940,
  });

  assert.equal(tokens.accessToken, "brand-new-access-token");
  assert.deepEqual(tokens.scope, ALL_SCOPES);
  console.log("PASS: a saved login missing a required scope is discarded and a fresh browser login is run instead");
}

await testRefreshWithFullScopes();
await testForcesReloginOnMissingScope();

fs.unlinkSync(TOKENS_PATH);
console.log("\nALL AUTH TESTS PASSED");
