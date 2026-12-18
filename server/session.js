import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { log, sleep } from "./util.js";

/**
 * Owns the temporary output of every cast:
 *  - direct: the original file is served as-is with Range support
 *  - remux: H.264/audio copied (or audio transcoded) into a faststart MP4
 *  - transcode: H.264/AAC HLS stream, generated faster than realtime
 */
export class SessionManager extends EventEmitter {
  constructor({ sessionsRoot }) {
    super();
    this.sessionsRoot = sessionsRoot;
    this.sessions = new Map();
    mkdirSync(this.sessionsRoot, { recursive: true });
    this._cleanupStale();
  }

  _cleanupStale() {
    try {
      for (const name of readdirSafe(this.sessionsRoot)) {
        rmSync(join(this.sessionsRoot, name), { recursive: true, force: true });
      }
    } catch {}
  }

  get(id) {
    return this.sessions.get(id) || null;
  }

  remove(id) {
    const session = this.sessions.get(id);
    if (!session) return;
    this.stop(id);
    this.sessions.delete(id);
    if (session.dir) {
      try {
        rmSync(session.dir, { recursive: true, force: true });
      } catch {}
    }
  }

  stop(id) {
    const session = this.sessions.get(id);
    if (!session) return;
    session.cancelled = true;
    if (session.process && !session.process.killed) {
      try {
        session.process.kill("SIGKILL");
      } catch {}
    }
    session.status = "stopped";
  }

  /** Create a direct-play session (original file, no ffmpeg). */
  createDirect(entry, probe, plan) {
    const id = randomUUID();
    const session = {
      id,
      entry,
      probe,
      plan,
      mode: "direct",
      status: "ready",
      progress: 100,
      speed: "",
      dir: null,
      outputFile: entry.path,
      process: null,
      createdAt: Date.now(),
      cancelled: false,
      stderr: [],
    };
    this.sessions.set(id, session);
    return session;
  }

  /**
   * Build and start a remux (MP4) or HLS transcode session.
   * Caller should await session.ready promise which resolves when the stream is playable.
   */
  createPrepared(entry, probe, plan, config, { subtitleTrack = null, burnSubtitlePath = null } = {}) {
    const id = randomUUID();
    const dir = join(this.sessionsRoot, id);
    mkdirSync(dir, { recursive: true });
    const session = {
      id,
      entry,
      probe,
      plan,
      mode: plan.mode,
      status: "preparing",
      progress: 0,
      speed: "",
      dir,
      outputFile: null,
      process: null,
      createdAt: Date.now(),
      cancelled: false,
      stderr: [],
      subtitleTrack,
      burnSubtitlePath,
    };
    this.sessions.set(id, session);

    session.ready =
      plan.mode === "remux"
        ? this._runRemux(session, config)
        : this._runHls(session, config);

    return session;
  }

  _baseFfmpegArgs() {
    return ["-hide_banner", "-loglevel", "warning", "-nostats", "-progress", "pipe:1"];
  }

