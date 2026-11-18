// Small helpers for the Twitch Helix calls this app makes outside of
// EventSub: marking a channel points redemption fulfilled (we successfully
// changed the light color) or canceled (invalid input — this automatically
// refunds the viewer's points, per Twitch's behavior for CANCELED), plus
// creating/listing Custom Rewards (used by scripts/create-reward.js).
//
// IMPORTANT Twitch restriction: Update/Delete/Update-status on a Custom
// Reward only works for the app (Client-ID) that originally CREATED that
// reward, unless the broadcaster has Partner or Affiliate status. A reward
// created by hand on the Twitch dashboard belongs to Twitch's own web
// Client-ID, not this app's — so this app's calls to mark it Fulfilled/
// Canceled get a 403 "Forbidden" even though the light control itself
// still works fine. scripts/create-reward.js exists to recreate the reward
// via THIS app's own API call so it becomes the owning client.
// Docs: https://dev.twitch.tv/docs/api/reference/#update-redemption-status
//       https://dev.twitch.tv/docs/api/reference/#create-custom-rewards

const REDEMPTIONS_URL = "https://api.twitch.tv/helix/channel_points/custom_rewards/redemptions";
const REWARDS_URL = "https://api.twitch.tv/helix/channel_points/custom_rewards";

export async function updateRedemptionStatus({
  clientId,
  accessToken,
  broadcasterId,
  rewardId,
  redemptionId,
  status, // "FULFILLED" | "CANCELED"
}) {
  const url = new URL(REDEMPTIONS_URL);
  url.searchParams.set("broadcaster_id", broadcasterId);
  url.searchParams.set("reward_id", rewardId);
  url.searchParams.set("id", redemptionId);

  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Client-Id": clientId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Failed to update redemption status: HTTP ${res.status} ${JSON.stringify(json)}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

// Lists this broadcaster's Custom Rewards. Handy for checking whether a
// reward with a given title already exists (and whether THIS app owns it)
// before trying to create a duplicate.
export async function getCustomRewards({ clientId, accessToken, broadcasterId }) {
  const url = new URL(REWARDS_URL);
  url.searchParams.set("broadcaster_id", broadcasterId);

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, "Client-Id": clientId },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Failed to list custom rewards: HTTP ${res.status} ${JSON.stringify(json)}`);
    err.status = res.status;
    throw err;
  }
  return json.data ?? [];
}

// Creates a new Custom Reward owned by THIS app's Client-ID, so future
// Update Redemption Status calls (fulfill/refund) succeed. See the note at
// the top of this file for why that matters.
export async function createCustomReward({
  clientId,
  accessToken,
  broadcasterId,
  title,
  cost,
  prompt,
}) {
  const url = new URL(REWARDS_URL);
  url.searchParams.set("broadcaster_id", broadcasterId);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Client-Id": clientId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title,
      cost,
      prompt,
      is_user_input_required: true,
      should_redemptions_skip_request_queue: false,
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Failed to create custom reward: HTTP ${res.status} ${JSON.stringify(json)}`);
    err.status = res.status;
    throw err;
  }
  return json.data[0];
}
