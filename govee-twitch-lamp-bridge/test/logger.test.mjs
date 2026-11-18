// Throwaway smoke test for src/logger.js: writes go to both the console
// and a real file on disk, and old log files get pruned.
// Run with: node test/logger.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createLogger } from "../src/logger.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "govee-logger-test-"));

async function testWritesToFileAndConsole() {
  const originalLog = console.log;
  const seen = [];
  console.log = (...args) => seen.push(args.join(" "));

  const logger = createLogger({ logsDir: tmpDir, quiet: false });
  logger.log("hello", { a: 1 });
  logger.warn("careful");
  logger.error("boom", new Error("kaboom"));
  logger.close();

  console.log = originalLog;

  assert.ok(fs.existsSync(logger.filePath), "log file should exist");
  const content = fs.readFileSync(logger.filePath, "utf8");
  assert.match(content, /\[INFO\] hello \{"a":1\}/);
  assert.match(content, /\[WARN\] careful/);
  assert.match(content, /\[ERROR\] boom .*kaboom/s);
  assert.ok(seen.some((l) => l.includes("hello")), "should still print to the terminal");
  console.log("PASS: logger writes timestamped lines to its file and still prints to the terminal");
}

async function testQuietSkipsConsole() {
  const originalLog = console.log;
  let called = false;
  console.log = () => (called = true);

  const logger = createLogger({ logsDir: tmpDir, quiet: true });
  logger.log("silent");
  logger.close();

  console.log = originalLog;
  assert.equal(called, false, "quiet mode should not print to the terminal");
  const content = fs.readFileSync(logger.filePath, "utf8");
  assert.match(content, /silent/);
  console.log("PASS: quiet mode still logs to file but skips the terminal (for a future tray-app build)");
}

async function testPrunesOldLogs() {
  const staleFile = path.join(tmpDir, "session-stale.log");
  fs.writeFileSync(staleFile, "old");
  const oldTime = Date.now() / 1000 - 999 * 24 * 60 * 60; // 999 days ago
  fs.utimesSync(staleFile, oldTime, oldTime);

  const logger = createLogger({ logsDir: tmpDir, keepDays: 30 });
  logger.close();

  assert.equal(fs.existsSync(staleFile), false, "a log file far past keepDays should be pruned on startup");
  console.log("PASS: old log files beyond keepDays are pruned automatically");
}

await testWritesToFileAndConsole();
await testQuietSkipsConsole();
await testPrunesOldLogs();

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log("\nALL LOGGER TESTS PASSED");
