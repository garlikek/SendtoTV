import { networkInterfaces } from "node:os";
import { isPrivateIpv4, log } from "./util.js";

const VIRTUAL_IFACE = /^(lo|utun|awdl|llw|bridge|docker|veth|vmnet|vboxnet|tun|tap|zt|tailscale)/i;

function pickInterface() {
  const candidates = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const addr of addrs || []) {
      const family = typeof addr.family === "string" ? addr.family : addr.family === 4 ? "IPv4" : "IPv6";
      if (family !== "IPv4" || addr.internal) continue;
      const ip = addr.address;
      let score = 0;
      if (isPrivateIpv4(ip) && !ip.startsWith("169.254.")) score += 10;
      if (/^(en|eth|wlan|wi-?fi)/i.test(name)) score += 5;
      if (VIRTUAL_IFACE.test(name)) score -= 15;
      if (ip.startsWith("172.17.")) score -= 10; // docker default bridge
      candidates.push({ name, ip, netmask: addr.netmask || "255.255.255.0", score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

/**
 * Pick the LAN IPv4 address most likely reachable by a TV on the same Wi-Fi/LAN.
 * Chromecast/DLNA receivers fetch media from this address, so loopback will not do.
 */
export function getLanIp() {
  const chosen = pickInterface();
  if (chosen) {
    if (chosen.score < 10) {
      log(`Warning: no private LAN IPv4 found; using ${chosen.ip} (${chosen.name})`);
    }
    return chosen.ip;
  }
  log("Warning: no non-loopback IPv4 found; falling back to 127.0.0.1 (TVs will not be able to fetch media)");
  return "127.0.0.1";
}

export function localUrl(port, lanIp) {
  return `http://${lanIp || getLanIp()}:${port}`;
}

function ipToInt(ip) {
  return ip.split(".").reduce((acc, n) => ((acc << 8) | (Number(n) & 255)) >>> 0, 0) >>> 0;
}

function intToIp(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

/**
 * List candidate host addresses on the local subnet (capped to 1022 hosts).
 * Used to find Cast TVs by their 8008/8009 ports when mDNS is unavailable.
 */
export function getSubnetTargets() {
  const chosen = pickInterface();
  if (!chosen) return [];
  const ipInt = ipToInt(chosen.ip);
  let maskInt = ipToInt(chosen.netmask);
  if (!maskInt) maskInt = 0xffffff00;
  let size = (~maskInt >>> 0);
  if (!size || size > 1023) {
    // Larger than a /22 or non-standard mask: just scan the local /24.
    maskInt = 0xffffff00;
    size = 255;
  }
  const network = (ipInt & maskInt) >>> 0;
  const broadcast = (network | (~maskInt >>> 0)) >>> 0;
  const targets = [];
  for (let n = network + 1; n < broadcast; n++) {
    if (n === ipInt) continue;
    targets.push(intToIp(n));
  }
  return targets;
}
