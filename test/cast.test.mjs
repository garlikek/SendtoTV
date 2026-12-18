import test from "node:test";
import assert from "node:assert/strict";
import { CastManager, withCallbackTimeout } from "../server/cast.js";

function fakeClient() {
  const calls = [];
  return {
    calls,
    setVolume(opts, cb) {
      calls.push({ ...opts });
      cb(null, { level: 0, muted: false });
    },
  };
}

test("withCallbackTimeout resolves, rejects, and times out stuck TV requests", async () => {
  assert.equal(
    await withCallbackTimeout((done) => setTimeout(() => done(null, "ok"), 5), 200, "timed out"),
    "ok"
  );
  await assert.rejects(
    withCallbackTimeout((done) => done(new Error("nope")), 200, "timed out"),
    /nope/
  );
  await assert.rejects(
    withCallbackTimeout((done) => done("plain failure"), 200, "timed out"),
    /plain failure/
  );
  await assert.rejects(
    withCallbackTimeout(() => {}, 20, "TV command failed: stop timed out"),
    /stop timed out/
  );
  await assert.rejects(
    withCallbackTimeout(() => {
      throw new Error("boom");
    }, 200, "timed out"),
    /boom/
  );
});

test("initial GET_STATUS seeds the level but ignores its stale muted flag", () => {
  const cm = new CastManager();
  const events = [];
  cm.on("volume", (v) => events.push(v));
  cm._handleReceiverStatus({ volume: { level: 0.3499999940395355, muted: true } }, { initial: true });
  assert.equal(cm.receiverVolume.level, 0.35);
  assert.equal(cm.receiverVolume.muted, false);
  assert.equal(cm.muteMode, null);
  assert.equal(cm.lastAudibleLevel, 0.35);
  assert.deepEqual(events.at(-1), { level: 0.35, muted: false });
});

test("receiver status broadcasts track native mute, and live level changes clear it", () => {
  const cm = new CastManager();
  const events = [];
  cm.on("volume", (v) => events.push(v));

  cm._handleReceiverStatus({ volume: { level: 0.3499999940395355, muted: true } });
  assert.equal(cm.receiverVolume.muted, true);
  assert.equal(cm.muteMode, "native");

  cm._handleReceiverStatus({ volume: { level: 0.5, muted: false } });
  assert.equal(cm.receiverVolume.muted, false);
  assert.equal(cm.receiverVolume.level, 0.5);
  assert.equal(cm.muteMode, null);
  assert.equal(cm.lastAudibleLevel, 0.5);
  assert.ok(events.length >= 2);
});

test("mute is emulated through master level 0 and unmute restores the previous level", async () => {
  const cm = new CastManager();
  const client = fakeClient();
  cm.client = client;
  cm.receiverVolume = { level: 0.42, muted: false };
  cm.lastAudibleLevel = 0.42;
  const events = [];
  cm.on("volume", (v) => events.push(v));

  await cm.setMuted(true);
  assert.equal(cm.receiverVolume.muted, true);
  assert.equal(cm.receiverVolume.level, 0.42, "slider keeps pre-mute level");
  assert.equal(cm.muteMode, "emulated");
  assert.equal(cm.preMuteLevel, 0.42);
  assert.deepEqual(client.calls.at(-1), { level: 0 });

  // The TV confirming level 0 must not look like an external volume change.
  const before = events.length;
  cm._handleReceiverStatus({ volume: { level: 0, muted: false } });
  assert.equal(cm.receiverVolume.muted, true);
  assert.equal(cm.receiverVolume.level, 0.42);
  assert.equal(cm.muteMode, "emulated");
  assert.equal(events.length, before);

  await cm.setMuted(false);
  assert.equal(cm.receiverVolume.muted, false);
  assert.equal(cm.receiverVolume.level, 0.42);
  assert.equal(cm.muteMode, null);
  assert.deepEqual(client.calls.at(-1), { level: 0.42, muted: false });

  // Unmuting when already unmuted is a no-op; muting twice doesn't overwrite the saved level.
  const callCount = client.calls.length;
  await cm.setMuted(false);
  assert.equal(client.calls.length, callCount);
  await cm.setMuted(true);
  cm.receiverVolume.level = 0.1;
  await cm.setMuted(true);
  assert.equal(cm.preMuteLevel, 0.42);
  await cm.setMuted(false);
  assert.equal(cm.receiverVolume.level, 0.42);
});

test("changing volume externally while emulated-muted ends the mute state", async () => {
  const cm = new CastManager();
  cm.client = fakeClient();
  cm.receiverVolume = { level: 0.4, muted: false };
  await cm.setMuted(true);
  const events = [];
  cm.on("volume", (v) => events.push(v));
  cm._handleReceiverStatus({ volume: { level: 0.2, muted: false } });
  assert.equal(cm.muteMode, null);
  assert.equal(cm.receiverVolume.muted, false);
  assert.equal(cm.receiverVolume.level, 0.2);
  assert.deepEqual(events.at(-1), { level: 0.2, muted: false });
});

