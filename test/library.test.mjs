import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Library,
  parseProbe,
  buildPlan,
  labelForSubtitle,
  findExternalSubtitles,
  isH264Compatible,
  isAudioCompatible,
} from "../server/library.js";
import { sha1 } from "../server/util.js";

const CONFIG = { maxHeight: 1080, forceStereo: true };

function rawProbe({ video = {}, audios = [], subs = [], format = {} } = {}) {
  const streams = [
    {
      index: 0,
      codec_type: "video",
      codec_name: "h264",
      profile: "High",
      level: 40,
      width: 1920,
      height: 1080,
      pix_fmt: "yuv420p",
      avg_frame_rate: "30/1",
      ...video,
    },
  ];
  audios.forEach((a, i) =>
    streams.push({
      index: i + 1,
      codec_type: "audio",
      codec_name: "aac",
      profile: "LC",
      channels: 2,
      sample_rate: "48000",
      ...a,
    })
  );
  subs.forEach((s, i) =>
    streams.push({ index: audios.length + 1 + i, codec_type: "subtitle", codec_name: "subrip", ...s })
  );
  return {
    streams,
    format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "60.5", bit_rate: "5000000", size: "1000000", ...format },
  };
}

function probeFrom(options, path = "movie.mp4") {
  return parseProbe(rawProbe(options), { videoPath: path });
}

test("parseProbe extracts video, sequential audio, and subtitle tracks", () => {
  const probe = probeFrom({
    audios: [{ codec_name: "aac", channels: 2 }, { codec_name: "ac3", channels: 6 }],
    subs: [{ codec_name: "subrip" }, { codec_name: "hdmv_pgs_subtitle" }],
  });
  assert.equal(probe.video.codec, "h264");
  assert.equal(probe.video.height, 1080);
  assert.equal(probe.container.durationSec, 60.5);
  assert.equal(probe.container.directMp4, true);
  assert.deepEqual(probe.audio.map((a) => a.relIndex), [0, 1]);
  assert.equal(probe.audio[1].channels, 6);
  assert.equal(probe.subtitles[0].textBased, true);
  assert.equal(probe.subtitles[1].textBased, false);
});

test("parseProbe flags MKV as needing a container change and rejects files without video", () => {
  const probe = parseProbe(
    rawProbe({ format: { format_name: "matroska,webm" } }),
    { videoPath: "movie.mkv" }
  );
  assert.equal(probe.container.directMp4, false);
  assert.throws(() => parseProbe({ streams: [{ codec_type: "audio" }], format: {} }), /No video stream/);
});

test("buildPlan keeps H.264 High@4.0 + AAC stereo MP4 on direct play", () => {
  const probe = probeFrom({ audios: [{ codec_name: "aac", channels: 2 }] });
  const plan = buildPlan(probe, CONFIG, { audioRelIndex: 0 });
  assert.equal(plan.mode, "direct");
  assert.equal(plan.directPlay, true);
  assert.equal(plan.videoCopy, true);
  assert.equal(plan.audioCopy, true);
  assert.equal(plan.audioRelIndex, 0);
  assert.equal(plan.summary, "Direct play");
  assert.match(plan.reasons[0], /plays natively/);
});

test("buildPlan remuxes MKV H.264 and only copies compatible audio", () => {
  const ac3 = probeFrom(
    { audios: [{ codec_name: "ac3", channels: 6, profile: "" }], format: { format_name: "matroska,webm" } },
    "movie.mkv"
  );
  const remux = buildPlan(ac3, CONFIG, { audioRelIndex: 0 });
  assert.equal(remux.mode, "remux");
  assert.equal(remux.videoCopy, true);
  assert.equal(remux.audioCopy, false);
  assert.ok(remux.reasons.some((r) => /AC3 6ch → AAC stereo/.test(r)));

  const aac = probeFrom(
    { audios: [{ codec_name: "aac", channels: 2 }], format: { format_name: "matroska,webm" } },
    "movie.mkv"
  );
  const remuxCopy = buildPlan(aac, CONFIG, { audioRelIndex: 0 });
  assert.equal(remuxCopy.mode, "remux");
  assert.equal(remuxCopy.videoCopy, true);
  assert.equal(remuxCopy.audioCopy, true);
});

