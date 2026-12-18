import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname } from "node:path";
import { run } from "./util.js";

function ensureDir(file) {
  mkdirSync(dirname(file), { recursive: true });
}

function ensureNonEmpty(file, message) {
  if (!existsSync(file) || statSync(file).size < 6) throw new Error(message);
}

/**
 * Convert an external or embedded text subtitle track into WebVTT, which is what
 * the Chromecast Default Media Receiver renders as a side-loaded caption track.
 */
export async function prepareVtt({ videoPath, track, outPath }) {
  ensureDir(outPath);
  if (!track) throw new Error("No subtitle track selected");
  if (!track.textBased) {
    throw new Error("This subtitle track is image-based (PGS/DVD) and can only be burned in");
  }

  if (track.kind === "external") {
    const ext = extname(track.path).toLowerCase();
    if (ext === ".vtt") {
      copyFileSync(track.path, outPath);
    } else {
      const r = await run("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", track.path,
        "-f", "webvtt",
        outPath,
      ]);
      if (r.code !== 0) {
        throw new Error(`Could not convert subtitle ${track.name || ""}: ${(r.stderr || "").trim().split("\n").pop() || "ffmpeg failed"}`);
      }
    }
  } else {
    const r = await run("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", videoPath,
      "-map", `0:${track.index}`,
      "-f", "webvtt",
      outPath,
    ]);
    if (r.code !== 0) {
      throw new Error(`Could not extract embedded subtitle track: ${(r.stderr || "").trim().split("\n").pop() || "ffmpeg failed"}`);
    }
  }
  ensureNonEmpty(outPath, "Subtitle track is empty or could not be converted");
  const head = readFileSync(outPath, "utf8").slice(0, 64);
  if (!head.includes("WEBVTT")) {
    // Some odd SRT inputs convert without the header; add it rather than fail silently.
    throw new Error("Subtitle conversion did not produce a valid WebVTT file");
  }
  return outPath;
}

/**
 * Prepare a subtitle file under a simple, space-free path for the ffmpeg
 * `subtitles=` filter. ASS is preferred so styling survives.
 */
export async function prepareSubtitleForBurn({ videoPath, track, outPath }) {
  ensureDir(outPath);
  if (!track) throw new Error("No subtitle track selected");
  if (!track.textBased) {
    throw new Error("Image-based subtitles (PGS/DVD) cannot be burned in by this app; pick a text track or turn subtitles off");
  }
  const assPath = outPath.endsWith(".ass") ? outPath : `${outPath}.ass`;

  if (track.kind === "external") {
    const ext = extname(track.path).toLowerCase();
    if (ext === ".ass" || ext === ".ssa") {
      copyFileSync(track.path, assPath);
    } else {
      const r = await run("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", track.path,
        "-c:s", "ass",
        assPath,
      ]);
      if (r.code !== 0) {
        // Fall back to the original path; the caller handles escaping.
        ensureNonEmpty(track.path, "Subtitle file is empty");
        return track.path;
      }
    }
  } else {
    const r = await run("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", videoPath,
      "-map", `0:${track.index}`,
      "-c:s", "ass",
      assPath,
    ]);
    if (r.code !== 0) {
      throw new Error(`Could not extract subtitle track for burning: ${(r.stderr || "").trim().split("\n").pop() || "ffmpeg failed"}`);
    }
  }
  ensureNonEmpty(assPath, "Subtitle track is empty");
  return assPath;
}