test("setMuted(false) clears a native mute reported by the TV", async () => {
  const cm = new CastManager();
  const client = fakeClient();
  cm.client = client;
  cm.receiverVolume = { level: 0.5, muted: true };
  cm.muteMode = "native";
  cm.lastAudibleLevel = 0.5;
  await cm.setMuted(false);
  assert.equal(cm.muteMode, null);
  assert.equal(cm.receiverVolume.muted, false);
  assert.equal(cm.receiverVolume.level, 0.5);
  assert.deepEqual(client.calls.at(-1), { level: 0.5, muted: false });
});

test("setVolume clamps, rounds float noise, and unmutes", async () => {
  const cm = new CastManager();
  const client = fakeClient();
  cm.client = client;
  cm.receiverVolume = { level: 0.3, muted: true };
  cm.muteMode = "emulated";
  await cm.setVolume(0.6784);
  assert.equal(cm.receiverVolume.level, 0.678);
  assert.equal(cm.receiverVolume.muted, false);
  assert.equal(cm.muteMode, null);
  assert.equal(cm.lastAudibleLevel, 0.678);
  assert.deepEqual(client.calls.at(-1), { level: 0.678 });

  await cm.setVolume(2);
  assert.equal(cm.receiverVolume.level, 1);
  assert.deepEqual(client.calls.at(-1), { level: 1 });
  await cm.setVolume(-5);
  assert.equal(cm.receiverVolume.level, 0);
  assert.deepEqual(client.calls.at(-1), { level: 0 });
});

test("volume commands reject cleanly without a TV connection", async () => {
  const cm = new CastManager();
  await assert.rejects(cm.setVolume(0.5), /Not connected to a TV/);
  await assert.rejects(cm.setMuted(true), /Not connected to a TV/);
  await assert.rejects(cm.play(), /Not connected to a TV/);
  await assert.rejects(cm.setActiveTracks([1]), /Not connected to a TV/);
  await cm.stopPlayback();
});

test("_call wraps TV errors and rejects when the media session is gone", async () => {
  const cm = new CastManager();
  cm.player = { media: { currentSession: null }, pause(cb) { cb(null); } };
  await assert.rejects(cm._call("pause"), /The video is no longer playing on the TV/);

  cm.player = {
    media: { currentSession: { mediaSessionId: 1 } },
    pause(cb) { cb(new Error("receiver said no")); },
  };
  await assert.rejects(cm._call("pause"), /TV command failed: receiver said no/);

  cm.player.pause = (cb) => cb(null, { playerState: "PAUSED" });
  assert.deepEqual(await cm._call("pause"), { playerState: "PAUSED" });

  cm.player.pause = () => { throw new Error("send failed"); };
  await assert.rejects(cm._call("pause"), /TV command failed: send failed/);
});

test("stopPlayback skips finished or missing sessions and calls stop otherwise", async () => {
  const cm = new CastManager();
  cm.player = { media: { currentSession: { id: 1 } }, stop(cb) { cb(null, {}); } };
  cm.mediaEnded = true;
  await cm.stopPlayback(); // skipped (would have thrown if called)
  cm.mediaEnded = false;
  cm.player.media.currentSession = null;
  await cm.stopPlayback(); // skipped, no session
  let stopped = false;
  cm.player.media.currentSession = { id: 2 };
  cm.player.stop = (cb) => { stopped = true; cb(null, {}); };
  await cm.stopPlayback();
  assert.equal(stopped, true);
});

test("setActiveTracks wraps subtitle errors and emits status on success", async () => {
  const cm = new CastManager();
  cm.player = {
    media: {
      currentSession: { id: 1 },
      sessionRequest(opts, cb) { cb(new Error("no track")); },
    },
  };
  await assert.rejects(cm.setActiveTracks([1]), /Could not change subtitles: no track/);

  let seenOpts = null;
  const statuses = [];
  cm.on("status", (s) => statuses.push(s));
  cm.player.media.sessionRequest = (opts, cb) => {
    seenOpts = opts;
    cb(null, { playerState: "PLAYING", currentTime: 12.5, media: { duration: 60 } });
  };
  const status = await cm.setActiveTracks([1]);
  assert.deepEqual(seenOpts, { type: "EDIT_TRACKS_INFO", activeTrackIds: [1] });
  assert.equal(status.playerState, "PLAYING");
  assert.equal(statuses.at(-1).currentTime, 12.5);
});

test("addManual rejects malformed IPs and accepts IPv4 addresses and hostnames", () => {
  const cm = new CastManager();
  cm._probeCastDevice = async () => {};
  for (const bad of ["999.1.2", "192.168.0.999", "", "not a host", "http://192.168.0.4", "10.0.0"]) {
    assert.throws(() => cm.addManual(bad), /valid IP address|hostname/i, `input: ${bad}`);
  }
  const dev = cm.addManual("192.168.1.50", { name: "lounge" });
  assert.equal(dev.ip, "192.168.1.50");
  assert.equal(dev.name, "Lounge");
  assert.equal(dev.manual, true);
  assert.equal(dev.source, "manual");
  assert.equal(cm.manualDevices.size, 1);
  const host = cm.addManual("living-room.local");
  assert.equal(host.ip, "living-room.local");
  assert.equal(cm.manualDevices.size, 2);
});