test("buildPlan transcodes incompatible video, oversized video, and burned-in subtitles", () => {
  const hevc = probeFrom({
    video: { codec_name: "hevc", profile: "Main 10", pix_fmt: "yuv420p10le", level: 123 },
    audios: [{ codec_name: "aac" }],
  });
  const t1 = buildPlan(hevc, CONFIG, {});
  assert.equal(t1.mode, "transcode");
  assert.equal(t1.videoCopy, false);
  assert.ok(t1.reasons.some((r) => /HEVC yuv420p10le → H\.264/.test(r)));

  const fullHd = probeFrom({ audios: [{ codec_name: "aac" }] });
  const downscaled = buildPlan(fullHd, { maxHeight: 720, forceStereo: true }, {});
  assert.equal(downscaled.mode, "transcode");
  assert.equal(downscaled.maxHeight, 720);
  assert.ok(downscaled.reasons.some((r) => r === "1080p → 720p"));

  const burn = buildPlan(fullHd, CONFIG, {
    subtitle: { textBased: true },
    subtitleMode: "burn",
  });
  assert.equal(burn.mode, "transcode");
  assert.equal(burn.burnIn, true);
  assert.equal(burn.videoCopy, false);
  assert.ok(burn.reasons.includes("subtitles burned into video"));

  const soft = buildPlan(fullHd, CONFIG, {
    subtitle: { textBased: true },
    subtitleMode: "soft",
  });
  assert.equal(soft.mode, "direct");
  assert.equal(soft.softSub, true);
  assert.equal(soft.burnIn, false);
});

test("buildPlan respects stereo setting, max resolution and audio track choice", () => {
  const multi = probeFrom({
    audios: [
      { codec_name: "ac3", channels: 6, profile: "" },
      { codec_name: "aac", channels: 2 },
    ],
  });
  assert.equal(buildPlan(multi, CONFIG, { audioRelIndex: 0 }).mode, "remux");
  const chosen = buildPlan(multi, CONFIG, { audioRelIndex: 1 });
  assert.equal(chosen.mode, "direct");
  assert.equal(chosen.audioRelIndex, 1);
  assert.equal(chosen.audioCopy, true);

  const sixChannelAac = probeFrom({ audios: [{ codec_name: "aac", channels: 6 }] });
  assert.equal(buildPlan(sixChannelAac, { forceStereo: true }, {}).mode, "remux");
  assert.equal(buildPlan(sixChannelAac, { forceStereo: false }, {}).mode, "direct");

  const uhd = probeFrom({
    video: { width: 3840, height: 2160, level: 51 },
    audios: [{ codec_name: "aac" }],
  });
  assert.equal(buildPlan(uhd, { maxHeight: 1080 }, {}).mode, "transcode");
});

test("codec compatibility helpers reject 10-bit H.264, high levels, and non-stereo audio", () => {
  assert.equal(isH264Compatible({ codec: "h264", pixFmt: "yuv420p", profile: "High", level: 41, height: 1080 }), true);
  assert.equal(isH264Compatible({ codec: "h264", pixFmt: "yuv420p10le", profile: "High 10", level: 40, height: 1080 }), false);
  assert.equal(isH264Compatible({ codec: "h264", pixFmt: "yuv420p", profile: "High", level: 42, height: 1080 }), false);
  assert.equal(isH264Compatible({ codec: "h264", pixFmt: "yuv420p", profile: "High", level: 40, height: 2160 }), false);
  assert.equal(isH264Compatible({ codec: "hevc", pixFmt: "yuv420p", profile: "Main", level: 40, height: 1080 }), false);

  assert.equal(isAudioCompatible({ codec: "aac", profile: "LC", channels: 2, sampleRate: 48000 }, true), true);
  assert.equal(isAudioCompatible({ codec: "aac", profile: "HE-AAC", channels: 2, sampleRate: 48000 }, true), false);
  assert.equal(isAudioCompatible({ codec: "aac", profile: "LC", channels: 2, sampleRate: 96000 }, true), false);
  assert.equal(isAudioCompatible({ codec: "aac", profile: "LC", channels: 6, sampleRate: 48000 }, true), false);
  assert.equal(isAudioCompatible({ codec: "aac", profile: "LC", channels: 6, sampleRate: 48000 }, false), true);
  assert.equal(isAudioCompatible({ codec: "ac3", channels: 2 }, false), false);
});

