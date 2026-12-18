/* SendtoTV — local cast studio UI */

const ICONS = {
  film: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  tv: '<rect x="2.5" y="4" width="19" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
  cast: '<path d="M3 18v2h2a2 2 0 0 0-2-2ZM3 13v2.5a4.5 4.5 0 0 1 4.5 4.5H10a7 7 0 0 0-7-7ZM3 8v2.5A9.5 9.5 0 0 1 12.5 20H15A12 12 0 0 0 3 8Z" fill="currentColor" stroke="none"/><path d="M6 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  play: '<path d="M7.5 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8a1 1 0 0 0-1.5.86Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  volume: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4Z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11"/>',
  volumeMute: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  cc: '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="M10.5 10.2a2.4 2.4 0 0 0-4 1.8 2.4 2.4 0 0 0 4 1.8M17.5 10.2a2.4 2.4 0 0 0-4 1.8 2.4 2.4 0 0 0 4 1.8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2"/>',
  warning: '<path d="M12 3.5 2.8 19.2a1 1 0 0 0 .87 1.5h16.66a1 1 0 0 0 .87-1.5L12 3.5Z"/><path d="M12 9.5v4.5M12 17.2v.2"/>',
  ccBurned: '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="M8 11.5h4M14 11.5h2M8 15h8"/>',
  back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
}

function numIcon(direction, label) {
  // Circular arrow with 10 / 30 in the middle
  const arrow =
    direction === "back"
      ? '<path d="M4.5 11a8 8 0 1 1 1.7 6.2"/><path d="M4.5 6.5V11h4.5"/>'
      : '<path d="M19.5 11a8 8 0 1 0-1.7 6.2"/><path d="M19.5 6.5V11H15"/>';
  return `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${arrow}<text x="12" y="15.1" text-anchor="middle" font-size="7" font-weight="750" font-family="ui-sans-serif, system-ui" fill="currentColor" stroke="none">${label}</text></svg>`;
}

function hydrateIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach((el) => {
    if (el.dataset.iconHydrated === "1") return;
    const name = el.dataset.icon;
    if (!ICONS[name]) return;
    el.innerHTML = icon(name);
    el.dataset.iconHydrated = "1";
  });
}

