/* Ruta: js/app.js */
(function () {
  "use strict";

  const MAX_BANKS = 16;
  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "FILL B", "BREAK", "ENDING A"];
  const MIXER_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);
  const CHANNEL_LABELS = {
    10: "DRUMS",
    9: "PERC",
    11: "BASS",
    12: "CH12",
    13: "CH13",
    14: "CH14",
    15: "CH15",
    16: "CH16"
  };

  const DEFAULT_OTS_SLOTS = [
    { label: "OTS 1", r1Prog: 21, r2Prog: 27, leftProg: 33, harmony: false },
    { label: "OTS 2", r1Prog: 56, r2Prog: 21, leftProg: 33, harmony: true },
    { label: "OTS 3", r1Prog: 0, r2Prog: 57, leftProg: 33, harmony: false },
    { label: "OTS 4", r1Prog: 65, r2Prog: 12, leftProg: 33, harmony: true }
  ];

  const OTS_BANKS = [
    {
      name: "Bank 1",
      slots: [
        { label: "OTS 1", r1Prog: 21, r2Prog: 27, leftProg: 33, harmony: false },
        { label: "OTS 2", r1Prog: 56, r2Prog: 21, leftProg: 33, harmony: true },
        { label: "OTS 3", r1Prog: 0, r2Prog: 57, leftProg: 33, harmony: false },
        { label: "OTS 4", r1Prog: 65, r2Prog: 12, leftProg: 33, harmony: true }
      ]
    },
    {
      name: "Bank 2",
      slots: [
        { label: "OTS 1", r1Prog: 0, r2Prog: 27, leftProg: 33, harmony: false },
        { label: "OTS 2", r1Prog: 27, r2Prog: 65, leftProg: 33, harmony: true },
        { label: "OTS 3", r1Prog: 56, r2Prog: 57, leftProg: 33, harmony: true },
        { label: "OTS 4", r1Prog: 12, r2Prog: 0, leftProg: 33, harmony: true }
      ]
    }
  ];

  const VOICE_CATALOG = [
    { prog: 0, name: "Acoustic Grand Piano", family: "Voice" },
    { prog: 12, name: "Marimba", family: "Voice" },
    { prog: 21, name: "Accordion", family: "Voice" },
    { prog: 27, name: "Clean Guitar", family: "Voice" },
    { prog: 33, name: "Finger Bass", family: "Voice" },
    { prog: 56, name: "Trumpet", family: "Voice" },
    { prog: 57, name: "Trombone", family: "Voice" },
    { prog: 65, name: "Alto Sax", family: "Voice" }
  ];

  const EDITOR_SELECTORS =
    "#sampleEditorOverlay, #korgSampleEditorModal, #korgSampleEditor, [id*='sampleEditor' i], [class*='sample-editor' i], [class*='korg-editor' i]";
  const CLOSE_BTN_SELECTOR =
    "button, [role='button'], .close, .btn-close, .modal-close, .close-btn, .editor-close, [data-close-editor], [data-close]";

  const escHtml = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const clampProg = (p) => Math.max(0, Math.min(127, Math.round(Number(p) || 0)));
  const clampGain = (v, max = 1.5) => Math.max(0, Math.min(max, Number(v) || 0));

  const cloneJson = (v, fallback = null) => {
    try {
      const seen = new WeakSet();
      return JSON.parse(
        JSON.stringify(v, (_key, val) => {
          if (typeof val === "bigint") return val.toString();
          if (val instanceof ArrayBuffer) return `[ArrayBuffer:${val.byteLength}]`;
          if (ArrayBuffer.isView(val)) return `[TypedArray:${val.byteLength}]`;
          if (typeof Blob !== "undefined" && val instanceof Blob) return `[Blob:${val.size}]`;
          if (val && typeof val === "object") {
            if (seen.has(val)) return undefined;
            seen.add(val);
          }
          return val;
        })
      );
    } catch (_) {
      return fallback;
    }
  };

  function safeStringifyJson(payload) {
    const seen = new WeakSet();
    return JSON.stringify(
      payload,
      (_key, val) => {
        if (typeof val === "bigint") return val.toString();
        if (val instanceof ArrayBuffer) return `[ArrayBuffer:${val.byteLength}]`;
        if (ArrayBuffer.isView(val)) return `[TypedArray:${val.byteLength}]`;
        if (typeof Blob !== "undefined" && val instanceof Blob) return `[Blob:${val.size}]`;
        if (val && typeof val === "object") {
          if (seen.has(val)) return undefined;
          seen.add(val);
        }
        return val;
      },
      2
    );
  }

  const formatErrorPath = (raw) => {
    if (!raw) return "";
    try {
      const u = new URL(String(raw), window.location.href);
      return `${u.pathname || "/"}${u.search || ""}`;
    } catch (_) {
      return String(raw);
    }
  };

  const extractErrorCode = (err) => {
    if (!err) return "";
    if (typeof err === "string") {
      return err.match(/\b(?:ERR_[A-Z0-9_]+|E[A-Z]{2,}_[A-Z0-9_]+|[45]\d{2})\b/)?.[0] || "";
    }
    return err.code || err.status || err.statusCode || err.name || err.error?.code || err.error?.name || "";
  };

  const showMobileError = (msg, line, route = "", code = "") => {
    const render = () => {
      if (!document.body) return;
      const box =
        document.getElementById("mobileErrBanner") ||
        (() => {
          const d = document.createElement("div");
          d.id = "mobileErrBanner";
          d.style.cssText =
            "position:fixed;top:0;left:0;right:0;z-index:99999;background:#7f1d1d;color:#fecaca;font:12px/1.35 monospace;padding:8px 10px;border-bottom:2px solid #f87171;word-break:break-word;";
          document.body.appendChild(d);
          return d;
        })();
      box.textContent = `ERROR${code ? ` [${code}]` : ""}: ${msg || "Error desconocido"}${route ? ` | RUTA: ${route}` : ""}${line ? `:${line}` : ""}`;
    };
    if (document.body) render();
    else window.addEventListener("DOMContentLoaded", render, { once: true });
  };

  window.addEventListener(
    "error",
    (ev) => {
      const el = ev.target instanceof Element ? ev.target : null;
      if (el?.tagName === "IMG") return;
      if (!el && ev.message === "Script error." && !ev.lineno && !ev.error) return;
      const src = el ? el.getAttribute("src") || el.getAttribute("href") || "" : "";
      const msg = ev.message || (el ? `Fallo al cargar <${el.tagName.toLowerCase()}>` : ev.type) || "Error";
      showMobileError(
        msg,
        ev.lineno || "",
        formatErrorPath(ev.filename || src || window.location.href),
        extractErrorCode(ev.error) || extractErrorCode(ev.message) || (el ? "ASSET_LOAD_ERR" : "")
      );
    },
    true
  );

  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    const msg = typeof r === "string" ? r : r?.message || r?.msg || r?.reason || "Unhandled Promise Rejection";
    showMobileError(
      msg,
      "PROMISE",
      formatErrorPath(r?.path || r?.url || window.location.href),
      extractErrorCode(r) || extractErrorCode(msg) || "PROMISE_ERR"
    );
  });

  function normalizeXgProgram(rawProg) {
    const num = Number(rawProg);
    if (typeof window.snapToAllowedXgProgram === "function") {
      return window.snapToAllowedXgProgram(Number.isFinite(num) ? num : 0);
    }
    return clampProg(Number.isFinite(num) ? num : 0);
  }

  function getVoiceName(prog) {
    const p = clampProg(prog);
    const found = VOICE_CATALOG.find((v) => v.prog === p);
    if (found) return found.name;
    const entry = window.GM_XG_MAP?.[p];
    if (typeof entry === "string") return entry;
    return entry?.name || entry?.label || entry?.xgName || `Voice ${p}`;
  }

  function unpackStepEvent(raw) {
    if (raw && typeof raw === "object") {
      return {
        note: Number(raw.note ?? 60),
        vel: Math.max(1, Math.min(127, Math.round(Number(raw.vel ?? raw.velocity ?? 92)))),
        gateSteps: Math.max(0.25, Math.min(32, Number(raw.gateSteps ?? raw.gate ?? 1) || 1))
      };
    }
    return { note: Number(raw), vel: 92, gateSteps: 1 };
  }

  function downloadJsonFile(payload, fileName) {
    const jsonText = safeStringifyJson(payload);
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: fileName.endsWith(".mx1.json") ? fileName : `${fileName}.mx1.json`
    });
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToArrayBuffer(base64) {
    const binary = atob(String(base64 || ""));
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function sanitizeSf2Map(rawSf2) {
    const out = {};
    SF2_CHANNELS.forEach((ch) => {
      const entry = rawSf2?.[ch] ?? rawSf2?.[String(ch)];
      out[ch] = entry && typeof entry === "object" ? cloneJson(entry, null) : null;
    });
    return out;
  }

  class PSRWorkstationApp {
    constructor() {
      this.audio = null;
      this.sty = null;
      this.samples = null;
      this.sampleEditor = null;
      this.xgSynth = null;
      this.otsSamples = null;
      this._lastInitError = "";
      this._bankSwitchToken = 0;
      this._snapshotApplyToken = 0;
      this._currentPitchBend = 0;
      this._currentModulation = 0;

      this.isPlaying = false;
      this.acmpEnabled = true;
      this.autoFillEnabled = true;
      this.syncStartEnabled = true;
      this.syncStopEnabled = false;

      this.pendingSection = null;
      this.lastMainSection = "MAIN A";

      this.partR1 = true;
      this.partR2 = false;
      this.partLeft = true;
      this.leftHold = false;
      this.harmonyEnabled = false;

      this.partVolumes = { r1: 1.0, r2: 0.78, left: 0.85 };
      this.partMuted = { r1: false, r2: false, left: false };
      this.channelFx = {};

      this.samplesMasterVol = 1.0;
      this.styleMasterVol = 1.0;
      this.masterVolumeValue = 0.85;
      this.masterEq = { low: 0, mid: 0, high: 0 };
      this._eqNodes = null;

      this.r1Program = 21;
      this.r2Program = 27;
      this.leftProgram = 33;
      this.splitPointNote = 54;
      this.transpose = 0;
      this.activeTab = "main";
      this.latencyHintMs = 12;

      this.otsBankIndex = 0;
      this.otsSlotIndex = 0;
      this.activeOtsBank = 0;
      this.activeOtsSlot = 0;
      this.activePart = "r1";
      this.customOtsAssignments = {};
      this.otsSlotAssets = {};
      this.otsBankConfigs = {};
      this.bankRawFiles = {};
      this.loadedSf2AndSamples = [];
      this.stagedSample = null;
      this.lastOtsStatus = "";

      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      this._lastRafTime = 0;
      this._rafId = null;

      this.heldLeftNotes = new Set();
      this.heldRightNotes = new Set();
      this.activeKeyElements = new Map();
      this._midiAccess = null;

      try {
        this._loadPersistedBankConfigs();
        this._ensureEngine();
        this._init();
      } catch (err) {
        this._lastInitError = err?.message || String(err);
        showMobileError(this._lastInitError, "init", formatErrorPath(err?.fileName), extractErrorCode(err) || "INIT_ERR");
        console.error("Error inicializando PSRWorkstationApp:", err);
      }
    }

    _generateStyleId() {
      return `sty_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    _bankIdx(v = this.otsBankIndex) {
      return Math.max(0, Math.min(MAX_BANKS - 1, Number(v) || 0));
    }

    _setAudioRacksScope(scopeId = "global") {
      const s = String(scopeId || "global").trim() || "global";
      this.audio?.wavRack?.setScope?.(s);
      this.audio?.sf2Rack?.setScope?.(s);
    }

    _getBankSlots(bankIdx = this.otsBankIndex) {
      const b = this._bankIdx(bankIdx);
      const cfg = this.otsBankConfigs?.[b];
      if (Array.isArray(cfg?.otsSlots) && cfg.otsSlots.length) return cfg.otsSlots;
      if (OTS_BANKS[b]?.slots?.length) return OTS_BANKS[b].slots;
      return cloneJson(DEFAULT_OTS_SLOTS, []);
    }

    _ensureBankSlotEntry(bankIdx, name = "", slots = null) {
      const b = this._bankIdx(bankIdx);
      const resolvedSlots = Array.isArray(slots) && slots.length ? cloneJson(slots, []) : cloneJson(DEFAULT_OTS_SLOTS, []);
      const resolvedName = String(name || OTS_BANKS[b]?.name || `Bank ${b + 1}`).trim() || `Bank ${b + 1}`;
      OTS_BANKS[b] = { name: resolvedName, slots: resolvedSlots };
      return b;
    }

    createNewBank(customName = "") {
      this._ensureEngine();
      const used = new Set([
        ...OTS_BANKS.map((_, i) => i),
        ...Object.keys(this.otsBankConfigs || {})
          .map((k) => Number(k))
          .filter((n) => Number.isFinite(n) && n >= 0 && n < MAX_BANKS)
      ]);
      let nextIdx = 0;
      while (nextIdx < MAX_BANKS && used.has(nextIdx)) nextIdx++;
      if (nextIdx >= MAX_BANKS) {
        this.lastOtsStatus = `Límite alcanzado (${MAX_BANKS} banks).`;
        this.refreshAllUI();
        return null;
      }

      const name = String(customName || "").trim() || `Bank ${nextIdx + 1}`;
      this._ensureBankSlotEntry(nextIdx, name, DEFAULT_OTS_SLOTS);
      this.otsBankIndex = this.activeOtsBank = nextIdx;

      this.audio?.stopAll?.();
      this.audio?.sf2Rack?.stopAll?.();
      this._resetStyleToBlank("New Style");

      const cfg = this._getOtsBankConfig(nextIdx);
      cfg.name = name;
      cfg.styleId = this.sty?.styleId || this._generateStyleId();
      cfg.activePackId = null;
      cfg.loopMeta = null;
      cfg.sxKit = null;
      cfg.styleName = "New Style";
      cfg.otsSlots = cloneJson(DEFAULT_OTS_SLOTS, []);
      cfg.assignments = {};
      cfg.slotAssets = {};
      cfg.loadedFiles = [];
      cfg.styleData = this._snapshotCurrentStyle();
      cfg.savedAt = new Date().toISOString();
      this._persistBankConfigs();

      this.lastOtsStatus = `Creado y activado "${name}" (Bank ${nextIdx + 1}/${MAX_BANKS}).`;
      this._applyOtsSlot(0, true);
      return nextIdx;
    }

    _extractSectionBars(source = null, fallbackToCurrent = false) {
      const raw =
        source?.arrangement?.sectionBars ||
        source?.sectionBars ||
        source?.creatorState?.sectionBars ||
        (fallbackToCurrent ? this.sty?.sectionBars : null) ||
        null;
      const out = {};
      if (raw && typeof raw === "object") {
        Object.entries(raw).forEach(([sec, bars]) => {
          const n = Math.max(1, Math.min(32, Math.round(Number(bars) || 0)));
          if (n > 0) out[sec] = n;
        });
      }
      return out;
    }

    _getChannelFx(ch) {
      const fx = this.audio?.channelFx?.[ch] || this.channelFx[ch];
      return {
        volume: Number(fx?.volume ?? 1.0),
        mute: Boolean(fx?.mute),
        release: Number(fx?.release ?? 0.12),
        cutTail: Boolean(fx?.cutTail)
      };
    }

    _setChannelFx(ch, nextFx) {
      const merged = { ...this._getChannelFx(ch), ...nextFx };
      this.channelFx[ch] = merged;
      this.audio?.setChannelFx?.(ch, merged);
    }

    _stripBuiltInStyles() {
      if (!this.sty) return;
      this.sty.library = [];
      this.sty.presets = [];
      if (!this.sty.styleName || /polca|polka|chamam[eé]|preset|demo/i.test(this.sty.styleName)) {
        this.sty.styleName = "New Style";
      }
      this.sty.patterns ??= {};
    }

    _resetStyleToBlank(name = "New Style") {
      if (!this.sty) return;
      const prevPackId = this.sty.activePackId || this.audio?.wavRack?.activeScope || null;
      if (typeof this.sty.createNewStyle === "function") {
        this.sty.createNewStyle(name, this.sty.tempo || 120, this.sty.timeSignature || "4/4");
      } else {
        this.sty.styleName = name;
        this.sty.currentSection = "MAIN A";
        this.sty.patterns = {};
        this.sty.sectionBars = {};
        try {
          this.sty.saveDraftToStorage?.();
        } catch (_) {}
      }
      this.sty.styleId = this._generateStyleId();
      this.sty.activePackId = null;
      this.sty.loopInfo = null;
      this.sty.samplingPadSX = null;
      this.sty.channelSf2 = {};
      if (this.audio) {
        this.audio.channelSf2 = {};
        this.audio.setLoopAsset?.(null);
        this.audio.setDrumSamplerMode?.(false, 10);
      }
      if (prevPackId && prevPackId !== "global") {
        void this.audio?.wavRack?.clearScope?.(prevPackId);
        void this.audio?.sf2Rack?.clearScope?.(prevPackId);
      }
      this._setAudioRacksScope("global");
      this.sty.syncToAudioEngine?.(this.audio);
    }

    createNewBlankStyle(name = "New Style") {
      this._ensureEngine();
      this._stripBuiltInStyles();
      this.audio?.stopAll?.();
      this.audio?.sf2Rack?.stopAll?.();
      const cleanName = String(name || "New Style").trim() || "New Style";
      this._resetStyleToBlank(cleanName);

      const b = this._bankIdx();
      const cfg = this._getOtsBankConfig(b);
      cfg.styleId = this.sty?.styleId || this._generateStyleId();
      cfg.activePackId = null;
      cfg.loopMeta = null;
      cfg.sxKit = null;
      cfg.styleName = cleanName;
      cfg.styleData = this._snapshotCurrentStyle();
      this._persistBankConfigs();

      this.lastOtsStatus = `Nuevo estilo vacío listo: "${cleanName}"`;
      this.refreshAllUI();
    }

    _getXgSynth() {
      if (!this.xgSynth) {
        this.xgSynth =
          window.proXgSynth ||
          (typeof window.ProXgArrangerSynth === "function" ? new window.ProXgArrangerSynth(this.audio || null) : null);
        if (this.xgSynth && !window.proXgSynth) window.proXgSynth = this.xgSynth;
      }
      if (this.xgSynth && this.audio) this.xgSynth.audio = this.audio;
      return this.xgSynth;
    }

    _getFullSoundLibrary() {
      const map = new Map();
      const add = (prog, name, family = "Voice") => {
        const p = Number(prog);
        if (!Number.isFinite(p) || p < 0 || p > 127) return;
        const cp = Math.round(p);
        if (!map.has(cp)) {
          map.set(cp, { prog: cp, name: String(name || getVoiceName(cp)), family: String(family || "Voice") });
        }
      };
      VOICE_CATALOG.forEach((v) => add(v.prog, v.name, v.family));
      const synth = this._getXgSynth();
      [synth?.voices, synth?.voiceList, synth?.catalog, synth?.programs, window.XG_VOICES, window.XG_VOICE_CATALOG].forEach((src) => {
        if (!src) return;
        const entries = Array.isArray(src)
          ? src.map((v, i) => [v?.prog ?? v?.program ?? v?.id ?? i, v])
          : src instanceof Map
            ? Array.from(src.entries())
            : Object.entries(src);
        entries.forEach(([k, val]) => {
          if (val && typeof val === "object") add(val.prog ?? val.program ?? k, val.name || val.label, val.family || val.category);
          else add(k, val);
        });
      });
      if (window.GM_XG_MAP && typeof window.GM_XG_MAP === "object") {
        Object.entries(window.GM_XG_MAP).forEach(([k, e]) => {
          const label = typeof e === "string" ? e : e?.name || e?.label || e?.xgName || "";
          if (label) add(k, label, e?.family || "XG");
        });
      }
      return Array.from(map.values()).sort((a, b) => a.prog - b.prog);
    }

    _openSf2Db() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
        const req = indexedDB.open("psr_workstation_media_db", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("media_files")) db.createObjectStore("media_files", { keyPath: "key" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async _readPackMediaAssetByHash(hash) {
      if (!hash || !window.indexedDB) return null;
      try {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open("MX1StyleCreatorDB", 2);
          req.onupgradeneeded = (e) => {
            const d = e.target.result;
            if (!d.objectStoreNames.contains("styleBackups")) d.createObjectStore("styleBackups", { keyPath: "id" });
            if (!d.objectStoreNames.contains("styleMediaAssets")) d.createObjectStore("styleMediaAssets", { keyPath: "hash" });
            if (!d.objectStoreNames.contains("expansionPacks")) d.createObjectStore("expansionPacks", { keyPath: "packId" });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        return await new Promise((resolve) => {
          const tx = db.transaction("styleMediaAssets", "readonly");
          const req = tx.objectStore("styleMediaAssets").get(hash);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        });
      } catch (_) {
        return null;
      }
    }

    async _collectLoopInfoForBundle(packRecord = null) {
      const candidates = [
        this.audio?.loopInfo,
        this.audio?.loopAsset,
        this.audio?.activeLoop,
        this.sty?.loopInfo
      ];
      for (const c of candidates) {
        if (!c) continue;
        if (c.blob instanceof Blob || c.audioBuffer || c.base64) {
          return {
            hash: c.hash || null,
            name: c.name || "loop.wav",
            mime: c.mime || "audio/wav",
            isLooping: c.isLooping !== false,
            blob: c.blob || null,
            audioBuffer: c.audioBuffer || null,
            base64: c.base64 || null
          };
        }
      }
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const hash = packRecord?.loopMeta?.hash || cfg?.loopMeta?.hash || null;
      if (hash) {
        const row = await this._readPackMediaAssetByHash(hash);
        if (row?.base64) {
          return {
            hash: row.hash,
            name: row.name || packRecord?.loopMeta?.name || cfg?.loopMeta?.name || "loop.wav",
            mime: row.mime || "audio/wav",
            isLooping: (packRecord?.loopMeta?.isLooping ?? cfg?.loopMeta?.isLooping) !== false,
            base64: row.base64
          };
        }
      }
      return null;
    }

    async _applyLoopAssetFromBundle(loopAsset, loopMeta = null) {
      const asset = loopAsset || null;
      const meta = loopMeta || (asset ? { hash: asset.hash, name: asset.name, mime: asset.mime, isLooping: asset.isLooping } : null);
      if (!meta && !asset?.base64) {
        this.audio?.setLoopAsset?.(null);
        if (this.sty) this.sty.loopInfo = null;
        return false;
      }

      let base64 = asset?.base64 || null;
      let mime = asset?.mime || meta?.mime || "audio/wav";
      if (!base64 && meta?.hash) {
        const row = await this._readPackMediaAssetByHash(meta.hash);
        if (row?.base64) {
          base64 = row.base64;
          mime = row.mime || mime;
        }
      }
      if (!base64) {
        this.audio?.setLoopAsset?.(null);
        if (this.sty) this.sty.loopInfo = null;
        return false;
      }

      const buf = base64ToArrayBuffer(base64);
      const blob = new Blob([buf], { type: mime });
      const info = {
        hash: asset?.hash || meta?.hash || null,
        name: asset?.name || meta?.name || "loop.wav",
        mime,
        base64,
        isLooping: Boolean(asset?.isLooping ?? meta?.isLooping ?? true),
        blob
      };

      if (this.audio) {
        this.audio.loopInfo = info;
        this.audio.loopAsset = info;
        if (typeof this.audio.setLoopAsset === "function") await this.audio.setLoopAsset(info, { autoStart: this.isPlaying });
        else if (typeof this.audio.loadLoopBlob === "function") await this.audio.loadLoopBlob(blob, info, { autoStart: this.isPlaying });
      }
      if (this.sty) this.sty.loopInfo = info;

      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      cfg.loopMeta = {
        hash: info.hash,
        name: info.name,
        mime: info.mime,
        isLooping: info.isLooping
      };
      this._persistBankConfigs();
      return true;
    }

    async _saveMediaFileToIdb(bankIdx, fileName, buf, mimeType = "application/octet-stream") {
      if (!fileName || !buf) return false;
      try {
        const db = await this._openSf2Db();
        const b = this._bankIdx(bankIdx);
        const bytes = buf instanceof ArrayBuffer ? buf.slice(0) : buf.buffer.slice(0);
        await new Promise((resolve, reject) => {
          const tx = db.transaction("media_files", "readwrite");
          tx.objectStore("media_files").put({
            key: `${b}::${fileName}`,
            bank: b,
            fileName,
            mimeType,
            data: bytes,
            updatedAt: Date.now()
          });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        return true;
      } catch (err) {
        this.lastOtsStatus = `Error guardando en IDB (${fileName}): ${err?.message || err}`;
        return false;
      }
    }

    async _deleteMediaFileFromIdb(bankIdx, fileName) {
      if (!fileName) return false;
      try {
        const db = await this._openSf2Db();
        await new Promise((resolve, reject) => {
          const tx = db.transaction("media_files", "readwrite");
          tx.objectStore("media_files").delete(`${this._bankIdx(bankIdx)}::${fileName}`);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        return true;
      } catch (_) {
        return false;
      }
    }

    async _readBankMediaFilesFromIdb(bankIdx = this.otsBankIndex) {
      const b = this._bankIdx(bankIdx);
      try {
        const db = await this._openSf2Db();
        const rows = await new Promise((resolve) => {
          const req = db.transaction("media_files", "readonly").objectStore("media_files").getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        });
        return rows
          .filter((r) => Number(r?.bank) === b && r?.fileName && r?.data)
          .map((r) => {
            const buf = r.data instanceof ArrayBuffer ? r.data : r.data.buffer;
            return {
              fileName: String(r.fileName),
              mimeType: r.mimeType || "application/octet-stream",
              byteLength: buf.byteLength,
              base64: arrayBufferToBase64(buf)
            };
          });
      } catch (_) {
        return [];
      }
    }

    async _collectBankSf2AndMedia(bankIdx = this.otsBankIndex) {
      const b = this._bankIdx(bankIdx);
      const items = await this._readBankMediaFilesFromIdb(b);
      const sf2Files = [];
      const extraMedia = [];
      for (const it of items) {
        if (!it?.fileName || !it?.base64) continue;
        const entry = {
          fileName: it.fileName,
          mime: it.mimeType || "application/octet-stream",
          size: it.byteLength || 0,
          base64: it.base64
        };
        if (/\.sf2$/i.test(it.fileName)) sf2Files.push(entry);
        else extraMedia.push(entry);
      }
      return { sf2Files, extraMedia };
    }

    async _restoreStylePackWavsIfNeeded(packId = null) {
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const targetId =
        packId !== undefined
          ? packId
          : (this.sty?.activePackId ?? cfg?.styleData?.meta?.activePackId ?? cfg?.activePackId ?? null);

      if (!targetId) {
        this._setAudioRacksScope("global");
        return 0;
      }

      const pack = await window.MX1ExpansionLoader?.getPack?.(targetId).catch(() => null);
      if (!pack) {
        this._setAudioRacksScope("global");
        return 0;
      }

      if (pack.loopMeta?.hash) {
        await this._applyLoopAssetFromBundle(null, pack.loopMeta);
      }

      if (this.sty) this.sty.activePackId = pack.packId;
      if (cfg) cfg.activePackId = pack.packId;

      const restored = await window.MX1ExpansionLoader
        ?.restorePackWavMappings?.(pack, this.audio, null)
        .catch(() => 0) ?? 0;

      if (this.audio?.ctx) {
        this.audio.wavRack?.decodePendingBuffers?.(this.audio.ctx);
      }
      return restored;
    }

    async _hydrateBankMediaFromIdb(bankIdx = this.otsBankIndex, options = {}) {
      const b = this._bankIdx(bankIdx);
      const token = options.token ?? this._bankSwitchToken;
      const skipSnapshotApply = Boolean(options.skipSnapshotApply);
      this._ensureEngine();
      const cfg = this._getOtsBankConfig(b);
      if (cfg?.styleData && b === this._bankIdx(this.otsBankIndex) && !skipSnapshotApply) {
        this._applyStyleSnapshot(cfg.styleData);
      }
      if (token !== this._bankSwitchToken) return 0;

      const slotAssetsSrc = { ...(cfg.slotAssets || {}), ...this._sliceBankMap(this.otsSlotAssets, b) };
      const assignmentsSrc = { ...(cfg.assignments || {}), ...this._sliceBankMap(this.customOtsAssignments, b) };

      const items = await this._readBankMediaFilesFromIdb(b);
      if (token !== this._bankSwitchToken) return 0;
      let restored = 0;

      for (const item of items) {
        if (token !== this._bankSwitchToken) return restored;
        const fname = item.fileName;
        if (!fname || !item.base64) continue;
        if (!this.loadedSf2AndSamples.includes(fname)) this.loadedSf2AndSamples.push(fname);

        const target = this._resolveSlotPartForFile(fname, slotAssetsSrc, assignmentsSrc, b);
        const key = `${target.bank}:${target.slot}:${target.part}`;
        const alreadyLoaded = this.otsSamples?.slots?.get?.(key)?.fileName === fname;
        if (alreadyLoaded) {
          restored++;
          continue;
        }

        const buf = base64ToArrayBuffer(item.base64);
        const file = new File([buf], fname, { type: item.mimeType || "application/octet-stream" });
        const prog = target.part === "left" ? this.leftProgram : target.part === "r2" ? this.r2Program : this.r1Program;

        let ok = false;
        if (typeof this.otsSamples?.loadFileForOts === "function") {
          const r = await this.otsSamples.loadFileForOts(file, {
            bank: target.bank,
            slot: target.slot,
            part: target.part,
            program: prog
          });
          ok = Boolean(r?.ok);
        }
        if (!ok && typeof this.samples?.registerAssetForOtsPart === "function") {
          const r = await this.samples.registerAssetForOtsPart(target.part, file, target.bank, prog, target.slot, this);
          ok = Boolean(r?.ok);
        }
        if (ok) restored++;
      }

      if (token !== this._bankSwitchToken) return restored;

      if (cfg.loopMeta?.hash) {
        await this._applyLoopAssetFromBundle(null, cfg.loopMeta);
      } else {
        this.audio?.setLoopAsset?.(null);
        if (this.sty) this.sty.loopInfo = null;
      }

      const sxState = cfg.styleData?.mixer?.samplingPadSX || this.sty?.samplingPadSX || null;
      if (cfg.sxKit?.pads?.length && typeof this.audio?.samplingPadSX?.importKitPackage === "function") {
        await this.audio.samplingPadSX.importKitPackage(cfg.sxKit, {
          targetKit: cfg.sxKit.kitId || sxState?.currentKit || 1,
          loadAfter: true
        }).catch(() => {});
      }
      if (token !== this._bankSwitchToken) return restored;

      if (sxState && this.audio?.samplingPadSX?.applyState) {
        this.audio.samplingPadSX.applyState({
          ...sxState,
          enabled: Boolean(sxState.enabled)
        });
      } else if (!sxState) {
        this.audio?.setDrumSamplerMode?.(false, 10);
      }

      const targetPackId = cfg.activePackId ?? cfg.styleData?.meta?.activePackId ?? null;
      const restoredPackWav = await this._restoreStylePackWavsIfNeeded(targetPackId);
      if (token !== this._bankSwitchToken) return restored;

      this.sty?.syncToAudioEngine?.(this.audio);

      if (restored > 0 || restoredPackWav > 0) {
        this.lastOtsStatus = `Restaurados ${restored} SF2/WAV OTS del bank ${b + 1}${restoredPackWav ? ` • ${restoredPackWav} rack assets` : ""}`;
      }
      this.refreshAllUI();
      return restored + restoredPackWav;
    }

    _ensureEngine() {
      const AudioCtor = window.StyleAudioEngine || window.AudioEngine || null;
      try {
        if (!this.audio && AudioCtor) this.audio = new AudioCtor();
      } catch (e) {
        this._lastInitError = e?.message || String(e);
      }
      try {
        if (this.audio && !this.audio.sf2Rack && typeof window.MX1Sf2Rack === "function") {
          this.audio.sf2Rack = new window.MX1Sf2Rack(this.audio);
        }
      } catch (_) {}
      try {
        if (this.audio && !this.audio.samplingPadSX && typeof window.WorkstationSxRuntime === "function") {
          this.audio.setSamplingPadSX(new window.WorkstationSxRuntime(this.audio));
        }
      } catch (_) {}
      try {
        if (!this.samples && window.SampleSupport) this.samples = new window.SampleSupport(this.audio);
        else if (this.samples && this.audio && !this.samples.audio) this.samples.audio = this.audio;
      } catch (_) {}
      try {
        if (!this.otsSamples && typeof window.OtsSamplesEngine === "function") {
          this.otsSamples = new window.OtsSamplesEngine({
            app: this,
            audio: this.audio,
            support: this.samples
          });
        }
      } catch (_) {}
      try {
        if (!this.sty && window.StyEngine) this.sty = new window.StyEngine();
        if (this.sty && this.audio) this.sty.syncToAudioEngine?.(this.audio);
      } catch (_) {}
      try {
        if (!this.sampleEditor && window.KorgSampleEditor) this.sampleEditor = new window.KorgSampleEditor(this);
      } catch (_) {}

      if (this.audio?.wavRack && !this.audio.wavRack.audio) {
        this.audio.wavRack.audio = this.audio;
      }
      if (this.audio?.sf2Rack && !this.audio.sf2Rack.audio) {
        this.audio.sf2Rack.audio = this.audio;
      }

      this._stripBuiltInStyles();
      this._getXgSynth();
      this._applyMasterBusesAndEq();
      return Boolean(this.sty && this.audio);
    }

    _applyMasterBusesAndEq() {
      if (!this.audio) return;
      try {
        const ctx = this.audio.ctx;
        const master = this.audio.masterGain;
        if (ctx?.createBiquadFilter && master?.connect && !this.audio._externalEqInserted) {
          if (this._eqNodes && this._eqNodes.low.context !== ctx) this._eqNodes = null;
          if (!this._eqNodes) {
            const low = Object.assign(ctx.createBiquadFilter(), { type: "lowshelf" });
            low.frequency.value = 180;
            const mid = Object.assign(ctx.createBiquadFilter(), { type: "peaking", Q: 1.0 });
            mid.frequency.value = 1100;
            const high = Object.assign(ctx.createBiquadFilter(), { type: "highshelf" });
            high.frequency.value = 4200;
            low.connect(mid);
            mid.connect(high);
            high.connect(ctx.destination);
            master.connect(low);
            this.audio._externalEqInserted = true;
            this._eqNodes = { low, mid, high };
          }
          this._eqNodes.low.gain.value = Number(this.masterEq.low) || 0;
          this._eqNodes.mid.gain.value = Number(this.masterEq.mid) || 0;
          this._eqNodes.high.gain.value = Number(this.masterEq.high) || 0;
        }
      } catch (_) {}
    }

    setSamplesMasterVolume(val) {
      this.samplesMasterVol = clampGain(val, 1.5);
      if (this.otsSamples?._otsBus?.gain && this.audio?.ctx) {
        this.otsSamples._otsBus.gain.gain.setTargetAtTime(this.samplesMasterVol, this.audio.ctx.currentTime, 0.015);
      }
      this._applyMasterBusesAndEq();
    }

    setStyleMasterVolume(val) {
      this.styleMasterVol = clampGain(val, 1.5);
      if (this.audio?.acmpGain?.gain && this.audio?.ctx) {
        this.audio.acmpGain.gain.setTargetAtTime(this.styleMasterVol, this.audio.ctx.currentTime, 0.015);
      }
      this._applyMasterBusesAndEq();
    }

    setMasterEq(band, dbVal) {
      if (!["low", "mid", "high"].includes(band)) return;
      this.masterEq[band] = Math.max(-12, Math.min(12, Number(dbVal) || 0));
      this._applyMasterBusesAndEq();
    }

    setMasterVolumeValue(val) {
      const clamped = clampGain(val, 1);
      this.masterVolumeValue = clamped;
      if (typeof this.audio?.setMasterVolume === "function") {
        this.audio.setMasterVolume(clamped);
      } else if (this.audio?.masterGain?.gain && this.audio?.ctx) {
        this.audio.masterGain.gain.setTargetAtTime(clamped, this.audio.ctx.currentTime, 0.015);
      }
      const hiddenSlider = document.getElementById("masterVolume");
      if (hiddenSlider) hiddenSlider.value = String(clamped);
      this._syncConsoleVolumeUI(clamped);
    }

    _syncConsoleVolumeUI(val = this.masterVolumeValue) {
      const pct = Math.round(clampGain(val, 1) * 100);
      const ledColor = pct <= 12 ? "#ef4444" : pct >= 88 ? "#38bdf8" : "#22c55e";
      const unit = document.getElementById("volConsoleUnit");
      if (unit) {
        unit.style.setProperty("--vol-pct", `${pct}%`);
        unit.style.setProperty("--vol-color", ledColor);
      }
      const stage = document.getElementById("masterVolStage");
      if (stage) stage.setAttribute("aria-valuenow", String(pct));
      const pctEl = document.getElementById("masterVolPct");
      if (pctEl) pctEl.textContent = `${pct}%`;
    }

    async loadOtsMediaFileDirect(file, slotIdx = this.otsSlotIndex, partKey = this.activePart) {
      if (!file) {
        this.lastOtsStatus = "No se recibió ningún archivo.";
        this.refreshAllUI();
        return false;
      }
      this._ensureEngine();

      const b = this._bankIdx(this.otsBankIndex);
      const s = Math.max(0, Math.min(3, Number(slotIdx) || 0));
      const p = ["r1", "r2", "left"].includes(String(partKey || "").toLowerCase())
        ? String(partKey).toLowerCase()
        : "r1";
      const prog = p === "left" ? this.leftProgram : p === "r2" ? this.r2Program : this.r1Program;
      const isSf2 = /\.sf2$/i.test(file.name);

      let loadedOk = false;
      let statusMsg = "";

      if (typeof this.otsSamples?.loadFileForOts === "function") {
        const res = await this.otsSamples.loadFileForOts(file, {
          bank: b,
          slot: s,
          part: p,
          program: prog
        });
        loadedOk = Boolean(res?.ok);
        statusMsg = res?.error || res?.warning || "";
      }

      if (!loadedOk && typeof this.samples?.registerAssetForOtsPart === "function") {
        const supRes = await this.samples.registerAssetForOtsPart(p, file, b, prog, s, this);
        loadedOk = Boolean(supRes?.ok);
        statusMsg = supRes?.error || supRes?.warning || "";
      }

      if (!loadedOk) {
        this.lastOtsStatus = statusMsg || `No se pudo cargar ${file.name}`;
        this.refreshAllUI();
        return false;
      }

      if (!this.loadedSf2AndSamples.includes(file.name)) {
        this.loadedSf2AndSamples.push(file.name);
      }

      let savedIdb = false;
      try {
        const arrBuf = await file.arrayBuffer();
        savedIdb = await this._saveMediaFileToIdb(b, file.name, arrBuf, file.type || "application/octet-stream");
      } catch (_) {}

      const key = `${b}:${s}:${p}`;
      this.customOtsAssignments[key] = file.name;
      this.otsSlotAssets[key] = {
        type: isSf2 ? "sf2" : "sample",
        fileName: file.name,
        name: file.name
      };

      const cfg = this._getOtsBankConfig(b);
      cfg.loadedFiles = Array.from(new Set([...(cfg.loadedFiles || []), file.name]));
      cfg.assignments = this._sliceBankMap(this.customOtsAssignments, b);
      cfg.slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
      this._persistBankConfigs();

      const idbNote = savedIdb ? "" : " • AVISO: no se guardó en IDB (cuota/error)";
      this.lastOtsStatus = statusMsg
        ? `Cargado "${file.name}" (${statusMsg})${idbNote}`
        : `Cargado "${file.name}" → OTS ${s + 1} (${p.toUpperCase()})${idbNote}`;
      this.refreshAllUI();
      return true;
    }

    _openOtsMediaPicker() {
      const existing = document.getElementById("psrOtsMediaPicker");
      if (existing) existing.remove();

      const picker = document.createElement("input");
      picker.id = "psrOtsMediaPicker";
      picker.type = "file";
      // Sin `accept` para que Android/iOS/Windows/WebViews no dejen en gris los .sf2 ni .wav
      picker.style.cssText =
        "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;";
      document.body.appendChild(picker);

      let handled = false;
      const cleanup = () => {
        setTimeout(() => picker.remove(), 300);
      };

      picker.addEventListener("change", async (e) => {
        if (handled) return;
        handled = true;
        const f = e.currentTarget?.files?.[0] || null;
        cleanup();

        if (!f) {
          this.lastOtsStatus = "No se seleccionó ningún archivo.";
          this.refreshAllUI();
          return;
        }

        if (!/\.(sf2|wav|mp3|ogg)$/i.test(f.name)) {
          this.lastOtsStatus = `Formato no soportado (${f.name}). Usa SF2 o WAV.`;
          this.refreshAllUI();
          return;
        }

        this.lastOtsStatus = `Cargando "${f.name}"...`;
        this.refreshAllUI();
        await this.loadOtsMediaFileDirect(f, this.otsSlotIndex, this.activePart);
      });

      picker.addEventListener("cancel", () => {
        if (handled) return;
        handled = true;
        cleanup();
        this.lastOtsStatus = "Selección cancelada.";
        this.refreshAllUI();
      });

      picker.click();
    }

    _toggleEditorNodes(show) {
      const restore = (node) => {
        if (!(node instanceof Element)) return;
        if (show) {
          node.hidden = false;
          node.removeAttribute("hidden");
          node.removeAttribute("aria-hidden");
          ["display", "visibility", "opacity", "pointer-events"].forEach((p) => node.style.removeProperty(p));
          if (getComputedStyle(node).display === "none") node.style.setProperty("display", "flex", "important");
          node.style.setProperty("visibility", "visible", "important");
          node.style.setProperty("opacity", "1", "important");
          node.style.setProperty("pointer-events", "auto", "important");
          node.classList.add("open", "active", "visible", "show", "is-open");
        } else {
          node.hidden = true;
          node.style.setProperty("display", "none", "important");
          node.style.setProperty("visibility", "hidden", "important");
          node.style.setProperty("opacity", "0", "important");
          node.style.setProperty("pointer-events", "none", "important");
          node.classList.remove("open", "active", "visible", "show", "is-open");
          node.setAttribute("aria-hidden", "true");
        }
      };
      ["overlay", "modal", "root", "el", "container", "backdrop", "dialog"].forEach((p) => restore(this.sampleEditor?.[p]));
      document.querySelectorAll(EDITOR_SELECTORS).forEach((el) => {
        if (el.id !== "lcdTabDrawer" && !el.closest("#lcdTabDrawer")) restore(el);
      });
    }

    openSampleEditor(partKey = null) {
      this._ensureEngine();
      const part = String(partKey || this.activePart || "r1").toLowerCase();
      if (["r1", "r2", "left"].includes(part)) this.activePart = part;
      if (!this.sampleEditor && window.KorgSampleEditor) this.sampleEditor = new window.KorgSampleEditor(this);
      if (this.sampleEditor) {
        Object.assign(this.sampleEditor, {
          app: this,
          audio: this.audio,
          samples: this.samples,
          activePart: this.activePart,
          isOpen: true
        });
        this._toggleEditorNodes(true);
        try {
          this.sampleEditor.open?.(this.activePart);
        } catch (_) {}
        this._toggleEditorNodes(true);
      }
      return Boolean(this.sampleEditor);
    }

    closeSampleEditorSafely() {
      if (this.sampleEditor) {
        this.sampleEditor.isOpen = false;
        try {
          this.sampleEditor.close?.();
        } catch (_) {}
      }
      this._toggleEditorNodes(false);
    }

    openVerticalMixer() {
      this._ensureEngine();
      let modal = document.getElementById("psrVerticalMixerModal");
      if (!modal) {
        modal = document.createElement("div");
        modal.id = "psrVerticalMixerModal";
        modal.style.cssText =
          "position:fixed;inset:0;z-index:9990;background:rgba(2,8,18,0.86);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:12px;";
        document.body.appendChild(modal);
        modal.addEventListener("click", (e) => {
          if (e.target === modal) this.closeVerticalMixer();
        });
      }

      const vRangeStyle =
        "writing-mode:vertical-lr;direction:rtl;-webkit-appearance:slider-vertical;appearance:slider-vertical;width:24px;height:110px;cursor:pointer;touch-action:none;accent-color:#38bdf8;margin:2px 0;";

      const partItems = ["r1", "r2", "left"].map((k) => ({
        kind: "part",
        key: k,
        label: k.toUpperCase(),
        vol: this.partVolumes[k],
        muted: this.partMuted[k],
        enabled: k === "r1" ? this.partR1 : k === "r2" ? this.partR2 : this.partLeft
      }));

      const chItems = MIXER_CHANNELS.map((ch) => {
        const fx = this._getChannelFx(ch);
        return { kind: "ch", key: String(ch), label: CHANNEL_LABELS[ch], vol: fx.volume, muted: fx.mute, enabled: true };
      });

      const isOn = (item) => item.enabled && !item.muted && item.vol > 0.005;

      const stripsHtml = [...partItems, ...chItems]
        .map((item) => {
          const attrF = item.kind === "part" ? `data-vmx-fader-part="${item.key}"` : `data-vmx-fader-ch="${item.key}"`;
          const attrM = item.kind === "part" ? `data-vmx-mute-part="${item.key}"` : `data-vmx-mute-ch="${item.key}"`;
          const attrV = item.kind === "part" ? `data-vmx-val-part="${item.key}"` : `data-vmx-val-ch="${item.key}"`;
          return `
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:4px;min-width:44px;background:rgba(15,23,42,0.92);border:1px solid rgba(56,189,248,0.25);border-radius:7px;padding:6px 4px;">
              <span ${attrV} style="font-size:10px;font-weight:700;color:#7dd3fc;">${Math.round(item.vol * 100)}%</span>
              <input type="range" ${attrF} min="0" max="1.4" step="0.02" value="${item.vol}" style="${vRangeStyle}" />
              <button type="button" ${attrM} class="hw-btn small ${isOn(item) ? "active" : ""}" style="padding:2px 4px;font-size:9px;width:100%;touch-action:manipulation;">${item.label}</button>
            </div>`;
        })
        .join("");

      const eqBand = (id, label, val) => `
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span id="vmxLblEq${id}">EQ ${label}: <strong>${val > 0 ? "+" : ""}${val} dB</strong></span>
          <input type="range" id="vmxEq${id}" min="-12" max="12" step="1" value="${val}" style="height:18px;touch-action:none;accent-color:#38bdf8;" />
        </div>`;

      modal.innerHTML = `
        <div style="width:100%;max-width:760px;max-height:92vh;overflow-y:auto;background:#071324;border:1px solid #38bdf8;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 40px rgba(0,0,0,0.65);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid rgba(125,211,252,0.22);padding-bottom:8px;">
            <strong style="font-size:13px;color:#7dd3fc;letter-spacing:0.5px;">MIXER VERTICAL • CANALES, MASTERS & EQ</strong>
            <button type="button" id="btnCloseVerticalMixer" class="hw-btn small active" style="padding:4px 10px;font-size:11px;">✕ CERRAR</button>
          </div>
          <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;">${stripsHtml}</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;border-top:1px solid rgba(125,211,252,0.2);padding-top:10px;font-size:11px;color:#bae6fd;">
            <div style="display:flex;flex-direction:column;gap:4px;background:rgba(15,23,42,0.75);padding:8px;border-radius:8px;border:1px solid rgba(148,163,184,0.2);">
              <span id="vmxLblSamples">MASTER SAMPLES: <strong>${Math.round(this.samplesMasterVol * 100)}%</strong></span>
              <input type="range" id="vmxSamplesVol" min="0" max="1.5" step="0.02" value="${this.samplesMasterVol}" style="height:18px;touch-action:none;accent-color:#34d399;" />
            </div>
            <div style="display:flex;flex-direction:column;gap:4px;background:rgba(15,23,42,0.75);padding:8px;border-radius:8px;border:1px solid rgba(148,163,184,0.2);">
              <span id="vmxLblStyle">MASTER STYLE: <strong>${Math.round(this.styleMasterVol * 100)}%</strong></span>
              <input type="range" id="vmxStyleVol" min="0" max="1.5" step="0.02" value="${this.styleMasterVol}" style="height:18px;touch-action:none;accent-color:#38bdf8;" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;background:rgba(15,23,42,0.75);padding:8px;border-radius:8px;border:1px solid rgba(148,163,184,0.2);font-size:11px;color:#e2e8f0;">
            ${eqBand("Low", "LOW", this.masterEq.low)}
            ${eqBand("Mid", "MID", this.masterEq.mid)}
            ${eqBand("High", "HIGH", this.masterEq.high)}
          </div>
        </div>`;
      modal.style.display = "flex";

      modal.querySelector("#btnCloseVerticalMixer")?.addEventListener("click", () => this.closeVerticalMixer());
      modal.querySelectorAll("[data-vmx-fader-part]").forEach((s) =>
        s.addEventListener("input", (e) => {
          const k = s.dataset.vmxFaderPart;
          const v = Number(e.target.value);
          this.partVolumes[k] = v;
          const badge = modal.querySelector(`[data-vmx-val-part="${k}"]`);
          if (badge) badge.textContent = `${Math.round(v * 100)}%`;
        })
      );
      modal.querySelectorAll("[data-vmx-mute-part]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const k = btn.dataset.vmxMutePart;
          this.partMuted[k] = !this.partMuted[k];
          if (!this.partMuted[k]) {
            if (k === "r1") this.partR1 = true;
            if (k === "r2") this.partR2 = true;
            if (k === "left") this.partLeft = true;
          }
          btn.classList.toggle("active", !this.partMuted[k] && this.partVolumes[k] > 0.005);
          this.refreshAllUI();
        })
      );
      modal.querySelectorAll("[data-vmx-fader-ch]").forEach((s) =>
        s.addEventListener("input", (e) => {
          const ch = Number(s.dataset.vmxFaderCh);
          const v = Number(e.target.value);
          const badge = modal.querySelector(`[data-vmx-val-ch="${ch}"]`);
          if (badge) badge.textContent = `${Math.round(v * 100)}%`;
          this._setChannelFx(ch, { volume: v });
        })
      );
      modal.querySelectorAll("[data-vmx-mute-ch]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const ch = Number(btn.dataset.vmxMuteCh);
          const cur = this._getChannelFx(ch);
          const nextMute = !cur.mute;
          this._setChannelFx(ch, { mute: nextMute });
          btn.classList.toggle("active", !nextMute && cur.volume > 0.005);
        })
      );
      const bindRange = (id, lblSel, setter, fmt) => {
        modal.querySelector(id)?.addEventListener("input", (e) => {
          setter(e.target.value);
          const lbl = modal.querySelector(lblSel);
          if (lbl) lbl.textContent = fmt();
        });
      };
      bindRange("#vmxSamplesVol", "#vmxLblSamples strong", (v) => this.setSamplesMasterVolume(v), () => `${Math.round(this.samplesMasterVol * 100)}%`);
      bindRange("#vmxStyleVol", "#vmxLblStyle strong", (v) => this.setStyleMasterVolume(v), () => `${Math.round(this.styleMasterVol * 100)}%`);
      ["Low", "Mid", "High"].forEach((band) => {
        const key = band.toLowerCase();
        bindRange(
          `#vmxEq${band}`,
          `#vmxLblEq${band} strong`,
          (v) => this.setMasterEq(key, v),
          () => `${this.masterEq[key] > 0 ? "+" : ""}${this.masterEq[key]} dB`
        );
      });
    }

    closeVerticalMixer() {
      const modal = document.getElementById("psrVerticalMixerModal");
      if (modal) modal.style.display = "none";
      if (this.activeTab === "mixer") {
        this.activeTab = "main";
        this.refreshAllUI();
      }
    }

    _getOtsBankConfig(bankIdx = this.otsBankIndex) {
      const b = this._bankIdx(bankIdx);
      const fb = OTS_BANKS[b] || { name: `Bank ${b + 1}`, slots: DEFAULT_OTS_SLOTS };
      return (this.otsBankConfigs[b] ??= {
        bank: b,
        name: fb.name || `Bank ${b + 1}`,
        styleId: null,
        activePackId: null,
        loopMeta: null,
        sxKit: null,
        styleName: "New Style",
        styleData: null,
        sampleAssets: null,
        loadedFiles: [],
        otsSlots: cloneJson(fb.slots, null),
        assignments: {},
        slotAssets: {},
        savedAt: null
      });
    }

    setOtsBankName(bankIdx, newName) {
      const b = this._bankIdx(bankIdx);
      const cfg = this._getOtsBankConfig(b);
      const clean = String(newName || "").trim();
      if (clean) {
        cfg.name = clean;
        this._ensureBankSlotEntry(b, clean, cfg.otsSlots);
        this.lastOtsStatus = `Bank renombrado a "${clean}"`;
      }
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    async stepBank(delta) {
      const token = ++this._bankSwitchToken;
      const maxExisting = Math.max(
        OTS_BANKS.length,
        ...Object.keys(this.otsBankConfigs || {}).map((k) => Number(k) + 1 || 0),
        2
      );
      const total = Math.min(MAX_BANKS, maxExisting);
      const prevPackId = this.sty?.activePackId || this.audio?.wavRack?.activeScope || null;
      const nextIdx = (this._bankIdx(this.otsBankIndex) + (Number(delta) || 0) + total) % total;
      this.otsBankIndex = this.activeOtsBank = nextIdx;

      this.audio?.stopAll?.();
      this.audio?.sf2Rack?.stopAll?.();
      this.audio?.setLoopAsset?.(null);

      const cfg = this._getOtsBankConfig(nextIdx);
      this._ensureBankSlotEntry(nextIdx, cfg.name, cfg.otsSlots);

      const nextPackId = cfg.activePackId ?? cfg.styleData?.meta?.activePackId ?? null;
      if (prevPackId && prevPackId !== nextPackId && prevPackId !== "global") {
        this.audio?.wavRack?.setScope?.(nextPackId || "global");
      }

      if (cfg.styleData || cfg.styleId) {
        const snap = cloneJson(cfg.styleData, null) || {};
        const styleId = snap?.meta?.styleId || cfg.styleId || this.sty?.styleId || this._generateStyleId();
        snap.meta = {
          ...(snap.meta && typeof snap.meta === "object" ? snap.meta : {}),
          styleId,
          activePackId: nextPackId
        };
        this._applyStyleSnapshot(snap);
      } else {
        this._resetStyleToBlank("New Style");
        cfg.styleId = this.sty?.styleId || this._generateStyleId();
        cfg.activePackId = null;
        cfg.loopMeta = null;
        cfg.sxKit = null;
        cfg.styleName = "New Style";
        cfg.styleData = this._snapshotCurrentStyle();
        this._persistBankConfigs();
      }

      await this._hydrateBankMediaFromIdb(nextIdx, { token, skipSnapshotApply: true });
      if (token !== this._bankSwitchToken) return;

      this._applyOtsSlot(this.otsSlotIndex, true);
      this.refreshAllUI();
    }

    _snapshotCurrentStyle() {
      if (!this.sty) return null;
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const styleId =
        this.sty.styleId ||
        cfg?.styleId ||
        cfg?.styleData?.meta?.styleId ||
        this._generateStyleId();
      this.sty.styleId = styleId;

      const activePackId =
        this.sty.activePackId ??
        cfg?.activePackId ??
        cfg?.styleData?.meta?.activePackId ??
        null;

      const curBars = this._extractSectionBars(this.sty, false);
      const sectionBars = Object.keys(curBars).length
        ? curBars
        : this._extractSectionBars(cfg?.styleData, false);

      const channelFx = {};
      MIXER_CHANNELS.forEach((ch) => {
        channelFx[ch] = this._getChannelFx(ch);
      });
      const channelSf2 = sanitizeSf2Map(this.sty.channelSf2 || this.audio?.channelSf2);
      const sxState = this.audio?.getSamplingPadSXState?.() || this.sty.samplingPadSX || cfg?.styleData?.mixer?.samplingPadSX || null;

      const raw = {
        format: "mx1-style-v1",
        exportedAt: new Date().toISOString(),
        meta: {
          styleId,
          styleName: this.sty.styleName || "New Style",
          tempo: Number(this.sty.tempo) || 120,
          timeSignature: this.sty.timeSignature || "4/4",
          currentSection: this.sty.currentSection || "MAIN A",
          currentChord: this.sty.currentChord || "C",
          activePresetId: this.sty.activePresetId ?? null,
          activePackId
        },
        arrangement: {
          sectionBars
        },
        mixer: {
          channelPrograms: cloneJson(this.sty.channelPrograms, {}),
          channelBanks: cloneJson(this.sty.channelBanks, {}),
          channelEditConfig: cloneJson(this.sty.channelEditConfig, {}),
          channelRules: cloneJson(this.sty.channelRules, {}),
          channelFx,
          channelSf2,
          drumNoteVolumes: cloneJson(this.sty.drumNoteVolumes, {}),
          mutedChannels: cloneJson(this.sty.mutedChannels, []),
          soloChannels: cloneJson(this.sty.soloChannels, []),
          ...(sxState ? { samplingPadSX: cloneJson(sxState, null) } : {})
        },
        patterns: cloneJson(this.sty.patterns, {})
      };
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(raw);
        if (res.ok && res.style) {
          res.style.meta = {
            ...(res.style.meta || {}),
            styleId,
            activePackId,
            activePresetId: this.sty.activePresetId ?? res.style.meta?.activePresetId ?? null
          };
          res.style.arrangement = {
            ...(res.style.arrangement || {}),
            sectionBars: cloneJson(sectionBars, {})
          };
          res.style.mixer = {
            ...(res.style.mixer || {}),
            channelSf2: sanitizeSf2Map(res.style.mixer?.channelSf2 || channelSf2),
            ...(sxState ? { samplingPadSX: cloneJson(sxState, null) } : {})
          };
          return res.style;
        }
      }
      return raw;
    }

    _applyStyleSnapshot(snapshot) {
      if (!this.sty || !snapshot || typeof snapshot !== "object") return;
      const applyToken = ++this._snapshotApplyToken;
      const incomingBars = this._extractSectionBars(snapshot, false);
      let normalized = snapshot;
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(snapshot);
        if (res.ok && res.style) normalized = res.style;
      }
      const meta = normalized.meta || normalized;
      const mixer = normalized.mixer || normalized;
      const arr = normalized.arrangement || normalized;

      const styleId =
        meta.styleId ||
        snapshot?.meta?.styleId ||
        snapshot?.styleId ||
        this._generateStyleId();
      this.sty.styleId = styleId;

      const activePackId = meta.activePackId || snapshot?.meta?.activePackId || null;
      this.sty.activePackId = activePackId || null;
      this._setAudioRacksScope(this.sty.activePackId || "global");

      const incomingEditCfg = mixer.channelEditConfig || normalized.channelEditConfig;
      if (!incomingEditCfg?.[11] && this.sty?.channelEditConfig?.[11]) {
        this.sty.channelEditConfig[11] = {
          ...this.sty.channelEditConfig[11],
          octaveShift: 0
        };
      }

      const incomingSf2 = sanitizeSf2Map(mixer.channelSf2 || normalized.channelSf2);
      const incomingSx = mixer.samplingPadSX || snapshot?.mixer?.samplingPadSX || null;

      const prevPresetId = this.sty.activePresetId ?? null;
      if (typeof this.sty.applySnapshot === "function") {
        this.sty.applySnapshot(normalized);
        this.sty.styleId = styleId;
        this.sty.activePackId = activePackId || null;
        if (meta.activePresetId === undefined || meta.activePresetId === null) {
          this.sty.activePresetId = prevPresetId;
        }
      } else {
        if (meta.styleName) this.sty.styleName = meta.styleName;
        if (meta.tempo) this.sty.tempo = Number(meta.tempo) || 120;
        if (meta.timeSignature) this.sty.timeSignature = meta.timeSignature;
        if (meta.currentChord) this.sty.currentChord = meta.currentChord;
        if (meta.activePresetId !== undefined && meta.activePresetId !== null) {
          this.sty.activePresetId = meta.activePresetId;
        }
        if (mixer.channelPrograms) this.sty.channelPrograms = cloneJson(mixer.channelPrograms, {});
        if (mixer.channelBanks) this.sty.channelBanks = cloneJson(mixer.channelBanks, {});
        if (normalized.patterns) this.sty.patterns = cloneJson(normalized.patterns, {});
        this.sty.sectionBars = cloneJson(incomingBars, {});
        if (meta.currentSection) this.sty.setSection?.(meta.currentSection, this.audio);
      }

      this.sty.channelSf2 = cloneJson(incomingSf2, {});
      this.sty.samplingPadSX = incomingSx ? cloneJson(incomingSx, null) : null;
      this.sty.sectionBars = cloneJson(
        Object.keys(incomingBars).length ? incomingBars : (arr.sectionBars || {}),
        {}
      );

      const tempo = Number(this.sty.tempo || meta.tempo || 120);
      this.audio?.setTempo?.(tempo);
      this.channelFx = {};
      if (mixer.channelFx && typeof mixer.channelFx === "object") {
        Object.entries(mixer.channelFx).forEach(([chStr, fx]) => {
          const ch = Number(chStr);
          if (Number.isFinite(ch) && fx) this._setChannelFx(ch, fx);
        });
      }
      if (this.audio) {
        this.audio.sf2Rack?.stopAll?.();
        const scope = this.sty.activePackId || "global";
        const mergedSf2 = {};
        SF2_CHANNELS.forEach((ch) => {
          mergedSf2[ch] = incomingSf2[ch] || (this.audio.sf2Rack?.hasSf2?.(ch, scope) ? this.audio.channelSf2?.[ch] || { scope } : null);
        });
        this.audio.channelSf2 = cloneJson(mergedSf2, {});
        if (incomingSx && this.audio.samplingPadSX?.applyState) {
          this.audio.samplingPadSX.applyState({
            ...incomingSx,
            enabled: Boolean(incomingSx.enabled)
          });
        } else {
          this.audio.setDrumSamplerMode?.(false, 10);
        }
        if (typeof this.audio.loadStylePackage === "function") {
          void this.audio.loadStylePackage({
            ...normalized,
            meta: { ...(normalized.meta || {}), activePackId: scope },
            mixer: {
              ...(normalized.mixer || {}),
              channelSf2: cloneJson(mergedSf2, {}),
              ...(incomingSx ? { samplingPadSX: { ...cloneJson(incomingSx, null), enabled: Boolean(incomingSx.enabled) } } : {})
            }
          }).then(() => {
            if (applyToken !== this._snapshotApplyToken || this.sty?.styleId !== styleId) return;
            this.audio.wavRack?.setScope?.(scope);
            if (this.audio.ctx) this.audio.wavRack?.decodePendingBuffers?.(this.audio.ctx);
            this.sty?.syncToAudioEngine?.(this.audio);
          });
        } else if (typeof this.audio.applyBankSnapshot === "function") {
          this.audio.applyBankSnapshot({
            tempo,
            channelPrograms: this.sty.channelPrograms,
            channelBanks: this.sty.channelBanks,
            channelFx: mixer.channelFx || this.channelFx,
            channelSf2: cloneJson(mergedSf2, {}),
            drumNoteVolumes: mixer.drumNoteVolumes,
            mutedChannels: mixer.mutedChannels,
            soloChannels: mixer.soloChannels
          });
        } else if (this.sty.channelPrograms) {
          Object.entries(this.sty.channelPrograms).forEach(([ch, prog]) => {
            this.audio.setChannelProgram?.(Number(ch), normalizeXgProgram(prog), Number(this.sty.channelBanks?.[ch] ?? 0));
          });
          this.audio.refreshStyle?.(this.sty);
        }
      }
      this.sty.syncToAudioEngine?.(this.audio);
      try {
        this.sty.saveDraftToStorage?.();
      } catch (_) {}
    }

    _sliceBankMap(sourceMap, bankIdx) {
      const prefix = `${this._bankIdx(bankIdx)}:`;
      const out = {};
      Object.entries(sourceMap || {}).forEach(([k, v]) => {
        if (k.startsWith(prefix)) out[k] = v;
      });
      return out;
    }

    _replaceBankMapSlice(targetMap, bankIdx, nextSlice) {
      const prefix = `${this._bankIdx(bankIdx)}:`;
      Object.keys(targetMap || {}).forEach((k) => {
        if (k.startsWith(prefix)) delete targetMap[k];
      });
      if (nextSlice && typeof nextSlice === "object") {
        Object.entries(nextSlice).forEach(([k, v]) => {
          if (k.startsWith(prefix)) targetMap[k] = v;
        });
      }
    }

    saveBank(bankIdx = this.otsBankIndex, customStyleName = null) {
      try {
        this._ensureEngine();
        const b = this._bankIdx(bankIdx);
        const cfg = this._getOtsBankConfig(b);
        const renameInput = document.getElementById("inputRenameBank")?.value?.trim();
        if (renameInput) {
          cfg.name = renameInput;
          this._ensureBankSlotEntry(b, cfg.name, cfg.otsSlots);
        }
        const snapshot = this._snapshotCurrentStyle() || { styleName: cfg.styleName || "New Style" };
        if (customStyleName?.trim()) {
          if (snapshot.meta) snapshot.meta.styleName = customStyleName.trim();
          if (this.sty) this.sty.styleName = customStyleName.trim();
        }
        const resolvedStyleId =
          snapshot.meta?.styleId || cfg.styleId || this.sty?.styleId || this._generateStyleId();
        if (snapshot.meta) snapshot.meta.styleId = resolvedStyleId;
        if (this.sty) this.sty.styleId = resolvedStyleId;
        cfg.styleId = resolvedStyleId;

        const resolvedName = snapshot.meta?.styleName || snapshot.styleName || cfg.styleName || "New Style";
        cfg.styleName = resolvedName;
        cfg.activePackId = snapshot.meta?.activePackId ?? cfg.activePackId ?? this.sty?.activePackId ?? null;
        if (snapshot.meta) snapshot.meta.activePackId = cfg.activePackId;
        cfg.styleData = cloneJson(snapshot, snapshot);
        cfg.otsSlots = cloneJson(this._getBankSlots(b), []);
        cfg.assignments = this._sliceBankMap(this.customOtsAssignments, b);
        cfg.slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
        cfg.loadedFiles = Array.isArray(cfg.loadedFiles) ? cfg.loadedFiles.slice() : [];
        cfg.savedAt = new Date().toISOString();
        try {
          this.sty?.saveDraftToStorage?.();
        } catch (_) {}
        const storageOk = this._persistBankConfigs();
        this.lastOtsStatus = storageOk
          ? `Bank "${cfg.name}" guardado (style "${resolvedName}" • ID ${resolvedStyleId}).`
          : `Bank "${cfg.name}" guardado en memoria (revisa aviso de cuota).`;
        this.refreshAllUI();
        return true;
      } catch (err) {
        this.lastOtsStatus = `Error al guardar bank: ${err?.message || err}`;
        this.refreshAllUI();
        return false;
      }
    }

    assignVoiceOrSampleToOts(slotIdx, voiceOrSample) {
      const b = this._bankIdx();
      const s = Math.max(0, Math.min(3, Number(slotIdx) || 0));
      const part = String(this.activePart || "r1").toLowerCase();
      const cfg = this._getOtsBankConfig(b);
      const slots = this._getBankSlots(b);
      const slotCfg = slots[s];
      const key = `${b}:${s}:${part}`;

      if (typeof voiceOrSample?.prog === "number") {
        const prog = clampProg(voiceOrSample.prog);
        const vName = voiceOrSample.name || getVoiceName(prog);
        if (part === "left") {
          this.leftProgram = prog;
          this.partLeft = true;
          if (slotCfg) slotCfg.leftProg = prog;
        } else if (part === "r2") {
          this.r2Program = prog;
          this.partR2 = true;
          if (slotCfg) slotCfg.r2Prog = prog;
        } else {
          this.r1Program = prog;
          this.partR1 = true;
          if (slotCfg) slotCfg.r1Prog = prog;
        }
        this.customOtsAssignments[key] = vName;
        this.otsSlotAssets[key] = { type: "gm", prog, name: vName };
        this.lastOtsStatus = `${vName} -> OTS ${s + 1} (${part.toUpperCase()})`;
      } else if (voiceOrSample?.id) {
        const label = voiceOrSample.name || voiceOrSample.id;
        this.customOtsAssignments[key] = label;
        this.otsSlotAssets[key] = { type: "file", fileName: label, name: label };
        this.lastOtsStatus = `"${label}" -> OTS ${s + 1} (${part.toUpperCase()})`;
      }

      cfg.otsSlots = cloneJson(slots, null);
      this._ensureBankSlotEntry(b, cfg.name, cfg.otsSlots);
      cfg.assignments = this._sliceBankMap(this.customOtsAssignments, b);
      cfg.slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    deleteLoadedFileOrAsset(fileNameOrPart) {
      if (!fileNameOrPart) return;
      const target = String(fileNameOrPart);
      const b = this._bankIdx();
      this.loadedSf2AndSamples = this.loadedSf2AndSamples.filter((f) => f !== target);
      void this._deleteMediaFileFromIdb(b, target);
      Object.keys(this.otsSlotAssets).forEach((k) => {
        const val = this.otsSlotAssets[k];
        if (val?.fileName === target || k.endsWith(`:${target.toLowerCase()}`)) {
          delete this.otsSlotAssets[k];
          delete this.customOtsAssignments[k];
        }
      });
      this.otsSamples?.slots?.forEach((entry, k) => {
        if (entry?.fileName === target) this.otsSamples.slots.delete(k);
      });
      const cfg = this._getOtsBankConfig(b);
      cfg.loadedFiles = (cfg.loadedFiles || []).filter((f) => f !== target);
      cfg.slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
      cfg.assignments = this._sliceBankMap(this.customOtsAssignments, b);
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    async exportOtsBankBackup(bankIdx = this.otsBankIndex) {
      try {
        this._ensureEngine();
        const b = this._bankIdx(bankIdx);
        const cfg = this._getOtsBankConfig(b);

        const rawSnapshot =
          this._snapshotCurrentStyle() ||
          this.sty?.exportStylePackage?.() ||
          cfg.styleData ||
          { styleName: cfg.styleName || "New Style" };
        const styleId = rawSnapshot?.meta?.styleId || cfg.styleId || this.sty?.styleId || this._generateStyleId();
        const stylePkg = cloneJson(rawSnapshot, rawSnapshot);
        stylePkg.meta = {
          ...(stylePkg.meta && typeof stylePkg.meta === "object" ? stylePkg.meta : {}),
          styleId,
          styleName: stylePkg.meta?.styleName || cfg.styleName || "New Style"
        };

        this.saveBank(b, stylePkg.meta.styleName);

        const title = String(cfg.name || stylePkg.meta.styleName || `bank_${b + 1}`).trim();
        const backupId = `bkp_bank${b + 1}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const exportedAt = new Date().toISOString();

        this.lastOtsStatus = `Creando respaldo "${title}" (Bank ${b + 1})...`;
        this.refreshAllUI();

        const { sf2Files, extraMedia } = await this._collectBankSf2AndMedia(b);
        const assignments = this._sliceBankMap(this.customOtsAssignments, b);
        const slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
        const sectionBars = this._extractSectionBars(stylePkg, false);
        const loopInfo = await this._collectLoopInfoForBundle(cfg);
        const otsSlots = cloneJson(this._getBankSlots(b), []);
        const scopeId = stylePkg.meta.activePackId || cfg.activePackId || this.sty?.activePackId || null;
        const sxState = this.audio?.getSamplingPadSXState?.() || stylePkg.mixer?.samplingPadSX || null;

        let bundle = null;
        const baseSlug =
          String(title)
            .toLowerCase()
            .replace(/[^a-z0-9-_]+/gi, "_")
            .replace(/^_+|_+$/g, "") || `bank_${b + 1}`;
        let safeName = `${baseSlug}_bank${b + 1}`;
        let usedFallback = false;

        if (window.MX1ExpansionLoader?.buildMx1Bundle) {
          try {
            const built = await window.MX1ExpansionLoader.buildMx1Bundle({
              stylePkg,
              audioEngine: this.audio,
              title,
              loopInfo,
              scopeId,
              creatorState: {
                bankIndex: b,
                bankName: cfg.name,
                backupId,
                styleId,
                sectionBars,
                otsSlots,
                assignments,
                slotAssets,
                loadedFiles: Array.from(new Set([...(cfg.loadedFiles || []), ...sf2Files.map((x) => x.fileName)])),
                ...(sxState ? { samplingPadSX: sxState } : {})
              }
            });
            if (built?.bundle && typeof built.bundle === "object") {
              bundle = built.bundle;
              if (built.safeName) {
                const cleanSlug = String(built.safeName).replace(/(\.mx1)?\.json$/i, "");
                safeName = cleanSlug.endsWith(`_bank${b + 1}`) ? cleanSlug : `${cleanSlug}_bank${b + 1}`;
              }
            }
          } catch (loaderErr) {
            console.warn("buildMx1Bundle falló, usando respaldo directo:", loaderErr);
            bundle = null;
          }
        }

        if (!bundle || typeof bundle !== "object") {
          usedFallback = true;
          bundle = {
            format: "mx1-bundle-v1",
            bundleVersion: 1,
            backupId,
            exportedAt,
            pack: {
              packId: scopeId || `mx1_bank_${b + 1}_${Date.now()}`,
              title,
              sampleCount: 0,
              wavMappingCount: 0,
              sf2MappingCount: 0
            },
            style: stylePkg,
            otsSlots,
            assignments,
            slotAssets,
            loopAsset: loopInfo && loopInfo.base64 ? loopInfo : null,
            wavMappings: [],
            sf2Mappings: [],
            samples: {}
          };
        } else {
          bundle.backupId = backupId;
          bundle.exportedAt = bundle.exportedAt || exportedAt;
        }

        if (cfg.sxKit) {
          bundle.sxKit = cloneJson(cfg.sxKit, null);
        }

        if (bundle?.pack?.packId && !cfg.activePackId) {
          cfg.activePackId = bundle.pack.packId;
          this._persistBankConfigs();
        }

        bundle.style = stylePkg;
        bundle.otsSlots = otsSlots;
        bundle.assignments = assignments;
        bundle.slotAssets = slotAssets;
        bundle.bankAssets = {
          bankIndex: b,
          bankName: cfg.name,
          backupId,
          styleId,
          sectionBars,
          otsSlots,
          assignments,
          slotAssets,
          loadedFiles: Array.from(
            new Set([
              ...(cfg.loadedFiles || []),
              ...sf2Files.map((x) => x.fileName),
              ...extraMedia.map((x) => x.fileName)
            ])
          ),
          sf2Files,
          extraMedia
        };

        const fileName = `${safeName}.mx1.json`;
        let downloaded = false;

        if (!usedFallback && typeof window.MX1ExpansionLoader?.downloadMx1JsonFile === "function") {
          try {
            window.MX1ExpansionLoader.downloadMx1JsonFile(bundle, safeName);
            downloaded = true;
          } catch (_) {
            downloaded = false;
          }
        }
        if (!downloaded) {
          downloadJsonFile(bundle, fileName);
        }

        const wavCount = Array.isArray(bundle.wavMappings) ? bundle.wavMappings.length : 0;
        const sf2Count = (Array.isArray(bundle.sf2Mappings) ? bundle.sf2Mappings.length : 0) + sf2Files.length;
        this.lastOtsStatus = `Respaldo creado: ${fileName} (Bank ${b + 1} • ${wavCount} WAV, ${sf2Count} SF2${bundle.loopAsset ? ", Loop OK" : ""}${usedFallback ? ", Directo" : ""})`;
        this.refreshAllUI();
        return true;
      } catch (err) {
        this.lastOtsStatus = `Error al crear respaldo: ${err?.message || err}`;
        showMobileError(this.lastOtsStatus, "export", "js/app.js", extractErrorCode(err) || "EXPORT_ERR");
        this.refreshAllUI();
        return false;
      }
    }

    _resolveSlotPartForFile(fileName, slotAssets = {}, assignments = {}, fallbackBank = 0) {
      const target = String(fileName || "");
      for (const [key, asset] of Object.entries(slotAssets || {})) {
        if (asset?.fileName === target || asset?.name === target) {
          const parts = key.split(":");
          if (parts.length === 3) {
            return {
              bank: this._bankIdx(Number(parts[0]) || fallbackBank),
              slot: Math.max(0, Math.min(3, Number(parts[1]) || 0)),
              part: ["r1", "r2", "left"].includes(parts[2]) ? parts[2] : "r1"
            };
          }
        }
      }
      for (const [key, val] of Object.entries(assignments || {})) {
        if (val === target) {
          const parts = key.split(":");
          if (parts.length === 3) {
            return {
              bank: this._bankIdx(Number(parts[0]) || fallbackBank),
              slot: Math.max(0, Math.min(3, Number(parts[1]) || 0)),
              part: ["r1", "r2", "left"].includes(parts[2]) ? parts[2] : "r1"
            };
          }
        }
      }
      return { bank: this._bankIdx(fallbackBank), slot: 0, part: "r1" };
    }

    async importStyleOrBackupFile(file, targetBankIdx = this.otsBankIndex, mode = "auto") {
      if (!file) return false;
      try {
        this._ensureEngine();
        const parsed = JSON.parse(await file.text());
        const b = this._bankIdx(targetBankIdx);
        const cfg = this._getOtsBankConfig(b);

        this.stopPlayback();
        this.audio?.stopAll?.();
        this.audio?.sf2Rack?.stopAll?.();
        this.audio?.setLoopAsset?.(null);

        const bankAssets = parsed?.bankAssets && typeof parsed.bankAssets === "object" ? parsed.bankAssets : null;
        const isMx1 =
          parsed?.format === "mx1-bundle-v1" ||
          Boolean(parsed?.style || parsed?.styleData) ||
          (parsed?.samples && typeof parsed.samples === "object" && (Array.isArray(parsed?.wavMappings) || Array.isArray(parsed?.sf2Mappings)));

        const incomingBars = this._extractSectionBars(
          parsed?.style || parsed?.styleData || bankAssets || parsed?.creatorState,
          false
        );
        const incomingSxKit = parsed?.sxKit || parsed?.style?.sxKit || parsed?.styleData?.sxKit || null;

        const applyStyleFn = async (stylePkg, title, packMeta = null) => {
          const migrated =
            typeof window.validateAndMigrateStyle === "function"
              ? window.validateAndMigrateStyle(stylePkg)
              : { ok: true, style: stylePkg };
          const cleanStyle = migrated.ok && migrated.style ? migrated.style : stylePkg;
          const styleId =
            cleanStyle?.meta?.styleId ||
            stylePkg?.meta?.styleId ||
            bankAssets?.styleId ||
            parsed?.creatorState?.styleId ||
            parsed?.styleId ||
            this._generateStyleId();
          const packId =
            packMeta?.packId ||
            stylePkg?.meta?.activePackId ||
            parsed?.pack?.packId ||
            null;

          const pkgBars = this._extractSectionBars(stylePkg, false);
          const barsToApply = Object.keys(pkgBars).length ? pkgBars : incomingBars;

          if (cleanStyle) {
            cleanStyle.meta = {
              ...(cleanStyle.meta || {}),
              styleId,
              activePackId: packId,
              activePresetId: cleanStyle.meta?.activePresetId ?? this.sty?.activePresetId ?? null
            };
            cleanStyle.arrangement = {
              ...(cleanStyle.arrangement || {}),
              sectionBars: cloneJson(barsToApply, {})
            };
          }
          this._applyStyleSnapshot(cleanStyle);
          if (this.sty) {
            this.sty.styleId = styleId;
            this.sty.sectionBars = cloneJson(barsToApply, {});
            this.sty.activePackId = packId;
          }
          if (title && this.sty && !cleanStyle?.meta?.styleName) {
            this.sty.styleName = title;
          }
          this._setAudioRacksScope(packId || "global");
          this.sty?.syncToAudioEngine?.(this.audio);
          this.audio?.refreshStyle?.(this.sty);
          cfg.styleId = styleId;
          cfg.activePackId = packId;
          cfg.loopMeta = null;
          cfg.sxKit = incomingSxKit ? cloneJson(incomingSxKit, null) : null;
          cfg.styleName = this.sty?.styleName || title || "MX1 Style";
          cfg.styleData = this._snapshotCurrentStyle();
          this._persistBankConfigs();
          return true;
        };

        let restoredWav = 0;
        let restoredSf2Bundle = 0;
        let restoredSx = 0;
        let restoredLoop = false;
        if (isMx1 && window.MX1ExpansionLoader?.installBundleToStorageAndRack) {
          const res = await window.MX1ExpansionLoader.installBundleToStorageAndRack(parsed, file.name, this.audio, applyStyleFn);
          if (!res?.ok) {
            this.lastOtsStatus = "Error instalando bundle .mx1.json.";
            this.refreshAllUI();
            return false;
          }
          restoredWav = Number(res.restoredWav || 0);
          restoredSf2Bundle = Number(res.restoredSf2 || 0);
          restoredSx = Number(res.restoredSxKits || 0);
          restoredLoop = await this._applyLoopAssetFromBundle(res.loopAsset || parsed.loopAsset || null, res.packRecord?.loopMeta || null);
        } else {
          this.audio?.setLoopAsset?.(null);
          this._setAudioRacksScope("global");
          cfg.activePackId = null;
          cfg.loopMeta = null;
          cfg.sxKit = null;
          if (this.sty) this.sty.activePackId = null;
          const stylePkg = parsed?.style || parsed?.styleData || parsed;
          await applyStyleFn(stylePkg, file.name.replace(/(\.mx1)?\.json$/i, ""), { packId: null });
          if (parsed?.loopAsset) {
            restoredLoop = await this._applyLoopAssetFromBundle(parsed.loopAsset, null);
          }
        }

        const sxState = parsed?.creatorState?.samplingPadSX || parsed?.style?.mixer?.samplingPadSX || this.sty?.samplingPadSX || null;
        if (this.audio?.samplingPadSX) {
          if (incomingSxKit?.pads?.length && typeof this.audio.samplingPadSX.importKitPackage === "function") {
            await this.audio.samplingPadSX.importKitPackage(incomingSxKit, {
              targetKit: incomingSxKit.kitId || sxState?.currentKit || 1,
              loadAfter: true
            }).catch(() => {});
            if (!restoredSx) restoredSx = incomingSxKit.pads.filter((p) => p?.audioBase64).length;
          }
          if (sxState) {
            this.audio.samplingPadSX.applyState({
              ...sxState,
              enabled: Boolean(sxState.enabled)
            });
          } else {
            this.audio.setDrumSamplerMode?.(false, 10);
          }
        }

        const sf2List = [
          ...(Array.isArray(bankAssets?.sf2Files) ? bankAssets.sf2Files : []),
          ...(Array.isArray(bankAssets?.extraMedia) ? bankAssets.extraMedia : []),
          ...(Array.isArray(parsed?.embeddedMedia) ? parsed.embeddedMedia : [])
        ];

        let restoredSf2 = restoredSf2Bundle;
        if (mode !== "mx1" && (bankAssets || sf2List.length || Array.isArray(parsed?.otsSlots))) {
          if (bankAssets?.bankName) {
            cfg.name = String(bankAssets.bankName).trim();
          }
          const slotsSrc = bankAssets?.otsSlots || parsed?.otsSlots;
          if (Array.isArray(slotsSrc) && slotsSrc.length) {
            cfg.otsSlots = cloneJson(slotsSrc, []);
          }
          this._ensureBankSlotEntry(b, cfg.name, cfg.otsSlots);

          const slotAssetsSrc = bankAssets?.slotAssets || parsed?.slotAssets || parsed?.creatorState?.slotAssets || {};
          const assignmentsSrc = bankAssets?.assignments || parsed?.assignments || parsed?.creatorState?.assignments || {};

          for (const item of sf2List) {
            const fname = item?.fileName || item?.name;
            const b64 = item?.base64;
            if (!fname || !b64) continue;
            const buf = base64ToArrayBuffer(b64);
            const mime = item.mime || item.mimeType || "application/octet-stream";
            await this._saveMediaFileToIdb(b, fname, buf, mime);
            if (!this.loadedSf2AndSamples.includes(fname)) this.loadedSf2AndSamples.push(fname);

            const target = this._resolveSlotPartForFile(fname, slotAssetsSrc, assignmentsSrc, b);
            const prog = target.part === "left" ? this.leftProgram : target.part === "r2" ? this.r2Program : this.r1Program;
            const mediaFile = new File([buf], fname, { type: mime });

            let ok = false;
            if (typeof this.otsSamples?.loadFileForOts === "function") {
              const r = await this.otsSamples.loadFileForOts(mediaFile, {
                bank: target.bank,
                slot: target.slot,
                part: target.part,
                program: prog
              });
              ok = Boolean(r?.ok);
            }
            if (!ok && typeof this.samples?.registerAssetForOtsPart === "function") {
              const r = await this.samples.registerAssetForOtsPart(target.part, mediaFile, target.bank, prog, target.slot, this);
              ok = Boolean(r?.ok);
            }
            if (ok) restoredSf2++;
          }

          this._replaceBankMapSlice(this.customOtsAssignments, b, assignmentsSrc);
          this._replaceBankMapSlice(this.otsSlotAssets, b, slotAssetsSrc);
          const bankFiles = new Set(cfg.loadedFiles || []);
          if (Array.isArray(bankAssets?.loadedFiles)) {
            bankAssets.loadedFiles.forEach((f) => {
              if (!f) return;
              bankFiles.add(f);
              if (!this.loadedSf2AndSamples.includes(f)) this.loadedSf2AndSamples.push(f);
            });
          }

          cfg.loadedFiles = Array.from(bankFiles);
          cfg.assignments = this._sliceBankMap(this.customOtsAssignments, b);
          cfg.slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
          this.otsBankIndex = this.activeOtsBank = b;
          this._persistBankConfigs();
        }

        const extraPackWavs = await this._restoreStylePackWavsIfNeeded(cfg.activePackId);
        if (restoredWav === 0 && extraPackWavs > 0) restoredWav = extraPackWavs;
        this.sty?.syncToAudioEngine?.(this.audio);
        this._applyOtsSlot(this.otsSlotIndex, true);

        const barsCur = this.sty?.sectionBars?.[this.sty?.currentSection || "MAIN A"] ?? 2;
        this.lastOtsStatus = `Cargado en ${cfg.name}: "${cfg.styleName}" (ID ${cfg.styleId}, ${restoredWav} WAV, ${restoredSx} SX, ${restoredSf2} SF2/media, ${barsCur}B${restoredLoop ? ", Loop OK" : ""})`;
        this.refreshAllUI();
        return true;
      } catch (err) {
        this.lastOtsStatus = `Error al importar: ${err?.message || err}`;
        this.refreshAllUI();
        return false;
      }
    }

    _persistBankConfigs() {
      try {
        const lightweight = {};
        Object.entries(this.otsBankConfigs || {}).forEach(([k, v]) => {
          if (!v || typeof v !== "object") return;
          const styleId = v.styleId || v.styleData?.meta?.styleId || null;
          lightweight[k] = {
            bank: v.bank,
            name: v.name,
            styleId,
            activePackId: v.activePackId ?? v.styleData?.meta?.activePackId ?? null,
            loopMeta: v.loopMeta || null,
            sxKit: v.sxKit || null,
            styleName: v.styleName,
            styleData: cloneJson(v.styleData, null),
            loadedFiles: Array.isArray(v.loadedFiles) ? v.loadedFiles.slice() : [],
            otsSlots: cloneJson(v.otsSlots, null),
            assignments: cloneJson(v.assignments, null),
            slotAssets: cloneJson(v.slotAssets, null),
            savedAt: v.savedAt || null
          };
        });
        localStorage.setItem("psr_ots_bank_configs_v1", JSON.stringify(lightweight));
        return true;
      } catch (err) {
        const isQuota = err?.name === "QuotaExceededError" || /quota/i.test(String(err?.message || ""));
        const msg = isQuota
          ? "Cuota de localStorage llena: el estilo se mantiene en memoria/IDB, respalda el bank en .mx1.json."
          : `No se pudo guardar en localStorage: ${err?.message || err}`;
        this.lastOtsStatus = msg;
        showMobileError(msg, "persist", "localStorage:psr_ots_bank_configs_v1", extractErrorCode(err) || "STORAGE_QUOTA");
        return false;
      }
    }

    _loadPersistedBankConfigs() {
      try {
        const parsed = JSON.parse(localStorage.getItem("psr_ots_bank_configs_v1") || "null");
        if (!parsed || typeof parsed !== "object") return;
        this.otsBankConfigs = parsed;
        Object.entries(parsed).forEach(([idxStr, cfg]) => {
          const idx = Number(idxStr);
          if (!Number.isFinite(idx) || idx < 0 || idx >= MAX_BANKS) return;
          const slots =
            Array.isArray(cfg?.otsSlots) && cfg.otsSlots.length
              ? cloneJson(cfg.otsSlots, DEFAULT_OTS_SLOTS)
              : cloneJson(DEFAULT_OTS_SLOTS, []);
          this._ensureBankSlotEntry(idx, cfg?.name || `Bank ${idx + 1}`, slots);
          if (cfg?.assignments) Object.assign(this.customOtsAssignments, cfg.assignments);
          if (cfg?.slotAssets) Object.assign(this.otsSlotAssets, cfg.slotAssets);
          if (Array.isArray(cfg?.loadedFiles)) {
            cfg.loadedFiles.forEach((f) => {
              if (f && !this.loadedSf2AndSamples.includes(f)) this.loadedSf2AndSamples.push(f);
            });
          }
        });
      } catch (_) {}
    }

    _init() {
      this._buildKeyboard61();
      this._bindTopBar();
      this._bindConsoleVolumeFader();
      this._bindBankCrystalSwitch();
      this._bindRightPanel();
      this._bindArrangerDeck();
      this._bindTabs();
      this._bindEditorCloseHandlers();
      this._bindJoystick();
      this._initMIDI();

      const initialCfg = this._getOtsBankConfig(this.otsBankIndex);
      if (initialCfg?.styleData) this._applyStyleSnapshot(initialCfg.styleData);
      this._applyOtsSlot(0, false);

      window.addEventListener("pagehide", () => {
        const cfg = this._getOtsBankConfig(this.otsBankIndex);
        cfg.styleData = this._snapshotCurrentStyle() || cfg.styleData;
        cfg.styleId = cfg.styleData?.meta?.styleId || cfg.styleId || this.sty?.styleId || null;
        cfg.styleName = this.sty?.styleName || cfg.styleName || "New Style";
        cfg.savedAt = new Date().toISOString();
        this._persistBankConfigs();
        try {
          this.sty?.saveDraftToStorage?.();
        } catch (_) {}
      });

      this.setMasterVolumeValue(this.masterVolumeValue);
      this.refreshAllUI();
      this._startLoop();

      try {
        navigator.storage?.persist?.().catch(() => {});
      } catch (_) {}
      void this._hydrateBankMediaFromIdb(this.otsBankIndex, {
        token: this._bankSwitchToken,
        skipSnapshotApply: Boolean(initialCfg?.styleData)
      });
    }

    _bindConsoleVolumeFader() {
      const stage = document.getElementById("masterVolStage");
      if (!stage) return;
      let dragging = false;
      const setFromY = (y) => {
        const r = stage.getBoundingClientRect();
        this.setMasterVolumeValue((r.bottom - 10 - y) / Math.max(1, r.height - 20));
      };
      stage.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        dragging = true;
        try {
          stage.setPointerCapture(e.pointerId);
        } catch (_) {}
        setFromY(e.clientY);
      });
      stage.addEventListener("pointermove", (e) => {
        if (dragging) setFromY(e.clientY);
      });
      const end = () => {
        dragging = false;
      };
      stage.addEventListener("pointerup", end);
      stage.addEventListener("pointercancel", end);
      stage.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          this.setMasterVolumeValue(this.masterVolumeValue + (e.deltaY < 0 ? 0.04 : -0.04));
        },
        { passive: false }
      );
      stage.addEventListener("keydown", (e) => {
        const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
        if (d) {
          e.preventDefault();
          this.setMasterVolumeValue(this.masterVolumeValue + d);
        }
      });
    }

    _bindEditorCloseHandlers() {
      document.addEventListener(
        "click",
        (e) => {
          const el = e.target instanceof Element ? e.target : null;
          const closeBtn = el?.closest(CLOSE_BTN_SELECTOR);
          const container = el?.closest(EDITOR_SELECTORS);
          if (!closeBtn || !container) return;
          const meta = `${closeBtn.textContent || ""} ${closeBtn.getAttribute("aria-label") || ""} ${closeBtn.getAttribute("title") || ""}`.toLowerCase();
          if (
            closeBtn.matches("[data-close-editor],[data-close],.modal-close,.close-btn,.btn-close,.close,.editor-close") ||
            /\b(×|✕|x|cerrar|close)\b/.test(meta.trim())
          ) {
            e.preventDefault();
            e.stopPropagation();
            this.closeSampleEditorSafely();
          }
        },
        true
      );
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          this.closeSampleEditorSafely();
          this.closeVerticalMixer();
        }
      });
    }

    _bindBankCrystalSwitch() {
      document.getElementById("btnBankPrev")?.addEventListener("click", () => this.stepBank(-1));
      document.getElementById("btnBankNext")?.addEventListener("click", () => this.stepBank(1));
    }

    _getCurrentSectionTotalSteps() {
      const sec = this.sty?.currentSection || "MAIN A";
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const bars =
        this.sty?.sectionBars?.[sec] ??
        cfg?.styleData?.arrangement?.sectionBars?.[sec] ??
        this.sty?.getSectionBars?.(sec) ??
        2;
      return Math.max(16, Math.max(1, Number(bars) || 2) * 16);
    }

    _commitSectionTransition(nextSection, fallbackSection = "MAIN A") {
      const patterns = this.sty?.patterns || {};
      const target = patterns[nextSection] ? nextSection : (patterns[fallbackSection] ? fallbackSection : nextSection);
      if (target === "MAIN A" || target === "MAIN B") {
        this.lastMainSection = target;
      }
      this.sty?.setSection?.(target, this.audio);
      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      this.refreshAllUI();
    }

    _startLoop() {
      if (this._rafId) cancelAnimationFrame(this._rafId);
      this._lastRafTime = performance.now();
      const tick = (now) => {
        const dt = Math.min(100, Math.max(0, now - this._lastRafTime));
        this._lastRafTime = now;
        this._advanceClock(dt);
        this._rafId = requestAnimationFrame(tick);
      };
      this._rafId = requestAnimationFrame(tick);
    }

    _advanceClock(dtMs) {
      if (!this.isPlaying) return;
      const stepMs = (60 / (Number(this.sty?.tempo) || 120) / 4) * 1000;
      this._stepAccumulatorMs += dtMs;
      while (this._stepAccumulatorMs >= stepMs) {
        this._stepAccumulatorMs -= stepMs;
        const total = this._getCurrentSectionTotalSteps();
        const cur = this.stepIndex % total;
        this._playStep(cur);
        this._updateBeatLeds(cur);

        if (cur + 1 >= total) {
          const currentSec = this.sty?.currentSection || "MAIN A";
          if (this.pendingSection) {
            const nextSec = this.pendingSection;
            this.pendingSection = null;
            this._commitSectionTransition(nextSec, "MAIN A");
          } else if (currentSec === "INTRO A" || currentSec === "BREAK") {
            this._commitSectionTransition("MAIN A", "MAIN A");
          } else if (currentSec === "FILL A") {
            this._commitSectionTransition("MAIN B", "MAIN A");
          } else if (currentSec === "FILL B") {
            this._commitSectionTransition("MAIN A", "MAIN A");
          } else {
            this.stepIndex = 0;
          }
        } else {
          this.stepIndex = cur + 1;
        }
      }
    }

    _updateBeatLeds(stepIdx) {
      const beat = Math.floor((stepIdx % 16) / 4);
      document.querySelectorAll(".beat-leds .beat-dot").forEach((dot, i) => dot.classList.toggle("active", i === beat && stepIdx % 4 === 0));
    }

    _playStep(stepIdx) {
      const secPatterns = this.sty?.patterns?.[this.sty.currentSection || "MAIN A"];
      if (!secPatterns || !this.audio) return;
      this.audio.ensureContext?.(true);

      const muted = new Set((this.sty?.mutedChannels || []).map(Number));
      const solo = new Set((this.sty?.soloChannels || []).map(Number));
      const channels = (this.acmpEnabled ? MIXER_CHANNELS : [10, 9]).filter((ch) => {
        if (muted.has(ch)) return false;
        return solo.size > 0 ? solo.has(ch) : true;
      });

      for (const ch of channels) {
        const events = secPatterns[ch]?.[stepIdx];
        if (!Array.isArray(events) || !events.length) continue;
        for (const raw of events) {
          const ev = unpackStepEvent(raw);
          this._triggerStyleChannelNote(ch, ev.note, ev.vel, ev.gateSteps);
        }
      }
    }

    setBassTuning({ wavRootNote = null, wavFineCents = null, sf2RootNote = null, sf2FineCents = null } = {}) {
      this._ensureEngine();
      if (this.audio?.wavRack?.updateParams) {
        const patch = {};
        if (wavRootNote !== null) patch.rootNote = Number(wavRootNote);
        if (wavFineCents !== null) patch.fineTuneCents = Number(wavFineCents);
        if (Object.keys(patch).length) this.audio.wavRack.updateParams(11, null, patch);
      }
      if (this.audio?.sf2Rack?.updateParams) {
        const patch = {};
        if (sf2RootNote !== null) patch.rootNoteOverride = Number(sf2RootNote);
        if (sf2FineCents !== null) patch.fineTuneCents = Number(sf2FineCents);
        if (Object.keys(patch).length) this.audio.sf2Rack.updateParams(11, patch);
      }
    }

    _triggerStyleChannelNote(ch, rawNote, velocity = 92, gateSteps = 1) {
      const channel = Number(ch);
      const isDrum = channel === 10 || channel === 9;
      const stepSec = 60 / (Number(this.sty?.tempo) || 120) / 4;
      const fx = this._getChannelFx(channel);
      if (fx.volume <= 0.005 || fx.mute) return;

      const note = isDrum
        ? Number(rawNote)
        : this.sty?.resolvePatternNote?.(rawNote, channel, this.sty.currentChord || "C", this.transpose, 0) ?? Number(rawNote);
      if (!Number.isFinite(note)) return;

      const minGate = channel === 11 && !fx.cutTail ? Math.max(2.1, Number(gateSteps) || 2.2) : Number(gateSteps) || 1;
      const effGate = fx.cutTail ? Math.min(Number(gateSteps) || 0.5, 0.5) : minGate;
      const durSec = fx.cutTail ? Math.max(0.05, stepSec * 0.45) : Math.max(0.08, effGate * stepSec + fx.release * 0.45);
      const bus = isDrum ? "drums" : channel === 11 ? "accompaniment" : "lead";
      const prog = clampProg(this.sty?.channelPrograms?.[channel] ?? (channel === 11 ? 33 : 0));
      const sf2Meta = this.sty?.channelSf2?.[channel] ?? this.audio?.channelSf2?.[channel] ?? null;
      const pitchBend = isDrum ? 0 : Number(this._currentPitchBend || this.audio?.pitchBendSemitones || 0);
      const rackScope = this.sty?.activePackId || this.audio?.wavRack?.activeScope || "global";

      const wavRack = this.audio?.wavRack;
      const wavKeyNote = isDrum ? note : null;
      const hasScopedWav =
        Boolean(wavRack?.hasWav?.(channel, wavKeyNote, rackScope)) ||
        (!isDrum && Boolean(wavRack?.hasWav?.(channel, null, rackScope)));

      if (hasScopedWav && typeof wavRack?.play === "function") {
        const wavParams = wavRack.getParams?.(channel, wavKeyNote, rackScope);
        const rootNote = isDrum ? Number(wavParams?.rootNote ?? note) : Number(wavParams?.rootNote ?? 60);
        const velScaled = Math.max(1, Math.min(127, Math.round((Number(velocity) || 92) * fx.volume)));
        const played = wavRack.play({
          channel,
          note,
          velocity: velScaled,
          durSec,
          rootNote,
          bus,
          pitchBend,
          scope: rackScope
        });
        if (played) return;
      }

      if (
        isDrum &&
        this.audio?.samplingPadSX?.isEnabled?.(channel) &&
        this.audio?.samplingPadSX?.playDrumNote?.(note, Math.max(1, Math.min(127, Math.round((Number(velocity) || 92) * fx.volume))), channel)
      ) {
        return;
      }

      if (!isDrum && SF2_CHANNELS.has(channel) && sf2Meta && this.audio?.sf2Rack) {
        const rack = this.audio.sf2Rack;
        const payload = {
          channel,
          note,
          velocity: Number(velocity) || 92,
          durSec,
          program: prog,
          bus,
          pitchBend,
          scope: rackScope
        };
        if (typeof rack.playNote === "function" && rack.playNote(payload)) return;
        if (typeof rack.play === "function" && rack.play(payload)) return;
      }

      if (typeof this.audio?.triggerChannelNote === "function") {
        const ok = this.audio.triggerChannelNote({
          channel,
          note,
          velocity: Number(velocity) || 92,
          durSec,
          prog,
          sf2: sf2Meta,
          bus,
          pitchBend,
          preScaledVel: false
        });
        if (ok) return;
      }

      this.audio?.ensureContext?.();
      if (isDrum && this.audio?.playDrum) this.audio.playDrum(note, velocity);
      else this.audio?.playSynthInstrument?.(prog, note, isDrum ? Math.min(0.25, durSec) : durSec, velocity, bus, channel, pitchBend);
    }

    async startPlayback(fromSync = false) {
      this._ensureEngine();
      this.audio?.unlockAudio?.();
      this.audio?.ensureContext?.(true);
      await Promise.all([
        this.audio?.wavRack?._hydratedPromise?.catch(() => {}),
        this.audio?.sf2Rack?._hydratedPromise?.catch(() => {})
      ]);
      await this._restoreStylePackWavsIfNeeded().catch(() => 0);
      this.sty?.syncToAudioEngine?.(this.audio);
      if (this.isPlaying && !fromSync) return;
      this.isPlaying = true;
      this.stepIndex = this._stepAccumulatorMs = 0;
      this._lastRafTime = performance.now();
      if (this.audio?.loopInfo && !this.audio.loopIsPlaying) {
        this.audio.startLoop?.();
      }
      this.refreshAllUI();
    }

    stopPlayback() {
      this.isPlaying = false;
      this.pendingSection = null;
      this.stepIndex = this._stepAccumulatorMs = 0;
      this.audio?.stopLoop?.();
      this.audio?.wavRack?.stopAll?.();
      this.audio?.sf2Rack?.stopAll?.();
      this.audio?.samplingPadSX?.stopAllVoices?.();
      this.otsSamples?.stopAllVoices?.();
      document.querySelectorAll(".beat-leds .beat-dot").forEach((d) => d.classList.remove("active"));
      this.refreshAllUI();
    }

    toggleStartStop() {
      this.isPlaying ? this.stopPlayback() : void this.startPlayback(false);
    }

    triggerSection(sectionName) {
      if (!SECTIONS.includes(sectionName) || !this.sty) return;
      const currentSec = this.sty.currentSection || "MAIN A";
      if (currentSec === "MAIN A" || currentSec === "MAIN B") {
        this.lastMainSection = currentSec;
      }

      if (sectionName === "INTRO A") {
        this.pendingSection = "MAIN A";
        this.sty.setSection?.("INTRO A", this.audio);
        this.stepIndex = 0;
        this._stepAccumulatorMs = 0;
        if (!this.isPlaying) void this.startPlayback(true);
        else this.refreshAllUI();
        return;
      }

      if (sectionName === "FILL A" || sectionName === "FILL B") {
        const isInMainB =
          currentSec === "MAIN B" ||
          (currentSec === "FILL A" && this.pendingSection === "MAIN B") ||
          (currentSec === "FILL A" && this.lastMainSection === "MAIN B");

        const useFillB = sectionName === "FILL B" || (sectionName === "FILL A" && isInMainB);
        const fillSection = useFillB && this.sty.patterns?.["FILL B"] ? "FILL B" : "FILL A";
        const destinationMain = fillSection === "FILL B" ? "MAIN A" : "MAIN B";

        this.pendingSection = destinationMain;
        this.sty.setSection?.(fillSection, this.audio);
        this.stepIndex = 0;
        this._stepAccumulatorMs = 0;
        if (!this.isPlaying) void this.startPlayback(true);
        else this.refreshAllUI();
        return;
      }

      if (sectionName === "BREAK") {
        this.pendingSection = "MAIN A";
        this.sty.setSection?.("BREAK", this.audio);
        this.stepIndex = 0;
        this._stepAccumulatorMs = 0;
        if (!this.isPlaying) void this.startPlayback(true);
        else this.refreshAllUI();
        return;
      }

      this.pendingSection = null;
      if (sectionName === "MAIN A" || sectionName === "MAIN B") {
        this.lastMainSection = sectionName;
      }
      this.sty.setSection?.(sectionName, this.audio);
      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      this.refreshAllUI();
    }

    setChordSymbol(sym) {
      if (!this.sty) return;
      if (this.sty.setChord) this.sty.setChord(sym);
      else this.sty.currentChord = sym || "C";
      this.refreshAllUI();
    }

    _handleLeftChordZoneChange() {
      if (!this.sty) return;
      if (this.heldLeftNotes.size > 0) {
        const detected = this.sty.detectChordFromNotes?.(Array.from(this.heldLeftNotes).sort((a, b) => a - b));
        if (detected?.symbol) this.sty.setChord?.(detected.symbol);
        if (this.syncStartEnabled && !this.isPlaying) void this.startPlayback(true);
        this.refreshAllUI();
      } else if (this.syncStopEnabled && !this.leftHold && this.isPlaying) {
        this.stopPlayback();
      }
    }

    _tryPlayOtsPart(part, note, velocity, durSec = 0.45) {
      if (!this.otsSamples) return false;
      const p = String(part || "r1").toLowerCase();
      if (this.partMuted?.[p]) return false;
      const vol = Number(this.partVolumes?.[p] ?? 1.0);
      if (vol <= 0.005) return false;
      const vel = Math.max(1, Math.min(127, Math.round((Number(velocity) || 100) * vol * Number(this.samplesMasterVol ?? 1.0))));
      return this.otsSamples.playNote({
        bank: this._bankIdx(this.activeOtsBank ?? this.otsBankIndex),
        slot: Math.max(0, Number(this.activeOtsSlot ?? this.otsSlotIndex) || 0),
        part: p,
        note,
        velocity: vel,
        durSec,
        pitchBend: this._currentPitchBend || 0,
        modulation: this._currentModulation || 0
      });
    }

    _playRightHandNote(midiNote, velocity = 100) {
      const shifted = Math.max(21, Math.min(108, midiNote + this.transpose));
      const parts = [
        ...(this.partR1 ? [{ part: "r1", prog: this.r1Program, ch: 1, vel: velocity }] : []),
        ...(this.partR2 ? [{ part: "r2", prog: this.r2Program, ch: 2, vel: Math.round(velocity * 0.78) }] : [])
      ];
      parts.forEach((p) => {
        if (this._tryPlayOtsPart(p.part, shifted, p.vel, 0.45)) return;
        this._getXgSynth()?.playNote?.(clampProg(p.prog), shifted, 0.45, p.vel, "lead") ||
          this.audio?.playSynthInstrument?.(clampProg(p.prog), shifted, 0.45, p.vel, "lead", p.ch, this._currentPitchBend);
      });
    }

    _playLeftHandNote(midiNote, velocity = 90) {
      if (!this.partLeft) return;
      const shifted = Math.max(21, Math.min(96, midiNote + this.transpose));
      if (this._tryPlayOtsPart("left", shifted, velocity, 0.45)) return;
      this._getXgSynth()?.playNote?.(clampProg(this.leftProgram), shifted, 0.45, velocity, "accompaniment") ||
        this.audio?.playSynthInstrument?.(clampProg(this.leftProgram), shifted, 0.45, velocity, "accompaniment", 3, this._currentPitchBend);
    }

    onKeyDown(midiNote, velocity = 100) {
      this.audio?.unlockAudio?.();
      if (this.acmpEnabled && midiNote < this.splitPointNote) {
        this.heldLeftNotes.add(midiNote);
        this._playLeftHandNote(midiNote, velocity);
        this._handleLeftChordZoneChange();
      } else {
        this.heldRightNotes.add(midiNote);
        this._playRightHandNote(midiNote, velocity);
      }
      this.activeKeyElements.get(midiNote)?.classList.add("is-pressed");
    }

    onKeyUp(midiNote) {
      this.heldLeftNotes.delete(midiNote);
      this.heldRightNotes.delete(midiNote);
      this.activeKeyElements.get(midiNote)?.classList.remove("is-pressed");
      if (midiNote < this.splitPointNote) this._handleLeftChordZoneChange();
    }

    _buildKeyboard61() {
      const container = document.getElementById("keyboard");
      if (!container) return;
      container.innerHTML = "";
      this.activeKeyElements.clear();
      const blackSemis = new Set([1, 3, 6, 8, 10]);
      for (let n = 36; n <= 96; n++) {
        const key = Object.assign(document.createElement("button"), {
          type: "button",
          className: `${blackSemis.has(n % 12) ? "key-black" : "key-white"}${n === this.splitPointNote ? " is-split" : ""}`
        });
        key.dataset.note = String(n);
        key.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          try {
            key.setPointerCapture(e.pointerId);
          } catch (_) {}
          this.onKeyDown(n, 100);
        });
        const release = (e) => {
          e.preventDefault();
          this.onKeyUp(n);
        };
        key.addEventListener("pointerup", release);
        key.addEventListener("pointercancel", release);
        container.appendChild(key);
        this.activeKeyElements.set(n, key);
      }
    }

    _bindTopBar() {
      document.getElementById("btnStartStop")?.addEventListener("click", () => this.toggleStartStop());
      const applyTempo = (val) => {
        const bpm = Math.max(40, Math.min(280, Math.round(Number(val) || 120)));
        if (this.sty) {
          this.sty.tempo = bpm;
          try {
            this.sty.saveDraftToStorage?.();
          } catch (_) {}
        }
        this.audio?.setTempo?.(bpm);
        this.refreshAllUI();
      };
      const inputTempo = document.getElementById("inputTempo");
      inputTempo?.addEventListener("change", () => applyTempo(inputTempo.value));
      ["btnTempoDown", "btnTransportBpmDown"].forEach((id) =>
        document.getElementById(id)?.addEventListener("click", () => applyTempo((this.sty?.tempo || 120) - 1))
      );
      ["btnTempoUp", "btnTransportBpmUp"].forEach((id) =>
        document.getElementById(id)?.addEventListener("click", () => applyTempo((this.sty?.tempo || 120) + 1))
      );

      const shiftTrans = (d) => {
        this.transpose = Math.max(-12, Math.min(12, this.transpose + d));
        this.refreshAllUI();
      };
      document.getElementById("btnTransDown")?.addEventListener("click", () => shiftTrans(-1));
      document.getElementById("btnTransUp")?.addEventListener("click", () => shiftTrans(1));
      document.getElementById("masterVolume")?.addEventListener("input", (e) => this.setMasterVolumeValue(Number(e.target.value)));
    }

    _bindRightPanel() {
      const bindToggle = (id, partKey, key) => {
        document.getElementById(id)?.addEventListener("click", () => {
          this[key] = !this[key];
          if (this[key] && partKey) this.activePart = partKey;
          this.refreshAllUI();
        });
      };
      bindToggle("btnPartR1", "r1", "partR1");
      bindToggle("btnPartR2", "r2", "partR2");
      bindToggle("btnPartLeft", "left", "partLeft");
      bindToggle("btnLeftHold", null, "leftHold");
      bindToggle("btnHarmony", null, "harmonyEnabled");

      document.querySelectorAll(".ots-big-btn[data-ots]").forEach((btn) => {
        btn.addEventListener("click", () => this._applyOtsSlot(Number(btn.getAttribute("data-ots")) || 0, true));
      });
      document.querySelectorAll(".chord-btn[data-chord]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.setChordSymbol(btn.getAttribute("data-chord") || "C");
          if (this.syncStartEnabled && !this.isPlaying) void this.startPlayback(true);
        });
      });
    }

    _applyOtsSlot(slotIdx, updateUi = true) {
      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      const slots = this._getBankSlots(this.otsBankIndex);
      const clamped = Math.max(0, Math.min(slots.length - 1, Number(slotIdx) || 0));
      this.otsSlotIndex = this.activeOtsSlot = clamped;
      this.activeOtsBank = this.otsBankIndex;

      const slot = slots[clamped];
      if (slot) {
        this.r1Program = normalizeXgProgram(slot.r1Prog);
        this.r2Program = normalizeXgProgram(slot.r2Prog);
        this.leftProgram = normalizeXgProgram(slot.leftProg);
        this.harmonyEnabled = Boolean(slot.harmony);
      }
      if (bankCfg.assignments) this._replaceBankMapSlice(this.customOtsAssignments, this.otsBankIndex, bankCfg.assignments);
      if (bankCfg.slotAssets) this._replaceBankMapSlice(this.otsSlotAssets, this.otsBankIndex, bankCfg.slotAssets);
      if (updateUi) this.refreshAllUI();
    }

    _bindArrangerDeck() {
      const bindMode = (id, key) =>
        document.getElementById(id)?.addEventListener("click", () => {
          this[key] = !this[key];
          this.refreshAllUI();
        });
      bindMode("btnAcmp", "acmpEnabled");
      bindMode("btnAutoFill", "autoFillEnabled");
      bindMode("btnSyncStart", "syncStartEnabled");
      bindMode("btnSyncStop", "syncStopEnabled");

      document.querySelectorAll(".style-sec[data-section]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sec = btn.getAttribute("data-section");
          if (sec) this.triggerSection(sec);
        });
      });
      document.getElementById("btnPadStop")?.addEventListener("click", () => {
        this.stopPlayback();
        this.heldLeftNotes.clear();
        this.heldRightNotes.clear();
        document.querySelectorAll(".keyboard-61 .is-pressed").forEach((el) => el.classList.remove("is-pressed"));
      });
    }

    _bindTabs() {
      document.querySelectorAll(".tft-tab[data-tab]").forEach((tab) => {
        tab.addEventListener("click", () => {
          const t = tab.getAttribute("data-tab") || "main";
          this.activeTab = t;
          if (t === "mixer") this.openVerticalMixer();
          else {
            const vmx = document.getElementById("psrVerticalMixerModal");
            if (vmx) vmx.style.display = "none";
          }
          this.refreshAllUI();
        });
      });
    }

    _renderTabDrawer(lcdScreen) {
      if (!lcdScreen) return;
      this._ensureEngine();
      const drawer =
        document.getElementById("lcdTabDrawer") ||
        (() => {
          const d = document.createElement("div");
          d.id = "lcdTabDrawer";
          d.style.cssText =
            "position:relative;z-index:3;background:rgba(4,16,30,0.97);border:1px solid #38bdf8;border-radius:8px;padding:8px;display:none;flex-direction:column;gap:8px;max-height:320px;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;";
          lcdScreen.appendChild(d);
          return d;
        })();

      if (this.activeTab !== "mixer") {
        const vmx = document.getElementById("psrVerticalMixerModal");
        if (vmx) vmx.style.display = "none";
      }
      if (["main", "mixer"].includes(this.activeTab)) {
        drawer.style.display = "none";
        drawer.innerHTML = "";
        return;
      }

      drawer.style.display = "flex";
      const headerHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid rgba(125,211,252,0.25);padding-bottom:4px;flex-shrink:0;">
          <strong style="font-size:11px;color:#7dd3fc;">${escHtml(this.activeTab.toUpperCase())}</strong>
          <button type="button" id="btnBackToMainTab" class="hw-btn small" style="padding:3px 8px;font-size:10px;">MAIN</button>
        </div>`;
      const otsPills = [0, 1, 2, 3]
        .map(
          (idx) =>
            `<button type="button" data-sel-ots="${idx}" class="hw-btn small ${this.otsSlotIndex === idx ? "active" : ""}" style="padding:2px 5px;font-size:9px;">OTS ${idx + 1}</button>`
        )
        .join("");

      if (this.activeTab === "sounds") {
        const targetOtsLabel = `OTS ${this.otsSlotIndex + 1} (${this.activePart.toUpperCase()})`;
        const allVoices = this._getFullSoundLibrary();
        const voicesHtml = allVoices
          .map(
            (v) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(15,23,42,0.78);border:1px solid rgba(148,163,184,0.22);border-radius:5px;padding:3px 5px;font-size:10px;min-width:0;">
                <button type="button" data-audition-prog="${v.prog}" style="background:none;border:none;color:#e2e8f0;text-align:left;cursor:pointer;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;touch-action:manipulation;">${v.prog} • ${escHtml(v.name)}</button>
                <button type="button" data-assign-prog="${v.prog}" data-vname="${encodeURIComponent(v.name)}" class="hw-btn small" style="padding:2px 5px;font-size:9px;flex-shrink:0;touch-action:manipulation;">OTS ${this.otsSlotIndex + 1}</button>
              </div>`
          )
          .join("");

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:10px;flex-shrink:0;">
            <div style="display:flex;gap:4px;">
              ${["r1", "r2", "left"]
                .map((p) => `<button type="button" data-snd-part="${p}" class="hw-btn small ${this.activePart === p ? "active" : ""}">${p.toUpperCase()}</button>`)
                .join("")}
            </div>
            <div style="display:flex;gap:3px;">${otsPills}</div>
          </div>
          <div style="font-size:10px;color:#7dd3fc;font-weight:600;flex-shrink:0;">LIBRERÍA (${allVoices.length}) → ${escHtml(targetOtsLabel)}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px;max-height:190px;overflow-y:auto;">${voicesHtml}</div>`;

        drawer.querySelectorAll("[data-snd-part]").forEach((b) =>
          b.addEventListener("click", () => {
            this.activePart = b.dataset.sndPart;
            this.refreshAllUI();
          })
        );
        drawer.querySelectorAll("[data-sel-ots]").forEach((b) => b.addEventListener("click", () => this._applyOtsSlot(Number(b.dataset.selOts) || 0, true)));
        drawer.querySelectorAll("[data-audition-prog]").forEach((b) =>
          b.addEventListener("click", () => {
            const prog = clampProg(b.dataset.auditionProg);
            if (this.activePart === "left") {
              this.leftProgram = prog;
              this.partLeft = true;
              this._playLeftHandNote(48, 95);
            } else if (this.activePart === "r2") {
              this.r2Program = prog;
              this.partR2 = true;
              this._playRightHandNote(60, 95);
            } else {
              this.r1Program = prog;
              this.partR1 = true;
              this._playRightHandNote(60, 100);
            }
            this.refreshAllUI();
          })
        );
        drawer.querySelectorAll("[data-assign-prog]").forEach((b) =>
          b.addEventListener("click", () => {
            this.assignVoiceOrSampleToOts(this.otsSlotIndex, {
              prog: clampProg(b.dataset.assignProg),
              name: decodeURIComponent(b.dataset.vname || "")
            });
          })
        );
      } else if (this.activeTab === "files") {
        const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
        const curStyleName = this.sty?.styleName || bankCfg.styleName || "New Style";
        const bankFiles = Array.isArray(bankCfg.loadedFiles) && bankCfg.loadedFiles.length ? bankCfg.loadedFiles : this.loadedSf2AndSamples;
        const loadedListHtml = bankFiles.length
          ? bankFiles
              .map(
                (fname) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(15,23,42,0.8);border:1px solid rgba(148,163,184,0.22);border-radius:5px;padding:3px 6px;font-size:10px;">
                    <span style="color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">${escHtml(fname)}</span>
                    <button type="button" data-assign-file="${escHtml(fname)}" class="hw-btn small" style="padding:2px 5px;font-size:9px;">OTS ${this.otsSlotIndex + 1}</button>
                    <button type="button" data-del-file="${escHtml(fname)}" class="hw-btn small" style="padding:2px 5px;font-size:9px;">✕</button>
                  </div>`
              )
              .join("")
          : `<div style="font-size:10px;color:#94a3b8;">Sin SF2/WAV cargados aún.</div>`;

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;font-size:10px;">
            <input type="text" id="inputRenameBank" value="${escHtml(bankCfg.name)}" placeholder="Nombre del bank" style="flex:1;min-width:95px;background:#081322;color:#f1f5f9;border:1px solid #38bdf8;border-radius:5px;padding:3px 6px;font-size:10px;" />
            <button type="button" id="btnRenameBank" class="hw-btn small" style="padding:2px 6px;">Renombrar</button>
            <button type="button" id="btnCreateBank" class="hw-btn small" style="padding:2px 6px;">+ Nuevo Bank</button>
            <button type="button" id="btnNewBlankStyle" class="hw-btn small" style="padding:2px 6px;">New Style</button>
            <button type="button" id="btnOpenEditorInFiles" class="hw-btn small active" style="padding:2px 7px;">Sample Editor</button>
          </div>
          <div style="display:flex;gap:4px;align-items:center;font-size:10px;">
            <span style="color:#7dd3fc;">OTS:</span>${otsPills}
            <span style="margin-left:auto;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Style: ${escHtml(curStyleName)}</span>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" id="btnSaveBank" class="hw-btn small active" style="padding:2px 7px;">Guardar Bank</button>
            <button type="button" id="btnExportBankFile" class="hw-btn small" style="padding:2px 7px;">Respaldar Bank (.mx1.json)</button>
            <button type="button" id="btnLoadOtsMedia" class="hw-btn small active" style="padding:2px 7px;" data-ots-load>Cargar SF2 / WAV</button>
            <label class="hw-btn small" style="cursor:pointer;padding:2px 7px;">Cargar Estilo / Pack<input type="file" id="inputLoadBankBackup" style="display:none;" /></label>
          </div>
          <div style="display:flex;flex-direction:column;gap:3px;max-height:110px;overflow-y:auto;">${loadedListHtml}</div>
          ${this.lastOtsStatus ? `<div style="font-size:10px;color:#4ade80;">${escHtml(this.lastOtsStatus)}</div>` : ""}`;

        drawer.querySelector("#btnRenameBank")?.addEventListener("click", () =>
          this.setOtsBankName(this.otsBankIndex, drawer.querySelector("#inputRenameBank")?.value || "")
        );
        drawer.querySelector("#btnCreateBank")?.addEventListener("click", () => {
          const suggested = drawer.querySelector("#inputRenameBank")?.value?.trim() || "";
          this.createNewBank(suggested && suggested !== bankCfg.name ? suggested : "");
        });
        drawer.querySelector("#btnNewBlankStyle")?.addEventListener("click", () => this.createNewBlankStyle("New Style"));
        drawer.querySelector("#btnOpenEditorInFiles")?.addEventListener("click", () => this.openSampleEditor(this.activePart));
        drawer.querySelectorAll("[data-sel-ots]").forEach((b) => b.addEventListener("click", () => this._applyOtsSlot(Number(b.dataset.selOts) || 0, true)));
        drawer.querySelector("#btnSaveBank")?.addEventListener("click", () => this.saveBank(this.otsBankIndex));
        drawer.querySelector("#btnExportBankFile")?.addEventListener("click", () => this.exportOtsBankBackup(this.otsBankIndex));
        drawer.querySelector("#btnLoadOtsMedia")?.addEventListener("click", () => this._openOtsMediaPicker());
        drawer.querySelector("#inputLoadBankBackup")?.addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) await this.importStyleOrBackupFile(f, this.otsBankIndex, "auto");
        });
        drawer.querySelectorAll("[data-assign-file]").forEach((b) =>
          b.addEventListener("click", () => {
            const fname = b.dataset.assignFile;
            if (fname) this.assignVoiceOrSampleToOts(this.otsSlotIndex, { id: fname, name: fname });
          })
        );
        drawer.querySelectorAll("[data-del-file]").forEach((b) =>
          b.addEventListener("click", () => {
            const fname = b.dataset.delFile;
            if (fname) this.deleteLoadedFileOrAsset(fname);
          })
        );
      } else if (this.activeTab === "samples") {
        const b = this._bankIdx(this.otsBankIndex);
        const slotEntries = Array.from(this.otsSamples?.slots?.entries?.() || []);
        const listHtml = slotEntries.length
          ? slotEntries
              .map(
                ([k, entry]) =>
                  `<div style="display:flex;justify-content:space-between;gap:6px;background:rgba(15,23,42,0.8);border:1px solid rgba(148,163,184,0.22);border-radius:5px;padding:4px 6px;font-size:10px;">
                    <span><strong>${escHtml(k)}</strong>: ${escHtml(entry?.fileName || "Sample")}</span>
                    <span style="color:#7dd3fc;">${escHtml(entry?.format || "")}</span>
                  </div>`
              )
              .join("")
          : `<div style="font-size:10px;color:#94a3b8;">No hay slots cargados en OtsSamplesEngine (Bank ${b + 1}).</div>`;

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" id="btnSamplesLoad" class="hw-btn small active">Cargar SF2 / WAV</button>
            <button type="button" id="btnSamplesEdit" class="hw-btn small">Abrir Sample Editor</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto;">${listHtml}</div>`;
        drawer.querySelector("#btnSamplesLoad")?.addEventListener("click", () => this._openOtsMediaPicker());
        drawer.querySelector("#btnSamplesEdit")?.addEventListener("click", () => this.openSampleEditor(this.activePart));
      } else if (this.activeTab === "latency") {
        const sr = this.audio?.ctx?.sampleRate ? `${this.audio.ctx.sampleRate} Hz` : "Auto";
        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#bae6fd;">
            <span>BUFFER HINT: <strong id="lblLatHint">${this.latencyHintMs} ms</strong></span>
            <input type="range" id="latSlider" min="4" max="64" step="2" value="${this.latencyHintMs}" style="width:120px;touch-action:none;" />
          </div>
          <div style="font-size:10px;color:#7dd3fc;">Audio SR: ${sr} • Split MIDI: ${this.splitPointNote}</div>`;
        drawer.querySelector("#latSlider")?.addEventListener("input", (e) => {
          this.latencyHintMs = Number(e.target.value) || 12;
          const lbl = drawer.querySelector("#lblLatHint");
          if (lbl) lbl.textContent = `${this.latencyHintMs} ms`;
        });
      }

      drawer.querySelector("#btnBackToMainTab")?.addEventListener("click", () => {
        this.activeTab = "main";
        this.refreshAllUI();
      });
    }

    _applyKeyboardPitchMod(pitchSemis = null, modDepth = null) {
      if (pitchSemis !== null) {
        const pb = Math.max(-2, Math.min(2, Number(pitchSemis) || 0));
        this._currentPitchBend = pb;
        this.otsSamples?.setPitchBend?.(pb);
        this._getXgSynth()?.setPitchBend?.(pb);
        this.audio?.setPitchBend?.(pb);
      }
      if (modDepth !== null) {
        const mod = Math.max(0, Math.min(1, Number(modDepth) || 0));
        this._currentModulation = mod;
        this.otsSamples?.setModulation?.(mod);
        this._getXgSynth()?.setModulation?.(mod);
        this.audio?.setModulation?.(mod);
      }
    }

    _bindJoystick() {
      const pad = document.getElementById("joystickPad");
      const stick = document.getElementById("joystickStick");
      if (!pad || !stick) return;
      let dragging = false;
      const update = (x, y) => {
        const r = pad.getBoundingClientRect();
        const nx = Math.max(-1, Math.min(1, ((x - r.left) / r.width) * 2 - 1));
        const ny = Math.max(-1, Math.min(1, ((y - r.top) / r.height) * 2 - 1));
        stick.style.transform = `translate(${nx * 20}px, ${ny * 20}px)`;
        this._applyKeyboardPitchMod(nx * 2, Math.max(0, -ny));
      };
      const reset = () => {
        dragging = false;
        stick.style.transform = "translate(0px, 0px)";
        this._applyKeyboardPitchMod(0, 0);
      };
      pad.addEventListener("pointerdown", (e) => {
        dragging = true;
        try {
          pad.setPointerCapture(e.pointerId);
        } catch (_) {}
        update(e.clientX, e.clientY);
      });
      pad.addEventListener("pointermove", (e) => {
        if (dragging) update(e.clientX, e.clientY);
      });
      pad.addEventListener("pointerup", reset);
      pad.addEventListener("pointercancel", reset);
    }

    _initMIDI() {
      if (!navigator.requestMIDIAccess) return;
      navigator
        .requestMIDIAccess()
        .then((access) => {
          this._midiAccess = access;
          const attach = () => access.inputs.forEach((input) => (input.onmidimessage = (m) => this._handleMidiMessage(m.data)));
          attach();
          access.onstatechange = attach;
        })
        .catch(() => {});
    }

    _handleMidiMessage(data) {
      if (!data || data.length < 2) return;
      const status = data[0] & 0xf0;
      const d1 = data[1];
      const d2 = data[2] || 0;
      if (status === 0x90 && d2 > 0) this.onKeyDown(d1, d2);
      else if (status === 0x80 || (status === 0x90 && d2 === 0)) this.onKeyUp(d1);
      else if (status === 0xe0) this._applyKeyboardPitchMod((((d2 << 7) + d1 - 8192) / 8192) * 2, null);
      else if (status === 0xb0 && d1 === 1) this._applyKeyboardPitchMod(null, d2 / 127);
    }

    _getOtsSlotSummary(slotIdx) {
      const bank = this._bankIdx(this.activeOtsBank ?? this.otsBankIndex);
      const part = this.activePart || (this.partR1 ? "r1" : this.partLeft ? "left" : "r1");
      const key = `${bank}:${slotIdx}:${part}`;
      const engineEntry = this.otsSamples?.slots?.get?.(key);
      const slotProg = this._getBankSlots(bank)?.[slotIdx]?.r1Prog;
      return (
        engineEntry?.fileName ||
        this.customOtsAssignments[key] ||
        this.otsSlotAssets[key]?.name ||
        (slotProg != null ? getVoiceName(slotProg) : null) ||
        "Vacío"
      );
    }

    refreshAllUI() {
      const styleName = this.sty?.styleName || "New Style";
      const section = this.sty?.currentSection || "MAIN A";
      const bars = Math.max(1, Number(this.sty?.sectionBars?.[section] ?? this.sty?.getSectionBars?.(section) ?? 2) || 2);
      const chord = this.sty?.currentChord || "C";
      const tempo = Number(this.sty?.tempo) || 120;
      const timeSig = this.sty?.timeSignature || "4/4";
      const transText = this.transpose > 0 ? `+${this.transpose}` : String(this.transpose);

      const setText = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = v;
      };
      setText("lcdStyleName", styleName);
      setText("lcdSectionBadge", `${section} (${bars}B)`);
      setText("chordDisplay", chord);
      setText("transportBpmLcd", String(tempo));
      setText("transposeText", transText);
      setText("lcdMetaTempo", `${tempo} BPM • ${timeSig}`);
      setText("lcdMetaAcmp", `ACMP: ${this.acmpEnabled ? "ON" : "OFF"}`);
      setText("lcdMetaTrans", `TR: ${transText}`);

      const elTempo = document.getElementById("inputTempo");
      if (elTempo && document.activeElement !== elTempo) elTempo.value = String(tempo);

      const elBtnStart = document.getElementById("btnStartStop");
      if (elBtnStart) {
        elBtnStart.classList.toggle("active", this.isPlaying);
        elBtnStart.textContent = this.isPlaying ? "STOP" : "START / STOP";
      }
      const elRun = document.getElementById("lcdRunState");
      if (elRun) {
        elRun.textContent = this.isPlaying ? "PLAYING" : "STOP";
        elRun.classList.toggle("playing", this.isPlaying);
      }

      this._syncConsoleVolumeUI(this.masterVolumeValue);

      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      const bankDisplay = bankCfg.name || OTS_BANKS[this.otsBankIndex]?.name || `Bank ${this.otsBankIndex + 1}`;
      setText("lcdBankNameDisplay", bankDisplay);
      setText("bankSelectorCaption", bankDisplay);

      const elOtsGrid = document.getElementById("lcdOtsSamplesGrid");
      if (elOtsGrid) {
        elOtsGrid.innerHTML = [0, 1, 2, 3]
          .map((i) => `<div class="lcd-ots-item"><strong>OTS ${i + 1}:</strong> ${escHtml(this._getOtsSlotSummary(i))}</div>`)
          .join("");
      }

      document.querySelectorAll(".ots-big-btn[data-ots]").forEach((b) => b.classList.toggle("active", Number(b.dataset.ots) === this.otsSlotIndex));
      document.querySelectorAll(".style-sec[data-section]").forEach((b) => {
        const secAttr = b.dataset.section;
        const isActive =
          secAttr === section ||
          (secAttr === "FILL A" && (section === "FILL A" || section === "FILL B"));
        b.classList.toggle("active", isActive);
      });
      const rootOnly = chord.replace(/[^A-G#b]/g, "").slice(0, 2);
      document.querySelectorAll(".chord-btn[data-chord]").forEach((b) =>
        b.classList.toggle("active", b.dataset.chord === chord || b.dataset.chord === rootOnly)
      );

      const states = {
        btnPartR1: this.partR1 && !this.partMuted?.r1,
        btnPartR2: this.partR2 && !this.partMuted?.r2,
        btnPartLeft: this.partLeft && !this.partMuted?.left,
        btnLeftHold: this.leftHold,
        btnHarmony: this.harmonyEnabled,
        btnAcmp: this.acmpEnabled,
        btnAutoFill: this.autoFillEnabled,
        btnSyncStart: this.syncStartEnabled,
        btnSyncStop: this.syncStopEnabled
      };
      Object.entries(states).forEach(([id, flag]) => document.getElementById(id)?.classList.toggle("active", Boolean(flag)));
      document.querySelectorAll(".tft-tab[data-tab]").forEach((t) => t.classList.toggle("active", t.dataset.tab === this.activeTab));

      this._renderTabDrawer(document.getElementById("lcdScreen"));
    }
  }

  window.PSRWorkstationApp = PSRWorkstationApp;
  const mountPsrApp = () => {
    window.psrApp ??= new PSRWorkstationApp();
  };
  if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", mountPsrApp, { once: true });
  else mountPsrApp();
})();