  _spawn(session, args) {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    session.process = child;
    const durationUs = Math.max(1, (session.probe.container.durationSec || 1) * 1e6);

    let stdoutBuf = "";
    child.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString();
      const lines = stdoutBuf.split("\n");
      stdoutBuf = lines.pop() || "";
      for (const line of lines) {
        const [key, value] = line.split("=");
        if (!key) continue;
        if (key === "out_time_us" || key === "out_time_ms") {
          const us = Number(value);
          if (Number.isFinite(us) && us >= 0) {
            session.progress = Math.min(99, (us / durationUs) * 100);
          }
        } else if (key === "speed") {
          session.speed = value.trim();
        } else if (key === "progress" && value.trim() === "end") {
          session.progress = 100;
        }
      }
      this.emit("progress", {
        sessionId: session.id,
        mode: session.mode,
        percent: session.progress,
        speed: session.speed,
      });
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        session.stderr.push(trimmed);
        if (session.stderr.length > 40) session.stderr.shift();
        log(`ffmpeg[${session.id.slice(0, 6)}]: ${trimmed}`);
      }
    });

    return child;
  }

  _runRemux(session, config) {
    return new Promise((resolve, reject) => {
      const { entry, probe, plan } = session;
      const output = join(session.dir, "movie.mp4");
      session.outputFile = output;

      const args = [
        "-y",
        ...this._baseFfmpegArgs(),
        "-i", entry.path,
        "-map", "0:v:0",
      ];
      const audio = probe.audio.find((a) => a.relIndex === plan.audioRelIndex);
      if (audio) {
        args.push("-map", `0:a:${audio.relIndex}`);
      }
      args.push("-c:v", "copy", "-tag:v", "avc1");
      if (audio) {
        if (plan.audioCopy) {
          args.push("-c:a", "copy");
        } else {
          args.push("-c:a", "aac", "-profile:a", "aac_low", "-b:a", "192k", "-ac", "2", "-ar", "48000");
        }
      }
      args.push(
        "-max_muxing_queue_size", "4096",
        "-movflags", "+faststart",
        "-f", "mp4",
        output
      );

      const child = this._spawn(session, args);
      child.on("error", (err) => {
        session.status = "error";
        reject(new Error(`Could not start ffmpeg: ${err.message}`));
      });
      child.on("close", (code) => {
        session.process = null;
        if (session.cancelled) {
          const err = new Error("Cancelled");
          err.cancelled = true;
          reject(err);
          return;
        }
        if (code !== 0 || !existsSync(output) || statSync(output).size < 1024) {
          session.status = "error";
          const tail = session.stderr.slice(-3).join(" | ") || `remux exited with code ${code}`;
          reject(new Error(`Remux to MP4 failed: ${tail}`));
          return;
        }
        session.status = "ready";
        session.progress = 100;
        session.outputFile = output;
        resolve(session);
      });
    });
  }

  _runHls(session, config, { encoder = null } = {}) {
    return new Promise((resolve, reject) => {
      const { entry, probe, plan } = session;
      const hlsDir = join(session.dir, "hls");
      mkdirSync(hlsDir, { recursive: true });
      const playlist = join(hlsDir, "index.m3u8");
      const chosenEncoder = encoder || config.encoder || "libx264";

      const args = [
        "-y",
        ...this._baseFfmpegArgs(),
        "-i", entry.path,
        "-map", "0:v:0",
      ];
      const audio = probe.audio.find((a) => a.relIndex === plan.audioRelIndex);
      if (audio) args.push("-map", `0:a:${audio.relIndex}`);

      const filters = [];
      const maxHeight = plan.maxHeight || 1080;
      const maxWidth = Math.round((maxHeight * 16) / 9);
      const sourceH = probe.video.height || 0;
      const sourceW = probe.video.width || 0;
      if (sourceH > maxHeight || sourceW > maxWidth) {
        filters.push(
          `scale=w='min(${maxWidth},iw)':h='min(${maxHeight},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`
        );
      }
      if (session.burnSubtitlePath) {
        filters.push(`subtitles=filename='${escapeFilterPath(session.burnSubtitlePath)}'`);
      }
      filters.push("format=yuv420p");

      if (chosenEncoder === "h264_videotoolbox") {
        args.push(
          "-c:v", "h264_videotoolbox",
          "-b:v", "8000k", "-maxrate", "12M", "-bufsize", "24M",
          "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p"
        );
      } else {
        args.push(
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-profile:v", "high", "-level", "4.1",
          "-pix_fmt", "yuv420p",
          "-crf", "20", "-maxrate", "10M", "-bufsize", "20M"
        );
      }
      args.push(
        "-vf", filters.join(","),
        "-force_key_frames", "expr:gte(t,n_forced*4)",
        "-g", "240"
      );

      if (audio) {
        if (plan.audioCopy) {
          args.push("-c:a", "copy");
        } else {
          args.push("-c:a", "aac", "-profile:a", "aac_low", "-b:a", "192k", "-ac", "2", "-ar", "48000");
        }
      }
      args.push(
        "-f", "hls",
        "-hls_time", "4",
        "-hls_list_size", "0",
        "-hls_playlist_type", "event",
        "-hls_flags", "independent_segments+temp_file",
        "-hls_segment_type", "mpegts",
        "-hls_segment_filename", join(hlsDir, "seg%05d.ts"),
        playlist
      );

      let settled = false;
      let failTimer = null;
      let pollTimer = null;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        if (failTimer) clearTimeout(failTimer);
        if (pollTimer) clearInterval(pollTimer);
        fn(value);
      };

      const child = this._spawn(session, args);

      const checkReady = () => {
        try {
          if (!existsSync(playlist)) return false;
          const text = readFileSync(playlist, "utf8");
          const segments = (text.match(/#EXTINF/g) || []).length;
          const ended = text.includes("#EXT-X-ENDLIST");
          return segments >= 2 || (ended && segments >= 1);
        } catch {
          return false;
        }
      };

      pollTimer = setInterval(() => {
        if (session.cancelled) {
          finish(reject, Object.assign(new Error("Cancelled"), { cancelled: true }));
          return;
        }
        if (checkReady()) {
          session.status = "ready";
          finish(resolve, session);
        }
      }, 250);

      // If ffmpeg exits before we saw 2 segments, give it one last check, then fail.
      child.on("close", (code) => {
        session.process = null;
        if (settled) return;
        if (session.cancelled) {
          finish(reject, Object.assign(new Error("Cancelled"), { cancelled: true }));
          return;
        }
        if (checkReady()) {
          session.status = "ready";
          finish(resolve, session);
          return;
        }
        if (chosenEncoder === "h264_videotoolbox") {
          // Hardware encoding can fail on unusual inputs; retry with software x264.
          finish(reject, Object.assign(new Error("Hardware encoder failed"), { retrySoftware: true }));
          return;
        }
        session.status = "error";
        const tail = session.stderr.slice(-3).join(" | ") || `ffmpeg exited with code ${code}`;
        finish(reject, new Error(`Transcode failed: ${tail}`));
      });

      child.on("error", (err) => {
        session.status = "error";
        finish(reject, new Error(`Could not start ffmpeg: ${err.message}`));
      });

      failTimer = setTimeout(() => {
        if (!session.cancelled) {
          const tail = session.stderr.slice(-2).join(" | ");
          session.status = "error";
          this.stop(session.id);
          finish(reject, new Error(`Transcode did not become ready in time${tail ? `: ${tail}` : ""}`));
        }
      }, 90000);
      failTimer.unref?.();
    });
  }

  async startHlsWithFallback(session, config) {
    try {
      return await session.ready;
    } catch (err) {
      if (err.retrySoftware) {
        log("Hardware encoder failed; retrying with libx264");
        session.cancelled = false;
        session.stderr = [];
        session.status = "preparing";
        session.ready = this._runHls(session, { ...config, encoder: "libx264" });
        return session.ready;
      }
      throw err;
    }
  }

  /** Wait for a prepared session to become ready, with cancellation support. */
  async waitForReady(session) {
    if (session.mode === "direct") return session;
    if (!session.ready) throw new Error("Session has no preparation task");
    return session.ready;
  }

  async waitForExit(session) {
    while (session.process && !session.cancelled) {
      await sleep(200);
    }
    if (session.cancelled) throw Object.assign(new Error("Cancelled"), { cancelled: true });
    if (session.status === "error") throw new Error("Transcode failed");
    return session;
  }
}

export function escapeFilterPath(p) {
  return p
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/,/g, "\\,");
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