/* ------------------------------------------------------------------ */
/* Icons that need custom rendering                                    */
/* ------------------------------------------------------------------ */
function setStaticIcons() {
  document.querySelectorAll("#pb-back30, #pb-back10, #pb-fwd10, #pb-fwd30").forEach((btn) => {
    const icons = {
      "pb-back30": numIcon("back", "30"),
      "pb-back10": numIcon("back", "10"),
      "pb-fwd10": numIcon("fwd", "10"),
      "pb-fwd30": numIcon("fwd", "30"),
    };
    btn.innerHTML = icons[btn.id];
  });
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function prettyTitle(entryOrName) {
  const raw = typeof entryOrName === "string" ? entryOrName : entryOrName.base || entryOrName.name || "";
  const noExt = raw.replace(/\.[a-z0-9]{2,4}$/i, "");
  const cleaned = noExt.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || raw;
}

function formatDate(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const opts = sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
  return d.toLocaleDateString(undefined, opts);
}

function setImg(img, url) {
  if (!url) {
    img.removeAttribute("src");
    img.classList.add("failed");
    return;
  }
  if (img.dataset.url === url) return;
  img.dataset.url = url;
  img.classList.remove("failed");
  img.onload = () => img.classList.remove("failed");
  img.onerror = () => img.classList.add("failed");
  img.src = url;
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */
const ACTIVE_STATUSES = new Set(["preparing", "connecting", "loading", "playing", "paused", "buffering"]);

const client = {
  server: { lanIp: "", port: 0, baseUrl: "" },
  health: null,
  config: null,
  configPath: "",
  library: { items: [], total: 0 },
  libraryLoading: false,
  libraryError: null,
  selectedId: null,
  details: null,
  detailsLoading: false,
  selectedAudio: 0,
  selectedSubtitleId: "",
  selectedSubMode: "off",
  lastSubMode: "soft",
  selectedDeviceId: localStorage.getItem("sendtotv.deviceId") || null,
  devices: [],
  scanning: true,
  state: idleState(),
  ws: null,
  wsConnected: false,
  searchQuery: "",
  castingRequest: false,
  castingMediaId: null,
  pickingFile: false,
  lastErrorToast: "",
  isSeeking: false,
  seekPreview: 0,
  isVolumeDragging: false,
  volumeTimer: null,
  settingsDraft: null,
  settingsSaving: false,
  modalStack: [],
  didInitialSelect: false,
};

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

function selectedDevice() {
  return client.devices.find((d) => d.id === client.selectedDeviceId) || null;
}

function currentState() {
  return client.state;
}

function isCastingThisMedia(mediaId) {
  const s = client.state;
  return Boolean(mediaId && s.media?.id === mediaId && [...ACTIVE_STATUSES, "ended", "error"].includes(s.status));
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
init();

async function init() {
  hydrateIcons();
  setStaticIcons();
  bindEvents();
  renderPlayer();

  // Initial HTTP fetches (WS will also push updates).
  const results = await Promise.allSettled([
    api("/api/health"),
    api("/api/config"),
    api("/api/state"),
    api("/api/library"),
  ]);
  const [healthRes, configRes, stateRes, libraryRes] = results;

  if (healthRes.status === "fulfilled") {
    client.health = healthRes.value;
    if (healthRes.value.server) client.server = healthRes.value.server;
  } else {
    toast("Could not reach the SendtoTV server.", "error");
  }
  if (configRes.status === "fulfilled") {
    client.config = configRes.value.config;
    client.configPath = configRes.value.configPath || "";
  }
  if (stateRes.status === "fulfilled") {
    client.devices = stateRes.value.devices || [];
    client.scanning = Boolean(stateRes.value.scanning);
    if (stateRes.value.server) client.server = stateRes.value.server;
    applyState(stateRes.value.state || idleState(), { initial: true });
    ensureDeviceSelection();
  }
  if (libraryRes.status === "fulfilled") {
    client.library = libraryRes.value;
    client.lastScan = libraryRes.value.lastScan || null;
  } else {
    client.libraryError = libraryRes.reason?.message || "Could not load library";
  }

  renderServerFacts();
  renderDevices();
  renderLibrary();
  renderHero();

  connectWS();

  if (!client.library.items.length && !client.libraryLoading) {
    // Library scan may still be running on the server; refresh once shortly.
    setTimeout(refreshLibrary, 1200);
  } else if (client.library.items.length && !client.didInitialSelect) {
    client.didInitialSelect = true;
    selectMedia(client.library.items[0].id, { scroll: false });
  }
}

/* ------------------------------------------------------------------ */
/* WebSocket                                                           */
/* ------------------------------------------------------------------ */
function connectWS() {
  try {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    client.ws = ws;
    ws.onopen = () => {
      client.wsConnected = true;
    };
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || !msg.type) return;
      if (msg.type === "state") {
        applyState(msg.data || idleState());
      } else if (msg.type === "devices") {
        client.devices = msg.data || [];
        ensureDeviceSelection();
        renderDevices();
        renderHeroCastState();
      } else if (msg.type === "scan") {
        client.scanning = Boolean(msg.data?.scanning);
        renderScanStatus();
        renderDevices();
      } else if (msg.type === "library") {
        if (!client.searchQuery && msg.data && Array.isArray(msg.data.items)) {
          const wasEmpty = !client.library.items.length;
          client.library = msg.data;
          renderLibrary();
          if (wasEmpty && client.library.items.length && !client.didInitialSelect && !client.selectedId) {
            client.didInitialSelect = true;
            selectMedia(client.library.items[0].id, { scroll: false });
          }
        }
      }
    };
    ws.onclose = () => {
      client.wsConnected = false;
      setTimeout(connectWS, 1500);
    };
    ws.onerror = () => {
      try { ws.close(); } catch {}
    };
  } catch {
    setTimeout(connectWS, 2000);
  }
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */
function bindEvents() {
  // Sidebar nav
  $("#nav-library").addEventListener("click", () => {
    setActiveNav("library");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#nav-devices").addEventListener("click", () => openDeviceModal());
  $("#nav-settings").addEventListener("click", () => openSettingsModal());
  $("#side-device").addEventListener("click", () => openDeviceModal());
  $("#side-device").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openDeviceModal();
    }
  });

  // Topbar
  $("#search-input").addEventListener("input", (e) => {
    const value = e.target.value;
    client.searchQuery = value;
    $("#search-clear").hidden = !value;
    clearTimeout(client.searchTimer);
    client.searchTimer = setTimeout(() => refreshLibrary(value), 160);
    if (!value) refreshLibrary("");
  });
  $("#search-clear").addEventListener("click", () => {
    const input = $("#search-input");
    input.value = "";
    client.searchQuery = "";
    $("#search-clear").hidden = true;
    refreshLibrary("");
    input.focus();
  });
  $("#rescan-library").addEventListener("click", rescanLibrary);
  $("#device-pill").addEventListener("click", () => openDeviceModal());

  // Hero
  $("#empty-add-folder").addEventListener("click", () => openSettingsModal());
  // Native macOS Finder file browser — lets you cast anything on any disk.
  $("#open-file-btn").addEventListener("click", pickFileFromMac);
  $("#empty-open-file").addEventListener("click", pickFileFromMac);
  $("#library-empty-browse").addEventListener("click", pickFileFromMac);
  $("#library-empty-btn").addEventListener("click", () => {
    if (client.searchQuery) {
      $("#search-input").value = "";
      client.searchQuery = "";
      $("#search-clear").hidden = true;
      refreshLibrary("");
    } else {
      openSettingsModal();
    }
  });
  $("#audio-select").addEventListener("change", (e) => {
    client.selectedAudio = Number(e.target.value) || 0;
    renderSubtitleControls();
    renderPlan();
    renderHeroCastState();
  });
  $("#subtitle-select").addEventListener("change", (e) => {
    const id = e.target.value;
    client.selectedSubtitleId = id;
    if (!id) {
      client.selectedSubMode = "off";
    } else {
      const track = findSubtitle(id);
      if (track && !track.textBased) client.selectedSubMode = "burn";
      else client.selectedSubMode = client.lastSubMode === "burn" ? "burn" : "soft";
    }
    renderSubtitleControls();
    renderPlan();
    renderHeroCastState();
  });
  $("#submode-seg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn || btn.disabled) return;
    client.selectedSubMode = btn.dataset.mode;
    client.lastSubMode = btn.dataset.mode;
    renderSubtitleControls();
    renderPlan();
    renderHeroCastState();
  });
  $("#cast-btn").addEventListener("click", castSelected);

  // Player bar
  $("#pb-toggle").addEventListener("click", () => {
    const s = currentState();
    if (s.status === "ended") {
      recastCurrent();
      return;
    }
    if (s.status === "error" || s.status === "idle") return;
    control("toggle");
  });
  $("#pb-back30").addEventListener("click", () => control("skip", -30));
  $("#pb-back10").addEventListener("click", () => control("skip", -10));
  $("#pb-fwd10").addEventListener("click", () => control("skip", 10));
  $("#pb-fwd30").addEventListener("click", () => control("skip", 30));
  $("#pb-stop").addEventListener("click", stopCasting);
  $("#pb-cc").addEventListener("click", () => {
    const s = currentState();
    if (!s.softSubtitles) return;
    control("subtitles", !s.activeSubtitles);
  });
  $("#pb-mute").addEventListener("click", () => {
    const s = currentState();
    control("mute", !s.muted);
  });

  const seek = $("#pb-seek");
  seek.addEventListener("input", () => {
    client.isSeeking = true;
    client.seekPreview = Number(seek.value) || 0;
    renderSeekUI(client.seekPreview);
  });
  seek.addEventListener("change", () => {
    const value = Number(seek.value) || 0;
    client.isSeeking = false;
    control("seek", value);
  });

  const volume = $("#pb-volume");
  volume.addEventListener("input", () => {
    client.isVolumeDragging = true;
    const v = Number(volume.value) || 0;
    volume.style.setProperty("--fill", `${Math.round(v * 100)}%`);
    $("#pb-mute-icon").innerHTML = icon(v <= 0.001 ? "volumeMute" : "volume");
    clearTimeout(client.volumeTimer);
    client.volumeTimer = setTimeout(() => {
      if (client.wsConnected) control("volume", v);
    }, 120);
  });
  volume.addEventListener("change", () => {
    client.isVolumeDragging = false;
    const v = Number(volume.value) || 0;
    control("volume", v);
  });

  // Device modal
  $("#device-rescan").addEventListener("click", rescanDevices);
  $("#manual-add-btn").addEventListener("click", addManualDevice);
  $("#manual-ip").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addManualDevice();
  });
  $("#manual-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addManualDevice();
  });

  // Settings modal
  $("#pick-folder-btn").addEventListener("click", pickFolder);
  $("#add-folder-btn").addEventListener("click", addFolderFromInput);
  $("#new-folder-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addFolderFromInput();
    }
  });
  $("#setting-stereo").addEventListener("change", (e) => {
    if (client.settingsDraft) client.settingsDraft.forceStereo = e.target.checked;
  });
  $("#setting-maxheight").addEventListener("change", (e) => {
    if (client.settingsDraft) client.settingsDraft.maxHeight = Number(e.target.value);
  });
  $("#setting-encoder").addEventListener("change", (e) => {
    if (client.settingsDraft) client.settingsDraft.encoder = e.target.value;
  });
  $("#save-settings-btn").addEventListener("click", saveSettings);

  // Modal close buttons / backdrop
  $$("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  $$(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("mousedown", (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });
  document.addEventListener("keydown", (e) => {
    // Cmd+O (macOS) / Ctrl+O opens the native Finder file browser.
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && String(e.key || "").toLowerCase() === "o") {
      e.preventDefault();
      pickFileFromMac();
      return;
    }
    if (e.key === "Escape" && client.modalStack.length) {
      closeModal(client.modalStack[client.modalStack.length - 1]);
    }
    // Space toggles playback when not typing
    if (e.code === "Space" && !isTypingTarget(e.target) && client.modalStack.length === 0) {
      const s = currentState();
      if (["playing", "paused"].includes(s.status) && !e.repeat) {
        e.preventDefault();
        control("toggle");
      }
    }
  });
}

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function setActiveNav(name) {
  $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.nav === name));
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */
function toast(message, type = "info", timeoutMs) {
  const root = $("#toasts");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  const iconName = type === "error" ? "warning" : type === "success" ? "check" : "info";
  el.innerHTML = `<span class="toast-icon">${icon(iconName)}</span><span>${escapeHtml(message)}</span>`;
  const remove = () => {
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    el.style.transition = "opacity .18s ease, transform .18s ease";
    setTimeout(() => el.remove(), 200);
  };
  el.addEventListener("click", remove);
  root.appendChild(el);
  const life = timeoutMs ?? (type === "error" ? 6500 : 3600);
  setTimeout(remove, life);
}

