import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildPlan, labelForSubtitle } from "./library.js";
import { prepareSubtitleForBurn, prepareVtt } from "./subtitles.js";
import { hasBurnInSupport } from "./tools.js";
import { formatDuration, log } from "./util.js";

function idleState() {
  return {
    status: "idle",
    stage: "",
    error: null,
    sessionId: null,
    media: null,
    device: null,
    plan: null,
    subtitle: null,
    subtitleMode: "off",
    playerState: "IDLE",
    idleReason: null,
    currentTime: 0,
    duration: 0,
    volume: null,
    muted: false,
    progress: null,
    speed: "",
    mode: null,
    softSubtitles: false,
    activeSubtitles: false,
    startedAt: null,
  };
}

function prepStage(session) {
  const pct = Math.max(0, Math.min(99, Math.round(session.progress || 0)));
  const speed = session.speed ? ` · ${session.speed}` : "";
  if (session.mode === "remux") return `Remuxing ${session.mode === "remux" ? "to MP4" : ""}… ${pct}%${speed}`;
  return `Transcoding for your TV… ${pct}%${speed}`;
}

/**
 * Orchestrates library -> subtitle prep -> remux/transcode -> Cast playback,
 * and keeps a single UI-friendly state object that is broadcast over WebSocket.
 */
export class AppController extends EventEmitter {
  constructor({ configStore, library, sessions, cast, cacheDir, port, lanIp }) {
    super();
    this.configStore = configStore;
    this.library = library;
    this.sessions = sessions;
    this.cast = cast;
    this.cacheDir = cacheDir;
    this.port = port;
    this.lanIp = lanIp;
    this.ctxRoot = join(cacheDir, "ctx");
    mkdirSync(this.ctxRoot, { recursive: true });
    try {
      for (const name of readdirSync(this.ctxRoot)) {
        rmSync(join(this.ctxRoot, name), { recursive: true, force: true });
      }
    } catch {}

    this.state = idleState();
    this.current = null; // { id, cancelled, dir, session, ctxDir, ... }
    this.gen = 0;
    this.broadcastTimer = null;

    this.sessions.on("progress", (p) => {
      if (!this.current || !this.current.session || this.current.session.id !== p.sessionId) return;
      this.state.progress = p.percent;
      this.state.speed = p.speed || "";
      if (this.state.status === "preparing") {
        this.state.stage = prepStage({ ...this.current.session, progress: p.percent, speed: p.speed });
      }
      this.scheduleBroadcast();
    });

    this.cast.on("devices", (devices) => this.emit("devices", devices));
    this.cast.on("scan", (s) => this.emit("scan", s));
    this.cast.on("status", (st) => this._onCastStatus(st));
    this.cast.on("volume", (v) => {
      if (!this.current || this.current.cancelled) return;
      if (Number.isFinite(v.level)) this.state.volume = v.level;
      this.state.muted = Boolean(v.muted);
      this.scheduleBroadcast();
    });
    this.cast.on("connection-error", (err) => {
      if (this.current && !this.current.cancelled) {
        log(`Cast connection error during playback: ${err.message}`);
      }
    });
    this.cast.on("disconnected", () => {
      if (this.current && !this.current.cancelled) {
        const ctx = this.current;
        ctx.cancelled = true;
        this._cleanupContext(ctx);
        this.current = null;
        this.state = {
          ...idleState(),
          status: "error",
          error: "Connection to the TV was lost.",
          media: this.state.media,
          device: this.state.device,
        };
        this.emit("state", this.getState());
      }
    });
  }

  baseUrl() {
    return `http://${this.lanIp}:${this.port}`;
  }

  getState() {
    return { ...this.state };
  }

