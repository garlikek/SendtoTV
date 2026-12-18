import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { log } from "./util.js";

export function expandHome(p) {
  if (typeof p !== "string") return p;
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

function defaultMediaDirs() {
  const candidates = ["~/Downloads", "~/Movies", "~/Desktop"];
  const existing = candidates.map(expandHome).filter((p) => existsSync(p));
  return existing.length ? existing : [homedir()];
}

export function defaultConfigPath() {
  return process.env.SENDTOTV_CONFIG || join(homedir(), ".sendtotv", "config.json");
}

const DEFAULTS = () => ({
  port: 8090,
  mediaDirs: defaultMediaDirs(),
  maxHeight: 1080,
  forceStereo: true,
  encoder: "libx264",
  burnSubtitles: false,
  scanDepth: 6,
});

export class ConfigStore {
  constructor(filePath = defaultConfigPath()) {
    this.path = filePath;
    this.data = DEFAULTS();
    this.load();
  }

  load() {
    if (existsSync(this.path)) {
      try {
        const parsed = JSON.parse(readFileSync(this.path, "utf8"));
        this.data = { ...DEFAULTS(), ...parsed };
        this.data.mediaDirs = (this.data.mediaDirs || []).map((p) => resolve(expandHome(p)));
      } catch (err) {
        log(`Could not read config at ${this.path}: ${err.message}; using defaults`);
      }
    } else {
      this.save();
    }
    return this.data;
  }

  save() {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, JSON.stringify(this.data, null, 2) + "\n");
    } catch (err) {
      log(`Could not save config: ${err.message}`);
    }
  }

  get() {
    return { ...this.data, mediaDirs: [...this.data.mediaDirs] };
  }

  update(patch = {}) {
    const next = { ...this.data };

    if (patch.mediaDirs !== undefined) {
      if (!Array.isArray(patch.mediaDirs)) throw new Error("mediaDirs must be an array of folder paths");
      const dirs = [];
      for (const raw of patch.mediaDirs) {
        if (typeof raw !== "string" || !raw.trim()) continue;
        const p = resolve(expandHome(raw.trim()));
        if (!isAbsolute(p)) throw new Error(`Not an absolute path: ${raw}`);
        if (!existsSync(p)) throw new Error(`Folder does not exist: ${p}`);
        if (!dirs.includes(p)) dirs.push(p);
      }
      next.mediaDirs = dirs;
    }

    if (patch.maxHeight !== undefined) {
      const h = Number(patch.maxHeight);
      if (![720, 1080, 1440, 2160].includes(h)) throw new Error("maxHeight must be 720, 1080, 1440 or 2160");
      next.maxHeight = h;
    }

    if (patch.forceStereo !== undefined) next.forceStereo = Boolean(patch.forceStereo);
    if (patch.burnSubtitles !== undefined) next.burnSubtitles = Boolean(patch.burnSubtitles);

    if (patch.encoder !== undefined) {
      if (!["libx264", "h264_videotoolbox"].includes(patch.encoder)) {
        throw new Error("encoder must be libx264 or h264_videotoolbox");
      }
      next.encoder = patch.encoder;
    }

    if (patch.scanDepth !== undefined) {
      const d = Number(patch.scanDepth);
      if (!Number.isInteger(d) || d < 1 || d > 12) throw new Error("scanDepth must be between 1 and 12");
      next.scanDepth = d;
    }

    this.data = next;
    this.save();
    return this.get();
  }
}