/* ------------------------------------------------------------------ */
/* State from server                                                   */
/* ------------------------------------------------------------------ */
function applyState(next, { initial = false } = {}) {
  const prev = client.state;
  client.state = { ...idleState(), ...(next || {}) };

  if (client.castingRequest && ACTIVE_STATUSES.has(client.state.status) && client.state.media?.id === client.castingMediaId) {
    client.castingRequest = false;
    client.castingMediaId = null;
  }

  if (client.state.status === "error" && client.state.error && client.state.error !== client.lastErrorToast) {
    client.lastErrorToast = client.state.error;
    toast(client.state.error, "error");
  }
  if (client.state.status === "playing") {
    client.lastErrorToast = "";
  }

  renderPlayer();
  renderHeroCastState();

  // Update "now playing" badges in the grid without rebuilding cards.
  updateNowBadges();

  if (!initial && prev.status !== client.state.status) {
    if (client.state.status === "idle") client.lastErrorToast = "";
  }
}

function ensureDeviceSelection() {
  const exists = client.devices.some((d) => d.id === client.selectedDeviceId);
  if (!exists && client.devices.length > 0) {
    // Prefer a device that matches a remembered name, otherwise the first one.
    client.selectedDeviceId = client.devices[0].id;
    localStorage.setItem("sendtotv.deviceId", client.selectedDeviceId);
  }
}

/* ------------------------------------------------------------------ */
/* Library                                                             */
/* ------------------------------------------------------------------ */
async function refreshLibrary(q = client.searchQuery) {
  if (!client.library.items.length) {
    client.libraryLoading = true;
    renderLibrary();
  }
  try {
    const data = await api(`/api/library?q=${encodeURIComponent(q || "")}&limit=300`);
    if ((q || "") !== client.searchQuery) return; // stale response
    client.library = data;
    client.libraryError = null;
  } catch (err) {
    client.libraryError = err.message;
  } finally {
    client.libraryLoading = false;
    renderLibrary();
    if (!client.selectedId && client.library.items.length && !client.searchQuery) {
      client.didInitialSelect = true;
      selectMedia(client.library.items[0].id, { scroll: false });
    }
  }
}

