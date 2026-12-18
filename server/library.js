import { createReadStream, existsSync, mkdirSync, statSync, unlinkSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, join, parse, resolve } from "node:path";
import { log, run, sha1 } from "./util.js";

export const VIDEO_EXTENSIONS = new Set([
  "mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "flv", "mpg", "mpeg", "ts", "m2ts", "3gp", "ogv",
]);

export const SUBTITLE_EXTENSIONS = ["srt", "vtt", "ass", "ssa"];

const SKIP_DIRS = new Set([
  "node_modules", "$RECYCLE.BIN", "System Volume Information", ".Trash", "Library",
  "__pycache__", "venv", ".git", ".cache", "Caches",
]);

const TEXT_SUBTITLE_CODECS = new Set([
  "subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text", "microdvd",
  "jacosub", "sami", "realtext", "subviewer", "subviewer1", "vplayer", "mpl2", "pjs",
]);

const LANGUAGE_NAMES = {
  en: "English", eng: "English", pl: "Polski", pol: "Polski", de: "Deutsch", ger: "Deutsch", deu: "Deutsch",
  es: "Español", spa: "Español", fr: "Français", fra: "Français", fre: "Français", it: "Italiano", ita: "Italiano",
  ru: "Русский", rus: "Русский", uk: "Українська", ukr: "Українська", cs: "Čeština", cze: "Čeština", ces: "Čeština",
  sk: "Slovenčina", slo: "Slovenčina", slk: "Slovenčina", pt: "Português", por: "Português", nl: "Nederlands", dut: "Nederlands",
  sv: "Svenska", swe: "Svenska", no: "Norsk", nor: "Norsk", da: "Dansk", dan: "Dansk", fi: "Suomi", fin: "Suomi",
  hu: "Magyar", hun: "Magyar", ro: "Română", rum: "Română", tr: "Türkçe", tur: "Türkçe", ar: "العربية", ara: "العربية",
  he: "עברית", heb: "עברית", ja: "日本語", jpn: "日本語", ko: "한국어", kor: "한국어", zh: "中文", chi: "中文", zho: "中文",
  bg: "Български", bul: "Български", hr: "Hrvatski", sr: "Српски", el: "Ελληνικά", ell: "Ελληνικά", gre: "Ελληνικά",
};

export function languageName(code, fallback = "Subtitles") {
  if (!code || code === "und") return fallback;
  const key = String(code).toLowerCase();
  return LANGUAGE_NAMES[key] || fallback;
}

function parseExternalLanguage(fileBase, videoBase) {
  // "movie.en.srt" -> "en"; ignore empty
  const rest = fileBase.slice(videoBase.length).replace(/^[.\-_ ]+/, "");
  if (!rest) return "";
  const token = rest.split(/[.\-_ ]+/)[0].toLowerCase();
  return token.length <= 8 ? token : "";
}

export function isH264Compatible(video) {
  if (!video || video.codec !== "h264") return false;
  const pix = (video.pixFmt || "").toLowerCase();
  if (pix && !["yuv420p", "yuvj420p"].includes(pix)) return false; // 10-bit / 4:2:2 / 4:4:4 not Cast-safe
  const profile = (video.profile || "").toLowerCase();
  if (/10|422|444|4:2:2|4:4:4/.test(profile)) return false;
  if (video.level && video.level > 41) return false; // High@4.1 is the old-receiver sweet spot
  if (video.height && video.height > 1088) return false;
  return true;
}

export function isAudioCompatible(audio, forceStereo = true) {
  if (!audio) return true;
  const codec = (audio.codec || "").toLowerCase();
  if (!["aac", "mp3", "mp3float"].includes(codec)) return false;
  if (codec === "aac") {
    const profile = (audio.profile || "").toLowerCase();
    if (profile && !profile.includes("lc") && !profile.includes("low complexity")) return false;
  }
  if (audio.sampleRate && audio.sampleRate > 48000) return false;
  const maxChannels = forceStereo ? 2 : 6;
  if (audio.channels && audio.channels > maxChannels) return false;
  return true;
}

/**
 * Decide how a file must be delivered to an older Cast receiver.
 * Returns mode: direct (progressive MP4), remux (copy H.264 into MP4), or transcode (HLS).
 */
