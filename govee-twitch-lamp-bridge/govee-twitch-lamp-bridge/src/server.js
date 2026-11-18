// CLI entrypoint: `npm start`. All the actual logic lives in bridge.js now
// (shared with the system-tray desktop app in electron/main.js) — this
// file is just "run it, and behave like a normal command-line program"
// (print startup errors and exit non-zero, keep the process alive
// otherwise, exit cleanly on Ctrl+C).

import { startBridge } from "./bridge.js";

let bridge;

try {
  bridge = await startBridge();
} catch {
  // startBridge() already logged the failure (to the terminal and the log
  // file) before rethrowing — nothing more to say here.
  process.exit(1);
}

const { logger } = bridge;

// This app is meant to run unattended for an entire stream — catch
// anything that slips past the try/catches elsewhere so it lands in the
// log file instead of silently taking the process down. Logged, not
// treated as fatal: one bad event shouldn't end the whole light show.
process.on("uncaughtException", (err) => logger.error("Uncaught exception:", err));
process.on("unhandledRejection", (err) => logger.error("Unhandled rejection:", err));

process.on("SIGINT", () => {
  logger.log("Shutting down...");
  bridge.stop();
  process.exit(0);
});