async function rescanLibrary() {
  const btn = $("#rescan-library");
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const data = await api("/api/library/rescan", { method: "POST", body: {} });
    client.library = data;
    client.libraryError = null;
    renderLibrary();
    toast(`Library rescanned — ${data.total} video${data.total === 1 ? "" : "s"} found`, "success");
    if (client.selectedId && !data.items.some((i) => i.id === client.selectedId) && !client.searchQuery) {
      // Current selection may still exist beyond the first page; probe by id.
      try {
        await api(`/api/media/${client.selectedId}`);
      } catch {
        client.selectedId = null;
        client.details = null;
        if (data.items.length) selectMedia(data.items[0].id, { scroll: false });
        else renderHero();
      }
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function renderLibrary() {
  const grid = $("#video-grid");
  const empty = $("#library-empty");
  const count = $("#library-count");
  const subtitle = $("#library-subtitle");
  const items = client.library.items || [];

  count.textContent = `${client.library.total ?? items.length} video${(client.library.total ?? items.length) === 1 ? "" : "s"}`;
  subtitle.textContent = client.searchQuery
    ? `Search results for “${client.searchQuery}”`
    : `Recently added first${client.config?.mediaDirs ? ` · ${client.config.mediaDirs.length} folder${client.config.mediaDirs.length === 1 ? "" : "s"}` : ""}`;

  if (client.libraryLoading && !items.length) {
    empty.hidden = true;
    grid.innerHTML = Array.from({ length: 8 })
      .map(
        () => `<div class="card" aria-hidden="true">
          <div class="card-thumb"><div class="skeleton" style="position:absolute;inset:0;border-radius:0"></div></div>
          <div class="card-info"><div class="skeleton line w70"></div><div class="skeleton line w40" style="height:11px"></div></div>
        </div>`
      )
      .join("");
    return;
  }

  if (!items.length) {
    grid.innerHTML = "";
    empty.hidden = false;
    const title = $("#library-empty-title");
    const text = $("#library-empty-text");
    const btn = $("#library-empty-btn");
    if (client.libraryError) {
      title.textContent = "Could not load your library";
      text.textContent = client.libraryError;
      btn.innerHTML = `${icon("refresh")} Try again`;
    } else if (client.searchQuery) {
      title.textContent = "No matching videos";
      text.textContent = `Nothing in your library matches “${client.searchQuery}”. Use Open file… to browse anywhere on your Mac.`;
      btn.innerHTML = `${icon("close")} Clear search`;
    } else {
      title.textContent = "No videos found";
      text.textContent = "Add a folder with your downloaded .mp4 or .mkv files in Settings, then rescan — or use Open file… to browse anywhere on your Mac.";
      btn.innerHTML = `${icon("sliders")} Open settings`;
    }
    return;
  }

  empty.hidden = true;
  const frag = document.createDocumentFragment();
  for (const item of items) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.dataset.id = item.id;
    if (item.id === client.selectedId) card.classList.add("selected");

    const nowBadge = isActiveStatusForMedia(item.id)
      ? `<span class="card-now"><span class="eq"><i></i><i></i><i></i></span> On TV</span>`
      : "";
    const dur = item.duration ? `<span class="thumb-duration">${formatDuration(item.duration)}</span>` : "";
    const metaBits = [formatBytes(item.size), formatDate(item.mtimeMs)].filter(Boolean);

    card.innerHTML = `
      <div class="card-thumb">
        <div class="thumb-fallback">${icon("film")}</div>
        <img loading="lazy" alt="" />
        <span class="thumb-ext">${escapeHtml(item.ext || "")}</span>
        ${dur}
        <span class="thumb-play"><span>${icon("play")}</span></span>
        ${nowBadge}
      </div>
      <div class="card-info">
        <div class="card-title">${escapeHtml(prettyTitle(item))}</div>
        <div class="card-meta">${escapeHtml(metaBits.join(" · "))}</div>
      </div>`;

    const img = card.querySelector("img");
    img.addEventListener("error", () => img.classList.add("failed"));
    img.src = `/api/thumbnail/${encodeURIComponent(item.id)}`;
    card.addEventListener("click", () => selectMedia(item.id, { scroll: true }));
    frag.appendChild(card);
  }
  grid.replaceChildren(frag);
}

function renderLibrarySelection() {
  $$("#video-grid .card").forEach((card) => {
    card.classList.toggle("selected", card.dataset.id === client.selectedId);
  });
}

function isActiveStatusForMedia(mediaId) {
  const s = client.state;
  return Boolean(mediaId && s.media?.id === mediaId && ACTIVE_STATUSES.has(s.status));
}

function updateNowBadges() {
  $$("#video-grid .card").forEach((card) => {
    const active = isActiveStatusForMedia(card.dataset.id);
    const existing = card.querySelector(".card-now");
    if (active && !existing) {
      const badge = document.createElement("span");
      badge.className = "card-now";
      badge.innerHTML = `<span class="eq"><i></i><i></i><i></i></span> On TV`;
      card.querySelector(".card-thumb")?.appendChild(badge);
    } else if (!active && existing) {
      existing.remove();
    }
  });
}

async function selectMedia(id, { scroll = false } = {}) {
  if (!id) return;
  client.selectedId = id;
  client.details = null;
  client.detailsLoading = true;
  client.selectedAudio = 0;
  client.selectedSubtitleId = "";
  client.selectedSubMode = "off";
  client.lastSubMode = "soft";
  renderLibrarySelection();
  renderHero();
  if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });

  try {
    const d = await api(`/api/media/${encodeURIComponent(id)}`);
    if (client.selectedId !== id) return; // selection changed meanwhile
    client.details = d;
    if (d.audioTracks?.length) client.selectedAudio = d.audioTracks[0].relIndex;
    // Update cached duration/resolution in the library list so cards fill in.
    const entry = client.library.items.find((i) => i.id === id);
    if (entry) {
      entry.duration = d.probe.container.durationSec || entry.duration;
      entry.width = d.probe.video.width || entry.width;
      entry.height = d.probe.video.height || entry.height;
      const cardThumb = document.querySelector(`#video-grid .card[data-id="${CSS.escape(id)}"] .card-thumb`);
      if (cardThumb && entry.duration && !cardThumb.querySelector(".thumb-duration")) {
        const badge = document.createElement("span");
        badge.className = "thumb-duration";
        badge.textContent = formatDuration(entry.duration);
        cardThumb.appendChild(badge);
      }
    }
  } catch (err) {
    if (client.selectedId === id) {
      client.details = null;
      toast(err.message, "error");
    }
  } finally {
    if (client.selectedId === id) {
      client.detailsLoading = false;
      renderHero();
    }
  }
}

function findSubtitle(id) {
  return client.details?.subtitles?.find((s) => s.id === id) || null;
}

function renderHero() {
  const loading = $("#hero-loading");
  const empty = $("#hero-empty");
  const content = $("#hero-content");
  const hero = $("#hero");

  if (!client.details) {
    if (client.detailsLoading && client.selectedId) {
      loading.hidden = false;
      empty.hidden = true;
      content.hidden = true;
      return;
    }
    loading.hidden = true;
    content.hidden = true;
    empty.hidden = false;
    return;
  }

  const d = client.details;
  const entry = d.entry;
  const probe = d.probe;
  const video = probe.video;
  const selectedAudioTrack = probe.audio.find((a) => a.relIndex === client.selectedAudio) || probe.audio[0] || null;

  loading.hidden = true;
  empty.hidden = true;
  content.hidden = false;
  hero.setAttribute("aria-busy", "false");

  // Thumbnail + title
  const heroImg = $("#hero-img");
  setImg(heroImg, `/api/thumbnail/${encodeURIComponent(entry.id)}`);
  $("#hero-duration").textContent = formatDuration(probe.container.durationSec);
  $("#hero-duration").hidden = !probe.container.durationSec;
  $("#hero-title").textContent = prettyTitle(entry);
  $("#hero-path").textContent = entry.dir || entry.path || "";
  $("#hero-path").title = entry.path || "";
  $("#hero-eyebrow").textContent = `Selected · ${entry.ext.toUpperCase()}`;

  // Meta chips
  const meta = [];
  meta.push(`<span class="chip accent">${escapeHtml((video.codec || "video").toUpperCase())}${video.profile ? ` ${escapeHtml(video.profile)}` : ""}</span>`);
  if (video.width && video.height) meta.push(`<span class="chip">${video.width}×${video.height}</span>`);
  if (selectedAudioTrack) {
    meta.push(`<span class="chip ${selectedAudioTrack.channels > 2 ? "warn" : ""}">${escapeHtml(selectedAudioTrack.codec.toUpperCase())}${selectedAudioTrack.channels ? ` ${selectedAudioTrack.channels}ch` : ""}</span>`);
  } else {
    meta.push(`<span class="chip">No audio</span>`);
  }
  if (probe.container.durationSec) meta.push(`<span class="chip">${formatDuration(probe.container.durationSec)}</span>`);
  if (entry.size) meta.push(`<span class="chip">${formatBytes(entry.size)}</span>`);
  if (d.subtitles.length) meta.push(`<span class="chip blue">${d.subtitles.length} subtitle${d.subtitles.length === 1 ? "" : "s"}</span>`);
  if (probe.container.directMp4) meta.push(`<span class="chip good">MP4</span>`);
  else meta.push(`<span class="chip">${escapeHtml(entry.ext.toUpperCase())}</span>`);
  $("#hero-meta").innerHTML = meta.join("");

  // Audio select
  const audioField = $("#audio-field");
  const audioSelect = $("#audio-select");
  if (d.audioTracks.length > 1) {
    audioField.hidden = false;
    audioSelect.innerHTML = d.audioTracks
      .map((a) => `<option value="${a.relIndex}">${escapeHtml(a.label)}</option>`)
      .join("");
    audioSelect.value = String(client.selectedAudio);
  } else {
    audioField.hidden = true;
    audioSelect.innerHTML = d.audioTracks.length
      ? `<option value="${d.audioTracks[0].relIndex}">${escapeHtml(d.audioTracks[0].label)}</option>`
      : `<option value="0">No audio track</option>`;
    if (d.audioTracks.length) client.selectedAudio = d.audioTracks[0].relIndex;
  }

  // Subtitle select
  const subSelect = $("#subtitle-select");
  const options = [`<option value="">Off</option>`];
  for (const s of d.subtitles) {
    options.push(`<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`);
  }
  subSelect.innerHTML = options.join("");
  subSelect.value = client.selectedSubtitleId || "";
  if (client.selectedSubtitleId && !d.subtitles.some((s) => s.id === client.selectedSubtitleId)) {
    client.selectedSubtitleId = "";
    client.selectedSubMode = "off";
    subSelect.value = "";
  }

  renderSubtitleControls();
  renderPlan();
  renderHeroCastState();
}

