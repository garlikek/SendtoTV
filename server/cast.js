import { EventEmitter } from "node:events";
import net from "node:net";
import castv2Client from "castv2-client";
import { Bonjour } from "bonjour-service";
import { getSubnetTargets } from "./network.js";
import { isPrivateIpv4, log } from "./util.js";

const { Client, DefaultMediaReceiver } = castv2Client;

function friendlyConnectError(err, device) {
  const raw = err?.message || String(err);
  if (/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|timeout|not connected/i.test(raw)) {
    return `Could not reach ${device?.name || "TV"} at ${device?.ip}:${device?.port || 8009}. Make sure the TV is on, connected to the same Wi-Fi, and has Chromecast built-in/enabled.`;
  }
  if (/LAUNCH_ERROR|Launch failed/i.test(raw)) {
    return `The TV at ${device?.ip} answered, but the Cast receiver could not be launched (${raw}).`;
  }
  return raw;
}

function friendlyName(name) {
  const n = String(name || "").trim();
  if (!n) return "";
  if (n === n.toLowerCase()) return n.charAt(0).toUpperCase() + n.slice(1);
  return n;
}

function normalizeId(value) {
  return String(value || "").replace(/[^a-f0-9]/gi, "").toLowerCase();
}

// Receiver volume levels come back as float32 noise (0.3499999940395355).
function roundLevel(value) {
  return Math.round(Math.min(1, Math.max(0, Number(value) || 0)) * 1000) / 1000;
}

// castv2-client request callbacks never fire when the TV drops a request, so
// every command must be bounded or an HTTP handler can hang forever.
export function withCallbackTimeout(invoke, ms, message) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(message || "The TV did not respond"));
    }, ms);
    timer.unref?.();
    const done = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err instanceof Error ? err : new Error(String(err)));
      else resolve(result);
    };
    try {
      invoke(done);
    } catch (err) {
      done(err);
    }
  });
}

export function checkPort(ip, port, timeoutMs = 450) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch {}
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    try {
      socket.connect(port, ip);
    } catch {
      finish(false);
    }
  });
}

/**
 * Discovers Chromecast/Google Cast devices:
 *  - mDNS via bonjour-service (works on most systems)
 *  - LAN scan of TCP 8009 + Chromecast's eureka_info endpoint on 8008
 *    (needed on macOS where Node multicast sockets often receive no replies)
 *  - manual IP entry as last resort
 *
 * Also drives the standard Default Media Receiver through the Cast v2 protocol.
 */
export class CastManager extends EventEmitter {
  constructor() {
    super();
    this.devices = new Map(); // id -> device
    this.manualDevices = new Map();
    this.bonjour = null;
    this.browser = null;
    this.client = null;
    this.player = null;
    this.connectedDevice = null;
    this.pollTimer = null;
    this.pollInFlight = false;
    this.pollStartedAt = 0;
    this.mediaDuration = 0;
    this.mediaActive = false;
    this.mediaEnded = false;
    // Master volume state. `muteMode` is "emulated" when we mute by driving the
    // receiver level to 0 (some Android TV builds ignore the Cast muted flag),
    // or "native" when the TV itself reports muted: true.
    this.receiverVolume = { level: null, muted: false };
    this.muteMode = null;
    this.preMuteLevel = null;
    this.lastAudibleLevel = null;
    this.scanStartedAt = 0;
    this.scanning = false;
    this.scanningPromise = null;
    this.periodicTimer = null;
  }

