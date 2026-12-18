(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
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
  const cloneJson = (v, fallback = null) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (_) { return fallback; }
  };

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
    if (typeof err === "string") return err.match(/\b(?:ERR_[A-Z0-9_]+|E[A-Z]{2,}_[A-Z0-9_]+|[45]\d{2})\b/)?.[0] || "";
    return err.code || err.status || err.statusCode || err.name || err.error?.code || err.error?.name || "";
  };

  const showMobileError = (msg, line, route = "", code = "") => {
    const render = () => {
      if (!document.body) return;
      const box = document.getElementById("mobileErrBanner") || (() => {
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

  window.addEventListener("error", (ev) => {
    const el = ev.target instanceof Element ? ev.target : null;
    const src = el ? (el.getAttribute("src") || el.getAttribute("href") || "") : "";
    const msg = ev.message || (el ? `Fallo al cargar <${el.tagName.toLowerCase()}>` : ev.type) || "Error";
    showMobileError(msg, ev.lineno || "", formatErrorPath(ev.filename || src || window.location.href), extractErrorCode(ev.error) || extractErrorCode(ev.message) || (el ? "ASSET_LOAD_ERR" : ""));
  }, true);

  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    const msg = typeof r === "string" ? r : (r?.message || r?.msg || r?.reason || "Unhandled Promise Rejection");
    showMobileError(msg, "PROMISE", formatErrorPath(r?.path || r?.url || window.location.href), extractErrorCode(r) || extractErrorCode(msg) || "PROMISE_ERR");
  });

  function normalizeXgProgram(rawProg) {
    const num = Number(rawProg);
    if (typeof window.snapToAllowedXgProgram === "function") {
      return window.snapToAllowedXgProgram(Number.isFinite(num) ? num : 0);
    }
    const p = clampProg(Number.isFinite(num) ? num : 0);
    return VOICE_CATALOG.some((v) => v.prog === p) ? p : p;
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

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function arrayBufferToBase64(arrBuf) {
    const bytes = arrBuf instanceof ArrayBuffer
      ? new Uint8Array(arrBuf)
      : (ArrayBuffer.isView(arrBuf) ? new Uint8Array(arrBuf.buffer, arrBuf.byteOffset, arrBuf.byteLength) : null);
    if (!bytes?.length) return null;
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function audioBufferToWavBase64(audioBuffer) {
    if (!audioBuffer?.getChannelData || !audioBuffer.length) return null;
    const chCount = Math.max(1, Math.min(2, audioBuffer.numberOfChannels || 1));
    const sr = audioBuffer.sampleRate || 44100;
    const len = audioBuffer.length;
    const dataSize = len * chCount * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); writeStr(8, "WAVE");
    writeStr(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, chCount, true); view.setUint32(24, sr, true);
    view.setUint32(28, sr * chCount * 2, true); view.setUint16(32, chCount * 2, true);
    view.setUint16(34, 16, true); writeStr(36, "data"); view.setUint32(40, dataSize, true);
    const chans = Array.from({ length: chCount }, (_, c) => audioBuffer.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < chCount; c++) {
        const s = Math.max(-1, Math.min(1, chans[c][i] || 0));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return arrayBufferToBase64(buf);
  }

  class PSRWorkstationApp {
    constructor() {
      this.audio = null;
      this.sty = null;
      this.creator = null;
      this.samples = null;
      this.sampleEditor = null;
      this.xgSynth = null;
      this._lastInitError = "";
      this._bankSwitchToken = 0;

      this.isPlaying = false;
      this.acmpEnabled = true;
      this.autoFillEnabled = true;
      this.syncStartEnabled = true;
      this.syncStopEnabled = false;

      this.partR1 = true;
      this.partR2 = false;
      this.partLeft = true;
      this.leftHold = false;
      this.harmonyEnabled = false;

      this.partVolumes = { r1: 1.0, r2: 0.78, left: 0.85 };
      this.partMuted = { r1: false, r2: false, left: false };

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
      this.deletedStyleIds = new Set();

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
        this._ensureEngineAndCreator();
        this._init();
      } catch (err) {
        this._lastInitError = err?.message || String(err);
        showMobileError(this._lastInitError, "init", formatErrorPath(err?.fileName), extractErrorCode(err) || "INIT_ERR");
        console.error("Error inicializando PSRWorkstationApp:", err);
      }
    }

    _bankIdx(v = this.otsBankIndex) {
      return Math.max(0, Number(v) || 0);
    }

    _isDeleted(id) {
      return id != null && this.deletedStyleIds.has(String(id));
    }

    _stripBuiltInStyles() {
      if (this.sty) {
        this.sty.library = [];
        this.sty.presets = [];
        if (!this.sty.styleName || /polca|polka|chamam[eé]|preset|demo/i.test(this.sty.styleName)) {
          this.sty.styleName = "New Style";
        }
        this.sty.patterns ??= {};
      }
      if (this.creator) {
        if (Array.isArray(this.creator.factoryStyles)) this.creator.factoryStyles = [];
        if (Array.isArray(this.creator.builtinStyles)) this.creator.builtinStyles = [];
      }
    }

    _resetStyleToBlank(name = "New Style") {
      if (!this.sty) return;
      if (typeof this.sty.createNewStyle === "function") {
        this.sty.createNewStyle(name, this.sty.tempo || 120, this.sty.timeSignature || "4/4");
      } else {
        this.sty.styleName = name;
        this.sty.currentSection = "MAIN A";
        this.sty.patterns = {};
        this.sty.sectionBars = {};
        try { this.sty.saveDraftToStorage?.(); } catch (_) {}
      }
    }

    createNewBlankStyle(name = "New Style") {
      this._ensureEngineAndCreator();
      this._stripBuiltInStyles();
      const cleanName = String(name || "New Style").trim() || "New Style";
      this._resetStyleToBlank(cleanName);

      const b = this._bankIdx();
      const cfg = this._getOtsBankConfig(b);
      cfg.styleId = null;
      cfg.styleName = cleanName;
      cfg.styleData = this._snapshotCurrentStyle();
      this._persistBankConfigs();

      this.lastOtsStatus = `Nuevo estilo vacío listo: "${cleanName}"`;
      this.refreshAllUI();
      this.openStyleCreatorSafely();
    }

    _getXgSynth() {
      if (!this.xgSynth) {
        this.xgSynth = window.proXgSynth || (typeof window.ProXgArrangerSynth === "function" ? new window.ProXgArrangerSynth(this.audio || null) : null);
        if (this.xgSynth && !window.proXgSynth) window.proXgSynth = this.xgSynth;
      }
      if (this.xgSynth && this.audio) this.xgSynth.audio = this.audio;
      return this.xgSynth;
    }

    _getPcmBank() {
      const bank = window.korgPcmBank || null;
      if (!bank) return null;
      if (this.audio?.ctx && typeof bank.attachAudio === "function") {
        bank.attachAudio(this.audio.ctx, this.audio.masterGain || this.audio.ctx.destination);
      }
      if (this._getXgSynth() && !bank.synth) bank.synth = this._getXgSynth();
      return bank;
    }

    _getFullSoundLibrary() {
      const map = new Map();
      const add = (prog, name, family = "Voice") => {
        const p = Number(prog);
        if (!Number.isFinite(p) || p < 0 || p > 127) return;
        const cp = Math.round(p);
        if (!map.has(cp)) map.set(cp, { prog: cp, name: String(name || getVoiceName(cp)), family: String(family || "Voice") });
      };
      VOICE_CATALOG.forEach((v) => add(v.prog, v.name, v.family));
      const synth = this._getXgSynth();
      [synth?.voices, synth?.voiceList, synth?.catalog, synth?.programs, window.XG_VOICES, window.XG_VOICE_CATALOG].forEach((src) => {
        if (!src) return;
        const entries = Array.isArray(src) ? src.map((v, i) => [v?.prog ?? v?.program ?? v?.id ?? i, v])
          : src instanceof Map ? Array.from(src.entries())
          : Object.entries(src);
        entries.forEach(([k, val]) => {
          if (val && typeof val === "object") add(val.prog ?? val.program ?? k, val.name || val.label, val.family || val.category);
          else add(k, val);
        });
      });
      if (window.GM_XG_MAP && typeof window.GM_XG_MAP === "object") {
        Object.entries(window.GM_XG_MAP).forEach(([k, e]) => {
          const label = typeof e === "string" ? e : (e?.name || e?.label || e?.xgName || "");
          if (label) add(k, label, e?.family || "XG");
        });
      }
      return Array.from(map.values()).sort((a, b) => a.prog - b.prog);
    }

    _playViaXgSynth(prog, note, durSec, velocity, bus = "lead") {
      const p = clampProg(prog);
      const pcm = this._getPcmBank();
      if (pcm && (pcm.ready || pcm.bank?.size > 0) && pcm.playFallback?.(p, note, durSec, velocity, bus)) return true;
      const synth = this._getXgSynth();
      return Boolean(synth?.playNote?.(p, note, durSec, velocity, bus));
    }

    // --- IndexedDB ---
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

    async _saveMediaFileToIdb(bankIdx, fileName, buf, mimeType = "application/octet-stream") {
      if (!fileName || !buf) return;
      try {
        const db = await this._openSf2Db();
        const b = this._bankIdx(bankIdx);
        db.transaction("media_files", "readwrite").objectStore("media_files").put({
          key: `${b}::${fileName}`, bank: b, fileName, mimeType, data: buf.slice(0)
        });
      } catch (_) {}
    }

    async _deleteMediaFileFromIdb(bankIdx, fileName) {
      if (!fileName) return;
      try {
        const db = await this._openSf2Db();
        db.transaction("media_files", "readwrite").objectStore("media_files").delete(`${this._bankIdx(bankIdx)}::${fileName}`);
      } catch (_) {}
    }

    async _readAllIdbMediaRows() {
      try {
        const db = await this._openSf2Db();
        return await new Promise((resolve) => {
          const req = db.transaction("media_files", "readonly").objectStore("media_files").getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        });
      } catch (_) {
        return [];
      }
    }

    async _restoreMediaFromIdb(bankIdx = this.otsBankIndex, token = this._bankSwitchToken) {
      this._ensureEngineAndCreator();
      if (!this.audio) return;
      try {
        const rows = await this._readAllIdbMediaRows();
        if (token !== this._bankSwitchToken) return;
        const b = this._bankIdx(bankIdx);
        let changed = false;

        for (const row of rows) {
          if (!row?.fileName || !row?.data || Number(row.bank) !== b) continue;
          if (!this.loadedSf2AndSamples.includes(row.fileName)) {
            this.loadedSf2AndSamples.push(row.fileName);
            changed = true;
          }
          if (/\.sf2$/i.test(row.fileName) && this.audio.loadSf2Buffer && !this.audio.sf2ByFileName?.has(row.fileName)) {
            await this.audio.loadSf2Buffer(row.data, b, this.activePart || "r1", row.fileName);
            changed = true;
          } else if (!/\.sf2$/i.test(row.fileName) && this.audio.loadAudioBuffer) {
            const decoded = await this.audio.loadAudioBuffer(row.data, b, "*", row.fileName, true);
            if (decoded?.audioBuffer && this.samples?.customBuffers && !this.samples.customBuffers.has(row.fileName)) {
              this.samples.customBuffers.set(row.fileName, decoded.audioBuffer);
              changed = true;
            }
          }
          if (token !== this._bankSwitchToken) return;
        }

        if (changed) this._applyOtsSlot(this.otsSlotIndex, true);
        else this.refreshAllUI();
      } catch (_) {}
    }

    // --- Engine & Styles ---
    _ensureEngineAndCreator() {
      const capture = (fn) => { try { fn(); } catch (e) { this._lastInitError = e?.message || String(e); } };
      capture(() => { if (!this.audio && window.AudioEngine) this.audio = new window.AudioEngine(); });
      capture(() => {
        if (!this.samples && window.SampleSupport) this.samples = new window.SampleSupport(this.audio);
        else if (this.samples && this.audio && !this.samples.audio) this.samples.audio = this.audio;
      });
      capture(() => {
        if (!this.sty && window.StyEngine) this.sty = new window.StyEngine();
        if (this.sty && this.audio) this.sty.syncToAudioEngine?.(this.audio);
      });
      capture(() => {
        if (!this.creator && window.StyleCreatorApp && this.sty) {
          this.creator = new window.StyleCreatorApp({
            sty: this.sty, audio: this.audio, samples: this.samples,
            onChange: () => { this._syncSavedStylesToBankConfig(this.otsBankIndex); this.refreshAllUI(); },
            onTogglePlay: () => this.toggleStartStop(),
            isPlayingGetter: () => this.isPlaying
          });
        } else if (this.creator && this.sty) {
          this.creator.sty ??= this.sty;
          this.creator.audio ??= this.audio;
          this.creator.samples ??= this.samples;
        }
      });
      try { if (!this.sampleEditor && window.KorgSampleEditor) this.sampleEditor = new window.KorgSampleEditor(this); } catch (_) {}

      this._stripBuiltInStyles();
      this._getXgSynth();
      this._syncSavedStylesFromBankConfig(this.otsBankIndex);
      this._applyMasterBusesAndEq();
      return Boolean(this.sty && this.creator);
    }

    _syncSavedStylesToBankConfig(bankIdx = this.otsBankIndex) {
      if (!this.creator) return;
      const cfg = this._getOtsBankConfig(bankIdx);
      if (Array.isArray(this.creator.savedStyles)) {
        this.creator.savedStyles = this.creator.savedStyles.filter((s) => s && !this._isDeleted(s.id));
      }
      cfg.savedStyles = cloneJson(this.creator.savedStyles || [], []);
      this._persistBankConfigs();
    }

    _syncSavedStylesFromBankConfig(bankIdx = this.otsBankIndex) {
      if (!this.creator) return;
      const cfg = this._getOtsBankConfig(bankIdx);
      this.creator.savedStyles = (this.creator.savedStyles || []).filter((s) => s && !this._isDeleted(s.id));
      (cfg.savedStyles || []).forEach((st) => {
        if (!st?.id || this._isDeleted(st.id)) return;
        if (!this.creator.savedStyles.some((x) => x.id === st.id)) {
          this.creator.savedStyles.push(cloneJson(st, st));
        }
      });
    }

    _getAllSavedStylesForView() {
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const map = new Map();
      const addList = (arr, source) => {
        (arr || []).forEach((st) => {
          if (!st?.id || this._isDeleted(st.id) || map.has(st.id)) return;
          map.set(st.id, {
            id: st.id,
            label: st.label || st.styleData?.styleName || st.id,
            styleData: st.styleData || null,
            sampleAssets: st.sampleAssets || null,
            wavSamples: st.wavSamples || null,
            midiMapping: st.midiMapping || null,
            source
          });
        });
      };
      addList(cfg.savedStyles, "bank");
      addList(this.creator?.savedStyles, "creator");
      return Array.from(map.values());
    }

    async loadSavedStyleById(styleId) {
      if (!styleId || this._isDeleted(styleId)) return false;
      this._ensureEngineAndCreator();
      const target = this._getAllSavedStylesForView().find((s) => s.id === styleId);
      if (!target) return false;

      const b = this._bankIdx();
      const cfg = this._getOtsBankConfig(b);
      if (target.styleData) this._applyStyleSnapshot(target.styleData, target.midiMapping || null);
      if (target.sampleAssets) this.samples?.importStyleAssetsState?.(target.sampleAssets);
      if (Array.isArray(target.wavSamples) && target.wavSamples.length) {
        await this._importStyleWavSamples(b, target.wavSamples);
      }

      cfg.styleId = target.id;
      cfg.styleName = target.label || target.styleData?.styleName || "Style Cargado";
      cfg.styleData = target.styleData ? cloneJson(target.styleData, {}) : this._snapshotCurrentStyle();
      if (target.sampleAssets) cfg.sampleAssets = cloneJson(target.sampleAssets, null);

      this._persistBankConfigs();
      this.lastOtsStatus = `Style cargado: "${cfg.styleName}"`;
      this.refreshAllUI();
      if (this.creator?.isOpen) this.creator.render?.();
      return true;
    }

    deleteSavedStyleById(styleId) {
      if (!styleId) return false;
      this.deletedStyleIds.add(String(styleId));
      let removedName = styleId;

      if (Array.isArray(this.creator?.savedStyles)) {
        const found = this.creator.savedStyles.find((s) => s?.id === styleId);
        if (found) removedName = found.label || found.styleData?.styleName || removedName;
        this.creator.savedStyles = this.creator.savedStyles.filter((s) => s?.id !== styleId);
        try { this.creator._saveSavedStyles?.(); } catch (_) {}
      }

      Object.values(this.otsBankConfigs || {}).forEach((cfg) => {
        if (!cfg || typeof cfg !== "object") return;
        if (Array.isArray(cfg.savedStyles)) {
          const found = cfg.savedStyles.find((s) => s?.id === styleId);
          if (found) removedName = found.label || found.styleData?.styleName || removedName;
          cfg.savedStyles = cfg.savedStyles.filter((s) => s?.id !== styleId);
        }
        if (cfg.styleId === styleId) {
          cfg.styleId = null;
          if (cfg.styleName === removedName) cfg.styleName = "";
        }
      });

      if (this.sty?.styleName === removedName) {
        this.sty.styleName = "New Style";
        try { this.sty.saveDraftToStorage?.(); } catch (_) {}
      }

      this._persistBankConfigs();
      this.lastOtsStatus = `Style eliminado permanentemente: "${removedName}"`;
      this.refreshAllUI();
      if (this.creator?.isOpen) this.creator.render?.();
      return true;
    }

    // --- Audio Buses, EQ & Volume ---
    _applyMasterBusesAndEq() {
      if (!this.audio) return;
      try {
        if (this.audio.acmpGain?.gain) this.audio.acmpGain.gain.value = this.styleMasterVol;
        const ctx = this.audio.ctx;
        const master = this.audio.masterGain;
        if (ctx?.createBiquadFilter && master?.disconnect) {
          if (this._eqNodes && this._eqNodes.low.context !== ctx) this._eqNodes = null;
          if (!this._eqNodes) {
            const low = Object.assign(ctx.createBiquadFilter(), { type: "lowshelf" });
            low.frequency.value = 180;
            const mid = Object.assign(ctx.createBiquadFilter(), { type: "peaking", Q: Object.assign(ctx.createGain().gain, { value: 1 }) });
            mid.frequency.value = 1100;
            mid.Q.value = 1.0;
            const high = Object.assign(ctx.createBiquadFilter(), { type: "highshelf" });
            high.frequency.value = 4200;
            master.disconnect();
            low.connect(mid);
            mid.connect(high);
            high.connect(ctx.destination);
            master.connect(low);
            this._eqNodes = { low, mid, high };
          }
          this._eqNodes.low.gain.value = Number(this.masterEq.low) || 0;
          this._eqNodes.mid.gain.value = Number(this.masterEq.mid) || 0;
          this._eqNodes.high.gain.value = Number(this.masterEq.high) || 0;
        }
      } catch (_) {}
    }

    setSamplesMasterVolume(val) {
      this.samplesMasterVol = Math.max(0, Math.min(1.5, Number(val) || 0));
      if (this.samples?.setSampleEdit) {
        ["r1", "r2", "left"].forEach((part) => {
          if (this.samples.getOtsPartConfig?.(part)?.fileName) {
            this.samples.setSampleEdit(`ots_${part}`, { gainScale: Math.max(0.05, Math.min(1.5, this.samplesMasterVol * 0.9)) });
          }
        });
      }
      this._applyMasterBusesAndEq();
    }

    setStyleMasterVolume(val) {
      this.styleMasterVol = Math.max(0, Math.min(1.5, Number(val) || 0));
      this._applyMasterBusesAndEq();
    }

    setMasterEq(band, dbVal) {
      if (!["low", "mid", "high"].includes(band)) return;
      this.masterEq[band] = Math.max(-12, Math.min(12, Number(dbVal) || 0));
      this._applyMasterBusesAndEq();
    }

    setMasterVolumeValue(val) {
      const clamped = Math.max(0, Math.min(1, Number(val) || 0));
      this.masterVolumeValue = clamped;
      this.audio?.setMasterVolume?.(clamped);
      const hiddenSlider = document.getElementById("masterVolume");
      if (hiddenSlider) hiddenSlider.value = String(clamped);
      this._syncConsoleVolumeUI(clamped);
    }

    _syncConsoleVolumeUI(val = this.masterVolumeValue) {
      const pct = Math.round(Math.max(0, Math.min(1, Number(val) || 0)) * 100);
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

    _isValidMediaFile(file) {
      if (!file?.name) return false;
      return Boolean(this.samples?.isSupportedFormat?.(file.name)) || /\.(sf2|wav|mp3|ogg|flac|aif|aiff)$/i.test(file.name);
    }

    async _restoreRawFilesForBank(bankIdx) {
      const b = this._bankIdx(bankIdx);
      const filesMap = this.bankRawFiles[b];
      if (!filesMap || typeof filesMap !== "object") return;
      this._ensureEngineAndCreator();
      for (const item of Object.values(filesMap)) {
        if (!item?.name || !item?.base64) continue;
        try {
          const arrBuf = base64ToArrayBuffer(item.base64);
          await this._saveMediaFileToIdb(b, item.name, arrBuf, item.type || "application/octet-stream");
          if (!this.loadedSf2AndSamples.includes(item.name)) this.loadedSf2AndSamples.push(item.name);
          if (/\.sf2$/i.test(item.name) && this.audio?.loadSf2File) {
            await this.audio.loadSf2File(new File([arrBuf], item.name, { type: item.type || "application/octet-stream" }), b, this.activePart);
          } else if (this.audio?.ctx?.decodeAudioData) {
            const decoded = await this.audio.ctx.decodeAudioData(arrBuf.slice(0));
            if (this.samples?.customBuffers && !this.samples.customBuffers.has(item.name)) {
              this.samples.customBuffers.set(item.name, decoded);
            }
          }
        } catch (_) {}
      }
    }

    // --- Sample Editor & Vertical Mixer ---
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
      const props = ["overlay", "modal", "root", "el", "container", "backdrop", "dialog"];
      if (this.sampleEditor) props.forEach((p) => restore(this.sampleEditor[p]));
      document.querySelectorAll(EDITOR_SELECTORS).forEach((el) => {
        if (el.id !== "lcdTabDrawer" && !el.closest("#lcdTabDrawer")) restore(el);
      });
    }

    openSampleEditor(partKey = null) {
      this._ensureEngineAndCreator();
      const part = String(partKey || this.activePart || "r1").toLowerCase();
      if (["r1", "r2", "left"].includes(part)) this.activePart = part;
      if (!this.sampleEditor && window.KorgSampleEditor) this.sampleEditor = new window.KorgSampleEditor(this);
      if (this.sampleEditor) {
        Object.assign(this.sampleEditor, { app: this, audio: this.audio, samples: this.samples, activePart: this.activePart, isOpen: true });
        this._toggleEditorNodes(true);
        try { this.sampleEditor.open?.(this.activePart); } catch (_) {}
        this._toggleEditorNodes(true);
      }
      return Boolean(this.sampleEditor);
    }

    closeSampleEditorSafely() {
      if (this.sampleEditor) {
        this.sampleEditor.isOpen = false;
        try { this.sampleEditor.close?.(); } catch (_) {}
      }
      this._toggleEditorNodes(false);
    }

    openVerticalMixer() {
      this._ensureEngineAndCreator();
      let modal = document.getElementById("psrVerticalMixerModal");
      if (!modal) {
        modal = document.createElement("div");
        modal.id = "psrVerticalMixerModal";
        modal.style.cssText =
          "position:fixed;inset:0;z-index:9990;background:rgba(2,8,18,0.86);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:12px;";
        document.body.appendChild(modal);
        modal.addEventListener("click", (e) => { if (e.target === modal) this.closeVerticalMixer(); });
      }

      const vRangeStyle =
        "writing-mode:vertical-lr;direction:rtl;-webkit-appearance:slider-vertical;appearance:slider-vertical;width:24px;height:110px;cursor:pointer;touch-action:none;accent-color:#38bdf8;margin:2px 0;";
      const chNames = { 10: "DRUMS", 9: "PERC", 11: "BASS", 12: "CH12", 13: "CH13", 14: "CH14", 15: "CH15", 16: "CH16" };
      const channels = [
        ...["r1", "r2", "left"].map((k) => ({ kind: "part", key: k, label: k.toUpperCase(), vol: this.partVolumes[k], muted: this.partMuted[k], enabled: this[k === "r1" ? "partR1" : k === "r2" ? "partR2" : "partLeft"] })),
        ...[10, 9, 11, 12, 13, 14, 15, 16].map((ch) => {
          const fx = this.creator?.getChannelFx?.(ch) || { volume: 1.0, mute: false };
          return { kind: "ch", key: String(ch), label: chNames[ch], vol: Number(fx.volume ?? 1.0), muted: Boolean(fx.mute), enabled: true };
        })
      ];

      const isOn = (item) => item.enabled && !item.muted && item.vol > 0.005;
      const stripsHtml = channels.map((item) => {
        const attrF = item.kind === "part" ? `data-vmx-fader-part="${item.key}"` : `data-vmx-fader-ch="${item.key}"`;
        const attrM = item.kind === "part" ? `data-vmx-mute-part="${item.key}"` : `data-vmx-mute-ch="${item.key}"`;
        const attrV = item.kind === "part" ? `data-vmx-val-part="${item.key}"` : `data-vmx-val-ch="${item.key}"`;
        return `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:4px;min-width:44px;background:rgba(15,23,42,0.92);border:1px solid rgba(56,189,248,0.25);border-radius:7px;padding:6px 4px;">
            <span ${attrV} style="font-size:10px;font-weight:700;color:#7dd3fc;">${Math.round(item.vol * 100)}%</span>
            <input type="range" ${attrF} min="0" max="1.4" step="0.02" value="${item.vol}" style="${vRangeStyle}" />
            <button type="button" ${attrM} class="hw-btn small ${isOn(item) ? "active" : ""}" style="padding:2px 4px;font-size:9px;width:100%;touch-action:manipulation;">${item.label}</button>
          </div>`;
      }).join("");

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

      const syncBtnState = (btn, on) => btn.classList.toggle("active", Boolean(on));

      modal.querySelector("#btnCloseVerticalMixer")?.addEventListener("click", () => this.closeVerticalMixer());
      modal.querySelectorAll("[data-vmx-fader-part]").forEach((s) => s.addEventListener("input", (e) => {
        const k = s.dataset.vmxFaderPart;
        const v = Number(e.target.value);
        this.partVolumes[k] = v;
        const badge = modal.querySelector(`[data-vmx-val-part="${k}"]`);
        if (badge) badge.textContent = `${Math.round(v * 100)}%`;
      }));
      modal.querySelectorAll("[data-vmx-mute-part]").forEach((btn) => btn.addEventListener("click", () => {
        const k = btn.dataset.vmxMutePart;
        this.partMuted[k] = !this.partMuted[k];
        if (!this.partMuted[k]) {
          if (k === "r1") this.partR1 = true;
          if (k === "r2") this.partR2 = true;
          if (k === "left") this.partLeft = true;
        }
        syncBtnState(btn, !this.partMuted[k] && this.partVolumes[k] > 0.005);
        this.refreshAllUI();
      }));
      modal.querySelectorAll("[data-vmx-fader-ch]").forEach((s) => s.addEventListener("input", (e) => {
        const ch = Number(s.dataset.vmxFaderCh);
        const v = Number(e.target.value);
        const badge = modal.querySelector(`[data-vmx-val-ch="${ch}"]`);
        if (badge) badge.textContent = `${Math.round(v * 100)}%`;
        const nextFx = { ...(this.creator?.getChannelFx?.(ch) || {}), volume: v };
        this.creator?.setChannelFx?.(ch, nextFx);
        this.audio?.setChannelFx?.(ch, nextFx);
      }));
      modal.querySelectorAll("[data-vmx-mute-ch]").forEach((btn) => btn.addEventListener("click", () => {
        const ch = Number(btn.dataset.vmxMuteCh);
        const cur = this.creator?.getChannelFx?.(ch) || { volume: 1, mute: false };
        const nextFx = { ...cur, mute: !cur.mute };
        this.creator?.setChannelFx?.(ch, nextFx);
        this.audio?.setChannelFx?.(ch, nextFx);
        syncBtnState(btn, !nextFx.mute && (nextFx.volume ?? 1) > 0.005);
      }));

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
        bindRange(`#vmxEq${band}`, `#vmxLblEq${band} strong`, (v) => this.setMasterEq(key, v), () => `${this.masterEq[key] > 0 ? "+" : ""}${this.masterEq[key]} dB`);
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

    openStyleCreatorSafely() {
      this._ensureEngineAndCreator();
      if (!this.creator?.open) return false;
      Object.assign(this.creator, { sty: this.sty, audio: this.audio, ...(this.samples ? { samples: this.samples } : {}) });
      this.creator.open();
      return true;
    }

    // --- Banks, Snapshots & Backup ---
    _getOtsBankConfig(bankIdx = this.otsBankIndex) {
      const b = this._bankIdx(bankIdx);
      const fb = OTS_BANKS[b] || OTS_BANKS[0];
      return (this.otsBankConfigs[b] ??= {
        bank: b, name: fb?.name || `Bank ${b + 1}`, styleId: null, styleName: "New Style",
        styleData: null, sampleAssets: null, savedStyles: [],
        otsSlots: fb?.slots ? cloneJson(fb.slots, null) : null,
        assignments: {}, slotAssets: {}, savedAt: null
      });
    }

    setOtsBankName(bankIdx, newName) {
      const cfg = this._getOtsBankConfig(bankIdx);
      const clean = String(newName || "").trim();
      if (clean) {
        cfg.name = clean;
        if (OTS_BANKS[bankIdx]) OTS_BANKS[bankIdx].name = clean;
        this.lastOtsStatus = `Bank renombrado a "${clean}"`;
      }
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    async stepBank(delta) {
      const token = ++this._bankSwitchToken;
      const total = Math.max(OTS_BANKS.length, Object.keys(this.otsBankConfigs || {}).length, 2);
      const nextIdx = (this.otsBankIndex + (Number(delta) || 0) + total) % total;
      this.otsBankIndex = nextIdx;
      this.activeOtsBank = nextIdx;

      const cfg = this._getOtsBankConfig(nextIdx);
      this._syncSavedStylesFromBankConfig(nextIdx);

      if (cfg.styleData || cfg.styleId) {
        this._applyStyleSnapshot(cfg.styleData);
      } else {
        this._resetStyleToBlank("New Style");
        cfg.styleId = null;
        cfg.styleName = "New Style";
        cfg.styleData = this._snapshotCurrentStyle();
        this._persistBankConfigs();
      }

      if (cfg.sampleAssets) this.samples?.importStyleAssetsState?.(cfg.sampleAssets);
      await this._restoreMediaFromIdb(nextIdx, token);
      if (token === this._bankSwitchToken) this._applyOtsSlot(this.otsSlotIndex, true);
    }

    _snapshotCurrentStyle() {
      if (!this.sty) return null;
      const channelFx = {};
      if (this.creator?.getChannelFx) {
        [10, 9, 11, 12, 13, 14, 15, 16].forEach((ch) => { channelFx[ch] = cloneJson(this.creator.getChannelFx(ch), {}); });
      }
      return {
        styleName: this.sty.styleName || "New Style",
        tempo: Number(this.sty.tempo) || 120,
        timeSignature: this.sty.timeSignature || "4/4",
        currentSection: this.sty.currentSection || "MAIN A",
        currentChord: this.sty.currentChord || "C",
        channelPrograms: cloneJson(this.sty.channelPrograms, {}),
        channelBanks: cloneJson(this.sty.channelBanks, {}),
        channelFx,
        drumNoteVolumes: cloneJson(this.creator?.drumNoteVolumes, {}),
        drumPadMap: cloneJson(this.creator?.drumPadMap ?? this.sty.drumPadMap, null),
        midiMap: cloneJson(this.creator?.midiMap ?? this.sty.midiMap, null),
        noteMap: cloneJson(this.creator?.noteMap ?? this.sty.noteMap, null),
        patterns: cloneJson(this.sty.patterns, {}),
        sectionBars: cloneJson(this.sty.sectionBars, {})
      };
    }

    _applyStyleSnapshot(snapshot, extraMidiMapping = null) {
      if (!this.sty || !snapshot || typeof snapshot !== "object") return;
      if (snapshot.styleName) this.sty.styleName = snapshot.styleName;
      if (snapshot.tempo) {
        this.sty.tempo = Number(snapshot.tempo) || 120;
        this.audio?.setTempo?.(this.sty.tempo);
      }
      if (snapshot.timeSignature) this.sty.timeSignature = snapshot.timeSignature;
      if (snapshot.currentChord) this.sty.currentChord = snapshot.currentChord;
      if (snapshot.channelPrograms) this.sty.channelPrograms = cloneJson(snapshot.channelPrograms, {});
      if (snapshot.channelBanks) this.sty.channelBanks = cloneJson(snapshot.channelBanks, {});

      const applyMap = (key, extra) => {
        const val = snapshot[key] || extra;
        if (!val) return;
        this.sty[key] = cloneJson(val, null);
        if (this.creator) this.creator[key] = cloneJson(val, null);
      };
      applyMap("drumPadMap", null);
      applyMap("midiMap", extraMidiMapping?.midiMap);
      applyMap("noteMap", extraMidiMapping?.noteMap);

      if (snapshot.drumNoteVolumes && this.creator) {
        this.creator.drumNoteVolumes = cloneJson(snapshot.drumNoteVolumes, {});
        Object.entries(snapshot.drumNoteVolumes).forEach(([n, v]) => this.audio?.setDrumPadVolume?.(Number(n), Number(v)));
      }
      if (snapshot.channelFx) {
        Object.entries(snapshot.channelFx).forEach(([chStr, fx]) => {
          const ch = Number(chStr);
          if (!Number.isFinite(ch) || !fx) return;
          this.creator?.setChannelFx?.(ch, fx);
          this.audio?.setChannelFx?.(ch, fx);
        });
      }
      if (snapshot.patterns) this.sty.patterns = cloneJson(snapshot.patterns, {});
      if (snapshot.sectionBars) this.sty.sectionBars = cloneJson(snapshot.sectionBars, {});
      if (snapshot.currentSection) this.sty.setSection?.(snapshot.currentSection, this.audio);

      if (this.audio && this.sty.channelPrograms) {
        Object.entries(this.sty.channelPrograms).forEach(([ch, prog]) => {
          this.audio.setChannelProgram?.(Number(ch), normalizeXgProgram(prog), Number(this.sty.channelBanks?.[ch] ?? 0));
        });
        this.audio.refreshStyle?.(this.sty);
      }
      try { this.sty.saveDraftToStorage?.(); } catch (_) {}
    }

    async _exportStyleWavSamples(bankIdx) {
      const b = this._bankIdx(bankIdx);
      const wavEntries = [];
      const seen = new Set();
      const add = (key, fileName, src, meta = {}) => {
        const b64 = src instanceof ArrayBuffer || ArrayBuffer.isView(src) ? arrayBufferToBase64(src)
          : src?.getChannelData ? audioBufferToWavBase64(src)
          : typeof src === "string" ? (src.startsWith("data:") ? src.slice(src.indexOf(",") + 1) : src.length > 32 ? src : null)
          : null;
        if (!b64) return;
        const cleanName = fileName || `${key}.wav`;
        const dk = `${key}::${cleanName}::${meta.channel ?? ""}::${meta.midiNote ?? ""}`;
        if (seen.has(dk)) return;
        seen.add(dk);
        wavEntries.push({ key, fileName: cleanName, mimeType: meta.mimeType || "audio/wav", wavBase64: b64, meta });
      };
      for (const row of await this._readAllIdbMediaRows()) {
        if (!row?.fileName || !row?.data || /\.sf2$/i.test(row.fileName)) continue;
        if (row.bank !== undefined && Number(row.bank) !== b) continue;
        add(row.fileName, row.fileName, row.data, { fromIdb: true, mimeType: row.mimeType || "audio/wav" });
      }
      Object.entries(this.bankRawFiles?.[b] || {}).forEach(([fname, info]) => {
        if (!/\.sf2$/i.test(fname)) add(fname, fname, info?.base64 || info?.data || info?.buffer, { raw: true });
      });
      return wavEntries;
    }

    async _importStyleWavSamples(bankIdx, wavEntries = []) {
      if (!Array.isArray(wavEntries) || !wavEntries.length) return;
      this._ensureEngineAndCreator();
      this.audio?.ensureContext?.();
      if (this.samples && !(this.samples.customBuffers instanceof Map)) this.samples.customBuffers = new Map();
      if (this.creator && !(this.creator.customSamples instanceof Map)) this.creator.customSamples = new Map();
      const b = this._bankIdx(bankIdx);

      for (const item of wavEntries) {
        if (!item?.wavBase64) continue;
        try {
          const arrBuf = base64ToArrayBuffer(item.wavBase64);
          const fileName = item.fileName || `${item.key || "sample"}.wav`;
          const keyName = item.key || fileName;
          const meta = item.meta || {};
          await this._saveMediaFileToIdb(b, fileName, arrBuf, item.mimeType || "audio/wav");
          if (!this.loadedSf2AndSamples.includes(fileName)) this.loadedSf2AndSamples.push(fileName);

          let decoded = (await this.audio?.loadAudioBuffer?.(arrBuf.slice(0), b, "*", fileName, true))?.audioBuffer || null;
          if (!decoded && this.audio?.ctx?.decodeAudioData) decoded = await this.audio.ctx.decodeAudioData(arrBuf.slice(0));
          if (decoded) {
            if (meta.loopStart !== undefined) decoded.loopStart = Number(meta.loopStart) || 0;
            if (meta.loopEnd !== undefined) decoded.loopEnd = Number(meta.loopEnd) || decoded.duration;
            if (meta.loop !== undefined) decoded.loop = Boolean(meta.loop);
            this.samples?.customBuffers?.set(keyName, decoded);
            this.samples?.customBuffers?.set(fileName, decoded);
            const rec = { ...meta, name: fileName, fileName, audioBuffer: decoded, buffer: decoded, base64: item.wavBase64 };
            this.creator?.customSamples?.set(keyName, rec);
            this.creator?.customSamples?.set(fileName, rec);
          }
        } catch (err) {
          console.warn("Error restaurando WAV:", item?.fileName, err);
        }
      }
    }

    _sliceBankMap(sourceMap, bankIdx) {
      const prefix = `${this._bankIdx(bankIdx)}:`;
      const out = {};
      Object.entries(sourceMap || {}).forEach(([k, v]) => { if (k.startsWith(prefix)) out[k] = v; });
      return out;
    }

    saveBank(bankIdx = this.otsBankIndex, customStyleName = null) {
      try {
        this._ensureEngineAndCreator();
        const b = this._bankIdx(bankIdx);
        const cfg = this._getOtsBankConfig(b);

        const renameInput = document.getElementById("inputRenameBank")?.value?.trim();
        if (renameInput) {
          cfg.name = renameInput;
          if (OTS_BANKS[b]) OTS_BANKS[b].name = cfg.name;
        }

        const snapshot = this._snapshotCurrentStyle() || { styleName: cfg.styleName || "New Style" };
        if (customStyleName?.trim()) {
          snapshot.styleName = customStyleName.trim();
          if (this.sty) this.sty.styleName = snapshot.styleName;
        }

        const sampleAssets = cloneJson(this.samples?.exportStyleAssetsState?.(), null);
        const bankAssignments = this._sliceBankMap(this.customOtsAssignments, b);
        const bankSlotAssets = this._sliceBankMap(this.otsSlotAssets, b);

        cfg.styleId = cfg.styleId || this.sty?.currentStyleId || this.sty?.styleId || null;
        cfg.styleName = snapshot.styleName;
        cfg.styleData = cloneJson(snapshot, snapshot);
        cfg.sampleAssets = sampleAssets;
        cfg.loadedFiles = this.loadedSf2AndSamples.slice();
        cfg.otsSlots = OTS_BANKS[b]?.slots ? cloneJson(OTS_BANKS[b].slots, []) : cfg.otsSlots;
        cfg.assignments = cloneJson(bankAssignments, {});
        cfg.slotAssets = cloneJson(bankSlotAssets, {});
        cfg.savedAt = new Date().toISOString();

        if (this.creator) {
          this.creator.savedStyles = (this.creator.savedStyles || []).filter((s) => s && !this._isDeleted(s.id));
          const id = cfg.styleId || `style_bank_${b + 1}_${Date.now()}`;
          cfg.styleId = id;
          const entry = { id, label: `${cfg.name} • ${snapshot.styleName}`, styleData: cloneJson(snapshot, {}), sampleAssets };
          const idx = this.creator.savedStyles.findIndex((s) => s.id === id);
          if (idx >= 0) this.creator.savedStyles[idx] = entry;
          else this.creator.savedStyles.push(entry);
          cfg.savedStyles = cloneJson(this.creator.savedStyles, []);
        }

        try { this.sty?.saveDraftToStorage?.(); } catch (_) {}
        const storageOk = this._persistBankConfigs();
        this.lastOtsStatus = storageOk
          ? `Bank "${cfg.name}" guardado (${snapshot.styleName}).`
          : `Bank "${cfg.name}" guardado en memoria (aviso: localStorage lleno; exporta respaldo).`;
        this.refreshAllUI();
        return true;
      } catch (err) {
        console.error("Error en saveBank:", err);
        this.lastOtsStatus = `Error al guardar bank: ${err?.message || err}`;
        this.refreshAllUI();
        return false;
      }
    }

    saveStyleWithBankAndSamples(bankIdx = this.otsBankIndex, customStyleName = null) {
      return this.saveBank(bankIdx, customStyleName);
    }

    assignVoiceOrSampleToOts(slotIdx, voiceOrSample) {
      const b = this._bankIdx();
      const s = Math.max(0, Math.min(3, Number(slotIdx) || 0));
      const part = String(this.activePart || "r1").toLowerCase();
      const slotCfg = (OTS_BANKS[b] || OTS_BANKS[0])?.slots?.[s];
      const key = `${b}:${s}:${part}`;

      if (typeof voiceOrSample?.prog === "number") {
        const prog = clampProg(voiceOrSample.prog);
        const vName = voiceOrSample.name || getVoiceName(prog);
        if (part === "left") { this.leftProgram = prog; this.partLeft = true; if (slotCfg) slotCfg.leftProg = prog; }
        else if (part === "r2") { this.r2Program = prog; this.partR2 = true; if (slotCfg) slotCfg.r2Prog = prog; }
        else { this.r1Program = prog; this.partR1 = true; if (slotCfg) slotCfg.r1Prog = prog; }
        this.customOtsAssignments[key] = vName;
        this.otsSlotAssets[key] = { type: "gm", prog, name: vName };
        this.lastOtsStatus = `${vName} -> OTS ${s + 1} (${part.toUpperCase()})`;
      } else if (voiceOrSample?.id) {
        const label = voiceOrSample.name || voiceOrSample.id;
        this.customOtsAssignments[key] = label;
        this.otsSlotAssets[key] = { type: "file", fileName: label, name: label };
        if (this.samples?.customBuffers?.has(label)) {
          this.samples.customBuffers.set(`ots_${part}`, this.samples.customBuffers.get(label));
        }
        this.lastOtsStatus = `"${label}" -> OTS ${s + 1} (${part.toUpperCase()})`;
      }

      const cfg = this._getOtsBankConfig(b);
      cfg.otsSlots = OTS_BANKS[b]?.slots ? cloneJson(OTS_BANKS[b].slots, null) : cfg.otsSlots;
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
      this._deleteMediaFileFromIdb(b, target);

      Object.keys(this.otsSlotAssets).forEach((k) => {
        const val = this.otsSlotAssets[k];
        if (val?.fileName === target || k.endsWith(`:${target.toLowerCase()}`)) {
          delete this.otsSlotAssets[k];
          delete this.customOtsAssignments[k];
        }
      });

      this.audio?.sf2ByFileName?.delete?.(target);
      if (this.samples) {
        const p = target.toLowerCase();
        if (["r1", "r2", "left"].includes(p)) {
          this.samples.customBuffers?.delete(`ots_${p}`);
          this.samples.sampleEdits?.delete(`ots_${p}`);
          this.lastOtsStatus = `Eliminado asset de ${p.toUpperCase()}`;
        } else {
          this.samples.assetRegistry?.delete(target);
          this.samples.customBuffers?.delete(target);
          this.samples.sampleEdits?.delete(target);
          this.lastOtsStatus = `Eliminado "${target}"`;
        }
      }
      if (this.stagedSample?.name === target) this.stagedSample = null;
      delete this.bankRawFiles[b]?.[target];

      const cfg = this._getOtsBankConfig(b);
      cfg.loadedFiles = this.loadedSf2AndSamples.slice();
      cfg.slotAssets = this._sliceBankMap(this.otsSlotAssets, b);
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    async assignStyleToOtsBank(bankIdx, styleRefId, applyImmediately = true) {
      const cfg = this._getOtsBankConfig(bankIdx);
      const customSaved = this._getAllSavedStylesForView().find((s) => s.id === styleRefId);
      if (customSaved) {
        cfg.styleId = customSaved.id;
        cfg.styleName = customSaved.label || customSaved.styleData?.styleName || "Estilo Guardado";
        cfg.styleData = cloneJson(customSaved.styleData || {}, {});
        if (customSaved.sampleAssets) {
          cfg.sampleAssets = cloneJson(customSaved.sampleAssets, null);
          this.samples?.importStyleAssetsState?.(cfg.sampleAssets);
        }
        if (Array.isArray(customSaved.wavSamples) && customSaved.wavSamples.length) {
          await this._importStyleWavSamples(bankIdx, customSaved.wavSamples);
        }
        if (applyImmediately) this._applyStyleSnapshot(cfg.styleData, customSaved.midiMapping || null);
      } else {
        cfg.styleId = null;
        cfg.styleName = this.sty?.styleName || "New Style";
        cfg.styleData = this._snapshotCurrentStyle();
        cfg.sampleAssets = cloneJson(this.samples?.exportStyleAssetsState?.(), null);
      }
      this._persistBankConfigs();
      this.lastOtsStatus = `Bank ${bankIdx + 1} -> Style: ${cfg.styleName}`;
      this.refreshAllUI();
    }

    async exportOtsBankBackup(bankIdx = this.otsBankIndex) {
      try {
        const b = this._bankIdx(bankIdx);
        this.saveBank(b);
        const cfg = this._getOtsBankConfig(b);
        let media = { sf2Entries: [], sampleEntries: [] };
        try { media = cloneJson(await this.audio?.exportBankMedia?.(b), media) || media; } catch (_) {}
        const wavSamples = await this._exportStyleWavSamples(b).catch(() => []);
        const styleSnapshot = cloneJson(this._snapshotCurrentStyle() || cfg.styleData, {});

        const payload = {
          format: "psr-ots-bank-backup-v5", exportedAt: new Date().toISOString(), bankIndex: b,
          bankName: cfg.name, loadedFiles: this.loadedSf2AndSamples.slice(),
          otsSlots: cfg.otsSlots || cloneJson(OTS_BANKS[b]?.slots, []),
          styleId: cfg.styleId, styleName: styleSnapshot?.styleName || cfg.styleName, styleData: styleSnapshot,
          savedStyles: cloneJson(this._getAllSavedStylesForView(), []),
          sampleAssets: cloneJson(this.samples?.exportStyleAssetsState?.() ?? cfg.sampleAssets, null),
          wavSamples, rawFiles: cloneJson(this.bankRawFiles?.[b] || {}, {}),
          assignments: this._sliceBankMap(this.customOtsAssignments, b),
          slotAssets: this._sliceBankMap(this.otsSlotAssets, b),
          media
        };

        const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
        const safeName = (cfg.name || `bank_${b + 1}`).replace(/[^\w\-]+/g, "_");
        const url = URL.createObjectURL(blob);
        const a = Object.assign(document.createElement("a"), { href: url, download: `${safeName}.otsbank.json` });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);

        this.lastOtsStatus = `Respaldo exportado (${wavSamples.length} WAV): ${safeName}.otsbank.json`;
        this.refreshAllUI();
        return true;
      } catch (err) {
        console.error("Error exportando respaldo:", err);
        this.lastOtsStatus = `Error al exportar respaldo: ${err?.message || err}`;
        this.refreshAllUI();
        return false;
      }
    }

    async importOtsBankBackup(file, targetBankIdx = this.otsBankIndex) {
      try {
        if (!file) { this.lastOtsStatus = "No se seleccionó ningún archivo de respaldo."; this.refreshAllUI(); return false; }
        this._ensureEngineAndCreator();
        const data = JSON.parse(await file.text());
        if (!data || typeof data !== "object") { this.lastOtsStatus = "El archivo de respaldo no tiene un JSON válido."; this.refreshAllUI(); return false; }

        const b = this._bankIdx(targetBankIdx ?? data.bankIndex ?? 0);
        const cfg = this._getOtsBankConfig(b);

        if (data.bankName) { cfg.name = String(data.bankName).trim(); if (OTS_BANKS[b]) OTS_BANKS[b].name = cfg.name; }
        (data.loadedFiles || []).forEach((f) => { if (f && !this.loadedSf2AndSamples.includes(f)) this.loadedSf2AndSamples.push(f); });
        if (Array.isArray(data.otsSlots) && data.otsSlots.length) {
          cfg.otsSlots = cloneJson(data.otsSlots, []);
          if (OTS_BANKS[b]) OTS_BANKS[b].slots = cloneJson(data.otsSlots, []);
        }
        if (data.rawFiles && typeof data.rawFiles === "object") {
          this.bankRawFiles[b] = cloneJson(data.rawFiles, {});
          await this._restoreRawFilesForBank(b);
        }
        if (Array.isArray(data.wavSamples) && data.wavSamples.length) await this._importStyleWavSamples(b, data.wavSamples);
        if (data.media && this.audio) {
          await this.audio.importBankMedia?.(b, data.media);
          for (const sf of (data.media.sf2Entries || [])) {
            if (!sf?.fileName || !sf?.base64) continue;
            const arrBuf = base64ToArrayBuffer(sf.base64);
            await this._saveMediaFileToIdb(b, sf.fileName, arrBuf, "application/octet-stream");
            if (!this.loadedSf2AndSamples.includes(sf.fileName)) this.loadedSf2AndSamples.push(sf.fileName);
            if (!this.audio.sf2ByFileName?.has(sf.fileName)) {
              await this.audio.loadSf2Buffer?.(arrBuf.slice(0), b, sf.part || this.activePart || "r1", sf.fileName);
            }
          }
        }
        if (data.styleData || data.styleId) {
          cfg.styleId = data.styleId || `imported_${Date.now()}`;
          cfg.styleName = data.styleName || data.styleData?.styleName || file.name.replace(/\.otsbank\.json$/i, "") || "Style Respaldado";
          cfg.styleData = cloneJson(data.styleData || {}, {});
          this._applyStyleSnapshot(cfg.styleData);
        }
        if (data.sampleAssets) { cfg.sampleAssets = cloneJson(data.sampleAssets, null); this.samples?.importStyleAssetsState?.(cfg.sampleAssets); }
        if (Array.isArray(data.savedStyles)) cfg.savedStyles = cloneJson(data.savedStyles.filter((s) => s && !this._isDeleted(s.id)), []);
        if (data.assignments && typeof data.assignments === "object") { Object.assign(this.customOtsAssignments, data.assignments); cfg.assignments = { ...data.assignments }; }
        if (data.slotAssets && typeof data.slotAssets === "object") { Object.assign(this.otsSlotAssets, data.slotAssets); cfg.slotAssets = { ...data.slotAssets }; }

        this.otsBankIndex = this.activeOtsBank = b;
        this._persistBankConfigs();
        this.lastOtsStatus = `Respaldo cargado (${data.wavSamples?.length || 0} WAV) en ${cfg.name}.`;
        this.refreshAllUI();
        if (this.creator?.isOpen) this.creator.render?.();
        return true;
      } catch (err) {
        console.error("Error importando respaldo:", err);
        this.lastOtsStatus = `Error al cargar respaldo: ${err?.message || err}`;
        this.refreshAllUI();
        return false;
      }
    }

    _persistBankConfigs() {
      try {
        const deleted = Array.from(this.deletedStyleIds);
        const lightweight = {};
        Object.entries(this.otsBankConfigs || {}).forEach(([k, v]) => {
          if (!v || typeof v !== "object") return;
          lightweight[k] = {
            bank: v.bank, name: v.name,
            styleId: this._isDeleted(v.styleId) ? null : v.styleId,
            styleName: v.styleName, styleData: cloneJson(v.styleData, null),
            sampleAssets: cloneJson(v.sampleAssets, null),
            savedStyles: cloneJson((v.savedStyles || []).filter((s) => s && !this._isDeleted(s.id)), []),
            loadedFiles: Array.isArray(v.loadedFiles) ? v.loadedFiles.slice() : null,
            otsSlots: cloneJson(v.otsSlots, null),
            assignments: cloneJson(v.assignments, null),
            slotAssets: cloneJson(v.slotAssets, null),
            savedAt: v.savedAt || null
          };
        });
        localStorage.setItem("psr_ots_bank_configs_v1", JSON.stringify(lightweight));
        localStorage.setItem("psr_deleted_style_ids_v1", JSON.stringify(deleted));
        return true;
      } catch (err) {
        console.warn("No se pudo persistir en localStorage:", err);
        return false;
      }
    }

    _loadPersistedBankConfigs() {
      try {
        const del = JSON.parse(localStorage.getItem("psr_deleted_style_ids_v1") || "null");
        if (Array.isArray(del)) this.deletedStyleIds = new Set(del.map(String));
      } catch (_) {}
      try {
        const parsed = JSON.parse(localStorage.getItem("psr_ots_bank_configs_v1") || "null");
        if (!parsed || typeof parsed !== "object") return;
        this.otsBankConfigs = parsed;
        Object.entries(parsed).forEach(([idxStr, cfg]) => {
          const idx = Number(idxStr);
          if (Number.isFinite(idx) && OTS_BANKS[idx]) {
            if (cfg?.name) OTS_BANKS[idx].name = cfg.name;
            if (Array.isArray(cfg?.otsSlots) && cfg.otsSlots.length) OTS_BANKS[idx].slots = cloneJson(cfg.otsSlots, OTS_BANKS[idx].slots);
          }
          (cfg?.loadedFiles || []).forEach((f) => { if (f && !this.loadedSf2AndSamples.includes(f)) this.loadedSf2AndSamples.push(f); });
          if (cfg?.assignments) Object.assign(this.customOtsAssignments, cfg.assignments);
          if (cfg?.slotAssets) Object.assign(this.otsSlotAssets, cfg.slotAssets);
        });
      } catch (_) {}
    }

    // --- Init & Event Binding ---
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
      this._applyOtsSlot(0, false);
      this._restoreMediaFromIdb(this.otsBankIndex, this._bankSwitchToken);

      const pcm = this._getPcmBank();
      if (pcm && this.audio?.ctx) pcm.attachAudio?.(this.audio.ctx, this.audio.masterGain || this.audio.ctx.destination);

      if (this.creator && this.audio) {
        [10, 9, 11, 12, 13, 14, 15, 16].forEach((ch) => {
          try { this.audio.setChannelFx?.(ch, this.creator.getChannelFx(ch)); } catch (_) {}
        });
        Object.keys(this.creator.drumNoteVolumes || {}).forEach((n) => {
          try { this.audio.setDrumPadVolume?.(Number(n), this.creator.drumNoteVolumes[n]); } catch (_) {}
        });
      }

      window.addEventListener("pagehide", () => {
        this._syncSavedStylesToBankConfig(this.otsBankIndex);
        this._persistBankConfigs();
        try { this.sty?.saveDraftToStorage?.(); } catch (_) {}
        try { this.creator?._saveFxState?.(); } catch (_) {}
      });

      this.setMasterVolumeValue(this.masterVolumeValue);
      this.refreshAllUI();
      this._startLoop();
    }

    _bindConsoleVolumeFader() {
      const stage = document.getElementById("masterVolStage");
      if (!stage) return;
      let dragging = false;
      const setFromY = (y) => {
        const r = stage.getBoundingClientRect();
        const top = r.top + 10, bottom = r.bottom - 10;
        this.setMasterVolumeValue((bottom - y) / Math.max(1, bottom - top));
      };
      stage.addEventListener("pointerdown", (e) => {
        e.preventDefault(); dragging = true;
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        setFromY(e.clientY);
      });
      stage.addEventListener("pointermove", (e) => { if (dragging) setFromY(e.clientY); });
      const end = () => { dragging = false; };
      stage.addEventListener("pointerup", end);
      stage.addEventListener("pointercancel", end);
      stage.addEventListener("wheel", (e) => { e.preventDefault(); this.setMasterVolumeValue(this.masterVolumeValue + (e.deltaY < 0 ? 0.04 : -0.04)); }, { passive: false });
      stage.addEventListener("keydown", (e) => {
        const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
        if (d) { e.preventDefault(); this.setMasterVolumeValue(this.masterVolumeValue + d); }
      });
    }

    _bindEditorCloseHandlers() {
      document.addEventListener("click", (e) => {
        const el = e.target instanceof Element ? e.target : null;
        const closeBtn = el?.closest(CLOSE_BTN_SELECTOR);
        const container = el?.closest(EDITOR_SELECTORS);
        if (!closeBtn || !container) return;
        const meta = `${closeBtn.textContent || ""} ${closeBtn.getAttribute("aria-label") || ""} ${closeBtn.getAttribute("title") || ""}`.toLowerCase();
        if (closeBtn.matches("[data-close-editor],[data-close],.modal-close,.close-btn,.btn-close,.close,.editor-close") || /\b(×|✕|x|cerrar|close)\b/.test(meta.trim())) {
          e.preventDefault(); e.stopPropagation();
          this.closeSampleEditorSafely();
        }
      }, true);
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { this.closeSampleEditorSafely(); this.closeVerticalMixer(); }
      });
    }

    _bindBankCrystalSwitch() {
      document.getElementById("btnBankPrev")?.addEventListener("click", () => this.stepBank(-1));
      document.getElementById("btnBankNext")?.addEventListener("click", () => this.stepBank(1));
    }

    // --- Sequencer & Playback ---
    _getCurrentSectionTotalSteps() {
      if (!this.sty) return 32;
      const bars = this.sty.getSectionBars?.(this.sty.currentSection || "MAIN A") ?? 2;
      return Math.max(16, bars * 16);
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
        if (this.creator?.isOpen) this.creator.setActiveStep?.(cur);
        this.stepIndex = (cur + 1) % total;
      }
    }

    _updateBeatLeds(stepIdx) {
      const beat = Math.floor((stepIdx % 16) / 4);
      document.querySelectorAll(".beat-leds .beat-dot").forEach((dot, i) => dot.classList.toggle("active", i === beat && stepIdx % 4 === 0));
    }

    _playStep(stepIdx) {
      const secPatterns = this.sty?.patterns?.[this.sty.currentSection || "MAIN A"];
      if (!secPatterns) return;
      const channels = this.acmpEnabled ? [10, 9, 11, 12, 13, 14, 15, 16] : [10, 9];
      channels.forEach((ch) => {
        (secPatterns[ch]?.[stepIdx] || []).forEach((raw) => {
          const ev = unpackStepEvent(raw);
          this._triggerStyleChannelNote(ch, ev.note, ev.vel, ev.gateSteps);
        });
      });
    }

    _triggerStyleChannelNote(ch, rawNote, velocity = 92, gateSteps = 1) {
      const channel = Number(ch);
      if (this.creator?.isChannelAudible && !this.creator.isChannelAudible(channel)) return;
      const isDrum = channel === 10 || channel === 9;
      const stepSec = 60 / (Number(this.sty?.tempo) || 120) / 4;
      const fx = this.creator?.getChannelFx?.(channel) || { volume: 1.0, release: 0.12, cutTail: false };
      if (fx.volume <= 0.005 || fx.mute) return;

      const note = isDrum ? Number(rawNote) : (this.sty?.resolvePatternNote?.(rawNote, channel, this.sty.currentChord || "C", this.transpose, 0) ?? Number(rawNote));
      if (!Number.isFinite(note)) return;
      const padVol = isDrum ? (this.creator?.getDrumNoteVolume?.(note) ?? 1.0) : 1.0;
      if (isDrum && padVol <= 0.005) return;

      const styleScale = Number(this.styleMasterVol ?? 1.0);
      const effVel = Math.max(1, Math.min(127, Math.round((Number(velocity) || 92) * (Number(fx.volume) || 1.0) * padVol * styleScale)));
      if (effVel <= 1 && styleScale <= 0.01) return;

      const minGate = channel === 11 && !fx.cutTail ? Math.max(2.1, Number(gateSteps) || 2.2) : (Number(gateSteps) || 1);
      const effGate = fx.cutTail ? Math.min(Number(gateSteps) || 0.5, 0.5) : minGate;
      const durSec = fx.cutTail ? Math.max(0.05, stepSec * 0.45) : Math.max(0.08, effGate * stepSec + (Number(fx.release) || 0) * 0.45);

      if (this.creator?.playCustomSample) {
        this.creator.playCustomSample(channel, note, effVel)
          .then((ok) => { if (!ok) this._playFallbackChannelAudio(channel, note, effVel, isDrum, durSec, fx.cutTail); })
          .catch(() => this._playFallbackChannelAudio(channel, note, effVel, isDrum, durSec, fx.cutTail));
      } else {
        this._playFallbackChannelAudio(channel, note, effVel, isDrum, durSec, fx.cutTail);
      }
    }

    _hasSf2() {
      return Boolean(this.audio && (this.audio.sf2Loaded || this.audio.defaultSf2 || this.audio.sf2Banks?.size > 0 || this.audio.sf2ByFileName?.size > 0));
    }

    _playSf2WithFallbackBank(ch, prog, note, durSec, vel, bus, bank, part) {
      if (!this._hasSf2() || !this.audio?.playChannelSf2Preset) return false;
      return this.audio.playChannelSf2Preset(ch, prog, note, durSec, vel, bus, bank, part)
        || (bank !== 0 ? this.audio.playChannelSf2Preset(ch, prog, note, durSec, vel, bus, 0, part) : false);
    }

    _playFallbackChannelAudio(channel, note, velocity, isDrum, durSec = 0.35, cutTail = false) {
      const prog = clampProg(this.sty?.channelPrograms?.[channel] ?? (channel === 11 ? 33 : 0));
      const rawBank = this.sty?.channelBanks?.[channel];
      const bank = Number.isFinite(Number(rawBank)) ? Number(rawBank) : (Number(this.activeOtsBank) || 0);
      const bus = isDrum ? "drums" : "accompaniment";
      const effDur = durSec * (cutTail ? 0.75 : 1.0);

      if (!isDrum) {
        if (this._playSf2WithFallbackBank(channel, prog, note, effDur, velocity, bus, bank)) return;
        if (this._playViaXgSynth(prog, note, effDur, velocity, bus)) return;
      }
      if (!this.audio) return;
      this.audio.ensureContext?.();
      if (isDrum && this.audio.playDrum) { this.audio.playDrum(note, velocity); return; }
      this.audio.playSynthInstrument?.(prog, note, isDrum ? Math.min(0.25, effDur) : effDur, velocity, bus, channel);
    }

    startPlayback(fromSync = false) {
      this._ensureEngineAndCreator();
      this.audio?.ensureContext?.();
      if (this.isPlaying && !fromSync) return;
      this.isPlaying = true;
      this.stepIndex = this._stepAccumulatorMs = 0;
      this._lastRafTime = performance.now();
      this.refreshAllUI();
      if (this.creator?.isOpen) this.creator.render?.();
    }

    stopPlayback() {
      this.isPlaying = false;
      this.stepIndex = this._stepAccumulatorMs = 0;
      this.creator?.setActiveStep?.(-1);
      this.creator?.stopActiveSampleLoop?.();
      document.querySelectorAll(".beat-leds .beat-dot").forEach((d) => d.classList.remove("active"));
      this.refreshAllUI();
      if (this.creator?.isOpen) this.creator.render?.();
    }

    toggleStartStop() { this.isPlaying ? this.stopPlayback() : this.startPlayback(false); }

    triggerSection(sectionName) {
      if (!SECTIONS.includes(sectionName) || !this.sty) return;
      const isFillOrBreak = sectionName === "FILL A" || sectionName === "BREAK";
      if (this.autoFillEnabled && this.isPlaying && !isFillOrBreak && sectionName !== this.sty.currentSection) {
        this.sty.setSection?.("FILL A", this.audio);
        this.stepIndex = 0;
        this.refreshAllUI();
        setTimeout(() => {
          if (!this.isPlaying) return;
          this.sty.setSection?.(sectionName, this.audio);
          this.stepIndex = 0;
          this.refreshAllUI();
        }, Math.max(350, (60 / (Number(this.sty.tempo) || 120)) * 1000));
        return;
      }
      this.sty.setSection?.(sectionName, this.audio);
      this.stepIndex = 0;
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
        if (this.syncStartEnabled && !this.isPlaying) this.startPlayback(true);
        this.refreshAllUI();
      } else if (this.syncStopEnabled && !this.leftHold && this.isPlaying) {
        this.stopPlayback();
      }
    }

    // --- Keyboard & Synth ---
    _playSpecificSf2Entry(sfEntry, prog, note, durSec, vel, bus) {
      const ctx = this.audio?.ctx;
      if (!sfEntry || !ctx) return false;
      const chosen = this.audio._pickSf2SampleForNote?.(sfEntry, prog, note) || sfEntry.samples?.[0] || null;
      if (!chosen?.buffer) return false;
      try {
        const now = ctx.currentTime;
        const root = Number(chosen.rootNote ?? sfEntry.defaultRootNote ?? 60);
        const semitones = Number(note) - root + (Number(chosen.pitchCorrection ?? 0) / 100);
        const src = Object.assign(ctx.createBufferSource(), { buffer: chosen.buffer });
        src.playbackRate.setValueAtTime(Math.max(0.25, Math.min(4.0, Math.pow(2, semitones / 12))), now);

        const gain = ctx.createGain();
        const peak = Math.max(0.02, Math.min(1.2, ((Number(vel) || 100) / 127) * 0.85));
        const endAt = now + Math.max(0.06, Number(durSec) || 0.45);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.01);
        gain.gain.setValueAtTime(peak, Math.max(now + 0.015, endAt - 0.04));
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

        src.connect(gain);
        gain.connect((bus === "accompaniment" && this.audio.acmpGain) || this.audio.masterGain || ctx.destination);
        src.start(now);
        src.stop(endAt + 0.02);
        return true;
      } catch (_) {
        return false;
      }
    }

    _playPartWithCustomOrEngine(partName, ch, prog, note, durSec, vel, bus) {
      const p = String(partName || "r1").toLowerCase();
      if (this.partMuted?.[p]) return false;
      const partVol = Number(this.partVolumes?.[p] ?? 1.0);
      if (partVol <= 0.005) return false;
      const scaledVel = Math.max(1, Math.min(127, Math.round((Number(vel) || 90) * partVol)));
      const sampleVel = Math.max(1, Math.min(127, Math.round(scaledVel * Number(this.samplesMasterVol ?? 1.0))));
      const cleanProg = clampProg(prog);
      this.audio?.ensureContext?.();

      const bank = Number(this.activeOtsBank) || 0;
      const slot = Number(this.otsSlotIndex) || 0;
      const slotAsset = this.otsSlotAssets?.[`${bank}:${slot}:${p}`];

      if (slotAsset?.type === "file" && slotAsset.fileName) {
        const fname = slotAsset.fileName;
        if (this.samples?.customBuffers?.has(fname) && this.samples.playSample?.(fname, sampleVel, ch)) return true;
        const sfEntry = this.audio?.sf2ByFileName?.get(fname);
        if (sfEntry && this._playSpecificSf2Entry(sfEntry, cleanProg, note, durSec, scaledVel, bus)) return true;
      }
      if (!slotAsset && this.samples?.customBuffers?.has(`ots_${p}`) && this.samples.playSample?.(`ots_${p}`, sampleVel, ch)) return true;
      if (!slotAsset && this.audio?.getSampleEntry?.(bank, p) && this.audio.playCustomSampleNote?.(note, durSec, sampleVel, bus, ch, bank, p)) return true;
      if (!slotAsset && this._playSf2WithFallbackBank(ch, cleanProg, note, durSec, scaledVel, bus, bank, p)) return true;
      if (this._playViaXgSynth(cleanProg, note, durSec, scaledVel, bus)) return true;
      if (this.audio?.playSynthInstrument) { this.audio.playSynthInstrument(cleanProg, note, durSec, scaledVel, bus, ch); return true; }
      return false;
    }

    _playRightHandNote(midiNote, velocity = 100) {
      if (!this.audio && !this.samples && !this._getXgSynth()) return;
      const shifted = Math.max(21, Math.min(108, midiNote + this.transpose));
      const parts = [
        ...(this.partR1 ? [{ part: "r1", prog: this.r1Program, ch: 1, vel: velocity }] : []),
        ...(this.partR2 ? [{ part: "r2", prog: this.r2Program, ch: 2, vel: Math.round(velocity * 0.78) }] : [])
      ];
      parts.forEach((p) => {
        this._playPartWithCustomOrEngine(p.part, p.ch, p.prog, shifted, 0.45, p.vel, "lead");
        if (this.harmonyEnabled && this.sty?.getChordVoicing) {
          this.sty.getChordVoicing(this.sty.currentChord, shifted, 0).slice(1, 3).forEach((hn) => {
            if (hn !== shifted) this._playPartWithCustomOrEngine(p.part, p.ch, p.prog, hn, 0.4, Math.round(p.vel * 0.65), "lead");
          });
        }
      });
    }

    _playLeftHandNote(midiNote, velocity = 90) {
      if ((!this.audio && !this.samples && !this._getXgSynth()) || !this.partLeft) return;
      this._playPartWithCustomOrEngine("left", 3, this.leftProgram, Math.max(21, Math.min(96, midiNote + this.transpose)), 0.45, velocity, "accompaniment");
    }

    onKeyDown(midiNote, velocity = 100) {
      this.audio?.ensureContext?.();
      if (this.creator?.isOpen && this.creator.isRecordingLive) this.creator.recordLiveMidiNote?.(midiNote, velocity);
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
          try { key.setPointerCapture(e.pointerId); } catch (_) {}
          this.onKeyDown(n, 100);
        });
        const release = (e) => { e.preventDefault(); this.onKeyUp(n); };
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
        if (this.sty) { this.sty.tempo = bpm; try { this.sty.saveDraftToStorage?.(); } catch (_) {} }
        this.audio?.setTempo?.(bpm);
        this.refreshAllUI();
      };
      const inputTempo = document.getElementById("inputTempo");
      inputTempo?.addEventListener("change", () => applyTempo(inputTempo.value));
      ["btnTempoDown", "btnTransportBpmDown"].forEach((id) => document.getElementById(id)?.addEventListener("click", () => applyTempo((this.sty?.tempo || 120) - 1)));
      ["btnTempoUp", "btnTransportBpmUp"].forEach((id) => document.getElementById(id)?.addEventListener("click", () => applyTempo((this.sty?.tempo || 120) + 1)));

      const shiftTrans = (d) => { this.transpose = Math.max(-12, Math.min(12, this.transpose + d)); this.refreshAllUI(); };
      document.getElementById("btnTransDown")?.addEventListener("click", () => shiftTrans(-1));
      document.getElementById("btnTransUp")?.addEventListener("click", () => shiftTrans(1));

      const masterVol = document.getElementById("masterVolume");
      masterVol?.addEventListener("input", () => this.setMasterVolumeValue(Number(masterVol.value)));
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
          if (this.syncStartEnabled && !this.isPlaying) this.startPlayback(true);
        });
      });
    }

    _applyOtsSlot(slotIdx, updateUi = true) {
      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      const slots = (bankCfg.otsSlots?.length ? bankCfg.otsSlots : (OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0]).slots);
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
      if (bankCfg.assignments) Object.assign(this.customOtsAssignments, bankCfg.assignments);
      if (bankCfg.slotAssets) Object.assign(this.otsSlotAssets, bankCfg.slotAssets);
      if (updateUi) this.refreshAllUI();
    }

    _bindArrangerDeck() {
      const bindMode = (id, key) => document.getElementById(id)?.addEventListener("click", () => { this[key] = !this[key]; this.refreshAllUI(); });
      bindMode("btnAcmp", "acmpEnabled");
      bindMode("btnAutoFill", "autoFillEnabled");
      bindMode("btnSyncStart", "syncStartEnabled");
      bindMode("btnSyncStop", "syncStopEnabled");

      document.querySelectorAll(".style-sec[data-section]").forEach((btn) => {
        btn.addEventListener("click", () => { const sec = btn.getAttribute("data-section"); if (sec) this.triggerSection(sec); });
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
          if (t === "creator") { this.closeVerticalMixer(); this.openStyleCreatorSafely(); }
          else if (t === "mixer") this.openVerticalMixer();
          else { const vmx = document.getElementById("psrVerticalMixerModal"); if (vmx) vmx.style.display = "none"; }
          this.refreshAllUI();
        });
      });
    }

    _renderTabDrawer(lcdScreen) {
      if (!lcdScreen) return;
      this._ensureEngineAndCreator();
      const drawer = document.getElementById("lcdTabDrawer") || (() => {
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
      if (["main", "creator", "mixer"].includes(this.activeTab)) {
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
      const otsPills = [0, 1, 2, 3].map((idx) => `<button type="button" data-sel-ots="${idx}" class="hw-btn small ${this.otsSlotIndex === idx ? "active" : ""}" style="padding:2px 5px;font-size:9px;">OTS ${idx + 1}</button>`).join("");

      if (this.activeTab === "sounds") {
        const targetOtsLabel = `OTS ${this.otsSlotIndex + 1} (${this.activePart.toUpperCase()})`;
        const allVoices = this._getFullSoundLibrary();
        const loadedHtml = this.loadedSf2AndSamples.length
          ? this.loadedSf2AndSamples.map((fname) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);border-radius:5px;padding:4px 6px;font-size:10px;flex-shrink:0;">
                <button type="button" data-play-sample="${encodeURIComponent(fname)}" style="background:none;border:none;color:#a7f3d0;text-align:left;cursor:pointer;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;touch-action:manipulation;">▶ ${escHtml(fname)}</button>
                <button type="button" data-assign-sample="${encodeURIComponent(fname)}" class="hw-btn small active" style="padding:2px 6px;font-size:9px;touch-action:manipulation;">→ ${escHtml(targetOtsLabel)}</button>
              </div>`).join("")
          : `<div style="font-size:10px;color:#94a3b8;">Sin samples cargados aún (cárgalos en FILES).</div>`;

        const voicesHtml = allVoices.map((v) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(15,23,42,0.78);border:1px solid rgba(148,163,184,0.22);border-radius:5px;padding:3px 5px;font-size:10px;min-width:0;">
            <button type="button" data-audition-prog="${v.prog}" style="background:none;border:none;color:#e2e8f0;text-align:left;cursor:pointer;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;touch-action:manipulation;">${v.prog} • ${escHtml(v.name)}</button>
            <button type="button" data-assign-prog="${v.prog}" data-vname="${encodeURIComponent(v.name)}" class="hw-btn small" style="padding:2px 5px;font-size:9px;flex-shrink:0;touch-action:manipulation;">OTS ${this.otsSlotIndex + 1}</button>
          </div>`).join("");

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:10px;flex-shrink:0;">
            <div style="display:flex;gap:4px;">
              ${["r1", "r2", "left"].map((p) => `<button type="button" data-snd-part="${p}" class="hw-btn small ${this.activePart === p ? "active" : ""}">${p.toUpperCase()}</button>`).join("")}
            </div>
            <div style="display:flex;gap:3px;">${otsPills}</div>
          </div>
          <div style="font-size:10px;color:#34d399;font-weight:600;flex-shrink:0;">SAMPLES / SF2 CARGADOS (${this.loadedSf2AndSamples.length})</div>
          <div style="display:flex;flex-direction:column;gap:3px;flex-shrink:0;">${loadedHtml}</div>
          <div style="font-size:10px;color:#7dd3fc;font-weight:600;flex-shrink:0;">LIBRERÍA COMPLETA (${allVoices.length}) → ${escHtml(targetOtsLabel)}</div>
          <div id="soundsLibraryScroll" style="display:grid;grid-template-columns:1fr 1fr;gap:3px;max-height:190px;overflow-y:auto;overflow-x:hidden;padding-right:2px;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;">${voicesHtml}</div>
          ${this.lastOtsStatus ? `<div style="font-size:10px;color:#4ade80;flex-shrink:0;">${escHtml(this.lastOtsStatus)}</div>` : ""}`;

        drawer.querySelectorAll("[data-snd-part]").forEach((b) => b.addEventListener("click", () => { this.activePart = b.dataset.sndPart; this.refreshAllUI(); }));
        drawer.querySelectorAll("[data-sel-ots]").forEach((b) => b.addEventListener("click", () => this._applyOtsSlot(Number(b.dataset.selOts) || 0, true)));
        drawer.querySelectorAll("[data-play-sample]").forEach((b) => b.addEventListener("click", () => {
          const sid = decodeURIComponent(b.dataset.playSample || "");
          const sf = this.audio?.sf2ByFileName?.get(sid);
          if (sf) this._playSpecificSf2Entry(sf, this.r1Program, 60, 0.45, 100, "lead");
          else this.samples?.playSample?.(sid, 100, 1);
        }));
        drawer.querySelectorAll("[data-assign-sample]").forEach((b) => b.addEventListener("click", () => {
          const sid = decodeURIComponent(b.dataset.assignSample || "");
          this.assignVoiceOrSampleToOts(this.otsSlotIndex, { id: sid, name: sid });
        }));
        drawer.querySelectorAll("[data-audition-prog]").forEach((b) => b.addEventListener("click", () => {
          const prog = clampProg(b.dataset.auditionProg);
          if (this.activePart === "left") { this.leftProgram = prog; this.partLeft = true; this._playLeftHandNote(48, 95); }
          else if (this.activePart === "r2") { this.r2Program = prog; this.partR2 = true; this._playRightHandNote(60, 95); }
          else { this.r1Program = prog; this.partR1 = true; this._playRightHandNote(60, 100); }
          this.refreshAllUI();
        }));
        drawer.querySelectorAll("[data-assign-prog]").forEach((b) => b.addEventListener("click", () => {
          this.assignVoiceOrSampleToOts(this.otsSlotIndex, { prog: clampProg(b.dataset.assignProg), name: decodeURIComponent(b.dataset.vname || "") });
        }));
      } else if (this.activeTab === "files") {
        const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
        const curStyleName = this.sty?.styleName || bankCfg.styleName || "New Style";
        const savedOptions = this._getAllSavedStylesForView()
          .map((s) => `<option value="${escHtml(s.id)}" ${bankCfg.styleId === s.id ? "selected" : ""}>Guardado: ${escHtml(s.label || s.styleData?.styleName || s.id)}</option>`)
          .join("");
        const filesRowsHtml = this.loadedSf2AndSamples.length
          ? this.loadedSf2AndSamples.map((fname) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;background:rgba(15,23,42,0.7);padding:3px 6px;border-radius:4px;">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;">${escHtml(fname)}</span>
                <div style="display:flex;gap:4px;">
                  <button type="button" data-assign-file="${encodeURIComponent(fname)}" class="hw-btn small active" style="padding:1px 6px;font-size:9px;">→ OTS ${this.otsSlotIndex + 1}</button>
                  <button type="button" data-del-file="${encodeURIComponent(fname)}" class="hw-btn small" style="padding:1px 6px;font-size:9px;color:#fca5a5;">Borrar</button>
                </div>
              </div>`).join("")
          : `<div style="font-size:10px;color:#94a3b8;">No hay archivos SF2/WAV cargados.</div>`;

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;font-size:10px;">
            <input type="text" id="inputRenameBank" value="${escHtml(bankCfg.name)}" placeholder="Nombre del bank" style="flex:1;min-width:95px;background:#081322;color:#f1f5f9;border:1px solid #38bdf8;border-radius:5px;padding:3px 6px;font-size:10px;" />
            <button type="button" id="btnRenameBank" class="hw-btn small" style="padding:2px 6px;">Renombrar</button>
            <button type="button" id="btnNewBlankStyle" class="hw-btn small" style="padding:2px 6px;">New Style</button>
            <button type="button" id="btnOpenEditorInFiles" class="hw-btn small active" style="padding:2px 7px;">Sample Editor</button>
          </div>
          <div style="display:flex;gap:4px;align-items:center;font-size:10px;">
            <span style="color:#7dd3fc;">OTS:</span>${otsPills}
            <select id="selectBankStyle" style="flex:1;background:#081322;color:#f1f5f9;border:1px solid #38bdf8;border-radius:5px;padding:2px;font-size:10px;">
              <option value="">Style: ${escHtml(curStyleName)}</option>${savedOptions}
            </select>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" id="btnSaveBank" class="hw-btn small active" style="padding:2px 7px;">Guardar en Bank</button>
            <button type="button" id="btnExportBankFile" class="hw-btn small" style="padding:2px 7px;">Respaldar en Dispositivo</button>
            <label class="hw-btn small" style="cursor:pointer;padding:2px 7px;">Cargar File (SF2/WAV)<input type="file" id="inputLoadMediaFile" accept="*/*" style="display:none;" /></label>
            <label class="hw-btn small" style="cursor:pointer;padding:2px 7px;">Cargar Respaldo<input type="file" id="inputLoadStyleBackup" accept="*/*" style="display:none;" /></label>
          </div>
          <div style="font-size:10px;color:#34d399;font-weight:700;">ARCHIVOS SF2 / SAMPLES</div>
          <div style="display:flex;flex-direction:column;gap:3px;">${filesRowsHtml}</div>
          ${this.lastOtsStatus ? `<div style="font-size:10px;color:#4ade80;">${escHtml(this.lastOtsStatus)}</div>` : ""}`;

        drawer.querySelector("#btnRenameBank")?.addEventListener("click", () => this.setOtsBankName(this.otsBankIndex, drawer.querySelector("#inputRenameBank")?.value || ""));
        drawer.querySelector("#btnNewBlankStyle")?.addEventListener("click", () => this.createNewBlankStyle("New Style"));
        drawer.querySelector("#btnOpenEditorInFiles")?.addEventListener("click", () => this.openSampleEditor(this.activePart));
        drawer.querySelectorAll("[data-sel-ots]").forEach((b) => b.addEventListener("click", () => this._applyOtsSlot(Number(b.dataset.selOts) || 0, true)));
        drawer.querySelector("#selectBankStyle")?.addEventListener("change", (e) => this.assignStyleToOtsBank(this.otsBankIndex, e.target.value, true));
        drawer.querySelector("#btnSaveBank")?.addEventListener("click", () => this.saveBank(this.otsBankIndex));
        drawer.querySelector("#btnExportBankFile")?.addEventListener("click", () => this.exportOtsBankBackup(this.otsBankIndex));
        drawer.querySelector("#inputLoadStyleBackup")?.addEventListener("change", async (e) => {
          const f = e.target.files?.[0]; e.target.value = "";
          if (f) await this.importOtsBankBackup(f, this.otsBankIndex);
        });
        drawer.querySelector("#inputLoadMediaFile")?.addEventListener("change", async (e) => {
          const file = e.target.files?.[0]; e.target.value = "";
          if (!file) return;
          if (!this._isValidMediaFile(file)) { this.lastOtsStatus = `Formato no soportado (${file.name}). Usa .sf2, .wav, .mp3 o .ogg.`; this.refreshAllUI(); return; }
          if (!this.loadedSf2AndSamples.includes(file.name)) this.loadedSf2AndSamples.push(file.name);
          const b = this._bankIdx(), slot = Math.max(0, Math.min(3, Number(this.otsSlotIndex) || 0)), part = String(this.activePart || "r1").toLowerCase();
          const rawBuf = await file.arrayBuffer().catch(() => null);
          if (rawBuf) {
            await this._saveMediaFileToIdb(b, file.name, rawBuf, file.type || "application/octet-stream");
            if (/\.sf2$/i.test(file.name)) await this.audio?.loadSf2Buffer?.(rawBuf.slice(0), b, part, file.name);
            else {
              const decoded = await this.audio?.loadAudioBuffer?.(rawBuf.slice(0), b, part, file.name, true);
              if (decoded?.audioBuffer) this.samples?.customBuffers?.set(file.name, decoded.audioBuffer);
            }
          }
          this.stagedSample = { name: file.name, part, bank: b };
          const prev = this.otsSlotIndex;
          this.otsSlotIndex = slot;
          this.assignVoiceOrSampleToOts(slot, { id: file.name, name: file.name });
          this.otsSlotIndex = prev;
          this.lastOtsStatus = `Cargado "${file.name}" en OTS ${slot + 1} (${part.toUpperCase()})`;
          this.refreshAllUI();
        });
        drawer.querySelectorAll("[data-assign-file]").forEach((b) => b.addEventListener("click", () => {
          const fname = decodeURIComponent(b.dataset.assignFile || "");
          if (fname) this.assignVoiceOrSampleToOts(this.otsSlotIndex, { id: fname, name: fname });
        }));
        drawer.querySelectorAll("[data-del-file]").forEach((b) => b.addEventListener("click", () => this.deleteLoadedFileOrAsset(decodeURIComponent(b.dataset.delFile || ""))));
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

      drawer.querySelector("#btnBackToMainTab")?.addEventListener("click", () => { this.activeTab = "main"; this.refreshAllUI(); });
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
        this.audio?.setPitchBend?.(nx * 2);
        this.audio?.setModulation?.(Math.max(0, -ny));
      };
      const reset = () => {
        dragging = false;
        stick.style.transform = "translate(0px, 0px)";
        this.audio?.setPitchBend?.(0);
        this.audio?.setModulation?.(0);
      };
      pad.addEventListener("pointerdown", (e) => { dragging = true; try { pad.setPointerCapture(e.pointerId); } catch (_) {} update(e.clientX, e.clientY); });
      pad.addEventListener("pointermove", (e) => { if (dragging) update(e.clientX, e.clientY); });
      pad.addEventListener("pointerup", reset);
      pad.addEventListener("pointercancel", reset);
    }

    _initMIDI() {
      if (!navigator.requestMIDIAccess) return;
      navigator.requestMIDIAccess().then((access) => {
        this._midiAccess = access;
        const attach = () => access.inputs.forEach((input) => { input.onmidimessage = (m) => this._handleMidiMessage(m.data); });
        attach();
        access.onstatechange = attach;
      }).catch(() => {});
    }

    _handleMidiMessage(data) {
      if (!data || data.length < 2) return;
      const status = data[0] & 0xf0, d1 = data[1], d2 = data[2] || 0;
      if (status === 0x90 && d2 > 0) this.onKeyDown(d1, d2);
      else if (status === 0x80 || (status === 0x90 && d2 === 0)) this.onKeyUp(d1);
      else if (status === 0xe0) this.audio?.setPitchBend?.((((d2 << 7) + d1 - 8192) / 8192) * 2);
      else if (status === 0xb0 && d1 === 1) this.audio?.setModulation?.(d2 / 127);
    }

    _getOtsSlotSummary(slotIdx) {
      const bank = Number(this.activeOtsBank ?? this.otsBankIndex ?? 0) || 0;
      const part = this.activePart || (this.partR1 ? "r1" : (this.partLeft ? "left" : "r1"));
      const key = `${bank}:${slotIdx}:${part}`;
      return this.customOtsAssignments[key]
        || this.otsSlotAssets[key]?.name
        || this.samples?.getOtsPartConfig?.(part)?.fileName
        || (() => { const e = this.audio?.getSampleEntry?.(bank, part); return e ? (e.name || e.label || "Sample cargado") : null; })()
        || (OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0])?.slots?.[slotIdx]?.r1Prog != null && getVoiceName((OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0]).slots[slotIdx].r1Prog)
        || "Vacío";
    }

    refreshAllUI() {
      const styleName = this.sty?.styleName || "New Style";
      const section = this.sty?.currentSection || "MAIN A";
      const bars = Math.max(16, (this.sty?.getSectionBars?.(section) ?? 2) * 16) / 16;
      const chord = this.sty?.currentChord || "C";
      const tempo = Number(this.sty?.tempo) || 120;
      const timeSig = this.sty?.timeSignature || "4/4";
      const transText = this.transpose > 0 ? `+${this.transpose}` : String(this.transpose);

      const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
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
      if (elBtnStart) { elBtnStart.classList.toggle("active", this.isPlaying); elBtnStart.textContent = this.isPlaying ? "STOP" : "START / STOP"; }
      const elRun = document.getElementById("lcdRunState");
      if (elRun) { elRun.textContent = this.isPlaying ? "PLAYING" : "STOP"; elRun.classList.toggle("playing", this.isPlaying); }

      this._syncConsoleVolumeUI(this.masterVolumeValue);

      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      const bankDisplay = bankCfg.name || OTS_BANKS[this.otsBankIndex]?.name || `Bank ${this.otsBankIndex + 1}`;
      setText("lcdBankNameDisplay", bankDisplay);
      setText("bankSelectorCaption", bankDisplay);

      const elOtsGrid = document.getElementById("lcdOtsSamplesGrid");
      if (elOtsGrid) {
        elOtsGrid.innerHTML = [0, 1, 2, 3].map((i) => `<div class="lcd-ots-item"><strong>OTS ${i + 1}:</strong> ${escHtml(this._getOtsSlotSummary(i))}</div>`).join("");
      }

      document.querySelectorAll(".ots-big-btn[data-ots]").forEach((b) => b.classList.toggle("active", Number(b.dataset.ots) === this.otsSlotIndex));
      document.querySelectorAll(".style-sec[data-section]").forEach((b) => b.classList.toggle("active", b.dataset.section === section));
      const rootOnly = chord.replace(/[^A-G#b]/g, "").slice(0, 2);
      document.querySelectorAll(".chord-btn[data-chord]").forEach((b) => b.classList.toggle("active", b.dataset.chord === chord || b.dataset.chord === rootOnly));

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
  const mountPsrApp = () => { window.psrApp ??= new PSRWorkstationApp(); };
  if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", mountPsrApp, { once: true });
  else mountPsrApp();
})();