function burnInSupported() {
  const caps = client.health?.tools?.capabilities;
  if (!caps) return true; // capability unknown (older server); the server will validate
  return Boolean(caps.subtitlesFilter || caps.assFilter);
}

function renderSubtitleControls() {
  if (!client.details) return;
  const track = findSubtitle(client.selectedSubtitleId);
  const field = $("#submode-field");
  const hint = $("#subtitle-hint");
  const softBtn = $("#submode-soft");
  const burnBtn = $("#submode-burn");

  if (!track) {
    field.hidden = true;
    hint.hidden = true;
    return;
  }
  field.hidden = false;
  hint.hidden = false;

  const softAllowed = Boolean(track.textBased);
  const burnAllowed = burnInSupported();
  if (!softAllowed) client.selectedSubMode = "burn";
  // Without libass the server cannot burn text subtitles in; fall back to soft.
  if (!burnAllowed && softAllowed && client.selectedSubMode === "burn") client.selectedSubMode = "soft";
  softBtn.disabled = !softAllowed;
  burnBtn.disabled = !burnAllowed;
  burnBtn.title = burnAllowed ? "" : "This Mac's FFmpeg build has no libass subtitles filter. Install a full FFmpeg build to enable burn-in.";
  softBtn.classList.toggle("active", client.selectedSubMode === "soft");
  burnBtn.classList.toggle("active", client.selectedSubMode === "burn");

  if (!burnAllowed) {
    hint.textContent = softAllowed
      ? "Burn in is unavailable: this Mac's FFmpeg build has no libass (subtitles filter). Soft subtitles work, or install a full FFmpeg build to enable burn-in."
      : "Image-based subtitles need burn-in, but this Mac's FFmpeg build has no libass (subtitles filter). Install a full FFmpeg build to enable it.";
  } else if (client.selectedSubMode === "burn") {
    hint.textContent = softAllowed
      ? "Burn in draws the subtitles into the video itself — the most reliable option, and it needs transcoding."
      : "Image-based subtitles (PGS/DVD) must be burned in. This needs transcoding.";
  } else {
    hint.textContent = "Soft subtitles are sent as a separate WebVTT track. You can toggle them while playing with the CC button.";
  }
}

function renderPlan() {
  if (!client.details) return;
  const d = client.details;
  const mode = client.selectedSubMode === "burn" && client.selectedSubtitleId ? "burn" : "normal";
  const plan = d.plans?.[client.selectedAudio]?.[mode] || d.plans?.[0]?.normal || d.plans?.[0]?.burn;
  if (!plan) return;
  const badge = $("#plan-badge");
  badge.className = `plan-badge ${plan.mode}`;
  badge.textContent = plan.mode === "direct" ? "Direct play" : plan.mode === "remux" ? "Quick remux" : "Transcode";
  $("#plan-summary").textContent = plan.summary;
  const reasons = plan.mode === "direct" ? plan.reasons.slice(1) : plan.reasons;
  $("#plan-reasons").innerHTML = reasons
    .slice(0, 5)
    .map((r) => `<span class="plan-reason">${escapeHtml(r)}</span>`)
    .join("");
}

function renderHeroCastState() {
  if (!client.details) return;
  const s = client.state;
  const device = selectedDevice();
  const btn = $("#cast-btn");
  const label = $("#cast-btn-label");
  const note = $("#cast-note");
  const sameMedia = s.media?.id === client.selectedId;

  btn.classList.remove("playing");
  let disabled = false;
  let text = "Cast";

  if (client.castingRequest && client.castingMediaId === client.selectedId) {
    disabled = true;
    text = "Starting…";
  } else if (sameMedia && ["preparing", "connecting", "loading"].includes(s.status)) {
    disabled = true;
    text = s.status === "preparing" ? "Preparing…" : s.status === "connecting" ? "Connecting…" : "Sending…";
  } else if (!device) {
    text = "Choose a TV";
  } else if (sameMedia && ["playing", "paused", "buffering"].includes(s.status)) {
    text = `Restart on ${device.name}`;
    btn.classList.add("playing");
  } else if (sameMedia && s.status === "ended") {
    text = `Play again on ${device.name}`;
  } else {
    text = `Cast to ${device.name}`;
  }

  btn.disabled = disabled;
  label.textContent = text;
  btn.title = disabled ? "" : sameMedia && ["playing", "paused", "buffering"].includes(s.status)
    ? "Starts this video again from the beginning with the current audio and subtitle settings"
    : "Start casting on the selected TV";

  if (sameMedia && ["playing", "paused", "buffering"].includes(s.status)) {
    note.textContent = `Use the player bar below to pause, seek and control volume.`;
  } else if (sameMedia && s.status === "preparing") {
    note.textContent = s.stage || "Preparing the video for your TV…";
  } else if (sameMedia && s.status === "error" && s.error) {
    note.textContent = s.error;
  } else if (!device) {
    note.textContent = client.scanning ? "Scanning your Wi-Fi for TVs…" : "No TV selected — click to scan or add one by IP.";
  } else {
    note.textContent = `${device.model ? device.model + " · " : ""}${device.ip} · media is streamed directly from this Mac`;
  }
}

