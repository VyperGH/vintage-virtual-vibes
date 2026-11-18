// Owns the actual "make the lights do a thing" logic for however many
// Govee devices are configured (the floor lamp, the Glide Hexagon panels,
// more later). One shared serial queue across ALL devices — Govee's ~30
// req/min rate limit is per Govee *account*, not per device, so pacing
// has to account for every device's calls together, not each separately.
//
// Two kinds of "thing": activating a saved scene (trigger, driven by
// Twitch alerts) and setting a solid color (setColor, driven by channel
// points redemptions). Both share the same queue and the same per-device
// "revert to idle after N ms" timer, since conceptually they're the same
// operation — put the device in a temporary state, optionally put it back.

import { activateScene, setColor as goveeSetColor } from "./govee.js";

export function createSceneRunner({ goveeApiKey, devices, minDelayMs = 350, logger = console }) {
  let queue = Promise.resolve();
  const revertTimers = new Map(); // deviceKey -> timer

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function enqueue(task) {
    queue = queue.then(() => task().catch((err) => logger.error(err.message || err)));
    return queue;
  }

  function clearRevertTimer(deviceKey) {
    const existing = revertTimers.get(deviceKey);
    if (existing) {
      clearTimeout(existing);
      revertTimers.delete(deviceKey);
    }
  }

  function scheduleRevert(deviceKey, device, label, revertAfterMs) {
    const idleScene = device.idleScene;
    if (!(revertAfterMs > 0) || !idleScene?.paramId || !idleScene?.id) return;
    const timer = setTimeout(() => {
      enqueue(async () => {
        logger.log(`<- [${deviceKey}] ${label}: reverting to "${idleScene.name}"`);
        await activateScene(goveeApiKey, device.sku, device.id, idleScene);
      });
    }, revertAfterMs);
    revertTimers.set(deviceKey, timer);
  }

  async function runSceneOnDevice(deviceKey, device, sceneConfig, label) {
    clearRevertTimer(deviceKey);
    logger.log(`-> [${deviceKey}] ${label}: activating scene "${sceneConfig.name}"`);
    await activateScene(goveeApiKey, device.sku, device.id, sceneConfig);
    await wait(minDelayMs);
    scheduleRevert(deviceKey, device, label, sceneConfig.revertAfterMs ?? 0);
  }

  async function runColorOnDevice(deviceKey, device, rgb, label, revertAfterMs) {
    clearRevertTimer(deviceKey);
    logger.log(`-> [${deviceKey}] ${label}: setting color rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
    await goveeSetColor(goveeApiKey, device.sku, device.id, rgb);
    await wait(minDelayMs);
    scheduleRevert(deviceKey, device, label, revertAfterMs);
  }

  /** Trigger a named scene (a Twitch alert key like "follow") on every device that has one configured for it. */
  function trigger(key, { label } = {}) {
    const deviceEntries = Object.entries(devices ?? {});
    if (deviceEntries.length === 0) {
      return { ok: false, error: "No devices configured" };
    }

    let queuedAny = false;
    const skipped = [];

    for (const [deviceKey, device] of deviceEntries) {
      const sceneConfig = device.scenes?.[key];
      if (!sceneConfig) {
        skipped.push(`${deviceKey}: no scene configured for "${key}"`);
        continue;
      }
      if (!sceneConfig.paramId && !sceneConfig.id) {
        skipped.push(`${deviceKey}: scene for "${key}" is still a placeholder`);
        continue;
      }
      queuedAny = true;
      enqueue(() => runSceneOnDevice(deviceKey, device, sceneConfig, label ?? key));
    }

    if (!queuedAny) {
      for (const msg of skipped) logger.warn(msg);
      return { ok: false, error: `No device has a real scene configured for "${key}"`, skipped };
    }
    if (skipped.length) {
      for (const msg of skipped) logger.warn(msg);
    }
    return { ok: true, queued: key, skipped };
  }

  /** Set a solid RGB color on the given device keys (defaults to every configured device). */
  function setColor(deviceKeys, rgb, { label = "color", revertAfterMs = 0 } = {}) {
    const allKeys = Object.keys(devices ?? {});
    const targets = deviceKeys && deviceKeys.length ? deviceKeys.filter((k) => devices?.[k]) : allKeys;

    if (targets.length === 0) {
      return { ok: false, error: "No matching devices to set color on" };
    }

    for (const deviceKey of targets) {
      enqueue(() => runColorOnDevice(deviceKey, devices[deviceKey], rgb, label, revertAfterMs));
    }
    return { ok: true, devices: targets };
  }

  return { trigger, setColor };
}
