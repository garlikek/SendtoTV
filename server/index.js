#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createSendToTV } from "./create-server.js";
import { checkTools } from "./tools.js";
import { log } from "./util.js";

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--port" || arg === "-p") opts.port = Number(argv[++i]);
    else if (arg === "--config") opts.configPath = argv[++i];
    else if (arg === "--lan-ip") opts.lanIp = argv[++i];
    else if (arg === "--open") opts.open = true;
    else if (arg === "--no-open") opts.open = false;
    else if (arg === "--quiet") opts.quiet = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(`SendtoTV — cast local videos to Android TV / Chromecast

Usage: sendtotv [options]

Options:
  -p, --port <port>      HTTP port (default: 8090, or "port" in config)
      --config <path>    Config file (default: ~/.sendtotv/config.json)
      --lan-ip <ip>      Force the LAN IP used in media URLs
      --open             Open the UI in your browser
      --no-open          Do not open the browser automatically
      --quiet            Less console output
  -h, --help             Show this help
`);
      process.exit(0);
    }
  }
  return opts;
}

function openBrowser(url) {
  try {
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  } catch {}
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const app = await createSendToTV({
    port: opts.port,
    configPath: opts.configPath,
    lanIp: opts.lanIp,
    quiet: opts.quiet,
  });
  await app.start();

  console.log("");
  console.log("  SendtoTV  ·  cast local videos to your TV");
  console.log("  ─────────────────────────────────────────────");
  console.log(`  Open the UI:   ${app.localUrl}`);
  console.log(`  From phone:    ${app.baseUrl}`);
  console.log(`  Media folders: ${app.configStore.get().mediaDirs.join(", ") || "(none)"}`);
  console.log(`  Config file:   ${app.configStore.path}`);
  try {
    const tools = await checkTools();
    for (const warning of tools.warnings || []) console.log(`  Note: ${warning}`);
  } catch {}
  console.log("");
  console.log("  Press Ctrl+C to stop.");
  console.log("");

  const shouldOpen = opts.open === true || (opts.open !== false && process.env.SENDTOTV_NO_OPEN !== "1");
  if (shouldOpen) setTimeout(() => openBrowser(app.localUrl), 600);

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    log(`Shutting down (${signal})...`);
    try {
      await app.close();
    } catch {}
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(`\nSendtoTV failed to start: ${err.message}\n`);
  process.exit(1);
});