async function castSelected() {
  const device = selectedDevice();
  if (!device) {
    openDeviceModal();
    return;
  }
  if (!client.selectedId || !client.details || client.castingRequest) return;
  const subTrack = findSubtitle(client.selectedSubtitleId);
  if (subTrack && client.selectedSubMode === "burn" && !burnInSupported()) {
    toast("Subtitle burn-in isn't available: this FFmpeg build lacks the libass subtitles filter. Use Soft subtitles, or install a full FFmpeg build.", "error");
    return;
  }
  client.castingRequest = true;
  client.castingMediaId = client.selectedId;
  client.lastErrorToast = "";
  renderHeroCastState();
  try {
    const result = await api("/api/cast", {
      method: "POST",
      body: {
        mediaId: client.selectedId,
        deviceId: device.id,
        subtitleId: client.selectedSubtitleId || null,
        subtitleMode: client.selectedSubtitleId ? client.selectedSubMode : "off",
        audioRelIndex: client.selectedAudio,
      },
    });
    if (!result.ok && !result.cancelled) {
      toast(result.error || "Could not start casting", "error");
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    client.castingRequest = false;
    client.castingMediaId = null;
    renderHeroCastState();
  }
}

async function recastCurrent() {
  const s = currentState();
  if (!s.media || !s.device) return;
  let subtitleId = null;
  let subtitleMode = "off";
  if (client.selectedId === s.media.id && client.selectedSubtitleId) {
    subtitleId = client.selectedSubtitleId;
    subtitleMode = client.selectedSubMode;
  }
  client.castingRequest = true;
  client.castingMediaId = s.media.id;
  client.lastErrorToast = "";
  renderHeroCastState();
  try {
    const result = await api("/api/cast", {
      method: "POST",
      body: {
        mediaId: s.media.id,
        deviceId: s.device.id,
        subtitleId,
        subtitleMode,
        audioRelIndex: client.selectedId === s.media.id ? client.selectedAudio : 0,
      },
    });
    if (!result.ok && !result.cancelled) toast(result.error || "Could not restart", "error");
  } catch (err) {
    toast(err.message, "error");
  } finally {
    client.castingRequest = false;
    client.castingMediaId = null;
    renderHeroCastState();
  }
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */
async function control(action, value) {
  try {
    await api("/api/control", { method: "POST", body: { action, value } });
  } catch (err) {
    toast(err.message, "error");
  }
}

async function stopCasting() {
  try {
    await api("/api/stop", { method: "POST", body: {} });
  } catch (err) {
    toast(err.message, "error");
  }
}

/* ------------------------------------------------------------------ */
/* Player bar                                                          */
/* ------------------------------------------------------------------ */
function renderPlayer() {
  const bar = $("#player-bar");
  const s = client.state;
  const visible = s.status !== "idle" && (s.media || s.sessionId || s.status === "error");
  bar.hidden = !visible;
  if (!visible) {
    document.body.classList.remove("has-player");
    return;
  }
  document.body.classList.add("has-player");

  const isPreparing = ["preparing", "connecting", "loading"].includes(s.status);
  const isError = s.status === "error";
  const canControl = ["playing", "paused", "buffering", "ended"].includes(s.status);
  // Seek/volume/mute/CC requests are rejected after playback ends; only the
  // play-again toggle and Stop stay usable in the "ended" state.
  const canAdjust = ["playing", "paused", "buffering"].includes(s.status);
  bar.classList.toggle("preparing", isPreparing);
  bar.classList.toggle("error-state", isError);

  // Media info
  if (s.media) {
    $("#pb-title").textContent = prettyTitle(s.media.base || s.media.name || "Video");
    setImg($("#pb-img"), `/api/thumbnail/${encodeURIComponent(s.media.id)}`);
  } else {
    $("#pb-title").textContent = s.device ? `Casting to ${s.device.name}` : "SendtoTV";
  }
  $("#pb-device").textContent = s.device?.name || "";
  $("#pb-status").textContent = playerStatusText(s);

  // Progress strip while preparing
  const fill = Math.max(0, Math.min(100, Number(s.progress) || 0));
  $("#pb-progress-fill").style.width = isPreparing ? `${fill}%` : "0%";

  // Toggle button
  const toggle = $("#pb-toggle");
  const toggleIcon = $("#pb-toggle-icon");
  toggle.disabled = !canControl && !isError ? true : isError;
  if (s.status === "ended") {
    toggleIcon.innerHTML = icon("play");
    toggle.title = "Play again from the beginning";
  } else if (s.playerState === "PLAYING" || s.playerState === "BUFFERING") {
    toggleIcon.innerHTML = icon("pause");
    toggle.title = "Pause";
  } else {
    toggleIcon.innerHTML = icon("play");
    toggle.title = "Play";
  }

  // Skip buttons
  for (const id of ["pb-back30", "pb-back10", "pb-fwd10", "pb-fwd30"]) {
    $(`#${id}`).disabled = !canAdjust;
  }

  // Seek
  const duration = Number(s.duration) || 0;
  const seek = $("#pb-seek");
  seek.disabled = !canAdjust || duration <= 0;
  seek.max = String(Math.max(1, duration));
  if (!client.isSeeking) {
    client.seekPreview = s.currentTime || 0;
    seek.value = String(Math.max(0, Math.min(duration || 1, client.seekPreview)));
  } else {
    seek.value = String(client.seekPreview);
  }
  renderSeekUI(client.isSeeking ? client.seekPreview : s.currentTime || 0, duration);

  // Right controls
  $("#pb-cc").hidden = !(s.softSubtitles && canAdjust);
  $("#pb-cc").classList.toggle("active", Boolean(s.activeSubtitles));
  $("#pb-cc").title = s.activeSubtitles ? "Turn subtitles off" : "Turn subtitles on";

  const vol = Number.isFinite(s.volume) ? s.volume : 0.5;
  const volumeEl = $("#pb-volume");
  if (!client.isVolumeDragging) {
    volumeEl.value = String(Math.max(0, Math.min(1, vol)));
    volumeEl.style.setProperty("--fill", `${Math.round(Math.max(0, Math.min(1, vol)) * 100)}%`);
    $("#pb-mute-icon").innerHTML = icon(s.muted || vol <= 0.001 ? "volumeMute" : "volume");
  }
  volumeEl.disabled = !canAdjust;
  $("#pb-mute").disabled = !canAdjust;
  $("#pb-cc").disabled = !canAdjust;
  $("#pb-stop").disabled = false;
  $("#pb-stop").title = isError ? "Dismiss error" : "Stop casting";
  $("#pb-stop").innerHTML = isError ? icon("close") : icon("stop");
}

function playerStatusText(s) {
  if (s.status === "preparing" || s.status === "connecting" || s.status === "loading") {
    return s.stage || "Preparing…";
  }
  if (s.status === "playing") {
    return s.mode === "direct" ? "Playing · Direct play" : s.mode === "remux" ? "Playing · Remuxed MP4" : "Playing · Transcoded";
  }
  if (s.status === "paused") return "Paused";
  if (s.status === "buffering") return s.stage || "Buffering…";
  if (s.status === "ended") return "Finished";
  if (s.status === "error") return s.error || "Playback error";
  return "";
}

function renderSeekUI(position, durationOverride) {
  const s = client.state;
  const duration = durationOverride ?? (Number(s.duration) || 0);
  const pos = Math.max(0, Math.min(Number(position) || 0, duration || Number(position) || 0));
  $("#pb-current").textContent = formatDuration(pos) || "0:00";
  $("#pb-duration").textContent = formatDuration(duration) || "0:00";
  const pct = duration > 0 ? Math.max(0, Math.min(100, (pos / duration) * 100)) : 0;
  $("#pb-seek").style.setProperty("--fill", `${pct}%`);

  // For transcoded HLS streams, show how far ahead ffmpeg has produced segments.
  const readyEl = $("#pb-ready");
  const progress = Number(s.progress);
  if (s.mode === "transcode" && Number.isFinite(progress) && progress > 0 && progress < 100) {
    readyEl.style.width = `${Math.max(0, Math.min(100, progress))}%`;
  } else {
    readyEl.style.width = "0%";
  }
}

/* ------------------------------------------------------------------ */
/* Devices                                                             */
/* ------------------------------------------------------------------ */
function renderDevices() {
  const selected = selectedDevice();
  const count = client.devices.length;
  $("#nav-device-count").textContent = String(count);

  // Sidebar
  const dot = $("#side-device-dot");
  dot.className = "status-dot" + (selected ? " on" : client.scanning ? " busy" : "");
  $("#side-device-name").textContent = selected
    ? selected.name
    : client.scanning
      ? "Looking for TVs…"
      : count
        ? "Choose a TV"
        : "No TV found";
  $("#side-device-meta").textContent = selected
    ? `${selected.model || "Chromecast"} · ${selected.ip}`
    : client.scanning
      ? "Scanning your Wi-Fi network"
      : count
        ? "Tap to pick a device"
        : "Tap to scan or add by IP";

  // Top bar pill
  const pillText = $("#device-pill-text");
  pillText.textContent = selected ? selected.name : "Choose TV";
  $("#device-pill").classList.toggle("connected", Boolean(selected));
  $("#device-pill").title = selected ? `Casting target: ${selected.name} (${selected.ip})` : "Choose TV";

  // Device modal list
  const list = $("#device-list");
  if (count === 0) {
    list.innerHTML = `<div class="device-empty">
      <strong>No TVs found yet.</strong><br/>
      ${client.scanning ? "Still scanning your Wi-Fi — this usually takes 2–4 seconds." : "Make sure the TV is on and on the same Wi-Fi as this Mac, then scan again. You can also add its IP address below."}
    </div>`;
  } else {
    list.innerHTML = client.devices
      .map((d) => {
        const isSel = d.id === client.selectedDeviceId;
        return `<button type="button" class="device-item ${isSel ? "selected" : ""}" data-device-id="${escapeHtml(d.id)}">
          <span class="device-icon">${icon("tv")}</span>
          <span class="device-info">
            <div class="device-name">${escapeHtml(d.name)}</div>
            <div class="device-meta">${escapeHtml(d.model || "Chromecast")} · ${escapeHtml(d.ip)}:${d.port || 8009}${d.manual ? " · added manually" : ""}</div>
          </span>
          ${isSel ? `<span class="device-check">${icon("check")} Selected</span>` : `<span class="device-use">Use</span>`}
        </button>`;
      })
      .join("");
    $$(".device-item", list).forEach((btn) => {
      btn.addEventListener("click", () => chooseDevice(btn.dataset.deviceId));
    });
  }
  renderScanStatus();
}

function renderScanStatus() {
  const spinner = $("#scan-spinner");
  if (!spinner) return;
  spinner.classList.toggle("on", client.scanning);
  const text = $("#scan-status-text");
  if (client.scanning) {
    text.textContent = "Scanning your Wi-Fi for Cast devices…";
  } else if (client.devices.length) {
    text.textContent = `${client.devices.length} TV${client.devices.length === 1 ? "" : "s"} found on this network`;
  } else {
    text.textContent = "Scan finished — no Cast devices found";
  }
  const rescanBtn = $("#device-rescan");
  if (rescanBtn) rescanBtn.disabled = client.scanning;
}

function chooseDevice(id) {
  client.selectedDeviceId = id;
  localStorage.setItem("sendtotv.deviceId", id);
  renderDevices();
  renderHeroCastState();
  const dev = selectedDevice();
  if (dev) toast(`TV set to ${dev.name}`, "success", 1800);
  closeModal("device-modal");
}

async function rescanDevices() {
  if (client.scanning) return;
  client.scanning = true;
  renderScanStatus();
  renderDevices();
  try {
    await api("/api/devices/rescan", { method: "POST", body: {} });
  } catch (err) {
    client.scanning = false;
    toast(err.message, "error");
    renderDevices();
  }
}

async function addManualDevice() {
  const ipInput = $("#manual-ip");
  const nameInput = $("#manual-name");
  const ip = ipInput.value.trim();
  if (!ip) {
    toast("Enter the TV's IP address first", "error");
    ipInput.focus();
    return;
  }
  try {
    const res = await api("/api/devices/manual", { method: "POST", body: { ip, name: nameInput.value.trim() } });
    client.devices = res.devices || client.devices;
    client.selectedDeviceId = res.device.id;
    localStorage.setItem("sendtotv.deviceId", res.device.id);
    ipInput.value = "";
    nameInput.value = "";
    renderDevices();
    renderHeroCastState();
    toast(`Added ${res.device.name}`, "success");
    // Give eureka a moment to fill in the friendly name.
    setTimeout(async () => {
      try {
        const data = await api("/api/devices");
        client.devices = data.devices || client.devices;
        if (!selectedDevice() && client.devices.length) client.selectedDeviceId = client.devices[0].id;
        renderDevices();
        renderHeroCastState();
      } catch {}
    }, 1200);
  } catch (err) {
    toast(err.message, "error");
  }
}

function openDeviceModal() {
  openModal("device-modal");
  if (!client.devices.length && !client.scanning) rescanDevices();
  setTimeout(() => $("#manual-ip").focus({ preventScroll: true }), 80);
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */
function openSettingsModal() {
  if (!client.config) {
    toast("Settings are still loading — try again in a moment.", "error");
    return;
  }
  client.settingsDraft = {
    mediaDirs: [...(client.config.mediaDirs || [])],
    forceStereo: client.config.forceStereo !== false,
    maxHeight: client.config.maxHeight || 1080,
    encoder: client.config.encoder || "libx264",
  };
  $("#setting-stereo").checked = client.settingsDraft.forceStereo;
  $("#setting-maxheight").value = String(client.settingsDraft.maxHeight);
  $("#setting-encoder").value = client.settingsDraft.encoder;
  renderFolderList();
  renderServerFacts();
  openModal("settings-modal");
  api("/api/health")
    .then((h) => {
      client.health = h;
      renderServerFacts();
    })
    .catch(() => {});
}

function renderFolderList() {
  const list = $("#folder-list");
  const dirs = client.settingsDraft?.mediaDirs || [];
  if (!dirs.length) {
    list.innerHTML = `<div class="folder-empty">No folders yet. Add the folder where your downloaded videos live.</div>`;
    return;
  }
  list.innerHTML = dirs
    .map(
      (dir, i) => `<div class="folder-item">
        <span data-icon="folder">${icon("folder")}</span>
        <span class="folder-path" title="${escapeHtml(dir)}">${escapeHtml(dir)}</span>
        <button class="icon-btn folder-remove" type="button" data-remove-folder="${i}" aria-label="Remove folder">${icon("close")}</button>
      </div>`
    )
    .join("");
  $$("[data-remove-folder]", list).forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.removeFolder);
      client.settingsDraft.mediaDirs.splice(idx, 1);
      renderFolderList();
    });
  });
}

