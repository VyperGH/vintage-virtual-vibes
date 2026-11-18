// Desktop tray app: runs the exact same bridge as `npm start` (see
// src/bridge.js), but as a background app with a system tray icon instead
// of a terminal window. Right-click the icon for status, your device list,
// a shortcut to the log folder, and Quit. No VS Code, no visible console.
//
// Run it directly with `npm run tray` while testing. For everyday use, set
// up a desktop shortcut once with scripts/create-shortcut.ps1 (see
// README.md) so you can just double-click an icon to go live.

import { app, Tray, Menu, shell, dialog, Notification } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startBridge } from "../src/bridge.js";
import { LOGS_DIR } from "../src/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICON_PATH = path.join(__dirname, "assets", process.platform === "win32" ? "tray-icon.ico" : "tray-icon.png");

let bridge = null; // set once startBridge() resolves; menu/click handlers below check for null first

// A tray app has no window, so if something goes wrong before the tray
// icon even exists, the user needs SOME way to find out — a dialog box is
// the only option that doesn't just silently vanish.
function fatal(title, message) {
  try {
    dialog.showErrorBox(title, message);
  } catch {
    // dialog module unavailable this early on some platforms — nothing more we can do
  }
  app.quit();
}

function statusLabel(state) {
  switch (state) {
    case "connected":
      return "● Connected";
    case "reconnecting":
      return "⟳ Reconnecting...";
    case "error":
      return "✕ Error — check logs";
    case "connecting":
    default:
      return "○ Connecting...";
  }
}

function buildMenu(state, detail) {
  const items = [
    { label: "Govee Twitch Bridge", enabled: false },
    {
      label: detail && state !== "connected" ? `Status: ${statusLabel(state)} (${detail})` : `Status: ${statusLabel(state)}`,
      enabled: false,
    },
    { type: "separator" },
  ];

  if (bridge) {
    items.push({ label: `Devices: ${bridge.deviceKeys.join(", ") || "(none)"}`, enabled: false });
    if (bridge.channelPointColor?.rewardTitle) {
      items.push({ label: `Channel Points: "${bridge.channelPointColor.rewardTitle}"`, enabled: false });
    }
    items.push({ type: "separator" });
  }

  items.push(
    {
      label: "Open Logs Folder",
      click: () => shell.openPath(bridge ? path.dirname(bridge.logger.filePath) : LOGS_DIR),
    },
    {
      label: "Restart Bridge",
      click: () => {
        try {
          bridge?.stop();
        } catch {
          // best-effort — we're about to kill the whole process either way
        }
        app.relaunch();
        app.exit(0);
      },
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => app.quit(),
    }
  );

  return Menu.buildFromTemplate(items);
}

// Tray apps are single-instance by nature (two copies would both try to
// bind the same local port and both try to run your lights) — if the icon
// is already running, launching it again just notifies instead of
// starting a second bridge.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    new Notification({
      title: "Govee Twitch Bridge",
      body: "Already running — check your system tray.",
    }).show();
  });

  app.whenReady().then(main);
}

// Keep the app alive with no windows (this IS the whole app — a tray icon,
// nothing else).
app.on("window-all-closed", (e) => e.preventDefault());

async function main() {
  let tray;
  try {
    tray = new Tray(ICON_PATH);
  } catch (err) {
    fatal("Govee Twitch Bridge", `Could not create the tray icon: ${err.message}`);
    return;
  }
  tray.setToolTip("Govee Twitch Bridge — starting...");
  tray.setContextMenu(buildMenu("connecting", "starting"));
  tray.on("click", () => tray.popUpContextMenu());

  try {
    bridge = await startBridge({
      quiet: true, // no terminal attached when launched from a desktop shortcut — nothing to print to
      onStatus: (state, detail) => {
        tray.setToolTip(`Govee Twitch Bridge — ${statusLabel(state)}`);
        tray.setContextMenu(buildMenu(state, detail));
      },
    });
  } catch (err) {
    fatal(
      "Govee Twitch Bridge couldn't start",
      `${err.message}\n\nCheck config.json, then try again. Details were also written to the logs folder.`
    );
    return;
  }

  const { logger } = bridge;

  // Same reasoning as the CLI: this runs unattended all night, so a stray
  // error should land in the log file, not silently kill the tray icon.
  process.on("uncaughtException", (err) => logger.error("Uncaught exception:", err));
  process.on("unhandledRejection", (err) => logger.error("Unhandled rejection:", err));

  tray.setToolTip(`Govee Twitch Bridge — ${statusLabel("connected")}`);
  tray.setContextMenu(buildMenu("connected"));

  new Notification({
    title: "Govee Twitch Bridge",
    body: `Running — devices: ${bridge.deviceKeys.join(", ")}`,
  }).show();

  app.on("before-quit", () => bridge?.stop());
}
