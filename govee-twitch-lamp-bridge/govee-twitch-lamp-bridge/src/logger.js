// Writes everything the app logs to BOTH the terminal (as before) and a
// timestamped file under logs/, so you can check what happened after a
// stream without having had the terminal window open (or scrolled up) at
// the time. One file per run — named with the moment the app started — so
// "what happened during last night's stream" is always just the newest
// file in that folder.

import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";

export const LOGS_DIR = path.join(ROOT, "logs");
const DEFAULT_KEEP_DAYS = 30;

function pad(n) {
  return String(n).padStart(2, "0");
}

function stamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function formatArg(a) {
  if (a instanceof Error) return a.stack || a.message;
  if (typeof a === "string") return a;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

// Old log files just pile up otherwise. Deleting anything older than
// keepDays keeps the folder from growing forever without you having to
// think about it. Failures here (e.g. a file in use) are non-fatal.
function pruneOldLogs(dir, keepDays) {
  if (!(keepDays > 0)) return;
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (!name.endsWith(".log")) continue;
    const filePath = path.join(dir, name);
    try {
      if (fs.statSync(filePath).mtimeMs < cutoff) fs.unlinkSync(filePath);
    } catch {
      // ignore — not worth failing startup over a stale log file
    }
  }
}

/**
 * Creates a logger with .log/.warn/.error, each of which prints to the
 * terminal exactly as console.log/warn/error would AND appends a
 * timestamped line to this run's log file.
 */
export function createLogger({ logsDir = LOGS_DIR, keepDays = DEFAULT_KEEP_DAYS, quiet = false } = {}) {
  fs.mkdirSync(logsDir, { recursive: true });
  pruneOldLogs(logsDir, keepDays);

  const filePath = path.join(logsDir, `session-${stamp(new Date())}.log`);
  fs.writeFileSync(filePath, ""); // create it immediately, even before the first log line

  // appendFileSync rather than a write stream: writes land on disk
  // synchronously, so a crash (see the uncaughtException handler in
  // server.js) can't lose the last few buffered lines right when they'd
  // matter most. Log volume here is a handful of lines per Twitch event —
  // nowhere near enough for the sync I/O cost to matter.
  function writeLine(level, args) {
    const line = `[${new Date().toISOString()}] [${level}] ${args.map(formatArg).join(" ")}`;
    try {
      fs.appendFileSync(filePath, line + "\n");
    } catch {
      // Don't let a log-file write problem (e.g. disk full) take down the app.
    }
  }

  return {
    filePath,
    log(...args) {
      writeLine("INFO", args);
      if (!quiet) console.log(...args);
    },
    warn(...args) {
      writeLine("WARN", args);
      if (!quiet) console.warn(...args);
    },
    error(...args) {
      writeLine("ERROR", args);
      if (!quiet) console.error(...args);
    },
    close() {
      // No-op — kept for API symmetry (and so callers/tests don't need to
      // know writes are synchronous under the hood).
    },
  };
}
