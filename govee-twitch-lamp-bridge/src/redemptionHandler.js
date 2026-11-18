// Reacts to channel.channel_points_custom_reward_redemption.add events: if
// the redeemed reward matches channelPointColor.rewardTitle, parses the
// viewer's text input as a color, applies it to the configured devices,
// and marks the redemption FULFILLED. On bad input (or a failure to set
// the color), marks it CANCELED instead — which Twitch automatically
// refunds the viewer's points for. Redemptions of any OTHER reward are
// left completely untouched, so mods still handle those manually as
// before.

import { updateRedemptionStatus } from "./twitchApi.js";
import { parseColorInput } from "./parseColor.js";

export function createRedemptionHandler({
  channelPointColor,
  sceneRunner,
  clientId,
  getAccessToken,
  refreshAccessToken, // async () => void — should update whatever getAccessToken() reads
  log = console.log,
  warn = console.warn,
  error = console.error,
}) {
  async function updateStatusResilient(args) {
    try {
      await updateRedemptionStatus({ clientId, accessToken: getAccessToken(), ...args });
    } catch (err) {
      if (err.status === 403) {
        error(
          `Could not mark redemption ${args.status} (HTTP 403 — the light color itself was still ` +
            `applied fine). This means the reward wasn't created by this app — run ` +
            `\`npm run create-reward\` once to fix it. See the README's "Channel points redemptions ` +
            `don't do anything" troubleshooting entry for details.`
        );
        return;
      }
      if (err.status !== 401) {
        error(`Failed to mark redemption ${args.status}:`, err.message);
        return;
      }
      try {
        await refreshAccessToken();
        await updateRedemptionStatus({ clientId, accessToken: getAccessToken(), ...args });
      } catch (refreshErr) {
        error("Failed to refresh Twitch token while updating redemption status:", refreshErr.message);
      }
    }
  }

  return async function handleRedemption(event) {
    if (!channelPointColor?.rewardTitle) return { handled: false, reason: "not-configured" };

    const configuredTitle = channelPointColor.rewardTitle.trim().toLowerCase();
    const eventTitle = (event.reward?.title ?? "").trim().toLowerCase();
    if (eventTitle !== configuredTitle) return { handled: false, reason: "different-reward" };

    log(`Channel points: ${event.user_name} redeemed "${event.reward.title}" — input: "${event.user_input}"`);

    const rgb = parseColorInput(event.user_input);
    const redemptionArgs = {
      broadcasterId: event.broadcaster_user_id,
      rewardId: event.reward.id,
      redemptionId: event.id,
    };

    if (!rgb) {
      warn(`Could not understand color "${event.user_input}" from ${event.user_name} — refunding their points.`);
      await updateStatusResilient({ ...redemptionArgs, status: "CANCELED" });
      return { handled: true, ok: false, reason: "unparseable-color" };
    }

    const targetDevices = channelPointColor.devices?.length ? channelPointColor.devices : undefined;
    const result = sceneRunner.setColor(targetDevices, rgb, {
      label: `${event.user_name}'s color redemption`,
      revertAfterMs: channelPointColor.revertAfterMs ?? 0,
    });

    await updateStatusResilient({ ...redemptionArgs, status: result.ok ? "FULFILLED" : "CANCELED" });
    return { handled: true, ok: result.ok, rgb };
  };
}