  startDiscovery() {
    this._stopBrowser();
    this.scanStartedAt = Date.now();
    try {
      this.bonjour = new Bonjour();
      this.browser = this.bonjour.find({ type: "googlecast" }, (service) => {
        this._onService(service);
      });
      this.browser.on("up", (service) => this._onService(service));
      this.browser.on("down", (service) => {
        const ip = this._pickIp(service);
        if (!ip) return;
        for (const [id, dev] of this.devices) {
          if (dev.ip === ip && !dev.manual && dev.source === "mdns") {
            this.devices.delete(id);
            log(`Cast device went away: ${dev.name} (${dev.ip})`);
          }
        }
        this._emitDevices();
      });
      this.browser.start();
      log("Scanning for Chromecast devices (mDNS _googlecast._tcp)...");
    } catch (err) {
      log(`Could not start mDNS discovery: ${err.message}`);
    }
    this.scanLan();
    if (!this.periodicTimer) {
      this.periodicTimer = setInterval(() => this.scanLan({ silent: true }), 60000);
      this.periodicTimer.unref?.();
    }
  }

  _stopBrowser() {
    try { this.browser?.stop(); } catch {}
    try { this.bonjour?.destroy(); } catch {}
    this.browser = null;
    this.bonjour = null;
  }

  rescan() {
    this.devices = new Map(this.manualDevices);
    this._emitDevices();
    this.startDiscovery();
    return this.scanningPromise;
  }

