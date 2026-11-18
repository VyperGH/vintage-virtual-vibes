// One-time helper: rewrites an old-format config.json (single top-level
// "device" + "scenes" + "idleScene") into the new multi-device format
// (a "devices" object, one entry per light). Your existing lamp settings
// are preserved as "devices.lamp"; a placeholder "hexLights" entry is
// added for you to fill in.
//
// Run with: npm run migrate-config
// Safe to run more than once — it's a no-op if config.json is already
// in the new format.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "..", "config.json");

if (!fs.existsSync(CONFIG_PATH)) {
  console.error("No config.json found — nothing to migrate. Copy config.example.json to config.json first.");
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));

if (cfg.devices) {
  console.log("config.json is already in the new multi-device format — nothing to do.");
  process.exit(0);
}

if (!cfg.device) {
  console.error('config.json has neither "device" (old format) nor "devices" (new format) — not sure what to migrate.');
  process.exit(1);
}

const migrated = {
  ...cfg,
  devices: {
    lamp: {
      sku: cfg.device.sku,
      id: cfg.device.id,
      idleScene: cfg.idleScene ?? { name: "Idle", paramId: 0, id: 0 },
      scenes: cfg.scenes ?? {},
    },
    hexLights: {
      _comment: "Fill in from `npm run list-devices` and `npm run list-scenes -- hexLights`",
      sku: "PASTE_SKU_HERE",
      id: "PASTE_DEVICE_ID_HERE",
      idleScene: { name: "Idle", paramId: 0, id: 0 },
      scenes: {
        follow: { name: "REPLACE_WITH_SCENE_NAME", paramId: 0, id: 0, revertAfterMs: 8000 },
        subscribe: { name: "REPLACE_WITH_SCENE_NAME", paramId: 0, id: 0, revertAfterMs: 15000 },
        resub: { name: "REPLACE_WITH_SCENE_NAME", paramId: 0, id: 0, revertAfterMs: 15000 },
        giftsub: { name: "REPLACE_WITH_SCENE_NAME", paramId: 0, id: 0, revertAfterMs: 15000 },
        cheer: { name: "REPLACE_WITH_SCENE_NAME", paramId: 0, id: 0, revertAfterMs: 10000 },
        raid: { name: "REPLACE_WITH_SCENE_NAME", paramId: 0, id: 0, revertAfterMs: 20000 },
      },
    },
  },
};

delete migrated.device;
delete migrated.scenes;
delete migrated.idleScene;

const backupPath = CONFIG_PATH + ".bak";
fs.copyFileSync(CONFIG_PATH, backupPath);
fs.writeFileSync(CONFIG_PATH, JSON.stringify(migrated, null, 2));

console.log(`Migrated config.json to the multi-device format (your old file is saved as ${path.basename(backupPath)}).`);
console.log(
  "Your existing lamp scenes were carried over under devices.lamp.\n" +
    "Next: run `npm run list-devices` to find the hex lights' sku/id, fill those into\n" +
    "devices.hexLights in config.json, then `npm run list-scenes -- hexLights` to fill in its scenes."
);