function addFolderFromInput() {
  if (!client.settingsDraft) return;
  const input = $("#new-folder-input");
  const value = input.value.trim();
  if (!value) {
    input.focus();
    return;
  }
  if (!client.settingsDraft.mediaDirs.includes(value)) {
    client.settingsDraft.mediaDirs.push(value);
  }
  input.value = "";
  renderFolderList();
}

async function pickFolder() {
  const btn = $("#pick-folder-btn");
  if (btn.disabled) return;
  btn.disabled = true;
  const original = btn.innerHTML;
  btn.textContent = "Choose…";
  try {
    const res = await api("/api/pick-folder", { method: "POST", body: {} });
    if (res.cancelled) return;
    const path = (res.path || "").replace(/\/+$/, "");
    if (path && client.settingsDraft && !client.settingsDraft.mediaDirs.includes(path)) {
      client.settingsDraft.mediaDirs.push(path);
      renderFolderList();
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = original;
    hydrateIcons(btn);
  }
}

/* ------------------------------------------------------------------ */
/* Open a single file from anywhere on this Mac (native Finder dialog) */
/* ------------------------------------------------------------------ */
function clearSearchField() {
  client.searchQuery = "";
  const input = $("#search-input");
  if (input) input.value = "";
  const clear = $("#search-clear");
  if (clear) clear.hidden = true;
}

function updatePickFileButtons() {
  for (const id of ["open-file-btn", "empty-open-file", "library-empty-browse"]) {
    const btn = $(`#${id}`);
    if (!btn) continue;
    btn.disabled = client.pickingFile;
    btn.classList.toggle("busy", client.pickingFile);
    btn.setAttribute("aria-busy", client.pickingFile ? "true" : "false");
  }
}

async function pickFileFromMac() {
  if (client.pickingFile) return;
  client.pickingFile = true;
  updatePickFileButtons();
  try {
    const res = await api("/api/pick-file", { method: "POST", body: {} });
    if (!res || res.cancelled || !res.id) return;
    if (client.modalStack.length) closeModal(client.modalStack[client.modalStack.length - 1]);
    if (client.searchQuery) clearSearchField();
    await refreshLibrary("");
    await selectMedia(res.id, { scroll: true });
    const entry = client.library.items.find((i) => i.id === res.id) || res.entry;
    if (entry) toast(`Opened ${prettyTitle(entry)}`, "success", 2200);
  } catch (err) {
    toast(err.message, "error");
  } finally {
    client.pickingFile = false;
    updatePickFileButtons();
  }
}

function renderServerFacts() {
  const facts = $("#server-facts");
  if (!facts) return;
  const health = client.health;
  const ffmpeg = health?.tools?.ffmpeg || "checking…";
  const ffprobe = health?.tools?.ffprobe || "checking…";
  const rows = [
    ["Media URL", `<code>${escapeHtml(client.server.baseUrl || "—")}</code>`],
    ["Local UI", `<code>${escapeHtml(location.origin)}</code>`],
    ["Config file", `<code>${escapeHtml(client.configPath || "~/.sendtotv/config.json")}</code>`],
    ["FFmpeg", `<code>${escapeHtml(ffmpeg)}</code>`],
    ["FFprobe", `<code>${escapeHtml(ffprobe)}</code>`],
  ];
  facts.innerHTML = rows
    .map(([label, value]) => `<div class="fact"><b>${escapeHtml(label)}</b><span>${value}</span></div>`)
    .join("");
  const foot = $("#side-foot-server");
  if (foot && client.server.baseUrl) foot.textContent = `LAN: ${client.server.lanIp}:${client.server.port}`;
}

async function saveSettings() {
  if (!client.settingsDraft || client.settingsSaving) return;
  const btn = $("#save-settings-btn");
  client.settingsSaving = true;
  btn.disabled = true;
  try {
    const res = await api("/api/config", {
      method: "PUT",
      body: {
        mediaDirs: client.settingsDraft.mediaDirs,
        forceStereo: client.settingsDraft.forceStereo,
        maxHeight: client.settingsDraft.maxHeight,
        encoder: client.settingsDraft.encoder,
      },
    });
    client.config = res.config;
    client.configPath = res.configPath || client.configPath;
    client.settingsDraft = null;
    closeModal("settings-modal");
    toast("Settings saved", "success");
    refreshLibrary(client.searchQuery);
    if (client.selectedId) {
      // Reload details so the playback plan reflects the new compatibility settings.
      try {
        const d = await api(`/api/media/${encodeURIComponent(client.selectedId)}`);
        if (client.details && client.selectedId === d.entry.id) {
          client.details = d;
          if (!d.audioTracks.some((a) => a.relIndex === client.selectedAudio)) {
            client.selectedAudio = d.audioTracks[0]?.relIndex ?? 0;
          }
          renderHero();
        }
      } catch {}
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    client.settingsSaving = false;
    btn.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */
function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = false;
  if (!client.modalStack.includes(id)) client.modalStack.push(id);
  document.body.style.overflow = "hidden";
  document.documentElement.style.overflow = "hidden";
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = true;
  client.modalStack = client.modalStack.filter((m) => m !== id);
  if (!client.modalStack.length) {
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }
  if (id === "device-modal") setActiveNav("library");
  if (id === "settings-modal") setActiveNav("library");
}
