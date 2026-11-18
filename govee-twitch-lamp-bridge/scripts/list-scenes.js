// Run with: npm run list-scenes -- <deviceKey>
//   e.g.    npm run list-scenes -- lamp
//   e.g.    npm run list-scenes -- hexLights
//
// <deviceKey> must match a key under "devices" in config.json (with its
// sku/id already filled in). Prints every dynamic light scene available
// for that device, with the paramId/id values to paste into its "scenes"
// section.
//
// You can also bypass config.json entirely by passing everything
// explicitly:  npm run list-scenes -- API_KEY SKU DEVICE_ID

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listScenes } from "../src/govee.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "..", "config.json");

function getConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error("No config.json found. Copy config.example.json to config.json and fill in goveeApiKey + devices first.");
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

const cfg = getConfig();

let apiKey, sku, device, label;

// Explicit override form: API_KEY SKU DEVICE_ID (3 args, first one isn't a known device key)
const [arg1, arg2, arg3] = process.argv.slice(2);
if (arg1 && arg2 && arg3) {
  [apiKey, sku, device] = [arg1, arg2, arg3];
  label = `${sku} / ${device}`;
} else {
  const deviceKey = arg1;
  const deviceKeys = Object.keys(cfg.devices ?? {});

  if (!deviceKey) {
    console.error(
      `Tell me which device. Usage:\n  npm run list-scenes -- <deviceKey>\n\n` +
        (deviceKeys.length
          ? `Devices found in config.json: ${deviceKeys.join(", ")}`
          : `No devices found in config.json yet — add one under "devices" first (see config.example.json).`)
    );
    process.exit(1);
  }

  const found = cfg.devices?.[deviceKey];
  if (!found) {
    console.error(
      `No device named "${deviceKey}" in config.json. Available: ${deviceKeys.join(", ") || "(none configured yet)"}`
    );
    process.exit(1);
  }

  apiKey = cfg.goveeApiKey;
  sku = found.sku;
  device = found.id;
  label = `${deviceKey} (${sku} / ${device})`;
}

if (!apiKey || apiKey.startsWith("PASTE_")) {
  console.error("Missing Govee API key. Put it in config.json's goveeApiKey field.");
  process.exit(1);
}
if (!sku || !device || sku.startsWith("PASTE_")) {
  console.error(`Missing sku/id for that device. Run \`npm run list-devices\` first and fill it into config.json.`);
  process.exit(1);
}

try {
  const options = await listScenes(apiKey, sku, device);
  if (!options.length) {
    console.log(
      "This device reported no dynamic scenes. Note: some Govee products only expose their\n" +
        "light scenes through the Govee Home app and NOT through the public API — if this list\n" +
        "is empty, check developer.govee.com's device support list for your SKU."
    );
  } else {
    console.log(`\nFound ${options.length} scene(s) for ${label}:\n`);
    for (const opt of options) {
      console.log(`  "${opt.name}"  ->  { "paramId": ${opt.value.paramId}, "id": ${opt.value.id} }`);
    }
    console.log(
      "\nPaste the paramId/id pair for whichever scene you want into the matching event\n" +
        "under that device's \"scenes\" in config.json, e.g.:\n" +
        '  "follow": { "name": "Sunrise", "paramId": 1234, "id": 5678, "revertAfterMs": 8000 }\n'
    );
  }
} catch (err) {
  console.error("Failed to list scenes:", err.message);
  process.exit(1);
}