  scheduleBroadcast() {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      this.emit("state", this.getState());
    }, 120);
  }

  async castNow(options) {
    const { mediaId, deviceId, subtitleId = null, subtitleMode = "off", audioRelIndex = 0, startTime = 0 } = options || {};
    if (!mediaId) throw new Error("No video selected");
    if (!deviceId) throw new Error("No TV selected. Pick a device first.");

    const device =
      this.cast.devices.get(deviceId) ||
      [...this.cast.devices.values()].find((d) => d.id === deviceId);
    if (!device) throw new Error("Selected TV is no longer on the network. Rescan devices.");

    const entry = this.library.getEntry(mediaId);
    const probe = await this.library.probe(mediaId);
    const config = this.configStore.get();

    let track = null;
    let mode = subtitleMode;
    if (subtitleId && subtitleMode !== "off") {
      const details = await this.library.details(mediaId);
      track = details.subtitles.find((s) => s.id === subtitleId) || null;
      if (!track) throw new Error("Selected subtitle track was not found");
      if (subtitleMode === "soft" && !track.textBased) {
        throw new Error("Image-based subtitles (PGS/DVD) cannot be shown as a soft track. Choose “Burn in” instead.");
      }
      if (mode === "burn" && track.textBased && !(await hasBurnInSupport())) {
        const err = new Error(
          "Subtitle burn-in needs an FFmpeg build with the libass `subtitles` filter, which this FFmpeg lacks. Use Soft subtitles, or install a full FFmpeg build (e.g. brew install ffmpeg) and restart SendtoTV."
        );
        err.status = 409;
        throw err;
      }
    } else {
      mode = "off";
    }

    // Stop anything currently playing/preparing before starting the new cast.
    await this.stopCurrent();

    const ctx = {
      id: randomUUID(),
      cancelled: false,
      mediaId,
      entry,
      probe,
      track,
      subtitleMode: mode,
      device,
      session: null,
      subVttPath: null,
      ctxDir: join(this.ctxRoot, randomUUID()),
      localUrl: null,
      contentType: null,
      startedAt: Date.now(),
    };
    mkdirSync(ctx.ctxDir, { recursive: true });
    this.current = ctx;
    this.gen++;

    const plan = buildPlan(probe, config, {
      audioRelIndex: Number(audioRelIndex) || 0,
      subtitle: track,
      subtitleMode: mode,
    });
    ctx.plan = plan;

    this.state = {
      ...idleState(),
      status: "preparing",
      stage: plan.mode === "direct" ? "Preparing…" : "Starting FFmpeg…",
      sessionId: ctx.id,
      media: this.library.toPublicEntry(entry),
      device: publicDevice(device),
      plan: {
        mode: plan.mode,
        summary: plan.summary,
        reasons: plan.reasons,
        videoCopy: plan.videoCopy,
        audioCopy: plan.audioCopy,
      },
      subtitle: track ? { id: track.id, label: labelForSubtitle(track), textBased: track.textBased } : null,
      subtitleMode: mode,
      duration: probe.container.durationSec || 0,
      mode: plan.mode,
      startedAt: ctx.startedAt,
    };
    this.emit("state", this.getState());

    const ensureActive = () => {
      if (ctx.cancelled || this.current !== ctx) throw Object.assign(new Error("Cancelled"), { cancelled: true });
    };

    try {
      // --- Subtitle preparation ---------------------------------------------
      if (track && mode === "soft") {
        ctx.subVttPath = join(ctx.ctxDir, "subs.vtt");
        await prepareVtt({ videoPath: entry.path, track, outPath: ctx.subVttPath });
        ensureActive();
      }
      let burnSubtitlePath = null;
      if (track && mode === "burn") {
        burnSubtitlePath = join(ctx.ctxDir, "burn.ass");
        const prepared = await prepareSubtitleForBurn({ videoPath: entry.path, track, outPath: burnSubtitlePath });
        // If the prepared file is the original external path, copy it to a safe simple path.
        if (prepared !== burnSubtitlePath) {
          const { copyFileSync } = await import("node:fs");
          const safe = join(ctx.ctxDir, "burn_ext.ass");
          copyFileSync(prepared, safe);
          burnSubtitlePath = safe;
        }
        ensureActive();
      }

      // --- Media preparation ------------------------------------------------
      let session;
      if (plan.mode === "direct") {
        session = this.sessions.createDirect(entry, probe, plan);
        ctx.session = session;
      } else {
        // Capture the actual initialized session (not the promise) via SessionManager.
        session = this.sessions.createPrepared(entry, probe, plan, config, {
          subtitleTrack: track,
          burnSubtitlePath,
        });
        ctx.session = session;
        this.state.stage = prepStage({ ...session, progress: 0, speed: "" });
        this.state.progress = 0;
        this.scheduleBroadcast();
        ensureActive();
        if (plan.mode === "transcode") {
          await this.sessions.startHlsWithFallback(session, config);
        } else {
          await this.sessions.waitForReady(session);
        }
        ensureActive();
      }

      // --- URLs -------------------------------------------------------------
      const base = this.baseUrl();
      if (plan.mode === "direct" || plan.mode === "remux") {
        ctx.localUrl = `${base}/stream/${ctx.id}/video`;
        ctx.contentType = "video/mp4";
      } else {
        ctx.localUrl = `${base}/stream/${ctx.id}/index.m3u8`;
        ctx.contentType = "application/x-mpegURL";
      }
      log(`Casting ${entry.name} to ${device.name} (${plan.mode}${plan.mode !== "direct" ? `, ${Math.round(session.progress || 0)}% pre-buffered` : ""}) -> ${ctx.localUrl}`);

      // --- Connect and load --------------------------------------------------
      this.state.status = "connecting";
      this.state.stage = `Connecting to ${device.name}…`;
      this.state.progress = null;
      this.state.speed = "";
      this.scheduleBroadcast();
      await this.cast.connect(device);
      ensureActive();

      this.state.status = "loading";
      this.state.stage = `Sending video to ${device.name}…`;
      this.scheduleBroadcast();

      const subtitleUrl =
        track && mode === "soft" ? `${base}/stream/${ctx.id}/subs.vtt` : null;
      const language = track?.language && /^[a-z]{2,3}(-[a-zA-Z0-9]+)?$/.test(track.language) ? track.language : "en";
      await this.cast.load({
        url: ctx.localUrl,
        contentType: ctx.contentType,
        title: entry.base || entry.name,
        duration: probe.container.durationSec || 0,
        thumbnailUrl: `${base}/api/thumbnail/${entry.id}`,
        subtitleUrl,
        subtitleName: track ? labelForSubtitle(track) : null,
        subtitleLanguage: language,
        currentTime: Number(startTime) || 0,
      });
      ensureActive();

      this.state.status = "playing";
      this.state.stage = "";
      this.state.softSubtitles = Boolean(subtitleUrl);
      this.state.activeSubtitles = Boolean(subtitleUrl);
      this.state.playerState = this.state.playerState === "IDLE" ? "PLAYING" : this.state.playerState;
      log(`Sent to ${device.name}; playback starting`);
      this.emit("state", this.getState());
      return { ok: true, sessionId: ctx.id, mode: plan.mode };
    } catch (err) {
      if (err?.cancelled || ctx.cancelled) {
        return { ok: false, cancelled: true };
      }
      log(`Cast failed: ${err.message}`);
      const failed = ctx;
      failed.cancelled = true;
      try {
        await this.cast.stopPlayback();
        await this.cast.disconnect();
      } catch {}
      await this._teardown(failed);
      this.current = null;
      this.state = {
        ...idleState(),
        status: "error",
        error: err.message,
        media: this.state.media,
        device: this.state.device,
        plan: this.state.plan,
      };
      this.emit("state", this.getState());
      return { ok: false, error: err.message };
    }
  }

  _cleanupContext(ctx) {
    try {
      if (ctx.session) this.sessions.remove(ctx.session.id);
      if (ctx.ctxDir) rmSync(ctx.ctxDir, { recursive: true, force: true });
    } catch {}
  }

  async _teardown(ctx) {
    try {
      if (ctx.session) {
        this.sessions.stop(ctx.session.id);
        await new Promise((r) => setTimeout(r, 100));
        this.sessions.remove(ctx.session.id);
      }
    } catch {}
    try {
      if (ctx.ctxDir) rmSync(ctx.ctxDir, { recursive: true, force: true });
    } catch {}
  }

  async stopCurrent() {
    const ctx = this.current;
    this.current = null;
    if (!ctx) {
      // Even if we have no ctx, make sure the TV isn't left playing.
      if (this.cast.player) {
        await this.cast.stopPlayback();
        await this.cast.disconnect();
      }
      return;
    }
    ctx.cancelled = true;
    try {
      await this.cast.stopPlayback();
      await this.cast.disconnect();
    } catch {}
    await this._teardown(ctx);
  }

  async stop() {
    await this.stopCurrent();
    this.state = idleState();
    this.emit("state", this.getState());
    return { ok: true };
  }

  _onCastStatus(st) {
    if (!this.current || this.current.cancelled) return;
    const s = this.state;
    s.playerState = st.playerState;
    if (Number.isFinite(st.currentTime)) s.currentTime = Math.max(0, st.currentTime);
    if (st.duration && st.duration > 0) s.duration = st.duration;
    if (st.volume !== null && st.volume !== undefined) s.volume = st.volume;
    if (typeof st.muted === "boolean") s.muted = st.muted;

    if (st.playerState === "PLAYING") {
      if (s.status !== "playing") {
        s.status = "playing";
        s.stage = "";
      }
      s.idleReason = null;
    } else if (st.playerState === "PAUSED") {
      s.status = "paused";
      s.stage = "";
    } else if (st.playerState === "BUFFERING") {
      s.status = "buffering";
      s.stage = s.mode === "transcode" ? "Buffering / transcoding ahead…" : "Buffering…";
    } else if (st.playerState === "IDLE") {
      if (st.idleReason === "FINISHED") {
        s.status = "ended";
        s.stage = "Finished";
        s.currentTime = s.duration || s.currentTime;
      } else if (st.idleReason === "ERROR") {
        s.status = "error";
        s.stage = "";
        s.error = "The TV could not play this video. Try again with subtitles burned in or choose a lower max resolution in Settings.";
        log("TV reported a media playback error (IDLE/ERROR)");
      } else if (st.idleReason === "CANCELLED" || st.idleReason === "INTERRUPTED") {
        // Stopped by another sender or interrupted on the TV.
        s.status = "ended";
        s.stage = "Stopped on TV";
        log(`Playback stopped on the TV (${st.idleReason})`);
      }
    }
    this.scheduleBroadcast();
  }

  async control({ action, value } = {}) {
    const ctx = this.current;
    const s = this.state;
    if (!ctx && action !== "stop") throw new Error("Nothing is playing");
    if (s.status === "preparing" || s.status === "connecting" || s.status === "loading") {
      if (action === "stop") return this.stop();
      throw new Error("Still preparing the video…");
    }
    if (s.status === "ended" && action !== "stop") {
      const err = new Error("Playback has ended. Cast the video again to replay it.");
      err.status = 409;
      throw err;
    }
    if (s.status === "error" && action !== "stop") {
      const err = new Error(s.error || "Playback failed. Cast the video again to retry.");
      err.status = 409;
      throw err;
    }

    switch (action) {
      case "play":
        await this.cast.play();
        s.status = "playing";
        break;
      case "pause":
        await this.cast.pause();
        s.status = "paused";
        break;
      case "toggle":
        if (s.playerState === "PLAYING") {
          await this.cast.pause();
          s.status = "paused";
        } else {
          await this.cast.play();
          s.status = "playing";
        }
        break;
      case "seek": {
        const target = Math.max(0, Number(value) || 0);
        this._checkSeekFrontier(ctx, target);
        await this.cast.seek(target);
        s.currentTime = target;
        break;
      }
      case "skip": {
        const delta = Number(value) || 0;
        const pos = Math.max(0, (s.currentTime || 0) + delta);
        const target = Math.min(pos, Math.max(0, (s.duration || pos) - 0.25));
        this._checkSeekFrontier(ctx, target);
        await this.cast.seek(target);
        s.currentTime = target;
        break;
      }
      case "volume":
        await this.cast.setVolume(value);
        s.volume = Math.min(1, Math.max(0, Number(value) || 0));
        break;
      case "mute":
        await this.cast.setMuted(Boolean(value));
        s.muted = Boolean(value);
        break;
      case "subtitles": {
        if (!s.softSubtitles) throw new Error("Subtitles are currently burned into the video; change the subtitle mode before casting");
        const on = Boolean(value);
        await this.cast.setActiveTracks(on ? [1] : []);
        s.activeSubtitles = on;
        break;
      }
      case "stop":
        return this.stop();
      default:
        throw new Error(`Unknown action: ${action}`);
    }
    this.emit("state", this.getState());
    return { ok: true };
  }

  _checkSeekFrontier(ctx, target) {
    const session = ctx.session;
    if (!session || session.mode !== "transcode") return;
    const progress = Math.max(0, Math.min(100, session.progress || 0));
    if (progress >= 99) return;
    const frontier = ((this.state.duration || 0) * progress) / 100;
    if (target > frontier - 1.5) {
      const err = new Error(
        `Still transcoding — only the first ${formatDuration(frontier) || "few seconds"} are ready to seek to. Try again in a few seconds.`
      );
      err.status = 409;
      throw err;
    }
  }
}

function publicDevice(device) {
  return {
    id: device.id,
    name: device.name,
    model: device.model || "",
    ip: device.ip,
    port: device.port,
    type: device.type || "chromecast",
  };
}
