// Run with: npm run create-reward -- <cost> ["prompt text"]
//   e.g.    npm run create-reward -- 500
//   e.g.    npm run create-reward -- 500 "Type a color name or hex code!"
//
// Fixes the "HTTP 403 ... Client-Id must match" error you'll see in the
// terminal if your "Change Light Color" reward was created by hand on the
// Twitch dashboard. Twitch only lets the app that ORIGINALLY CREATED a
// reward mark its redemptions Fulfilled/Canceled (unless you're a Twitch
// Partner/Affiliate) — a dashboard-created reward belongs to Twitch's own
// web app, not this one. This script creates a brand new reward through
// this app's own API call instead, so this app becomes the owner and
// fulfill/refund calls start working.
//
// IMPORTANT: before running this, delete the OLD "Change Light Color"
// reward on your Twitch dashboard (Creator Dashboard -> Viewer Rewards ->
// Manage Rewards). Twitch allows two rewards with the same title, but
// keeping both around just means viewers might redeem the wrong one.
//
// Note: your light-color feature was already working correctly throughout
// this whole issue — only the "mark it Fulfilled/refunded" bookkeeping
// call to Twitch was failing. This script only fixes that bookkeeping.

import { loadConfig } from "../src/config.js";
import { ensureAuthenticated } from "../src/twitchAuth.js";
import { getCustomRewards, createCustomReward } from "../src/twitchApi.js";

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const { goveeApiKey: _unused, twitch, channelPointColor } = config;

if (!channelPointColor?.rewardTitle) {
  console.error(
    'config.json has no "channelPointColor" block (or it has no rewardTitle) — nothing to create.\n' +
      "See the README's Channel Points section to set that up first."
  );
  process.exit(1);
}
if (!twitch?.clientId || twitch.clientId.startsWith("PASTE_")) {
  console.error("config.json is missing a real twitch.clientId.");
  process.exit(1);
}

const [costArg, ...promptParts] = process.argv.slice(2);
const cost = Number(costArg);
if (!costArg || !Number.isInteger(cost) || cost <= 0) {
  console.error(
    "Tell me the point cost. Usage:\n" +
      '  npm run create-reward -- <cost> ["prompt text"]\n\n' +
      "Example:\n" +
      '  npm run create-reward -- 500 "Type a color name or hex code!"'
  );
  process.exit(1);
}
const prompt = promptParts.join(" ") || "Type a color name (like hotpink) or a hex code (like #ff6600)!";

const authPort = twitch.authPort ?? 3939;
const redirectUri = twitch.redirectUri ?? `http://localhost:${authPort}/auth/callback`;

const tokens = await ensureAuthenticated({
  clientId: twitch.clientId,
  clientSecret: twitch.clientSecret,
  redirectUri,
  port: authPort,
});

console.log(`Logged into Twitch as ${tokens.login}.\n`);

// Check for an existing reward with this exact title, and tell the user
// clearly whether it already belongs to this app (in which case there's
// nothing to fix) before creating a duplicate.
const existing = await getCustomRewards({
  clientId: twitch.clientId,
  accessToken: tokens.accessToken,
  broadcasterId: tokens.userId,
});

const configuredTitle = channelPointColor.rewardTitle.trim().toLowerCase();
const matches = existing.filter((r) => r.title.trim().toLowerCase() === configuredTitle);

if (matches.length) {
  console.log(
    `Found ${matches.length} existing reward(s) on your channel titled "${channelPointColor.rewardTitle}".\n` +
      "If fulfill/refund calls are still 403ing, that reward was created by a different app (e.g. the\n" +
      "Twitch dashboard itself) and needs to be deleted before this one can take over the title.\n"
  );
  console.log("Go delete it now: https://dashboard.twitch.tv/ -> Viewer Rewards -> Manage Rewards\n");
  console.log("Press Ctrl+C to stop and do that first, or wait 10 seconds to create a new one alongside it anyway...");
  await new Promise((r) => setTimeout(r, 10000));
}

try {
  const reward = await createCustomReward({
    clientId: twitch.clientId,
    accessToken: tokens.accessToken,
    broadcasterId: tokens.userId,
    title: channelPointColor.rewardTitle,
    cost,
    prompt,
  });

  console.log(`\nCreated "${reward.title}" (cost: ${reward.cost}) — this app now owns it.`);
  console.log(
    "Fulfill/refund calls for this reward should work now. If you had an old duplicate reward\n" +
      "with the same title, delete it on the Twitch dashboard so viewers don't redeem the wrong one."
  );
} catch (err) {
  if (err.status === 400 && /duplicate/i.test(err.message)) {
    console.error(
      "\nTwitch rejected this as a duplicate title. That almost always means an OLD reward with this\n" +
        "exact title still exists — delete it first at https://dashboard.twitch.tv/ -> Viewer Rewards ->\n" +
        "Manage Rewards, then run this script again."
    );
  } else {
    console.error("\nFailed to create the reward:", err.message);
  }
  process.exit(1);
}