export function buildPlan(probe, config = {}, options = {}) {
  const audioRelIndex = options.audioRelIndex ?? 0;
  const audio = probe.audio.find((a) => a.relIndex === audioRelIndex) || probe.audio[0] || null;
  const subtitle = options.subtitle || null;
  const subtitleMode = options.subtitleMode || "off";
  const burnIn = Boolean(subtitle && subtitleMode === "burn");
  const softSub = Boolean(subtitle && subtitleMode === "soft");
  const video = probe.video;
  const forceStereo = config.forceStereo !== false;
  const maxHeight = config.maxHeight || 1080;

  const reasons = [];
  const containerOk = Boolean(probe.container.directMp4);
  const videoOk = isH264Compatible(video);
  const audioOk = isAudioCompatible(audio, forceStereo);
  const heightOk = !video.height || video.height <= maxHeight;

  if (!containerOk) reasons.push(`${probe.container.formatName || "container"} needs MP4 remuxing`);
  if (video && !videoOk) reasons.push(`${video.codec.toUpperCase()}${video.pixFmt ? " " + video.pixFmt : ""} → H.264`);
  if (video && !heightOk) reasons.push(`${video.height}p → ${maxHeight}p`);
  if (audio && !audioOk) {
    const ch = audio.channels ? `${audio.channels}ch ` : "";
    reasons.push(`${audio.codec.toUpperCase()} ${ch}→ AAC stereo`.replace(/\s+/g, " "));
  }
  if (burnIn) reasons.push("subtitles burned into video");

  let mode;
  if (containerOk && videoOk && audioOk && heightOk && !burnIn) {
    mode = "direct";
    reasons.unshift("MP4 with H.264 + AAC/MP3 stereo — plays natively");
  } else if (videoOk && !burnIn && heightOk) {
    mode = "remux";
  } else {
    mode = "transcode";
  }

  // In remux mode video is always copied; audio is copied only if already compatible.
  // In transcode mode the video is always re-encoded (that is why we're here).
  const videoCopy = mode === "direct" || mode === "remux";
  const audioCopy = audio ? (mode === "direct" ? true : audioOk) : true;
  const plan = {
    mode,
    directPlay: mode === "direct",
    videoCopy,
    audioCopy,
    burnIn,
    softSub,
    maxHeight,
    forceStereo,
    audioRelIndex: audio ? audio.relIndex : null,
    audioCodec: audio?.codec || null,
    audioChannels: audio?.channels || 0,
    reasons,
    summary:
      mode === "direct"
        ? "Direct play"
        : mode === "remux"
          ? "Quick remux to MP4 (video copied, no quality loss)"
          : "Transcode to H.264 / AAC (for this receiver)",
  };
  return plan;
}

export class Library {
  constructor(configStore, cacheDir) {
    this.configStore = configStore;
    this.cacheDir = cacheDir;
    this.thumbDir = join(cacheDir, "thumbs");
    mkdirSync(this.thumbDir, { recursive: true });
    this.entries = new Map();
    // Files opened directly from Finder that may live outside the configured
    // media folders; they stay selectable/castable for this server session.
    this.picked = new Map();
    this.pathToId = new Map();
    this.probeCache = new Map();
    this.thumbInFlight = new Map();
    this.thumbQueue = [];
    this.thumbActive = 0;
    this.thumbConcurrency = 2;
    this.lastScan = null;
    this.scanning = null;
  }

  async scan() {
    if (this.scanning) return this.scanning;
    this.scanning = this._scan().finally(() => {
      this.scanning = null;
    });
    return this.scanning;
  }

  async _scan() {
    const config = this.configStore.get();
    const found = new Map();
    const visitedDirs = new Set();

    for (const root of config.mediaDirs) {
      try {
        const st = await stat(root);
        if (!st.isDirectory()) continue;
      } catch {
        continue;
      }
      await this._walk(root, 0, config.scanDepth, found, visitedDirs);
    }

    this.entries = found;
    // Keep picked files across rescans unless they vanished or are now part of
    // a configured media folder (in which case the scan owns them).
    const keptPicked = new Map();
    for (const [id, entry] of this.picked) {
      if (found.has(id)) continue;
      try {
        const st = statSync(entry.path);
        if (st.isFile()) keptPicked.set(id, { ...entry, size: st.size, mtimeMs: st.mtimeMs });
      } catch {
        // file moved or removed; drop it
      }
    }
    this.picked = keptPicked;
    this.pathToId = new Map([...found.values()].map((e) => [e.path, e.id]));
    this.lastScan = Date.now();
    log(`Library scan: ${found.size} videos in ${config.mediaDirs.length} folder(s)`);
    return this.list();
  }

