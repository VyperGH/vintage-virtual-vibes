// The actual "run the bridge" logic: load config, start the local HTTP
// server, log into Twitch, connect EventSub, wire up channel points. This
// used to live directly in src/server.js, but now that there are TWO ways
// to run this app (the plain `npm start` CLI, and the system-tray desktop
// app in electron/main.js) it's pulled out here so both share exactly one
// implementation instead of drifting apart.
//
// Unlike the old server.js, this module never calls process.exit() itself
// — a config problem or auth failure is thrown as a ConfigError/Error
// instead, so each caller can react appropriately (the CLI prints and
// exits; the tray app shows a dialog and quits instead of vanishing with
// no explanation).

import express from "express";
import { loadConfig, saveTokens } from "./config.js";
import { createLogger } from "./logger.js";
import { createSceneRunner } from "./sceneRunner.js";
import { ensureAuthenticated, refreshTokens } from "./twitchAuth.js";
import { startEventSub } from "./twitchEventSub.js";
import { createRedemptionHandler } from "./redemptionHandler.js";

export class ConfigError extends Error {}

function requireField(value, message) {
  if (!value || (typeof value === "string" && value.startsWith("PASTE_"))) {
    throw new ConfigError(message);
  }
}

function summarizeEvent(key, event) {
  switch (key) {
    case "follow":
      return event.user_name;
    case "subscribe":
      return `${event.user_name} (tier ${event.tier})`;
    case "resub":
      return `${event.user_name} (tier ${event.tier}, ${event.cumulative_months ?? "?"} months)`;
    case "giftsub":
      return `${event.is_anonymous ? "anonymous" : event.user_name} gifted ${event.total} (tier ${event.tier})`;
    case "cheer":
      return `${event.is_anonymous ? "anonymous" : event.user_name} — ${event.bits} bits`;
    case "raid":
      return `${event.from_broadcaster_user_name} with ${event.viewers} viewers`;
    default:
      return "";
  }
}

// Turns EventSub's free-text onStatus(...) strings into a coarse connection
// state a tray icon/tooltip can display, without every caller needing to
// know EventSub's exact wording. Best-effort — unrecognized messages just
// don't change the state.
function classifyStatus(msg) {
  if (msg.startsWith("Connected to Twitch EventSub")) return "connecting"; // socket's up, subscribing next
  if (msg.startsWith("EventSub session established")) return "connecting";
  if (msg.startsWith("  subscribed:")) return "connected"; // first successful subscription
  if (msg.startsWith("EventSub connection closed unexpectedly")) return "reconnecting";
  if (msg.startsWith("No message from Twitch in a while")) return "reconnecting";
  if (msg.startsWith("Twitch asked us to move to a new session")) return "reconnecting";
  if (msg.startsWith("EventSub socket error")) return "error";
  return null;
}

/**
 * Starts the whole bridge. Resolves once the local HTTP server is up and
 * Twitch login has succeeded (EventSub connects and subscribes in the
 * background after that — watch onStatus for "connected").
 *
 * options.onStatus("connecting" | "connected" | "reconnecting" | "error", detailMessage)
 * is called on every state change, on top of normal logging — this is what
 * the tray app uses to update its tooltip/menu without re-implementing any
 * connection logic itself.
 *
 * Returns { stop(), logger, port, deviceKeys, channelPointColor }.
 * stop() closes the HTTP server, disconnects EventSub, and stops accepting
 * new work — call it before quitting so nothing is left half-open.
 */