test("labelForSubtitle builds readable labels for external and embedded tracks", () => {
  assert.equal(
    labelForSubtitle({ kind: "external", textBased: true, codec: "srt", language: "" }),
    "External · SRT"
  );
  assert.equal(
    labelForSubtitle({ kind: "external", textBased: true, codec: "srt", language: "pl" }),
    "Polski · SRT"
  );
  assert.equal(
    labelForSubtitle({ kind: "embedded", textBased: true, codec: "subrip", language: "eng", title: "English" }),
    "English · SUBRIP"
  );
  assert.equal(
    labelForSubtitle({ kind: "embedded", textBased: true, codec: "subrip", language: "eng", title: "SDH", forced: true }),
    "English · SDH · forced · SUBRIP"
  );
  assert.equal(
    labelForSubtitle({ kind: "embedded", textBased: false, codec: "hdmv_pgs_subtitle", language: "deu", title: "" }),
    "Deutsch · bitmap · HDMV_PGS_SUBTITLE"
  );
});

test("findExternalSubtitles matches sidecar files and parses language suffixes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sendtotv-subs-"));
  try {
    for (const name of [
      "Movie.mp4", "Movie.srt", "Movie.ass", "Movie.pl.srt", "Movie.en.vtt",
      "Moviex.srt", "Other.srt", ".hidden.srt",
    ]) {
      writeFileSync(join(dir, name), "x");
    }
    const subs = await findExternalSubtitles({ path: join(dir, "Movie.mp4"), base: "Movie" });
    const byName = Object.fromEntries(subs.map((s) => [s.name, s]));
    assert.deepEqual(Object.keys(byName).sort(), ["Movie.ass", "Movie.en.vtt", "Movie.pl.srt", "Movie.srt"]);
    assert.equal(byName["Movie.srt"].language, "");
    assert.equal(byName["Movie.srt"].label, "External");
    assert.equal(byName["Movie.pl.srt"].language, "pl");
    assert.equal(byName["Movie.pl.srt"].label, "Polski");
    assert.equal(byName["Movie.en.vtt"].label, "English");
    assert.equal(byName["Movie.ass"].codec, "ass");
    // Exact-name matches sort before language-suffixed ones.
    const firstSuffixed = subs.findIndex((s) => s.name !== "Movie.srt" && s.name !== "Movie.ass");
    const lastExact = Math.max(subs.findIndex((s) => s.name === "Movie.srt"), subs.findIndex((s) => s.name === "Movie.ass"));
    assert.ok(lastExact < firstSuffixed);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Library keeps picked files outside media folders across rescans", async () => {
  const root = mkdtempSync(join(tmpdir(), "sendtotv-lib-"));
  try {
    const libDir = join(root, "library");
    const outsideDir = join(root, "elsewhere");
    const cacheDir = join(root, "cache");
    mkdirSync(libDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(join(libDir, "Inside.mp4"), Buffer.alloc(2048, 1));
    writeFileSync(join(libDir, "notes.txt"), "not a video");
    const pickedPath = join(outsideDir, "Opened.mkv");
    writeFileSync(pickedPath, Buffer.alloc(4096, 2));
    writeFileSync(join(outsideDir, "Opened.srt"), "1\n00:00:00,000 --> 00:00:01,000\nhello\n");

    const configStore = { get: () => ({ ...CONFIG, mediaDirs: [libDir], scanDepth: 6 }) };
    const lib = new Library(configStore, cacheDir);
    const first = await lib.scan();
    assert.equal(first.total, 1);
    assert.equal(first.items[0].name, "Inside.mp4");
    assert.equal(first.items[0].picked, false);
    assert.equal(first.items[0].id, sha1(join(libDir, "Inside.mp4")));

    const picked = lib.addPickedFile(pickedPath);
    assert.equal(picked.id, sha1(pickedPath));
    assert.equal(picked.picked, true);
    assert.equal(lib.getEntry(picked.id).path, pickedPath);
    let listed = lib.list();
    assert.equal(listed.total, 2);
    assert.equal(listed.items.find((i) => i.id === picked.id).picked, true);
    assert.equal(lib.list({ q: "opened" }).total, 1);
    const sidecars = await findExternalSubtitles(lib.getEntry(picked.id));
    assert.equal(sidecars.length, 1);
    assert.equal(sidecars[0].codec, "srt");

    assert.throws(() => lib.addPickedFile(join(outsideDir, "Opened.srt")), /Not a supported video file/);
    assert.throws(() => lib.addPickedFile(join(outsideDir, "missing.mp4")), /no longer accessible/);

    // A rescan keeps the picked file.
    await lib.scan();
    assert.equal(lib.list().total, 2);
    assert.ok(lib.list().items.some((i) => i.id === picked.id));

    // Deleting the picked file drops it from the library.
    rmSync(pickedPath);
    assert.throws(() => lib.getEntry(picked.id), /no longer exists/);
    assert.equal(lib.list().total, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
