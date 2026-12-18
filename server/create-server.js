import express from "express";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { createReadStream, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConfigStore } from "./config.js";
import { Library, buildPlan, labelForSubtitle } from "./library.js";
import { SessionManager } from "./session.js";
import { CastManager } from "./cast.js";
import { AppController } from "./controller.js";
import { getLanIp } from "./network.js";
import { checkTools } from "./tools.js";
import { formatDuration, getLogs, log, run } from "./util.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "..", "public");

export function parseRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!m) return { invalid: true };
  let [, startStr, endStr] = m;
  if (startStr === "" && endStr === "") return { invalid: true };
  let start;
  let end;
  if (startStr === "") {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startStr);
    end = endStr === "" ? size - 1 : Number(endStr);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start < 0) return { invalid: true };
    end = Math.min(end, size - 1);
  }
  if (start >= size) return { invalid: true };
  return { start, end };
}

function serveVideoFile(req, res, filePath, contentType = "video/mp4") {
  if (!filePath || !existsSync(filePath)) {
    res.status(404).json({ error: "Video stream is not available (session ended)" });
    return;
  }
  const size = statSync(filePath).size;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", contentType);
  const range = parseRange(req.headers.range, size);
  if (range === null) {
    res.status(200);
    res.setHeader("Content-Length", size);
    const stream = createReadStream(filePath);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
    return;
  }
  if (range.invalid) {
    res.status(416);
    res.setHeader("Content-Range", `bytes */${size}`);
    res.end();
    return;
  }
  const { start, end } = range;
  const chunkSize = end - start + 1;
  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  res.setHeader("Content-Length", chunkSize);
  const stream = createReadStream(filePath, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

export async function createSendToTV(options = {}) {
  const configStore = new ConfigStore(options.configPath);
  const config = configStore.get();
  const port = Number(options.port || config.port || 8090);
  const lanIp = options.lanIp || getLanIp();
  const cacheDir = options.cacheDir || join(dirname(configStore.path), "cache");
  const quiet = options.quiet || process.env.SENDTOTV_QUIET === "1";

  const library = new Library(configStore, cacheDir);
  const sessions = new SessionManager({ sessionsRoot: join(cacheDir, "sessions") });
  const cast = new CastManager();
  const controller = new AppController({
    configStore,
    library,
    sessions,
    cast,
    cacheDir,
    port,
    lanIp,
  });

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // ---------- API: health / server info ----------
  app.get("/api/health", async (req, res) => {
    const tools = await checkTools();
    res.json({
      ok: Boolean(tools.ffmpeg && tools.ffprobe),
      tools,
      server: { lanIp, port, baseUrl: `http://${lanIp}:${port}` },
      mediaDirs: configStore.get().mediaDirs,
    });
  });

  app.get("/api/state", (req, res) => {
    res.json({
      state: controller.getState(),
      devices: cast.getDevices(),
      scanning: cast.scanning,
      server: { lanIp, port, baseUrl: `http://${lanIp}:${port}` },
    });
  });

  // ---------- API: config ----------
  app.get("/api/config", (req, res) => {
    res.json({ config: configStore.get(), configPath: configStore.path });
  });

  app.put("/api/config", async (req, res) => {
    try {
      const updated = configStore.update(req.body || {});
      await library.scan();
      res.json({ config: updated, configPath: configStore.path, library: library.list() });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  let nativeDialogOpen = false;

  app.post("/api/pick-folder", async (req, res) => {
    if (process.platform !== "darwin") {
      res.status(501).json({ error: "Native folder picker is only available on macOS; type the path instead." });
      return;
    }
    if (nativeDialogOpen) {
      res.status(409).json({ error: "A Finder window is already open on this Mac. Finish or cancel it first." });
      return;
    }
    nativeDialogOpen = true;
    try {
      const r = await run(
        "osascript",
        ["-e", 'POSIX path of (choose folder with prompt "Choose a folder containing videos")'],
        { timeoutMs: 600000 }
      );
      if (r.code !== 0) {
        if (/User canceled|\(-128\)/i.test(r.stderr || "")) {
          res.json({ cancelled: true });
        } else {
          res.status(500).json({ error: `Could not open the Finder window: ${(r.stderr || "unknown error").trim().split("\\n").pop()}` });
        }
        return;
      }
      const picked = r.stdout.trim().replace(/\/+$/, "");
      if (!picked) {
        res.json({ cancelled: true });
        return;
      }
      if (!existsSync(picked)) {
        res.status(400).json({ error: "Selected folder is not accessible" });
        return;
      }
      res.json({ path: picked });
    } catch (err) {
      res.status(500).json({ error: `Could not open the Finder window: ${err.message}` });
    } finally {
      nativeDialogOpen = false;
    }
  });

  // Open the native macOS Finder file browser so any video on any disk can be
  // picked, even when it is not inside a configured media folder.
  app.post("/api/pick-file", async (req, res) => {
    if (process.platform !== "darwin") {
      res.status(501).json({ error: "The native file browser is only available on macOS. Add a media folder in Settings instead." });
      return;
    }
    if (nativeDialogOpen) {
      res.status(409).json({ error: "A Finder window is already open on this Mac. Finish or cancel it first." });
      return;
    }
    nativeDialogOpen = true;
    try {
      const r = await run(
        "osascript",
        ["-e", 'POSIX path of (choose file with prompt "Choose a video to cast to your TV")'],
        { timeoutMs: 600000 }
      );
      if (r.code !== 0) {
        if (/User canceled|\(-128\)/i.test(r.stderr || "")) {
          res.json({ cancelled: true });
        } else {
          res.status(500).json({ error: `Could not open the Finder window: ${(r.stderr || "unknown error").trim().split("\\n").pop()}` });
        }
        return;
      }
      const picked = r.stdout.trim().replace(/\/+$/, "");
      if (!picked) {
        res.json({ cancelled: true });
        return;
      }
      const entry = library.addPickedFile(picked);
      log(`Opened file: ${entry.path}`);
      try {
        broadcast("library", library.list());
      } catch {}
      res.json({ ok: true, id: entry.id, path: entry.path, entry: library.toPublicEntry(entry) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    } finally {
      nativeDialogOpen = false;
    }
  });

  // ---------- API: library ----------
  app.get("/api/library", async (req, res) => {
    if (!library.lastScan) await library.scan();
    const { q = "", limit = "300", offset = "0" } = req.query;
    res.json({ ...library.list({ q: String(q), limit: Number(limit) || 300, offset: Number(offset) || 0 }), lastScan: library.lastScan });
  });

  app.post("/api/library/rescan", async (req, res) => {
    await library.scan();
    res.json({ ...library.list(), lastScan: library.lastScan });
  });

  app.get("/api/media/:id", async (req, res) => {
    try {
      const details = await library.details(req.params.id);
      const configNow = configStore.get();
      const subtitles = details.subtitles.map((s) => ({
        id: s.id,
        kind: s.kind,
        label: labelForSubtitle(s),
        textBased: s.textBased,
        language: s.language || "",
        codec: s.codec || "",
        default: Boolean(s.default),
        forced: Boolean(s.forced),
      }));
      const audioTracks = details.probe.audio.map((a) => ({
        relIndex: a.relIndex,
        codec: a.codec,
        channels: a.channels,
        language: a.language || "",
        title: a.title || "",
        label: `${a.language ? a.language.toUpperCase() + " · " : ""}${a.codec.toUpperCase()}${a.channels ? ` ${a.channels}ch` : ""}${a.title ? ` · ${a.title}` : ""}`,
      }));
      const plans = {};
      for (const a of details.probe.audio.length ? details.probe.audio : [{ relIndex: 0 }]) {
        plans[a.relIndex] = {
          normal: buildPlan(details.probe, configNow, { audioRelIndex: a.relIndex, subtitleMode: "off" }),
          burn: buildPlan(details.probe, configNow, {
            audioRelIndex: a.relIndex,
            subtitle: { textBased: true },
            subtitleMode: "burn",
          }),
        };
      }
      if (!details.probe.audio.length) {
        plans[0] = {
          normal: buildPlan(details.probe, configNow, { audioRelIndex: 0, subtitleMode: "off" }),
          burn: buildPlan(details.probe, configNow, { audioRelIndex: 0, subtitle: { textBased: true }, subtitleMode: "burn" }),
        };
      }
      res.json({
        entry: details.entry,
        probe: {
          container: details.probe.container,
          video: details.probe.video,
          audio: details.probe.audio,
          subtitles: details.probe.subtitles,
        },
        subtitles,
        audioTracks,
        plans,
        config: configNow,
      });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.get("/api/thumbnail/:id", async (req, res) => {
    try {
      const file = await library.thumbnailPath(req.params.id);
      if (!file) {
        res.status(404).end();
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.setHeader("Access-Control-Allow-Origin", "*");
      // The cache usually lives under ~/.sendtotv; allow hidden path segments.
      res.sendFile(file, { dotfiles: "allow" });
    } catch {
      res.status(404).end();
    }
  });

  // ---------- API: devices ----------
  app.get("/api/devices", (req, res) => {
    res.json({ devices: cast.getDevices(), scanning: cast.scanning });
  });

  app.post("/api/devices/rescan", (req, res) => {
    cast.rescan();
    res.json({ ok: true, devices: cast.getDevices(), scanning: true });
  });

  app.post("/api/devices/manual", (req, res) => {
    try {
      const { ip, port, name } = req.body || {};
      const device = cast.addManual(ip, { port: Number(port) || 8009, name });
      res.json({ ok: true, device, devices: cast.getDevices() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // ---------- API: casting / control ----------
  app.post("/api/cast", async (req, res) => {
    try {
      const result = await controller.castNow(req.body || {});
      if (!result.ok && !result.cancelled) {
        res.status(200).json(result);
      } else {
        res.json(result);
      }
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/control", async (req, res) => {
    try {
      const result = await controller.control(req.body || {});
      res.json(result);
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/stop", async (req, res) => {
    try {
      const result = await controller.stop();
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/logs", (req, res) => {
    res.json({ logs: getLogs() });
  });

  // ---------- Streaming endpoints (fetched by the TV, not the browser UI) ----------
  app.use("/stream", (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    next();
  });

  const currentContext = (req) => {
    const ctx = controller.current;
    if (!ctx || ctx.id !== req.params.sessionId || ctx.cancelled) return null;
    return ctx;
  };

  app.get("/stream/:sessionId/subs.vtt", (req, res) => {
    const ctx = currentContext(req);
    if (!ctx || !ctx.subVttPath || !existsSync(ctx.subVttPath)) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", "text/vtt; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(ctx.subVttPath, { dotfiles: "allow" });
  });

  app.get("/stream/:sessionId/index.m3u8", (req, res) => {
    const ctx = currentContext(req);
    if (!ctx || !ctx.session || ctx.session.mode !== "transcode" || !ctx.session.dir) {
      res.status(404).json({ error: "No HLS stream for this session" });
      return;
    }
    const playlist = join(ctx.session.dir, "hls", "index.m3u8");
    if (!existsSync(playlist)) {
      res.status(404).json({ error: "Playlist is not ready yet" });
      return;
    }
    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(playlist, { dotfiles: "allow" });
  });

  app.get("/stream/:sessionId/:segment", (req, res, next) => {
    const segment = req.params.segment;
    if (!/^seg\d+\.ts$/.test(segment)) {
      next();
      return;
    }
    const ctx = currentContext(req);
    if (!ctx || !ctx.session || ctx.session.mode !== "transcode" || !ctx.session.dir) {
      res.status(404).end();
      return;
    }
    const file = join(ctx.session.dir, "hls", segment);
    if (!existsSync(file)) {
      // ffmpeg may still be writing this segment
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", "video/mp2t");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(file, { dotfiles: "allow" });
  });

  app.get("/stream/:sessionId/video", (req, res) => {
    const ctx = currentContext(req);
    if (!ctx || !ctx.session || (ctx.session.mode !== "direct" && ctx.session.mode !== "remux")) {
      res.status(404).json({ error: "No progressive stream for this session" });
      return;
    }
    serveVideoFile(req, res, ctx.session.outputFile, "video/mp4");
  });

  // ---------- Static UI ----------
  app.use(express.static(PUBLIC_DIR, { extensions: ["html"], maxAge: 0 }));
  app.get("/", (req, res) => res.sendFile(join(PUBLIC_DIR, "index.html")));

  // ---------- Error handling ----------
  app.use((err, req, res, next) => {
    log(`HTTP error: ${err.message}`);
    if (res.headersSent) return next(err);
    if (req.path.startsWith("/api/")) {
      res.status(500).json({ error: err.message || "Internal error" });
    } else {
      res.status(500).send("Internal error");
    }
  });

  // ---------- HTTP + WebSocket ----------
  const httpServer = createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  const sendTo = (ws, type, data) => {
    if (ws.readyState === 1) {
      try {
        ws.send(JSON.stringify({ type, data }));
      } catch {}
    }
  };
  const broadcast = (type, data) => {
    const payload = JSON.stringify({ type, data });
    for (const ws of wss.clients) {
      if (ws.readyState === 1) {
        try { ws.send(payload); } catch {}
      }
    }
  };

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    ws.on("error", () => {});
    sendTo(ws, "state", controller.getState());
    sendTo(ws, "devices", cast.getDevices());
    sendTo(ws, "scan", { scanning: cast.scanning });
    sendTo(ws, "library", library.list());
    if (ws._socket) ws._socket.setNoDelay?.(true);
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        try { ws.terminate(); } catch {}
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch {}
    }
  }, 30000);
  heartbeat.unref?.();

  controller.on("state", (state) => broadcast("state", state));
  controller.on("devices", (devices) => broadcast("devices", devices));
  controller.on("scan", (s) => broadcast("scan", s));

  let started = false;
  let closing = false;

  const instance = {
    app,
    httpServer,
    wss,
    configStore,
    library,
    sessions,
    cast,
    controller,
    port,
    lanIp,
    baseUrl: `http://${lanIp}:${port}`,
    localUrl: `http://localhost:${port}`,

    async start() {
      if (started) return instance;
      started = true;
      const tools = await checkTools();
      if (tools.errors?.length) {
        log(`Warning: ${tools.errors.join("; ")}`);
      }
      if (!quiet) log(`Using LAN address ${lanIp}:${port} for TV media requests`);
      // Scan library and devices in parallel with accepting connections.
      library.scan().catch((err) => log(`Library scan failed: ${err.message}`));
      cast.startDiscovery();
      await new Promise((resolveListen, rejectListen) => {
        const onError = (err) => {
          httpServer.removeListener("listening", onListening);
          if (err.code === "EADDRINUSE") {
            rejectListen(new Error(`Port ${port} is already in use. Close the other app or change "port" in ${configStore.path}.`));
          } else {
            rejectListen(err);
          }
        };
        const onListening = () => {
          httpServer.removeListener("error", onError);
          resolveListen();
        };
        httpServer.once("error", onError);
        httpServer.once("listening", onListening);
        // Bind all interfaces so the TV can fetch media and the UI is reachable on the LAN.
        httpServer.listen(port, "0.0.0.0");
      });
      log(`SendtoTV listening on ${instance.localUrl} (LAN: ${instance.baseUrl})`);
      return instance;
    },

    async close() {
      if (closing) return;
      closing = true;
      clearInterval(heartbeat);
      try { await controller.stopCurrent(); } catch {}
      try { controller.stop(); } catch {}
      try { cast.shutdown(); } catch {}
      try {
        for (const ws of wss.clients) {
          try { ws.terminate(); } catch {}
        }
        wss.close();
      } catch {}
      await new Promise((resolveClose) => {
        httpServer.close(() => resolveClose());
        setTimeout(resolveClose, 1500).unref?.();
      });
    },
  };

  return instance;
}
