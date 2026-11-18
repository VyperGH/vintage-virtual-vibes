// Owns the actual "make the lights do a thing" logic for however many
// Govee devices are configured (the floor lamp, the Glide Hexagon panels,
// more later). One shared serial queue across ALL devices — Govee's ~30
// req/min rate limit is per Govee *account*, not per device, so pacing
// has to account for every device's calls together, not each separately.

import { activateScene } from "./govee.js";

export function createSceneRunner({ goveeApiKey, devices, minDelayMs = 350 }) {
  let queue = Promise.resolve();
  const revertTimers = new Map(); // deviceKey -> timer

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function enqueue(task) {
    queue = queue.then(() => task().catch((err) => console.error(err.message || err)));
    return queue;
  }

  async function runOnDevice(deviceKey, device, sceneConfig, label) {
    const existingTimer = revertTimers.get(deviceKey);
    if (existingTimer) {
      clearTimeout(existingTimer);
      revertTimers.delete(deviceKey);
    }

    console.log(`-> [${deviceKey}] ${label}: activating scene "${sceneConfig.name}"`);
    await activateScene(goveeApiKey, device.sku, device.id, sceneConfig);
    await wait(minDelayMs);

    const revertAfterMs = sceneConfig.revertAfterMs ?? 0;
    const idleScene = device.idleScene;
    if (revertAfterMs > 0 && idleScene?.paramId && idleScene?.id) {
      const timer = setTimeout(() => {
        enqueue(async () => {
          console.log(`<- [${deviceKey}] ${label}: reverting to "${idleScene.name}"`);
          await activateScene(goveeApiKey, device.sku, device.id, idleScene);
        });
      }, revertAfterMs);
      revertTimers.set(deviceKey, timer);
    }
  }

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
      enqueue(() => runOnDevice(deviceKey, device, sceneConfig, label ?? key));
    }

    if (!queuedAny) {
      for (const msg of skipped) console.warn(msg);
      return { ok: false, error: `No device has a real scene configured for "${key}"`, skipped };
    }
    if (skipped.length) {
      for (const msg of skipped) console.warn(msg);
    }
    return { ok: true, queued: key, skipped };
  }

  return { trigger };
}
