import { run } from "./util.js";

let cached = null;

export async function checkTools() {
  if (cached) return cached;
  const result = {
    ffmpeg: null,
    ffprobe: null,
    errors: [],
    capabilities: {
      subtitlesFilter: false, // libass "subtitles" filter, needed for burn-in
      assFilter: false,
      drawtextFilter: false,
      libx264: false,
      videotoolbox: false,
    },
  };
  for (const bin of ["ffmpeg", "ffprobe"]) {
    try {
      const r = await run(bin, ["-version"], { timeoutMs: 5000 });
      if (r.code === 0) {
        result[bin] = r.stdout.split("\n")[0].trim();
      } else {
        result.errors.push(`${bin} exited with code ${r.code}`);
      }
    } catch (err) {
      result.errors.push(`${bin} not found (${err.message}). Install with: brew install ffmpeg`);
    }
  }
  if (result.ffmpeg) {
    try {
      const [filters, encoders] = await Promise.all([
        run("ffmpeg", ["-hide_banner", "-filters"], { timeoutMs: 6000 }),
        run("ffmpeg", ["-hide_banner", "-encoders"], { timeoutMs: 6000 }),
      ]);
      if (filters.code === 0) {
        const hasFilter = (name) => new RegExp(`^\\s*[A-Z.]{3}\\s+${name}\\s`, "m").test(filters.stdout);
        result.capabilities.subtitlesFilter = hasFilter("subtitles");
        result.capabilities.assFilter = hasFilter("ass");
        result.capabilities.drawtextFilter = hasFilter("drawtext");
      }
      if (encoders.code === 0) {
        result.capabilities.libx264 = /\blibx264\b/.test(encoders.stdout);
        result.capabilities.videotoolbox = /\bh264_videotoolbox\b/.test(encoders.stdout);
      }
    } catch {}
    if (result.ffprobe && !result.capabilities.subtitlesFilter) {
      // Not an error for normal casting, but burn-in depends on it. Surface the
      // reason once at startup instead of failing mid-cast with an ffmpeg message.
      const note = "This FFmpeg build has no libass `subtitles` filter; subtitle burn-in is unavailable (soft subtitles still work). Install a full FFmpeg build to enable it.";
      result.warnings = [note];
    }
  }
  cached = result;
  return result;
}

export function resetToolsCache() {
  cached = null;
}

export async function hasBurnInSupport() {
  const tools = await checkTools();
  return Boolean(tools.capabilities?.subtitlesFilter || tools.capabilities?.assFilter);
}

export async function requireTools() {
  const tools = await checkTools();
  if (!tools.ffmpeg || !tools.ffprobe) {
    throw new Error(
      `FFmpeg is required but missing: ${tools.errors.join("; ")}. On macOS run: brew install ffmpeg`
    );
  }
  return tools;
}

export async function hasEncoder(name) {
  try {
    const r = await run("ffmpeg", ["-hide_banner", "-encoders"], { timeoutMs: 5000 });
    return r.stdout.includes(name);
  } catch {
    return false;
  }
}