  _pickIp(service) {
    const addresses = Array.isArray(service.addresses) ? service.addresses : [];
    const ipv4 = addresses.filter((a) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a));
    if (ipv4.length) {
      return ipv4.find((a) => isPrivateIpv4(a)) || ipv4[0];
    }
    const ref = service.referer?.address;
    if (ref && /^\d{1,3}(\.\d{1,3}){3}$/.test(ref)) return ref;
    if (service.host && /^\d{1,3}(\.\d{1,3}){3}$/.test(service.host)) return service.host;
    return null;
  }

  _onService(service) {
    const ip = this._pickIp(service);
    if (!ip) {
      log(`Chromecast service without IPv4 address: ${service.name}`);
      return;
    }
    const txt = service.txt || {};
    const id = normalizeId(txt.id) || `mdns:${ip}:${Number(service.port) || 8009}`;
    const rawName = txt.fn || String(service.name || "").replace(/\._googlecast\._tcp\.?.*$/i, "") || `Chromecast (${ip})`;
    this._upsertDevice({
      id,
      name: friendlyName(rawName),
      model: txt.md || "",
      ip,
      port: Number(service.port) || 8009,
      type: "chromecast",
      source: "mdns",
    });
  }

  _upsertDevice(incoming) {
    const id = incoming.id || `${incoming.ip}:${incoming.port || 8009}`;
    let existing = this.devices.get(id);
    if (!existing) {
      // Merge with an entry that has the same IP/port (e.g. manual entry or mDNS before eureka)
      for (const dev of this.devices.values()) {
        if (dev.ip === incoming.ip && (dev.port || 8009) === (incoming.port || 8009)) {
          existing = dev;
          break;
        }
      }
    }
    const isNew = !existing;
    const device = existing || {
      id,
      name: "",
      model: "",
      ip: incoming.ip,
      port: Number(incoming.port) || 8009,
      type: "chromecast",
      manual: false,
      source: incoming.source || "lan",
      lastSeen: 0,
    };
    if (incoming.name) {
      if (!device.name || incoming.source === "eureka" || incoming.source === "mdns") {
        device.name = friendlyName(incoming.name);
      }
    }
    if (incoming.model) device.model = incoming.model;
    if (incoming.ip) device.ip = incoming.ip;
    if (incoming.port) device.port = Number(incoming.port) || 8009;
    if (incoming.firmware) device.firmware = incoming.firmware;
    device.source = device.source === "manual" ? "manual" : incoming.source || device.source;
    device.manual = Boolean(device.manual || incoming.manual);
    device.lastSeen = Date.now();
    if (isNew) {
      if (!device.name) device.name = `Chromecast (${device.ip})`;
      this.devices.set(device.id, device);
      log(`Found Cast device: ${device.name} at ${device.ip}:${device.port}${device.model ? ` (${device.model})` : ""}`);
    } else {
      this.devices.set(device.id, device);
    }
    this._emitDevices();
    return device;
  }

  /**
   * Scan the local /24 (or smaller subnet) for devices with port 8009 open.
   * Chromecast/Android TV devices expose name + id at http://ip:8008/setup/eureka_info.
   */
  scanLan({ silent = false } = {}) {
    if (this.scanningPromise) return this.scanningPromise;
    const targets = getSubnetTargets();
    if (!targets.length) return Promise.resolve(this.getDevices());
    this.scanning = true;
    this.emit("scan", { scanning: true, total: targets.length });
    if (!silent) log(`Scanning ${targets.length} LAN addresses for Cast devices on port 8009...`);

    const started = Date.now();
    // Wi-Fi ARP resolution for a sleeping TV can take a few hundred ms when many
    // probes run in parallel, so keep some headroom over the usual <20 ms reply.
    const probeTimeoutMs = 800;
    const concurrency = 64;
    const foundIps = new Set();

    const runPass = async () => {
      let index = 0;
      const worker = async () => {
        while (index < targets.length) {
          const ip = targets[index++];
          const open = await checkPort(ip, 8009, probeTimeoutMs);
          if (!open) continue;
          foundIps.add(ip);
          await this._probeCastDevice(ip);
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
    };

    this.scanningPromise = (async () => {
      try {
        await runPass();
        if (foundIps.size === 0) {
          // A TV in Wi-Fi power-save can miss the first SYN while ARP warms up;
          // retry once before reporting that no Cast devices exist.
          await new Promise((r) => setTimeout(r, 350));
          await runPass();
        }
        // Drop stale LAN/eureka-only entries that were not seen in this full scan.
        for (const [id, dev] of [...this.devices]) {
          if ((dev.source === "lan" || dev.source === "eureka") && !dev.manual && !foundIps.has(dev.ip)) {
            this.devices.delete(id);
            log(`Cast device went away: ${dev.name} (${dev.ip})`);
          }
        }
        if (!silent) {
          log(`LAN scan finished in ${((Date.now() - started) / 1000).toFixed(1)}s: ${foundIps.size} Cast device(s) found`);
        }
        this._emitDevices();
      } catch (err) {
        log(`LAN scan error: ${err.message}`);
      } finally {
        this.scanning = false;
        this.scanningPromise = null;
        this.emit("scan", { scanning: false, total: targets.length });
      }
      return this.getDevices();
    })();
    return this.scanningPromise;
  }

  async _probeCastDevice(ip) {
    let info = null;
    // Eureka can briefly refuse connections right after the 8009 probe; retry once.
    for (let attempt = 0; attempt < 2 && !info; attempt++) {
      try {
        const res = await fetch(`http://${ip}:8008/setup/eureka_info`, { signal: AbortSignal.timeout(1500) });
        if (res.ok) info = await res.json();
      } catch {
        // Older or locked-down devices may not expose eureka_info; still list the Cast port.
      }
      if (!info && attempt === 0) await new Promise((r) => setTimeout(r, 300));
    }
    if (info) {
      this._upsertDevice({
        id: normalizeId(info.ssdp_udn) || `lan:${ip}:8009`,
        name: friendlyName(info.name || ""),
        model: info.model_name || "",
        firmware: info.cast_build_revision || info.build_version || "",
        ip: info.ip_address || ip,
        port: 8009,
        type: "chromecast",
        source: "eureka",
      });
    } else {
      this._upsertDevice({
        id: `lan:${ip}:8009`,
        name: `Chromecast (${ip})`,
        model: "",
        ip,
        port: 8009,
        type: "chromecast",
        source: "lan",
      });
    }
  }

  addManual(rawIp, { port = 8009, name = "" } = {}) {
    const ip = String(rawIp || "").trim();
    const isIPv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split(".").every((p) => Number(p) <= 255);
    const isHostname = !/^[\d.]+$/.test(ip) && /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(ip);
    if (!isIPv4 && !isHostname) {
      throw new Error("Enter a valid IP address like 192.168.0.50 (or a hostname)");
    }
    const id = `manual:${ip}:${Number(port) || 8009}`;
    const existing = [...this.devices.values()].find((d) => d.ip === ip);
    const device = existing || {
      id,
      name: friendlyName(name) || `Chromecast (${ip})`,
      model: "manual",
      ip,
      port: Number(port) || 8009,
      type: "chromecast",
      manual: true,
      source: "manual",
      lastSeen: Date.now(),
    };
    if (existing && name) existing.name = friendlyName(name);
    this.devices.set(device.id, device);
    this.manualDevices.set(device.id, device);
    log(`Added manual Cast device: ${device.name} (${device.ip})`);
    this._emitDevices();
    // Try to enrich the name via eureka_info in the background.
    this._probeCastDevice(ip).catch(() => {});
    return device;
  }

  getDevices() {
    return [...this.devices.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  _emitDevices() {
    this.emit("devices", this.getDevices());
  }

  async connect(device) {
    await this.disconnect();
    this.receiverVolume = { level: null, muted: false };
    this.muteMode = null;
    this.preMuteLevel = null;
    this.lastAudibleLevel = null;
    this.mediaActive = false;
    this.mediaEnded = false;
    const target = { ...device, port: Number(device.port) || 8009 };
    const client = new Client();
    let settled = false;

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { client.close(); } catch {}
        reject(new Error(`Timed out connecting to ${target.name} at ${target.ip}:${target.port}`));
      }, 8000);

      const onError = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { client.close(); } catch {}
        reject(new Error(err?.message || "Connection error"));
      };
      client.once("error", onError);
      try {
        client.connect(target.ip, () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          client.removeListener("error", onError);
          resolve();
        });
      } catch (err) {
        onError(err);
      }
    }).catch((err) => {
      throw new Error(friendlyConnectError(err, target));
    });

    // PlatformSender never emits "close", so watch the underlying castv2 socket
    // for EOF and treat heartbeat/error events as a lost connection too.
    const rawClient = client.client;
    let lostHandled = false;
    const handleLost = (reason) => {
      if (lostHandled || this.client !== client) return;
      lostHandled = true;
      this.client = null;
      this.player = null;
      this.connectedDevice = null;
      this.mediaActive = false;
      this.mediaEnded = false;
      this.receiverVolume = { level: null, muted: false };
      this.muteMode = null;
      this.pollInFlight = false;
      this._stopPolling();
      log(`Lost Cast connection to ${target.name}: ${reason}`);
      this.emit("disconnected", { ...target, reason: String(reason || "connection lost") });
    };

    client.on("error", (err) => {
      log(`Cast connection error: ${err.message}`);
      this.emit("connection-error", err);
      // During launch (this.client not assigned yet) or after the connection
      // went away, close the socket so pending callbacks settle promptly.
      if (this.client === client) handleLost(err.message);
      try { client.close(); } catch {}
    });
    rawClient?.on("close", () => {
      if (this.client === client) handleLost("connection closed");
    });
    client.on("status", (status) => this._handleReceiverStatus(status));

    const player = await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { client.close(); } catch {}
        reject(new Error(friendlyConnectError(new Error("Launch timed out"), target)));
      }, 12000);
      timer.unref?.();
      const onClose = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(friendlyConnectError(new Error("Connection closed before launch"), target)));
      };
      rawClient?.once("close", onClose);
      const done = (err, p) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rawClient?.removeListener("close", onClose);
        if (err) {
          try { client.close(); } catch {}
          reject(new Error(friendlyConnectError(err, target)));
        } else {
          resolve(p);
        }
      };
      try {
        client.launch(DefaultMediaReceiver, done);
      } catch (err) {
        done(err);
      }
    });

    if (lostHandled) throw new Error(friendlyConnectError(new Error("Connection closed during launch"), target));
    this.client = client;
    this.player = player;
    this.connectedDevice = target;
    this.pollInFlight = false;
    this.pollStartedAt = 0;

    try {
      // Timed-out GET_STATUS polls leave listeners behind in castv2-client; keep
      // Node from warning while the heartbeat watchdog notices a dead receiver.
      player.media?.setMaxListeners?.(60);
      player.setMaxListeners?.(30);
    } catch {}
    player.on("status", (status) => this._handleStatus(status));
    this._startPolling();
    // Grab the TV's master volume state (media status only reports stream volume).
    // Only the level is seeded from GET_STATUS: on some Android TV builds the
    // muted flag in that reply is stale (e.g. true while the TV is idle in
    // standby) and only real-time receiver status broadcasts are authoritative.
    try {
      client.getStatus((err, status) => {
        if (!err && status?.volume) this._handleReceiverStatus(status, { initial: true });
      });
    } catch {}
    log(`Connected to ${target.name} (${target.ip}:${target.port})`);
    return player;
  }

  _handleReceiverStatus(status, { initial = false } = {}) {
    const vol = status?.volume;
    if (!vol || typeof vol !== "object") return;
    let changed = false;
    const hasLevel = vol.level !== undefined && vol.level !== null && Number.isFinite(Number(vol.level));
    const reported = hasLevel ? roundLevel(vol.level) : null;
    const nativeMuted = vol.muted === true;

    if (reported !== null) {
      if (this.muteMode === "emulated" && reported <= 0.004) {
        // Confirmation of our own level-0 mute: keep the pre-mute display level.
      } else {
        // A real (audible) level, or a zero set by someone else: any emulated
        // mute is over. This also catches the TV restoring its own volume.
        this.muteMode = null;
        if (reported > 0.004) this.lastAudibleLevel = reported;
        if (this.receiverVolume.level !== reported) {
          this.receiverVolume.level = reported;
          changed = true;
        }
      }
    }
    if (this.muteMode !== "emulated" && !initial) {
      if (this.receiverVolume.muted !== nativeMuted) {
        this.receiverVolume.muted = nativeMuted;
        changed = true;
      }
      this.muteMode = nativeMuted ? "native" : null;
    }
    if (changed) this.emit("volume", { ...this.receiverVolume });
  }

  _startPolling() {
    this._stopPolling();
    this.pollInFlight = false;
    this.pollStartedAt = 0;
    this.pollTimer = setInterval(() => {
      const player = this.player;
      if (!player) return;
      if (this.pollInFlight) {
        // castv2-client never times out a GET_STATUS request; if one has been
        // stuck for 4 s, give up on it and let the next tick try again.
        if (Date.now() - this.pollStartedAt < 4000) return;
        this.pollInFlight = false;
        this.pollStartedAt = 0;
      }
      this.pollInFlight = true;
      this.pollStartedAt = Date.now();
      try {
        const media = player.media;
        // castv2-client's getStatus overwrites currentSession with the first status
        // entry, which becomes undefined once the receiver ends the media session.
        // Keep the previous session cached so stop/status calls don't crash.
        const prevSession = media?.currentSession;
        player.getStatus((err, status) => {
          if (this.player !== player) return;
          this.pollInFlight = false;
          this.pollStartedAt = 0;
          if (err) return;
          if (status) {
            this._handleStatus(status);
          } else if (media && !media.currentSession && prevSession) {
            media.currentSession = prevSession;
          }
        });
      } catch {
        this.pollInFlight = false;
        this.pollStartedAt = 0;
      }
    }, 1000);
    this.pollTimer.unref?.();
  }

  _stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.pollInFlight = false;
    this.pollStartedAt = 0;
  }

  _handleStatus(status) {
    const s = Array.isArray(status) ? status[0] : status;
    if (!s || typeof s !== "object") return;
    const playerState = s.playerState || "IDLE";
    const idleReason = s.idleReason || null;
    if (playerState === "IDLE" && ["FINISHED", "ERROR", "CANCELLED", "INTERRUPTED"].includes(idleReason)) {
      this.mediaActive = false;
      this.mediaEnded = true;
    } else if (["PLAYING", "PAUSED", "BUFFERING"].includes(playerState)) {
      this.mediaActive = true;
      this.mediaEnded = false;
    }
    const normalized = {
      deviceId: this.connectedDevice?.id || null,
      playerState,
      currentTime: Number(s.currentTime) || 0,
      duration: Number(s.media?.duration) || this.mediaDuration || 0,
      volume: this.receiverVolume.level,
      muted: this.receiverVolume.muted,
      mediaSessionId: s.mediaSessionId ?? null,
      idleReason,
      contentId: s.media?.contentId || null,
      contentType: s.media?.contentType || null,
    };
    this.emit("status", normalized);
  }

  async load(media) {
    if (!this.player) throw new Error("Not connected to a TV");
    this.mediaDuration = Number(media.duration) || 0;
    this.mediaEnded = false;
    this.mediaActive = true;
    const tracks = [];
    const activeTrackIds = [];
    if (media.subtitleUrl) {
      tracks.push({
        trackId: 1,
        type: "TEXT",
        trackContentId: media.subtitleUrl,
        trackContentType: "text/vtt",
        name: media.subtitleName || "Subtitles",
        language: media.subtitleLanguage || "en",
        subtype: "SUBTITLES",
      });
      activeTrackIds.push(1);
    }

    const metadata = {
      type: 0,
      metadataType: 0,
      title: media.title || "Video",
    };
    if (media.thumbnailUrl) metadata.images = [{ url: media.thumbnailUrl }];

    const mediaInfo = {
      contentId: media.url,
      contentType: media.contentType,
      streamType: "BUFFERED",
      metadata,
      tracks,
    };
    if (Number.isFinite(media.duration) && media.duration > 0) mediaInfo.duration = media.duration;
    mediaInfo.textTrackStyle = {
      backgroundColor: "#000000B3",
      foregroundColor: "#FFFFFFFF",
      edgeType: "OUTLINE",
      edgeColor: "#000000FF",
      fontScale: 1.0,
      windowType: "NORMAL",
    };

    const options = {
      autoplay: true,
      activeTrackIds,
      currentTime: Number(media.currentTime) || 0,
    };

    const status = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("TV did not accept the media in time")), 15000);
      this.player.load(mediaInfo, options, (err, status) => {
        clearTimeout(timer);
        if (err) reject(new Error(`TV rejected the media: ${err.message}`));
        else resolve(status);
      });
    });
    if (status) {
      // Seed the media controller's session cache so controls work before the
      // receiver's first unsolicited MEDIA_STATUS broadcast arrives.
      try {
        if (this.player?.media) this.player.media.currentSession = status;
      } catch {}
      this._handleStatus(status);
    }
    return status;
  }

  _call(method, ...args) {
    const player = this.player;
    if (!player) return Promise.reject(new Error("Not connected to a TV"));
    if (player.media && !player.media.currentSession) {
      return Promise.reject(new Error("The video is no longer playing on the TV"));
    }
    // castv2-client request callbacks never fire if the TV drops the reply, so
    // bound every command. STOP clears the session first and must fail fast.
    const ms = method === "stop" ? 3500 : 6000;
    return withCallbackTimeout(
      (done) => player[method](...args, done),
      ms,
      `TV command failed: ${method} timed out`
    ).catch((err) => {
      const msg = err?.message || String(err);
      throw new Error(/^(TV command failed|The video is no longer|Not connected)/.test(msg) ? msg : `TV command failed: ${msg}`);
    });
  }

  play() {
    return this._call("play");
  }

  pause() {
    return this._call("pause");
  }

  seek(seconds) {
    const t = Math.max(0, Number(seconds) || 0);
    return this._call("seek", t);
  }

  stopPlayback() {
    if (!this.player || this.mediaEnded) return Promise.resolve();
    if (this.player.media && !this.player.media.currentSession) return Promise.resolve();
    return this._call("stop").catch(() => {});
  }

  // Receiver SET_VOLUME responses on some Android TV builds are stale; the
  // authoritative value arrives in the receiver's status broadcast.
  // Both setters therefore update state optimistically and ignore the callback body.
  setVolume(level) {
    const client = this.client;
    if (!client) return Promise.reject(new Error("Not connected to a TV"));
    const clamped = roundLevel(level);
    if (clamped > 0.004) {
      this.lastAudibleLevel = clamped;
      this.muteMode = null;
      this.receiverVolume.muted = false;
    } else if (this.muteMode !== "emulated") {
      this.muteMode = null;
    }
    this.receiverVolume.level = clamped;
    this.emit("volume", { ...this.receiverVolume });
    return withCallbackTimeout(
      (done) => client.setVolume({ level: clamped }, done),
      4000,
      "TV did not respond to the volume change"
    ).then(() => undefined);
  }

  setMuted(muted) {
    const client = this.client;
    if (!client) return Promise.reject(new Error("Not connected to a TV"));
    const wantMuted = Boolean(muted);
    if (wantMuted) {
      if (this.receiverVolume.muted) return Promise.resolve();
      const current = this.receiverVolume.level;
      this.preMuteLevel = current !== null && current > 0.004 ? current : (this.lastAudibleLevel ?? 0.35);
      this.muteMode = "emulated";
      this.receiverVolume.muted = true;
      this.emit("volume", { ...this.receiverVolume });
      // Send only `level: 0`: the Cast `muted` flag is unreliable on older TVs.
      return withCallbackTimeout(
        (done) => client.setVolume({ level: 0 }, done),
        4000,
        "TV did not respond to the mute command"
      ).then(() => undefined);
    }
    if (!this.receiverVolume.muted) return Promise.resolve();
    const restore = roundLevel(this.preMuteLevel ?? this.lastAudibleLevel ?? 0.35);
    this.muteMode = null;
    this.receiverVolume.muted = false;
    this.receiverVolume.level = restore;
    this.emit("volume", { ...this.receiverVolume });
    return withCallbackTimeout(
      (done) => client.setVolume({ level: restore, muted: false }, done),
      4000,
      "TV did not respond to the unmute command"
    ).then(() => undefined);
  }

  setActiveTracks(ids) {
    const player = this.player;
    if (!player) return Promise.reject(new Error("Not connected to a TV"));
    if (!player.media?.currentSession) {
      return Promise.reject(new Error("The video is no longer playing on the TV"));
    }
    return withCallbackTimeout(
      (done) => {
        player.media.sessionRequest({ type: "EDIT_TRACKS_INFO", activeTrackIds: ids }, (err, status) => {
          if (err) done(new Error(`Could not change subtitles: ${err.message}`));
          else done(null, status);
        });
      },
      5000,
      "Could not change subtitles: the TV did not respond"
    ).then((status) => {
      if (status) this._handleStatus(status);
      return status;
    });
  }

  async disconnect() {
    this._stopPolling();
    this.pollInFlight = false;
    this.pollStartedAt = 0;
    const client = this.client;
    const player = this.player;
    this.client = null;
    this.player = null;
    this.connectedDevice = null;
    this.mediaActive = false;
    this.mediaEnded = false;
    this.receiverVolume = { level: null, muted: false };
    this.muteMode = null;
    this.preMuteLevel = null;
    this.lastAudibleLevel = null;
    try { player?.removeAllListeners?.(); } catch {}
    try { client?.removeAllListeners?.(); } catch {}
    if (client) {
      try { client.close(); } catch {}
    }
  }

  shutdown() {
    this._stopPolling();
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    try { this.player?.stop?.(); } catch {}
    this.disconnect();
    this._stopBrowser();
  }
}