  /**
   * Register a single video file chosen through the native Finder dialog. The
   * file does not need to live in a configured media folder.
   */
  addPickedFile(filePath) {
    const full = resolve(String(filePath || ""));
    const ext = extname(full).slice(1).toLowerCase();
    if (!VIDEO_EXTENSIONS.has(ext)) {
      throw new Error(`Not a supported video file${ext ? ` (.${ext})` : ""}. Choose an MP4, MKV or other video.`);
    }
    let st;
    try {
      st = statSync(full);
    } catch {
      throw new Error("That file is no longer accessible");
    }
    if (!st.isFile()) throw new Error("Please choose a video file, not a folder");
    if (st.size < 1024) throw new Error("That file is too small to be a video");

    const id = sha1(full);
    const known = this.entries.get(id) || this.picked.get(id);
    if (known) {
      this.picked.delete(id);
      return known;
    }
    const name = basename(full);
    const entry = {
      id,
      path: full,
      name,
      base: name.slice(0, -extname(name).length),
      dir: dirname(full),
      ext,
      size: st.size,
      mtimeMs: st.mtimeMs,
      picked: true,
    };
    this.picked.set(id, entry);
    return entry;
  }

  async _walk(dir, depth, maxDepth, found, visitedDirs) {
    let real;
    try {
      real = await realpath(dir);
    } catch {
      return;
    }
    if (visitedDirs.has(real)) return;
    visitedDirs.add(real);
    if (depth > maxDepth) return;

    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const dirent of dirents) {
      const name = dirent.name;
      if (name.startsWith(".")) continue;
      const full = join(dir, name);
      let isDir = dirent.isDirectory();
      let isFile = dirent.isFile();
      if (dirent.isSymbolicLink()) {
        try {
          const st = await stat(full);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }
      if (isDir) {
        if (SKIP_DIRS.has(name)) continue;
        await this._walk(full, depth + 1, maxDepth, found, visitedDirs);
      } else if (isFile) {
        const ext = extname(name).slice(1).toLowerCase();
        if (!VIDEO_EXTENSIONS.has(ext)) continue;
        if (found.has(sha1(full))) continue;
        try {
          const st = await stat(full);
          if (!st.isFile() || st.size < 1024) continue;
          const id = sha1(full);
          found.set(id, {
            id,
            path: full,
            name,
            base: name.slice(0, -extname(name).length),
            dir,
            ext,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // file vanished during scan
        }
      }
    }
  }

  list({ q = "", limit = 300, offset = 0 } = {}) {
    const query = String(q || "").trim().toLowerCase();
    const seen = new Set();
    let items = [];
    for (const entry of [...this.picked.values(), ...this.entries.values()]) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      items.push(entry);
    }
    if (query) {
      const terms = query.split(/\s+/).filter(Boolean);
      items = items.filter((e) => {
        const hay = `${e.name} ${e.dir}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const total = items.length;
    const slice = items.slice(offset, offset + limit).map((e) => this.toPublicEntry(e));
    return { items: slice, total, offset, limit };
  }

  toPublicEntry(entry) {
    const cached = this.probeCache.get(entry.id);
    const fresh = cached && cached.sig === `${entry.size}:${entry.mtimeMs}` ? cached.probe : null;
    return {
      id: entry.id,
      name: entry.name,
      base: entry.base,
      path: entry.path,
      dir: entry.dir,
      ext: entry.ext,
      size: entry.size,
      mtimeMs: entry.mtimeMs,
      picked: Boolean(entry.picked),
      duration: fresh?.container.durationSec ?? null,
      width: fresh?.video?.width ?? null,
      height: fresh?.video?.height ?? null,
      videoCodec: fresh?.video?.codec ?? null,
      audioCodec: fresh?.audio?.[0]?.codec ?? null,
    };
  }

  getEntry(id) {
    const entry = this.entries.get(id) || this.picked.get(id);
    if (!entry) throw new Error("Video not found in library. Rescan?");
    if (!existsSync(entry.path)) {
      this.entries.delete(id);
      this.picked.delete(id);
      throw new Error("File no longer exists on disk");
    }
    return entry;
  }

  async probe(id) {
    const entry = this.getEntry(id);
    const sig = `${entry.size}:${entry.mtimeMs}`;
    const cached = this.probeCache.get(id);
    if (cached && cached.sig === sig) return cached.probe;
    const probe = await probeFile(entry.path, entry);
    this.probeCache.set(id, { sig, probe });
    return probe;
  }

  async details(id) {
    const entry = this.getEntry(id);
    const probe = await this.probe(id);
    const externalSubs = await findExternalSubtitles(entry);
    const subtitles = [
      ...externalSubs.map((s, i) => ({ ...s, id: `ext:${i}` })),
      ...probe.subtitles.map((s) => ({ ...s, id: `embedded:${s.index}` })),
    ];
    return { entry: this.toPublicEntry(entry), probe, subtitles };
  }

  async findSubtitle(id, subtitleId) {
    const { subtitles } = await this.details(id);
    return subtitles.find((s) => s.id === subtitleId) || null;
  }

  _enqueueThumb(task) {
    return new Promise((resolve, reject) => {
      const start = async () => {
        this.thumbActive++;
        try {
          resolve(await task());
        } catch (err) {
          reject(err);
        } finally {
          this.thumbActive--;
          const next = this.thumbQueue.shift();
          if (next) next();
        }
      };
      if (this.thumbActive < this.thumbConcurrency) start();
      else this.thumbQueue.push(start);
    });
  }

  async thumbnailPath(id) {
    const entry = this.getEntry(id);
    const file = join(this.thumbDir, `${id}-${Math.floor(entry.mtimeMs / 1000)}.jpg`);
    if (existsSync(file) && statSync(file).size > 0) return file;
    if (this.thumbInFlight.has(file)) return this.thumbInFlight.get(file);

    const job = this._enqueueThumb(async () => {
      try {
        let probe;
        try {
          probe = await this.probe(id);
        } catch {
          return null;
        }
        const duration = probe.container.durationSec || 0;
        const seek = Math.max(1, Math.min(duration * 0.12, 45));
        const tmp = `${file}.tmp.jpg`;
        try {
          const r = await run(
            "ffmpeg",
            [
              "-hide_banner", "-loglevel", "error", "-y",
              "-ss", String(seek),
              "-i", entry.path,
              "-frames:v", "1",
              "-vf", "scale=640:-2",
              "-q:v", "5",
              tmp,
            ],
            { timeoutMs: 30000 }
          );
          if (r.code !== 0 || !existsSync(tmp)) {
            // Retry at the very beginning; some files have no keyframes at 12%.
            const r2 = await run(
              "ffmpeg",
              ["-hide_banner", "-loglevel", "error", "-y", "-i", entry.path, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "5", tmp],
              { timeoutMs: 30000 }
            );
            if (r2.code !== 0 || !existsSync(tmp)) return null;
          }
          const { renameSync } = await import("node:fs");
          renameSync(tmp, file);
          // Clean older thumbnails for this id
          try {
            const prefix = `${id}-`;
            for (const name of await readdir(this.thumbDir)) {
              if (name.startsWith(prefix) && join(this.thumbDir, name) !== file) {
                try { unlinkSync(join(this.thumbDir, name)); } catch {}
              }
            }
          } catch {}
          return file;
        } catch {
          return null;
        }
      } finally {
        this.thumbInFlight.delete(file);
      }
    });
    this.thumbInFlight.set(file, job);
    return job;
  }
}

export async function probeFile(videoPath, entry = null) {
  const r = await run("ffprobe", [
    "-v", "error",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    videoPath,
  ]);
  if (r.code !== 0) {
    const msg = (r.stderr || "").trim().split("\n").slice(-1)[0] || "unknown error";
    throw new Error(`ffprobe could not read ${basename(videoPath)}: ${msg}`);
  }
  let raw;
  try {
    raw = JSON.parse(r.stdout);
  } catch {
    throw new Error("ffprobe returned invalid JSON");
  }
  return parseProbe(raw, { videoPath, entry });
}

export function parseProbe(raw, { videoPath = "video.mp4", entry = null } = {}) {
  const streams = Array.isArray(raw.streams) ? raw.streams : [];
  const format = raw.format || {};
  const formatName = String(format.format_name || "");
  const ext = entry?.ext || extname(videoPath).slice(1).toLowerCase();

  const videoStreams = streams.filter((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
  const v = videoStreams[0];
  if (!v) throw new Error("No video stream found in file");

  const audioStreams = streams.filter((s) => s.codec_type === "audio");
  const subtitleStreams = streams.filter((s) => s.codec_type === "subtitle");

  const durationSec = Number(format.duration) || Number(v.duration) || 0;
  const totalBitRate = Number(format.bit_rate) || 0;
  const size = Number(format.size) || entry?.size || 0;

  const directMp4 =
    ["mp4", "m4v", "mov"].includes(ext) &&
    formatName.split(",").some((n) => ["mp4", "mov"].includes(n.trim()));

  const probe = {
    container: {
      formatName,
      ext,
      directMp4,
      durationSec,
      totalBitRate,
      size,
      tags: format.tags || {},
    },
    video: {
      index: v.index,
      codec: v.codec_name || "",
      profile: v.profile || "",
      level: Number(v.level) || 0,
      width: Number(v.width) || 0,
      height: Number(v.height) || 0,
      pixFmt: v.pix_fmt || "",
      bitRate: Number(v.bit_rate) || 0,
      frameRate: parseFrameRate(v.avg_frame_rate || v.r_frame_rate),
      duration: Number(v.duration) || durationSec,
      language: v.tags?.language || "",
    },
    audio: audioStreams.map((a, i) => ({
      index: a.index,
      relIndex: i,
      codec: a.codec_name || "",
      profile: a.profile || "",
      channels: Number(a.channels) || 0,
      channelLayout: a.channel_layout || "",
      sampleRate: Number(a.sample_rate) || 0,
      bitRate: Number(a.bit_rate) || 0,
      language: a.tags?.language || "",
      title: a.tags?.title || "",
      default: Boolean(a.disposition?.default),
    })),
    subtitles: subtitleStreams.map((s, i) => {
      const codec = s.codec_name || "";
      return {
        kind: "embedded",
        index: s.index,
        relIndex: i,
        codec,
        textBased: TEXT_SUBTITLE_CODECS.has(codec),
        language: s.tags?.language || "",
        title: s.tags?.title || "",
        default: Boolean(s.disposition?.default),
        forced: Boolean(s.disposition?.forced),
      };
    }),
    rawStreams: streams,
  };
  return probe;
}

function parseFrameRate(str) {
  if (!str || typeof str !== "string") return 0;
  const [a, b] = str.split("/").map(Number);
  if (!b) return a || 0;
  return a / b;
}

export async function findExternalSubtitles(entry) {
  const dir = dirname(entry.path);
  const baseLower = entry.base.toLowerCase();
  let names = [];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const ext = extname(name).slice(1).toLowerCase();
    if (!SUBTITLE_EXTENSIONS.includes(ext)) continue;
    const stem = name.slice(0, -extname(name).length);
    const stemLower = stem.toLowerCase();
    if (stemLower !== baseLower && !stemLower.startsWith(baseLower + ".") && !stemLower.startsWith(baseLower + "_") && !stemLower.startsWith(baseLower + "-")) continue;
    const full = join(dir, name);
    try {
      const st = await stat(full);
      if (!st.isFile()) continue;
    } catch {
      continue;
    }
    const lang = parseExternalLanguage(stem, entry.base);
    const exact = stemLower === baseLower;
    out.push({
      kind: "external",
      path: full,
      name,
      codec: ext,
      textBased: true,
      language: lang,
      label: exact ? "External" : `${languageName(lang, lang || "External")}`,
      default: false,
      forced: false,
      _exact: exact,
    });
  }
  out.sort((a, b) => Number(b._exact) - Number(a._exact) || a.name.localeCompare(b.name));
  out.forEach((s) => delete s._exact);
  return out;
}

export function labelForSubtitle(track) {
  const parts = [];
  const lang = track.language ? languageName(track.language, track.language) : "";
  if (lang) parts.push(lang);
  else if (track.title) parts.push(track.title);
  else parts.push(track.kind === "external" ? "External" : "Embedded");
  if (track.kind === "embedded" && track.title && lang && track.title.toLowerCase() !== lang.toLowerCase()) {
    parts.push(track.title);
  }
  if (track.forced) parts.push("forced");
  if (!track.textBased) parts.push("bitmap");
  const codec = (track.codec || "").toUpperCase();
  if (codec) parts.push(codec);
  return parts.join(" · ");
}
