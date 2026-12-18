import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";

export const logBus = new EventEmitter();
const logLines = [];
const MAX_LOG_LINES = 500;

export function log(...args) {
  const line = args
    .map((a) => (typeof a === "string" ? a : a instanceof Error ? a.message : JSON.stringify(a)))
    .join(" ");
  const stamped = `${new Date().toISOString().slice(11, 19)} ${line}`;
  logLines.push(stamped);
  if (logLines.length > MAX_LOG_LINES) logLines.shift();
  logBus.emit("line", stamped);
  if (process.env.SENDTOTV_QUIET !== "1") console.log(stamped);
}

export function getLogs() {
  return logLines.slice();
}

export function sha1(value, length = 16) {
  return createHash("sha1").update(value).digest("hex").slice(0, length);
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/**
 * Run a process and collect stdout/stderr. Resolves with { code, stdout, stderr }.
 * Rejects only if the process cannot be spawned (e.g. ENOENT).
 */
export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      ...options,
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({ code: code ?? -1, signal, stdout, stderr });
    });
    if (options.timeoutMs) {
      setTimeout(() => {
        if (!child.killed) child.kill("SIGKILL");
      }, options.timeoutMs).unref?.();
    }
  });
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function isPrivateIpv4(ip) {
  if (!ip || typeof ip !== "string") return false;
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}