export async function startBridge({ quiet = false, onStatus = () => {}, eventSubWsUrl } = {}) {
  const logger = createLogger({ quiet });
  logger.log(`Logging this session to ${logger.filePath}`);

  let config;
  try {
    config = loadConfig();
  } catch (err) {
    logger.error(err.message);
    throw err;
  }

  const { goveeApiKey, devices, twitch, channelPointColor } = config;
  const port = config.port ?? 4750;
  const minDelayMs = config.minDelayBetweenCommandsMs ?? 350;

  try {
    requireField(goveeApiKey, "config.json is missing a real goveeApiKey.");
    requireField(twitch?.clientId, "config.json is missing twitch.clientId — see README for how to register a Twitch app.");
    requireField(twitch?.clientSecret, "config.json is missing twitch.clientSecret.");

    const deviceEntries = Object.entries(devices ?? {});
    if (deviceEntries.length === 0) {
      throw new ConfigError('config.json needs at least one entry under "devices" — see README.md / config.example.json.');
    }
    for (const [key, device] of deviceEntries) {
      requireField(device.sku, `config.json: devices.${key}.sku is missing. Run \`npm run list-devices\` first.`);
      requireField(device.id, `config.json: devices.${key}.id is missing. Run \`npm run list-devices\` first.`);
    }
  } catch (err) {
    logger.error(err.message);
    throw err;
  }

  const deviceEntries = Object.entries(devices);
  const sceneRunner = createSceneRunner({ goveeApiKey, devices, minDelayMs, logger });

  // --- Small local HTTP server, mainly for manual testing (and usable from
  // anything else that can hit a URL, e.g. a Stream Deck button). ---
  const app = express();

  app.get("/", (_req, res) => {
    res.json({
      ok: true,
      message: "Govee Twitch Lamp Bridge is running.",
      devices: Object.fromEntries(deviceEntries.map(([key, d]) => [key, `${d.sku} / ${d.id}`])),
      knownEvents: [...new Set(deviceEntries.flatMap(([, d]) => Object.keys(d.scenes ?? {})))],
    });
  });

  function handleTrigger(req, res) {
    const result = sceneRunner.trigger(req.params.key.toLowerCase());
    res.status(result.ok ? 200 : 404).json(result);
  }

  app.get("/trigger/:key", handleTrigger);
  app.get("/test/:key", handleTrigger);

  const httpServer = await new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      resolve(server);
    });
    server.on("error", reject);
  });
  // config.json's port can be 0 ("give me any free port" — used by tests),
  // so read back whatever the OS actually assigned rather than trusting
  // the configured value.
  const boundPort = httpServer.address().port;
  logger.log(`Local bridge listening on http://localhost:${boundPort} (try http://localhost:${boundPort}/test/follow)`);

  // --- Twitch login + EventSub ---
  onStatus("connecting", "Logging into Twitch...");
  const authPort = twitch.authPort ?? 3939;
  const redirectUri = twitch.redirectUri ?? `http://localhost:${authPort}/auth/callback`;

  let tokens;
  try {
    tokens = await ensureAuthenticated({
      clientId: twitch.clientId,
      clientSecret: twitch.clientSecret,
      redirectUri,
      port: authPort,
    });
  } catch (err) {
    logger.error("Twitch login failed:", err.message);
    onStatus("error", `Twitch login failed: ${err.message}`);
    httpServer.close();
    throw err;
  }

  logger.log(`Logged into Twitch as ${tokens.login}.`);

  if (channelPointColor?.rewardTitle) {
    logger.log(
      `Channel points color redemption armed for reward "${channelPointColor.rewardTitle}" ` +
        `-> devices: ${channelPointColor.devices?.length ? channelPointColor.devices.join(", ") : "all"}`
    );
  }

  const handleRedemption = createRedemptionHandler({
    channelPointColor,
    sceneRunner,
    clientId: twitch.clientId,
    getAccessToken: () => tokens.accessToken,
    refreshAccessToken: async () => {
      const refreshed = await refreshTokens({
        clientId: twitch.clientId,
        clientSecret: twitch.clientSecret,
        refreshToken: tokens.refreshToken,
      });
      tokens = {
        ...tokens,
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token,
        expiresAt: Date.now() + refreshed.expires_in * 1000,
        scope: refreshed.scope,
      };
      saveTokens(tokens);
    },
    log: logger.log,
    warn: logger.warn,
    error: logger.error,
  });

  const eventSubHandle = startEventSub({
    clientId: twitch.clientId,
    accessToken: tokens.accessToken,
    userId: tokens.userId,
    ...(eventSubWsUrl ? { wsUrl: eventSubWsUrl } : {}), // test-only override; real runs always use Twitch's actual endpoint
    onStatus: (msg) => {
      logger.log(msg);
      const state = classifyStatus(msg);
      if (state) onStatus(state, msg);
    },
    onEvent: (key, event) => {
      logger.log(`Twitch event: ${key} — ${summarizeEvent(key, event)}`);
      sceneRunner.trigger(key, { label: key });
    },
    onRedemption: (event) => {
      handleRedemption(event).catch((err) => logger.error("Error handling redemption:", err.message));
    },
  });

  return {
    logger,
    port: boundPort,
    deviceKeys: Object.keys(devices),
    channelPointColor,
    stop() {
      eventSubHandle.stop();
      httpServer.close();
    },
  };
}
