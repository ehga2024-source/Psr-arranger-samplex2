(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const OTS_BANKS = [
    {
      name: "B01 • Polka / Folk",
      slots: [
        { label: "OTS 1", r1Prog: 21, r2Prog: 24, leftProg: 24, harmony: false },
        { label: "OTS 2", r1Prog: 56, r2Prog: 21, leftProg: 25, harmony: true },
        { label: "OTS 3", r1Prog: 0, r2Prog: 48, leftProg: 24, harmony: false },
        { label: "OTS 4", r1Prog: 65, r2Prog: 61, leftProg: 21, harmony: true }
      ]
    },
    {
      name: "B02 • Pop / Ballad",
      slots: [
        { label: "OTS 1", r1Prog: 0, r2Prog: 48, leftProg: 24, harmony: false },
        { label: "OTS 2", r1Prog: 4, r2Prog: 89, leftProg: 25, harmony: true },
        { label: "OTS 3", r1Prog: 56, r2Prog: 61, leftProg: 21, harmony: true },
        { label: "OTS 4", r1Prog: 80, r2Prog: 48, leftProg: 26, harmony: true }
      ]
    }
  ];

  const VOICE_CATALOG = [
    { prog: 0, name: "Grand Piano" },
    { prog: 4, name: "E.Piano 1" },
    { prog: 5, name: "E.Piano 2" },
    { prog: 16, name: "Drawbar Organ" },
    { prog: 21, name: "Accordion" },
    { prog: 24, name: "Nylon Guitar" },
    { prog: 25, name: "Steel Guitar" },
    { prog: 27, name: "Clean Guitar" },
    { prog: 33, name: "Finger Bass" },
    { prog: 34, name: "Pick Bass" },
    { prog: 48, name: "Strings" },
    { prog: 56, name: "Trumpet" },
    { prog: 61, name: "Brass Section" },
    { prog: 65, name: "Alto Sax" },
    { prog: 73, name: "Flute" },
    { prog: 80, name: "Square Lead" },
    { prog: 81, name: "Saw Lead" },
    { prog: 89, name: "Warm Pad" }
  ];

  function getGmCatalog() {
    if (window.GM_XG_MAP && typeof window.GM_XG_MAP === "object") {
      const list = Object.keys(window.GM_XG_MAP)
        .map((k) => Number(k))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b)
        .map((prog) => {
          const item = window.GM_XG_MAP[prog];
          return {
            prog,
            name: item?.name || `GM Program ${prog + 1}`,
            family: item?.family || "GM/XG"
          };
        });
      if (list.length > 0) return list;
    }
    return VOICE_CATALOG.map((v) => ({ ...v, family: "Voice" }));
  }

  function getVoiceName(prog) {
    const p = Number(prog) || 0;
    if (window.GM_XG_MAP && window.GM_XG_MAP[p]?.name) {
      return window.GM_XG_MAP[p].name;
    }
    const found = VOICE_CATALOG.find((v) => v.prog === p);
    return found ? found.name : `Prog ${p}`;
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
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function createBufferFactory(ctx) {
    if (ctx && typeof ctx.createBuffer === "function") {
      return ctx;
    }
    if (typeof window.OfflineAudioContext === "function") {
      return new window.OfflineAudioContext(1, 1, 44100);
    }
    return null;
  }

  class PSRWorkstationApp {
    constructor() {
      this.audio = null;
      this.sty = null;
      this.creator = null;
      this.samples = null;
      this.sampleEditor = null;
      this._lastInitError = "";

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

      this.r1Program = 21;
      this.r2Program = 24;
      this.leftProgram = 24;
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
      this._sectionTimer = null;

      this.heldLeftNotes = new Set();
      this.heldRightNotes = new Set();
      this.activeKeyElements = new Map();

      this._tapTimes = [];
      this._midiAccess = null;

      this._loadPersistedBankConfigs();
      this._ensureEngineAndCreator();
      this._init();
    }

    _safeJsonClone(value, fallback = null) {
      try {
        return JSON.parse(JSON.stringify(value));
      } catch (_) {
        return fallback;
      }
    }

    _clearSectionTimer() {
      if (this._sectionTimer) {
        clearTimeout(this._sectionTimer);
        this._sectionTimer = null;
      }
    }

    _openSf2Db() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
        const req = indexedDB.open("psr_workstation_media_db", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("media_files")) {
            db.createObjectStore("media_files", { keyPath: "key" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async _saveMediaFileToIdb(bankIdx, fileName, arrayBuffer, mimeType = "application/octet-stream") {
      if (!fileName || !arrayBuffer) return;
      try {
        const db = await this._openSf2Db();
        const b = Math.max(0, Number(bankIdx) || 0);
        const tx = db.transaction("media_files", "readwrite");
        tx.objectStore("media_files").put({
          key: `${b}::${fileName}`,
          bank: b,
          fileName,
          mimeType,
          data: arrayBuffer.slice(0)
        });
      } catch (_) {}
    }

    async _deleteMediaFileFromIdb(bankIdx, fileName) {
      if (!fileName) return;
      try {
        const db = await this._openSf2Db();
        const b = Math.max(0, Number(bankIdx) || 0);
        const tx = db.transaction("media_files", "readwrite");
        tx.objectStore("media_files").delete(`${b}::${fileName}`);
      } catch (_) {}
    }

    async _readAllIdbMediaRows() {
      try {
        const db = await this._openSf2Db();
        return await new Promise((resolve) => {
          const tx = db.transaction("media_files", "readonly");
          const store = tx.objectStore("media_files");
          const req = store.getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        });
      } catch (_) {
        return [];
      }
    }

    async _restoreMediaFromIdb(bankIdx = this.otsBankIndex) {
      this._ensureEngineAndCreator();
      if (!this.audio) return;
      try {
        const db = await this._openSf2Db();
        const tx = db.transaction("media_files", "readonly");
        const store = tx.objectStore("media_files");
        const req = store.getAll();
        req.onsuccess = async () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          const b = Math.max(0, Number(bankIdx) || 0);
          let changed = false;

          for (const row of rows) {
            if (!row?.fileName || !row?.data) continue;
            if (Number(row.bank) !== b) continue;

            if (!this.loadedSf2AndSamples.includes(row.fileName)) {
              this.loadedSf2AndSamples.push(row.fileName);
              changed = true;
            }

            if (/\.sf2$/i.test(row.fileName) && typeof this.audio.loadSf2Buffer === "function") {
              if (!this.audio.sf2ByFileName?.has(row.fileName)) {
                await this.audio.loadSf2Buffer(row.data, b, this.activePart || "r1", row.fileName, false);
                changed = true;
              }
            } else if (typeof this.audio.loadAudioBuffer === "function") {
              const decoded = await this.audio.loadAudioBuffer(row.data, b, "*", row.fileName, true, false);
              if (decoded?.audioBuffer && this.samples?.customBuffers && !this.samples.customBuffers.has(row.fileName)) {
                this.samples.customBuffers.set(row.fileName, decoded.audioBuffer);
                changed = true;
              }
            }
          }

          if (changed) {
            this._applyOtsSlot(this.otsSlotIndex, true);
          } else {
            this.refreshAllUI();
          }
        };
      } catch (_) {}
    }

    _ensureEngineAndCreator() {
      try {
        if (!this.audio && window.AudioEngine) {
          this.audio = new window.AudioEngine();
        }
      } catch (err) {
        this._lastInitError = err?.message || String(err);
      }

      try {
        if (!this.samples && window.SampleSupport) {
          this.samples = new window.SampleSupport(this.audio);
        } else if (this.samples && this.audio && !this.samples.audio) {
          this.samples.audio = this.audio;
        }
      } catch (err) {
        this._lastInitError = err?.message || String(err);
      }

      try {
        if (!this.sty && window.StyEngine) {
          this.sty = new window.StyEngine();
        }
        if (this.sty && this.audio && typeof this.sty.syncToAudioEngine === "function") {
          this.sty.syncToAudioEngine(this.audio);
        }
      } catch (err) {
        this._lastInitError = err?.message || String(err);
      }

      try {
        if (!this.creator && window.StyleCreatorApp && this.sty) {
          this.creator = new window.StyleCreatorApp({
            sty: this.sty,
            audio: this.audio,
            samples: this.samples,
            onChange: () => {
              this._syncSavedStylesToBankConfig(this.otsBankIndex);
              this.refreshAllUI();
            },
            onTogglePlay: () => this.toggleStartStop(),
            isPlayingGetter: () => this.isPlaying
          });
        } else if (this.creator && this.sty) {
          if (!this.creator.sty) this.creator.sty = this.sty;
          if (!this.creator.audio) this.creator.audio = this.audio;
          if (!this.creator.samples && this.samples) this.creator.samples = this.samples;
        }
      } catch (err) {
        this._lastInitError = err?.message || String(err);
      }

      try {
        if (!this.sampleEditor && window.KorgSampleEditor) {
          this.sampleEditor = new window.KorgSampleEditor(this);
        }
      } catch (_) {}

      this._syncSavedStylesFromBankConfig(this.otsBankIndex);
      this._applyMasterBusesAndEq(false);
      return Boolean(this.sty && this.creator);
    }

    _syncSavedStylesToBankConfig(bankIdx = this.otsBankIndex) {
      if (!this.creator) return;
      const b = Math.max(0, Number(bankIdx) || 0);
      const cfg = this._getOtsBankConfig(b);
      const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();
      if (Array.isArray(this.creator.savedStyles)) {
        this.creator.savedStyles = this.creator.savedStyles.filter((s) => s && !deleted.has(String(s.id)));
      }
      cfg.savedStyles = Array.isArray(this.creator.savedStyles)
        ? this._safeJsonClone(this.creator.savedStyles.filter((s) => s && !deleted.has(String(s.id))), [])
        : [];
      this._persistBankConfigs();
    }

    _syncSavedStylesFromBankConfig(bankIdx = this.otsBankIndex) {
      if (!this.creator) return;
      const b = Math.max(0, Number(bankIdx) || 0);
      const cfg = this._getOtsBankConfig(b);
      if (!Array.isArray(this.creator.savedStyles)) {
        this.creator.savedStyles = [];
      }
      const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();

      this.creator.savedStyles = this.creator.savedStyles.filter((s) => s && !deleted.has(String(s.id)));
      if (Array.isArray(cfg.savedStyles)) {
        cfg.savedStyles = cfg.savedStyles.filter((s) => s && !deleted.has(String(s.id)));
        cfg.savedStyles.forEach((st) => {
          if (!st || !st.id || deleted.has(String(st.id))) return;
          const idx = this.creator.savedStyles.findIndex((x) => x.id === st.id);
          if (idx < 0) {
            this.creator.savedStyles.push(this._safeJsonClone(st, st));
          }
        });
      }
    }

    _getAllSavedStylesForView() {
      const b = Math.max(0, Number(this.otsBankIndex) || 0);
      const cfg = this._getOtsBankConfig(b);
      const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();
      const list = [];
      const addItem = (st, source) => {
        if (!st || !st.id || deleted.has(String(st.id))) return;
        if (list.some((x) => x.id === st.id)) return;
        list.push({
          id: st.id,
          label: st.label || st.styleData?.styleName || st.id,
          styleData: st.styleData || null,
          sampleAssets: st.sampleAssets || null,
          wavSamples: st.wavSamples || null,
          midiMapping: st.midiMapping || null,
          source
        });
      };

      if (Array.isArray(this.creator?.savedStyles)) {
        this.creator.savedStyles.forEach((st) => addItem(st, "creator"));
      }
      if (Array.isArray(cfg.savedStyles)) {
        cfg.savedStyles.forEach((st) => addItem(st, "bank"));
      }
      return list;
    }

    loadSavedStyleById(styleId) {
      if (!styleId) return false;
      const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();
      if (deleted.has(String(styleId))) return false;

      this._ensureEngineAndCreator();
      const allSaved = this._getAllSavedStylesForView();
      const target = allSaved.find((s) => s.id === styleId);
      if (!target) return false;

      const b = Math.max(0, Number(this.otsBankIndex) || 0);
      const cfg = this._getOtsBankConfig(b);

      if (target.styleData) {
        this._applyStyleSnapshot(target.styleData, null, target.midiMapping || null);
      }
      if (target.sampleAssets && this.samples && typeof this.samples.importStyleAssetsState === "function") {
        this.samples.importStyleAssetsState(target.sampleAssets);
      }
      if (Array.isArray(target.wavSamples) && target.wavSamples.length) {
        this._importStyleWavSamples(b, target.wavSamples, false);
      }

      cfg.styleId = target.id;
      cfg.styleName = target.label || target.styleData?.styleName || "Style Cargado";
      cfg.styleData = target.styleData ? this._safeJsonClone(target.styleData, {}) : this._snapshotCurrentStyle();
      if (target.sampleAssets) {
        cfg.sampleAssets = this._safeJsonClone(target.sampleAssets, null);
      }

      this._persistBankConfigs();
      this.lastOtsStatus = `Style cargado: "${cfg.styleName}"`;
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) {
        this.creator.render();
      }
      return true;
    }

    deleteSavedStyleById(styleId) {
      if (!styleId) return false;
      if (!(this.deletedStyleIds instanceof Set)) {
        this.deletedStyleIds = new Set();
      }
      this.deletedStyleIds.add(String(styleId));

      let removedName = styleId;

      if (Array.isArray(this.creator?.savedStyles)) {
        const found = this.creator.savedStyles.find((s) => s && s.id === styleId);
        if (found) removedName = found.label || found.styleData?.styleName || removedName;
        this.creator.savedStyles = this.creator.savedStyles.filter((s) => s && s.id !== styleId);
        if (typeof this.creator._saveSavedStyles === "function") {
          try { this.creator._saveSavedStyles(); } catch (_) {}
        }
      }

      Object.values(this.otsBankConfigs || {}).forEach((cfg) => {
        if (!cfg || typeof cfg !== "object") return;
        if (Array.isArray(cfg.savedStyles)) {
          const foundCfg = cfg.savedStyles.find((s) => s && s.id === styleId);
          if (foundCfg) removedName = foundCfg.label || foundCfg.styleData?.styleName || removedName;
          cfg.savedStyles = cfg.savedStyles.filter((s) => s && s.id !== styleId);
        }
        if (cfg.styleId === styleId) {
          cfg.styleId = null;
          if (cfg.styleName === removedName) {
            cfg.styleName = "";
          }
        }
      });

      if (this.sty && this.sty.styleName === removedName) {
        this.sty.styleName = "Estilo";
        if (typeof this.sty.saveDraftToStorage === "function") {
          try { this.sty.saveDraftToStorage(); } catch (_) {}
        }
      }

      this._persistBankConfigs();
      this.lastOtsStatus = `Style eliminado permanentemente: "${removedName}"`;
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) {
        this.creator.render();
      }
      return true;
    }

    _applyMasterBusesAndEq(allowCreate = false) {
      if (!this.audio) return;
      if (this.audio.ctx && typeof this.audio.setMasterVolume === "function") {
        this.audio.setMasterVolume(this.masterVolumeValue);
      } else if (this.audio.masterGain?.gain) {
        this.audio.masterGain.gain.value = this.masterVolumeValue;
      }
      if (this.audio.acmpGain?.gain) {
        this.audio.acmpGain.gain.value = this.styleMasterVol;
      }
      if (typeof this.audio.setEq === "function") {
        this.audio.setEq(11, Number(this.masterEq.low) || 0, allowCreate);
        this.audio.setEq(12, Number(this.masterEq.mid) || 0, allowCreate);
        this.audio.setEq(15, Number(this.masterEq.high) || 0, allowCreate);
      }
    }

    setSamplesMasterVolume(val) {
      this.samplesMasterVol = Math.max(0, Math.min(1.5, Number(val) || 0));
      if (this.samples && typeof this.samples.setSampleEdit === "function") {
        ["r1", "r2", "left"].forEach((part) => {
          const cfg = this.samples.getOtsPartConfig?.(part);
          if (cfg?.fileName) {
            this.samples.setSampleEdit(`ots_${part}`, {
              gainScale: Math.max(0.05, Math.min(1.5, this.samplesMasterVol * 0.9))
            });
          }
        });
      }
      this._applyMasterBusesAndEq(Boolean(this.audio?.ctx));
    }

    setStyleMasterVolume(val) {
      this.styleMasterVol = Math.max(0, Math.min(1.5, Number(val) || 0));
      this._applyMasterBusesAndEq(Boolean(this.audio?.ctx));
    }

    setMasterEq(band, dbVal) {
      if (!["low", "mid", "high"].includes(band)) return;
      this.masterEq[band] = Math.max(-12, Math.min(12, Number(dbVal) || 0));
      this._applyMasterBusesAndEq(Boolean(this.audio?.ctx));
    }

    setMasterVolumeValue(val) {
      const clamped = Math.max(0, Math.min(1, Number(val) || 0));
      this.masterVolumeValue = clamped;
      this._applyMasterBusesAndEq(Boolean(this.audio?.ctx));
      const hiddenSlider = document.getElementById("masterVolume");
      if (hiddenSlider) hiddenSlider.value = String(clamped);
      this._syncConsoleVolumeUI(clamped);
    }

    _syncConsoleVolumeUI(val = this.masterVolumeValue) {
      const clamped = Math.max(0, Math.min(1, Number(val) || 0));
      const pct = Math.round(clamped * 100);
      const unit = document.getElementById("volConsoleUnit");
      const stage = document.getElementById("masterVolStage");
      const pctEl = document.getElementById("masterVolPct");

      let ledColor = "#22c55e";
      if (pct <= 12) ledColor = "#ef4444";
      else if (pct >= 88) ledColor = "#38bdf8";

      if (unit) {
        unit.style.setProperty("--vol-pct", `${pct}%`);
        unit.style.setProperty("--vol-color", ledColor);
      }
      if (stage) {
        stage.setAttribute("aria-valuenow", String(pct));
      }
      if (pctEl) {
        pctEl.textContent = `${pct}%`;
      }
    }

    _isValidMediaFile(file) {
      if (!file || !file.name) return false;
      if (this.samples && typeof this.samples.isSupportedFormat === "function") {
        if (this.samples.isSupportedFormat(file.name)) return true;
      }
      return /\.(sf2|wav|mp3|ogg|flac|aif|aiff)$/i.test(file.name);
    }

    async _restoreRawFilesForBank(bankIdx) {
      const b = Math.max(0, Number(bankIdx) || 0);
      const filesMap = this.bankRawFiles[b];
      if (!filesMap || typeof filesMap !== "object") return;
      this._ensureEngineAndCreator();

      for (const item of Object.values(filesMap)) {
        if (!item?.name || !item?.base64) continue;
        try {
          const arrBuf = base64ToArrayBuffer(item.base64);
          await this._saveMediaFileToIdb(b, item.name, arrBuf, item.type || "application/octet-stream");
          const fileObj = new File([arrBuf], item.name, { type: item.type || "application/octet-stream" });
          if (!this.loadedSf2AndSamples.includes(item.name)) {
            this.loadedSf2AndSamples.push(item.name);
          }
          if (/\.sf2$/i.test(item.name) && this.audio && typeof this.audio.loadSf2File === "function") {
            await this.audio.loadSf2File(fileObj, b, this.activePart, false);
          } else if (!/\.sf2$/i.test(item.name)) {
            const decodeCtx = createBufferFactory(this.audio?.ctx);
            if (decodeCtx && typeof decodeCtx.decodeAudioData === "function") {
              try {
                const decoded = await decodeCtx.decodeAudioData(arrBuf.slice(0));
                if (this.samples?.customBuffers && !this.samples.customBuffers.has(item.name)) {
                  this.samples.customBuffers.set(item.name, decoded);
                }
              } catch (_) {}
            }
          }
        } catch (_) {}
      }
    }

    openSampleEditor(partKey = null) {
      this._ensureEngineAndCreator();
      const part = String(partKey || this.activePart || "r1").toLowerCase();
      if (["r1", "r2", "left"].includes(part)) {
        this.activePart = part;
      }

      const restoreNode = (node) => {
        if (!(node instanceof Element)) return;
        node.hidden = false;
        node.removeAttribute("hidden");
        node.removeAttribute("aria-hidden");
        node.style.removeProperty("display");
        node.style.removeProperty("visibility");
        node.style.removeProperty("opacity");
        node.style.removeProperty("pointer-events");
        if (getComputedStyle(node).display === "none") {
          node.style.setProperty("display", "flex", "important");
        }
        node.style.setProperty("visibility", "visible", "important");
        node.style.setProperty("opacity", "1", "important");
        node.style.setProperty("pointer-events", "auto", "important");
        node.classList.add("open", "active", "visible", "show", "is-open");
      };

      if (!this.sampleEditor && window.KorgSampleEditor) {
        this.sampleEditor = new window.KorgSampleEditor(this);
      }

      if (this.sampleEditor) {
        this.sampleEditor.app = this;
        this.sampleEditor.audio = this.audio;
        this.sampleEditor.samples = this.samples;
        this.sampleEditor.activePart = this.activePart;
        this.sampleEditor.isOpen = true;

        ["overlay", "modal", "root", "el", "container", "backdrop", "dialog"].forEach((prop) => {
          restoreNode(this.sampleEditor[prop]);
        });

        if (typeof this.sampleEditor.open === "function") {
          try {
            this.sampleEditor.open(this.activePart);
          } catch (_) {}
        }

        ["overlay", "modal", "root", "el", "container", "backdrop", "dialog"].forEach((prop) => {
          restoreNode(this.sampleEditor[prop]);
        });
      }

      const selectors = [
        "#sampleEditorOverlay",
        "#korgSampleEditorModal",
        "#korgSampleEditor",
        "[id*='sampleEditor' i]",
        "[id*='SampleEditor' i]",
        "[class*='sample-editor' i]",
        "[class*='sampleEditor' i]",
        "[class*='korg-editor' i]",
        "[class*='korgEditor' i]"
      ];
      document.querySelectorAll(selectors.join(",")).forEach((el) => {
        if (el.id === "lcdTabDrawer" || el.closest("#lcdTabDrawer")) return;
        restoreNode(el);
      });

      return Boolean(this.sampleEditor);
    }

    _hideElement(node) {
      if (!node || !(node instanceof Element)) return;
      node.hidden = true;
      node.style.setProperty("display", "none", "important");
      node.style.setProperty("visibility", "hidden", "important");
      node.style.setProperty("opacity", "0", "important");
      node.style.setProperty("pointer-events", "none", "important");
      node.classList.remove("open", "active", "visible", "show", "is-open");
      node.setAttribute("aria-hidden", "true");
    }

    closeSampleEditorSafely() {
      if (this.sampleEditor) {
        this.sampleEditor.isOpen = false;
        if (typeof this.sampleEditor.close === "function") {
          try {
            this.sampleEditor.close();
          } catch (_) {}
        }
        ["overlay", "modal", "root", "el", "container", "backdrop", "dialog"].forEach((prop) => {
          this._hideElement(this.sampleEditor[prop]);
        });
      }

      const selectors = [
        "#sampleEditorOverlay",
        "#korgSampleEditorModal",
        "#korgSampleEditor",
        "[id*='sampleEditor' i]",
        "[id*='SampleEditor' i]",
        "[class*='sample-editor' i]",
        "[class*='sampleEditor' i]",
        "[class*='korg-editor' i]",
        "[class*='korgEditor' i]"
      ];
      document.querySelectorAll(selectors.join(",")).forEach((el) => {
        if (el.id === "lcdTabDrawer" || el.closest("#lcdTabDrawer")) return;
        this._hideElement(el);
      });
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

        modal.addEventListener("click", (e) => {
          if (e.target === modal) this.closeVerticalMixer();
        });
      }

      const vRangeStyle =
        "writing-mode:vertical-lr;direction:rtl;-webkit-appearance:slider-vertical;appearance:slider-vertical;width:24px;height:110px;cursor:pointer;touch-action:none;accent-color:#38bdf8;margin:2px 0;";

      const mixerChannels = [
        { kind: "part", key: "r1", label: "R1", on: this.partR1 && !this.partMuted.r1, vol: this.partVolumes.r1 },
        { kind: "part", key: "r2", label: "R2", on: this.partR2 && !this.partMuted.r2, vol: this.partVolumes.r2 },
        { kind: "part", key: "left", label: "LEFT", on: this.partLeft && !this.partMuted.left, vol: this.partVolumes.left },
        ...[10, 9, 11, 12, 13, 14, 15, 16].map((ch) => {
          const fx = this.creator && typeof this.creator.getChannelFx === "function"
            ? this.creator.getChannelFx(ch)
            : { volume: 1.0, mute: false };
          const chNames = { 10: "DRUMS", 9: "PERC", 11: "BASS", 12: "CH12", 13: "CH13", 14: "CH14", 15: "CH15", 16: "CH16" };
          return {
            kind: "ch",
            key: String(ch),
            label: chNames[ch] || `CH${ch}`,
            on: !fx.mute && (Number(fx.volume) || 0) > 0.005,
            vol: Number(fx.volume) ?? 1.0
          };
        })
      ];

      const stripsHtml = mixerChannels.map((item) => {
        const pct = Math.round((Number(item.vol) || 0) * 100);
        const attrFader = item.kind === "part" ? `data-vmx-fader-part="${item.key}"` : `data-vmx-fader-ch="${item.key}"`;
        const attrMute = item.kind === "part" ? `data-vmx-mute-part="${item.key}"` : `data-vmx-mute-ch="${item.key}"`;
        const attrVal = item.kind === "part" ? `data-vmx-val-part="${item.key}"` : `data-vmx-val-ch="${item.key}"`;
        return `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:4px;min-width:44px;background:rgba(15,23,42,0.92);border:1px solid rgba(56,189,248,0.25);border-radius:7px;padding:6px 4px;">
            <span ${attrVal} style="font-size:10px;font-weight:700;color:#7dd3fc;">${pct}%</span>
            <input type="range" ${attrFader} min="0" max="1.4" step="0.02" value="${item.vol}" style="${vRangeStyle}" />
            <button type="button" ${attrMute} class="hw-btn small ${item.on ? "active" : ""}" style="padding:2px 4px;font-size:9px;width:100%;touch-action:manipulation;">${item.label}</button>
          </div>
        `;
      }).join("");

      modal.innerHTML = `
        <div style="width:100%;max-width:760px;max-height:92vh;overflow-y:auto;background:#071324;border:1px solid #38bdf8;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 40px rgba(0,0,0,0.65);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid rgba(125,211,252,0.22);padding-bottom:8px;">
            <strong style="font-size:13px;color:#7dd3fc;letter-spacing:0.5px;">MIXER VERTICAL • CANALES, MASTERS & EQ</strong>
            <button type="button" id="btnCloseVerticalMixer" class="hw-btn small active" style="padding:4px 10px;font-size:11px;">✕ CERRAR</button>
          </div>

          <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;">
            ${stripsHtml}
          </div>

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
            <div style="display:flex;flex-direction:column;gap:3px;">
              <span id="vmxLblEqLow">EQ LOW: <strong>${this.masterEq.low > 0 ? "+" : ""}${this.masterEq.low} dB</strong></span>
              <input type="range" id="vmxEqLow" min="-12" max="12" step="1" value="${this.masterEq.low}" style="height:18px;touch-action:none;accent-color:#38bdf8;" />
            </div>
            <div style="display:flex;flex-direction:column;gap:3px;">
              <span id="vmxLblEqMid">EQ MID: <strong>${this.masterEq.mid > 0 ? "+" : ""}${this.masterEq.mid} dB</strong></span>
              <input type="range" id="vmxEqMid" min="-12" max="12" step="1" value="${this.masterEq.mid}" style="height:18px;touch-action:none;accent-color:#38bdf8;" />
            </div>
            <div style="display:flex;flex-direction:column;gap:3px;">
              <span id="vmxLblEqHigh">EQ HIGH: <strong>${this.masterEq.high > 0 ? "+" : ""}${this.masterEq.high} dB</strong></span>
              <input type="range" id="vmxEqHigh" min="-12" max="12" step="1" value="${this.masterEq.high}" style="height:18px;touch-action:none;accent-color:#38bdf8;" />
            </div>
          </div>
        </div>
      `;

      modal.style.display = "flex";

      modal.querySelector("#btnCloseVerticalMixer")?.addEventListener("click", () => {
        this.closeVerticalMixer();
      });

      modal.querySelectorAll("[data-vmx-fader-part]").forEach((slider) => {
        slider.addEventListener("input", (ev) => {
          const k = slider.getAttribute("data-vmx-fader-part");
          const v = Number(ev.target.value);
          this.partVolumes[k] = v;
          const badge = modal.querySelector(`[data-vmx-val-part="${k}"]`);
          if (badge) badge.textContent = `${Math.round(v * 100)}%`;
        });
      });

      modal.querySelectorAll("[data-vmx-mute-part]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = btn.getAttribute("data-vmx-mute-part");
          this.partMuted[k] = !this.partMuted[k];
          if (!this.partMuted[k]) {
            if (k === "r1") this.partR1 = true;
            if (k === "r2") this.partR2 = true;
            if (k === "left") this.partLeft = true;
          }
          this.openVerticalMixer();
          this.refreshAllUI();
        });
      });

      modal.querySelectorAll("[data-vmx-fader-ch]").forEach((slider) => {
        slider.addEventListener("input", (ev) => {
          const ch = Number(slider.getAttribute("data-vmx-fader-ch"));
          const v = Number(ev.target.value);
          const badge = modal.querySelector(`[data-vmx-val-ch="${ch}"]`);
          if (badge) badge.textContent = `${Math.round(v * 100)}%`;
          if (this.creator && typeof this.creator.getChannelFx === "function" && typeof this.creator.setChannelFx === "function") {
            const cur = this.creator.getChannelFx(ch);
            const nextFx = { ...cur, volume: v };
            this.creator.setChannelFx(ch, nextFx);
            if (this.audio && typeof this.audio.setChannelFx === "function") this.audio.setChannelFx(ch, nextFx, Boolean(this.audio.ctx));
          }
        });
      });

      modal.querySelectorAll("[data-vmx-mute-ch]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ch = Number(btn.getAttribute("data-vmx-mute-ch"));
          if (this.creator && typeof this.creator.getChannelFx === "function" && typeof this.creator.setChannelFx === "function") {
            const cur = this.creator.getChannelFx(ch);
            const nextFx = { ...cur, mute: !cur.mute };
            this.creator.setChannelFx(ch, nextFx);
            if (this.audio && typeof this.audio.setChannelFx === "function") this.audio.setChannelFx(ch, nextFx, Boolean(this.audio.ctx));
          }
          this.openVerticalMixer();
          this.refreshAllUI();
        });
      });

      modal.querySelector("#vmxSamplesVol")?.addEventListener("input", (ev) => {
        this.setSamplesMasterVolume(ev.target.value);
        const lbl = modal.querySelector("#vmxLblSamples strong");
        if (lbl) lbl.textContent = `${Math.round(this.samplesMasterVol * 100)}%`;
      });

      modal.querySelector("#vmxStyleVol")?.addEventListener("input", (ev) => {
        this.setStyleMasterVolume(ev.target.value);
        const lbl = modal.querySelector("#vmxLblStyle strong");
        if (lbl) lbl.textContent = `${Math.round(this.styleMasterVol * 100)}%`;
      });

      modal.querySelector("#vmxEqLow")?.addEventListener("input", (ev) => {
        this.setMasterEq("low", ev.target.value);
        const lbl = modal.querySelector("#vmxLblEqLow strong");
        if (lbl) lbl.textContent = `${this.masterEq.low > 0 ? "+" : ""}${this.masterEq.low} dB`;
      });

      modal.querySelector("#vmxEqMid")?.addEventListener("input", (ev) => {
        this.setMasterEq("mid", ev.target.value);
        const lbl = modal.querySelector("#vmxLblEqMid strong");
        if (lbl) lbl.textContent = `${this.masterEq.mid > 0 ? "+" : ""}${this.masterEq.mid} dB`;
      });

      modal.querySelector("#vmxEqHigh")?.addEventListener("input", (ev) => {
        this.setMasterEq("high", ev.target.value);
        const lbl = modal.querySelector("#vmxLblEqHigh strong");
        if (lbl) lbl.textContent = `${this.masterEq.high > 0 ? "+" : ""}${this.masterEq.high} dB`;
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
      if (this.creator && typeof this.creator.open === "function") {
        this.creator.sty = this.sty;
        this.creator.audio = this.audio;
        if (this.samples) this.creator.samples = this.samples;
        this.creator.open();
        return true;
      }
      return false;
    }

    _getOtsBankConfig(bankIdx = this.otsBankIndex) {
      const b = Math.max(0, Number(bankIdx) || 0);
      if (!this.otsBankConfigs) this.otsBankConfigs = {};
      if (!this.otsBankConfigs[b]) {
        const fallback = OTS_BANKS[b] || OTS_BANKS[0];
        this.otsBankConfigs[b] = {
          bank: b,
          name: fallback ? fallback.name : `Bank ${b + 1}`,
          styleId: null,
          styleName: "",
          styleData: null,
          sampleAssets: null,
          savedStyles: [],
          otsSlots: fallback?.slots ? this._safeJsonClone(fallback.slots, null) : null,
          assignments: {},
          slotAssets: {},
          savedAt: null
        };
      }
      return this.otsBankConfigs[b];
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

    stepBank(delta) {
      const total = Math.max(OTS_BANKS.length, Object.keys(this.otsBankConfigs || {}).length, 2);
      const nextIdx = (this.otsBankIndex + (Number(delta) || 0) + total) % total;
      this.otsBankIndex = nextIdx;
      this.activeOtsBank = nextIdx;

      const cfg = this._getOtsBankConfig(nextIdx);
      this._syncSavedStylesFromBankConfig(nextIdx);

      if (cfg.styleData || cfg.styleId) {
        this._applyStyleSnapshot(cfg.styleData, cfg.styleId);
      } else {
        const lib = this.sty?.library || [];
        const fallbackPreset = lib[nextIdx] || lib[0];
        if (fallbackPreset && typeof this.sty?.selectLibraryStyle === "function") {
          this.sty.selectLibraryStyle(fallbackPreset.id || fallbackPreset.key, this.audio);
          cfg.styleId = fallbackPreset.id || fallbackPreset.key || null;
          cfg.styleName = fallbackPreset.name || this.sty.styleName || "Style";
          cfg.styleData = this._snapshotCurrentStyle();
          this._persistBankConfigs();
        }
      }

      if (cfg.sampleAssets && this.samples && typeof this.samples.importStyleAssetsState === "function") {
        this.samples.importStyleAssetsState(cfg.sampleAssets);
      }

      this._restoreMediaFromIdb(nextIdx);
      this._applyOtsSlot(this.otsSlotIndex, true);
    }

    _snapshotCurrentStyle() {
      if (!this.sty) return null;
      const channelFx = {};
      if (this.creator && typeof this.creator.getChannelFx === "function") {
        [10, 9, 11, 12, 13, 14, 15, 16].forEach((ch) => {
          channelFx[ch] = this._safeJsonClone(this.creator.getChannelFx(ch), {});
        });
      }
      const drumNoteVolumes = this.creator?.drumNoteVolumes
        ? this._safeJsonClone(this.creator.drumNoteVolumes, {})
        : {};
      const drumPadMap = this.creator?.drumPadMap
        ? this._safeJsonClone(this.creator.drumPadMap, null)
        : (this.sty?.drumPadMap ? this._safeJsonClone(this.sty.drumPadMap, null) : null);

      const midiMap = this.creator?.midiMap
        ? this._safeJsonClone(this.creator.midiMap, null)
        : (this.sty?.midiMap ? this._safeJsonClone(this.sty.midiMap, null) : null);
      const noteMap = this.creator?.noteMap
        ? this._safeJsonClone(this.creator.noteMap, null)
        : (this.sty?.noteMap ? this._safeJsonClone(this.sty.noteMap, null) : null);

      return {
        styleName: this.sty.styleName || "Estilo",
        tempo: Number(this.sty.tempo) || 150,
        timeSignature: this.sty.timeSignature || "2/4",
        currentSection: this.sty.currentSection || "MAIN A",
        currentChord: this.sty.currentChord || "C",
        sectionBars: this._safeJsonClone(this.sty.sectionBars || {}, {}),
        channelPrograms: this._safeJsonClone(this.sty.channelPrograms || {}, {}),
        channelBanks: this._safeJsonClone(this.sty.channelBanks || {}, {}),
        channelEditConfig: this._safeJsonClone(this.sty.channelEditConfig || {}, {}),
        channelRules: this._safeJsonClone(this.sty.channelRules || {}, {}),
        patterns: this._safeJsonClone(this.sty.patterns || {}, {}),
        channelFx,
        drumNoteVolumes,
        drumPadMap,
        midiMap,
        noteMap
      };
    }

    _applyStyleSnapshot(snapshot, styleId = null, externalMidiMap = null) {
      if (!this.sty) return;

      if (snapshot && typeof snapshot === "object") {
        if (snapshot.styleName) this.sty.styleName = snapshot.styleName;
        if (Number.isFinite(Number(snapshot.tempo))) this.sty.tempo = Number(snapshot.tempo);
        if (snapshot.timeSignature) this.sty.timeSignature = snapshot.timeSignature;
        if (snapshot.currentSection && SECTIONS.includes(snapshot.currentSection)) {
          this.sty.currentSection = snapshot.currentSection;
        }
        if (snapshot.currentChord) {
          this.sty.currentChord = snapshot.currentChord;
          if (this.creator) this.creator.previewChord = snapshot.currentChord;
        }
        if (snapshot.sectionBars && typeof snapshot.sectionBars === "object") {
          this.sty.sectionBars = this._safeJsonClone(snapshot.sectionBars, this.sty.sectionBars || {});
        }
        if (snapshot.channelPrograms && typeof snapshot.channelPrograms === "object") {
          this.sty.channelPrograms = {
            ...(this.sty.channelPrograms || {}),
            ...this._safeJsonClone(snapshot.channelPrograms, {})
          };
        }
        if (snapshot.channelBanks && typeof snapshot.channelBanks === "object") {
          this.sty.channelBanks = {
            ...(this.sty.channelBanks || {}),
            ...this._safeJsonClone(snapshot.channelBanks, {})
          };
        }
        if (snapshot.channelEditConfig && typeof snapshot.channelEditConfig === "object") {
          this.sty.channelEditConfig = {
            ...(this.sty.channelEditConfig || {}),
            ...this._safeJsonClone(snapshot.channelEditConfig, {})
          };
        }
        if (snapshot.channelRules && typeof snapshot.channelRules === "object") {
          this.sty.channelRules = {
            ...(this.sty.channelRules || {}),
            ...this._safeJsonClone(snapshot.channelRules, {})
          };
        }
        if (snapshot.patterns && typeof snapshot.patterns === "object") {
          this.sty.patterns = this._safeJsonClone(snapshot.patterns, this.sty.patterns || {});
        }

        const resolvedMidiMap = externalMidiMap
          || snapshot.midiMap
          || snapshot.noteMap
          || snapshot.drumPadMap
          || null;
        if (resolvedMidiMap && typeof resolvedMidiMap === "object") {
          if (this.creator) {
            this.creator.midiMap = this._safeJsonClone(resolvedMidiMap, {});
            this.creator.noteMap = this._safeJsonClone(resolvedMidiMap, {});
            if (snapshot.drumPadMap) {
              this.creator.drumPadMap = this._safeJsonClone(snapshot.drumPadMap, {});
            }
          }
          if (this.sty) {
            this.sty.midiMap = this._safeJsonClone(resolvedMidiMap, {});
            this.sty.noteMap = this._safeJsonClone(resolvedMidiMap, {});
            if (snapshot.drumPadMap) {
              this.sty.drumPadMap = this._safeJsonClone(snapshot.drumPadMap, {});
            }
          }
        }

        if (this.creator) {
          if (snapshot.channelFx && typeof snapshot.channelFx === "object") {
            Object.entries(snapshot.channelFx).forEach(([ch, fx]) => {
              if (fx && typeof this.creator.setChannelFx === "function") {
                this.creator.setChannelFx(Number(ch), fx, false);
              }
            });
          }
          if (snapshot.drumNoteVolumes && typeof snapshot.drumNoteVolumes === "object") {
            this.creator.drumNoteVolumes = {
              ...(this.creator.drumNoteVolumes || {}),
              ...this._safeJsonClone(snapshot.drumNoteVolumes, {})
            };
          }
        }

        if (typeof this.sty.saveDraftToStorage === "function") {
          try { this.sty.saveDraftToStorage(); } catch (_) {}
        }
      } else if (styleId && typeof this.sty.selectLibraryStyle === "function") {
        this.sty.selectLibraryStyle(styleId, this.audio);
      }

      if (this.audio) {
        if (typeof this.audio.setTempo === "function" && this.sty.tempo) {
          this.audio.setTempo(this.sty.tempo);
        }
        if (typeof this.audio.refreshStyle === "function") {
          this.audio.refreshStyle(this.sty);
        }
      }
    }

    _importStyleWavSamples(bankIdx, wavList, shouldPersistToIdb = false) {
      if (!Array.isArray(wavList) || !wavList.length) return 0;
      const b = Math.max(0, Number(bankIdx) || 0);
      const decodeCtx = createBufferFactory(this.audio?.ctx);
      let imported = 0;

      for (const wavItem of wavList) {
        if (!wavItem || !wavItem.fileName) continue;
        let arrBuf = null;
        if (wavItem.base64) {
          try {
            arrBuf = base64ToArrayBuffer(wavItem.base64);
          } catch (_) {
            arrBuf = null;
          }
        } else if (wavItem.arrayBuffer instanceof ArrayBuffer) {
          arrBuf = wavItem.arrayBuffer.slice(0);
        }

        if (!arrBuf) continue;

        if (!this.loadedSf2AndSamples.includes(wavItem.fileName)) {
          this.loadedSf2AndSamples.push(wavItem.fileName);
        }

        if (shouldPersistToIdb) {
          this._saveMediaFileToIdb(b, wavItem.fileName, arrBuf, wavItem.mimeType || "audio/wav");
        }

        if (decodeCtx && typeof decodeCtx.decodeAudioData === "function") {
          decodeCtx.decodeAudioData(arrBuf.slice(0))
            .then((decoded) => {
              if (this.samples?.customBuffers) {
                this.samples.customBuffers.set(wavItem.fileName, decoded);
              }
              if (this.samples?.assetRegistry) {
                this.samples.assetRegistry.set(wavItem.fileName, {
                  name: wavItem.fileName,
                  buffer: decoded,
                  rootNote: wavItem.rootNote ?? 60
                });
              }
              if (this.audio?.customSamples) {
                this.audio.customSamples.set(wavItem.fileName, decoded);
              }
              if (this.audio?.sampleBuffers) {
                this.audio.sampleBuffers.set(wavItem.fileName, decoded);
              }
            })
            .catch(() => {});
        }
        imported++;
      }

      return imported;
    }

    async _collectStyleWavSamplesForExport(bankIdx) {
      const b = Math.max(0, Number(bankIdx) || 0);
      const result = [];
      const seenNames = new Set();

      const addSample = (fileName, arrBuf, mimeType = "audio/wav", extra = {}) => {
        if (!fileName || !arrBuf) return;
        const cleanName = String(fileName).trim();
        if (!cleanName || seenNames.has(cleanName)) return;
        if (/\.sf2$/i.test(cleanName)) return;
        seenNames.add(cleanName);

        const bytes = new Uint8Array(arrBuf);
        let binary = "";
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
        }
        result.push({
          fileName: cleanName,
          mimeType: mimeType || "audio/wav",
          base64: btoa(binary),
          ...extra
        });
      };

      const rawMap = this.bankRawFiles?.[b];
      if (rawMap && typeof rawMap === "object") {
        Object.values(rawMap).forEach((item) => {
          if (item?.name && item?.base64 && !/\.sf2$/i.test(item.name)) {
            seenNames.add(item.name);
            result.push({
              fileName: item.name,
              mimeType: item.type || "audio/wav",
              base64: item.base64
            });
          }
        });
      }

      const idbRows = await this._readAllIdbMediaRows();
      idbRows.forEach((row) => {
        if (row && Number(row.bank) === b && row.fileName && row.data) {
          addSample(row.fileName, row.data, row.mimeType || "audio/wav");
        }
      });

      return result;
    }

    async saveStyleToBank(bankIdx = this.otsBankIndex) {
      this._ensureEngineAndCreator();
      const b = Math.max(0, Number(bankIdx) || 0);
      const cfg = this._getOtsBankConfig(b);
      const snapshot = this._snapshotCurrentStyle();
      const styleId = `style_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const styleName = snapshot?.styleName || this.sty?.styleName || `Style ${b + 1}`;
      const sampleAssets = this.samples && typeof this.samples.exportStyleAssetsState === "function"
        ? this._safeJsonClone(this.samples.exportStyleAssetsState(), null)
        : null;
      const wavSamples = await this._collectStyleWavSamplesForExport(b);
      const midiMapping = snapshot?.midiMap || snapshot?.noteMap || null;

      cfg.styleId = styleId;
      cfg.styleName = styleName;
      cfg.styleData = snapshot;
      cfg.sampleAssets = sampleAssets;
      cfg.wavSamples = wavSamples;
      cfg.midiMapping = midiMapping;
      cfg.savedAt = new Date().toISOString();

      if (!Array.isArray(cfg.savedStyles)) cfg.savedStyles = [];
      const savedEntry = {
        id: styleId,
        label: styleName,
        savedAt: cfg.savedAt,
        styleData: this._safeJsonClone(snapshot, null),
        sampleAssets: this._safeJsonClone(sampleAssets, null),
        wavSamples: this._safeJsonClone(wavSamples, []),
        midiMapping: this._safeJsonClone(midiMapping, null)
      };
      cfg.savedStyles.unshift(savedEntry);
      cfg.savedStyles = cfg.savedStyles.slice(0, 20);

      if (this.creator) {
        if (!Array.isArray(this.creator.savedStyles)) this.creator.savedStyles = [];
        this.creator.savedStyles.unshift(this._safeJsonClone(savedEntry, savedEntry));
        this.creator.savedStyles = this.creator.savedStyles.slice(0, 20);
        if (typeof this.creator._saveSavedStyles === "function") {
          try { this.creator._saveSavedStyles(); } catch (_) {}
        }
      }

      this._persistBankConfigs();
      this.lastOtsStatus = `Style "${styleName}" guardado en ${cfg.name} (${wavSamples.length} WAV)`;
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) {
        this.creator.render();
      }
      return styleId;
    }

    async saveBankPresetToStorage(bankIdx = this.otsBankIndex) {
      this._ensureEngineAndCreator();
      const b = Math.max(0, Number(bankIdx) || 0);
      const cfg = this._getOtsBankConfig(b);
      const wavSamples = await this._collectStyleWavSamplesForExport(b);
      const payload = {
        version: 2,
        type: "psr-workstation-bank",
        bank: b,
        name: cfg.name || `Bank ${b + 1}`,
        styleId: cfg.styleId || null,
        styleName: cfg.styleName || this.sty?.styleName || "",
        styleData: cfg.styleData || this._snapshotCurrentStyle(),
        sampleAssets: cfg.sampleAssets || (this.samples?.exportStyleAssetsState ? this.samples.exportStyleAssetsState() : null),
        wavSamples,
        savedStyles: this._getAllSavedStylesForView(),
        otsSlots: cfg.otsSlots || this._safeJsonClone(OTS_BANKS[b]?.slots || [], []),
        assignments: this._safeJsonClone(cfg.assignments || {}, {}),
        slotAssets: this._safeJsonClone(cfg.slotAssets || {}, {}),
        rawFiles: this._safeJsonClone(this.bankRawFiles[b] || {}, {}),
        savedAt: new Date().toISOString()
      };

      cfg.styleData = this._safeJsonClone(payload.styleData, cfg.styleData);
      cfg.sampleAssets = this._safeJsonClone(payload.sampleAssets, cfg.sampleAssets);
      cfg.wavSamples = wavSamples;
      cfg.savedAt = payload.savedAt;
      this._persistBankConfigs();

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const safeName = String(payload.name || `bank_${b + 1}`)
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/gi, "_");
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      this.lastOtsStatus = `Bank "${payload.name}" guardado y descargado (${wavSamples.length} WAV)`;
      this.refreshAllUI();
      return payload;
    }

    async loadBankPresetFromFile(file, targetBankIdx = this.otsBankIndex) {
      if (!file) return false;
      this._ensureEngineAndCreator();
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Archivo JSON de Bank inválido");
      }

      const b = Math.max(0, Number.isFinite(Number(parsed.bank)) ? Number(parsed.bank) : Number(targetBankIdx) || 0);
      this.otsBankIndex = b;
      this.activeOtsBank = b;

      const cfg = this._getOtsBankConfig(b);
      if (parsed.name) {
        cfg.name = String(parsed.name).trim();
        if (OTS_BANKS[b]) OTS_BANKS[b].name = cfg.name;
      }
      if (parsed.styleId !== undefined) cfg.styleId = parsed.styleId;
      if (parsed.styleName !== undefined) cfg.styleName = parsed.styleName;
      if (parsed.styleData) cfg.styleData = this._safeJsonClone(parsed.styleData, null);
      if (parsed.sampleAssets) cfg.sampleAssets = this._safeJsonClone(parsed.sampleAssets, null);
      if (Array.isArray(parsed.otsSlots)) {
        cfg.otsSlots = this._safeJsonClone(parsed.otsSlots, null);
        if (OTS_BANKS[b]) OTS_BANKS[b].slots = this._safeJsonClone(parsed.otsSlots, OTS_BANKS[b].slots);
      }
      if (parsed.assignments && typeof parsed.assignments === "object") {
        cfg.assignments = this._safeJsonClone(parsed.assignments, {});
        this.customOtsAssignments = this._safeJsonClone(cfg.assignments, {});
      }
      if (parsed.slotAssets && typeof parsed.slotAssets === "object") {
        cfg.slotAssets = this._safeJsonClone(parsed.slotAssets, {});
        this.otsSlotAssets = this._safeJsonClone(cfg.slotAssets, {});
      }
      if (parsed.rawFiles && typeof parsed.rawFiles === "object") {
        this.bankRawFiles[b] = this._safeJsonClone(parsed.rawFiles, {});
      }

      if (Array.isArray(parsed.wavSamples) && parsed.wavSamples.length > 0) {
        this._importStyleWavSamples(b, parsed.wavSamples, true);
      }

      if (Array.isArray(parsed.savedStyles) && parsed.savedStyles.length > 0) {
        const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();
        const cleanSaved = parsed.savedStyles.filter((s) => s && !deleted.has(String(s.id)));
        cfg.savedStyles = this._safeJsonClone(cleanSaved, []);
        if (this.creator) {
          if (!Array.isArray(this.creator.savedStyles)) this.creator.savedStyles = [];
          cleanSaved.forEach((st) => {
            if (!st || !st.id || deleted.has(String(st.id))) return;
            if (!this.creator.savedStyles.some((x) => x.id === st.id)) {
              this.creator.savedStyles.push(this._safeJsonClone(st, st));
            }
          });
          if (typeof this.creator._saveSavedStyles === "function") {
            try { this.creator._saveSavedStyles(); } catch (_) {}
          }
        }
      }

      cfg.savedAt = parsed.savedAt || new Date().toISOString();
      this._persistBankConfigs();

      if (parsed.styleData || parsed.styleId) {
        this._applyStyleSnapshot(parsed.styleData, parsed.styleId, parsed.midiMapping || null);
      }
      if (parsed.sampleAssets && this.samples && typeof this.samples.importStyleAssetsState === "function") {
        this.samples.importStyleAssetsState(parsed.sampleAssets);
      }
      await this._restoreRawFilesForBank(b);
      this._applyOtsSlot(this.otsSlotIndex, true);

      const wavCount = Array.isArray(parsed.wavSamples) ? parsed.wavSamples.length : 0;
      this.lastOtsStatus = `Bank "${cfg.name}" cargado desde ${file.name}${wavCount ? ` (${wavCount} WAV)` : ""}`;
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) {
        this.creator.render();
      }
      return true;
    }

    _persistBankConfigs() {
      try {
        const compactConfigs = {};
        Object.keys(this.otsBankConfigs || {}).forEach((k) => {
          const item = this.otsBankConfigs[k];
          if (!item) return;
          compactConfigs[k] = {
            bank: item.bank,
            name: item.name,
            styleId: item.styleId,
            styleName: item.styleName,
            styleData: item.styleData,
            sampleAssets: item.sampleAssets,
            savedStyles: Array.isArray(item.savedStyles) ? item.savedStyles.slice(0, 12) : [],
            otsSlots: item.otsSlots,
            assignments: item.assignments,
            slotAssets: item.slotAssets,
            savedAt: item.savedAt
          };
        });
        localStorage.setItem("psr_ots_bank_configs_v1", JSON.stringify(compactConfigs));
      } catch (_) {}
      try {
        const deletedArr = Array.from(this.deletedStyleIds || []);
        localStorage.setItem("psr_deleted_style_ids_v1", JSON.stringify(deletedArr));
      } catch (_) {}
    }

    _loadPersistedBankConfigs() {
      try {
        const rawDeleted = localStorage.getItem("psr_deleted_style_ids_v1");
        if (rawDeleted) {
          const arr = JSON.parse(rawDeleted);
          if (Array.isArray(arr)) {
            this.deletedStyleIds = new Set(arr.map(String));
          }
        }
      } catch (_) {}

      try {
        const raw = localStorage.getItem("psr_ots_bank_configs_v1");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          this.otsBankConfigs = parsed;
          const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();
          Object.keys(this.otsBankConfigs).forEach((k) => {
            const cfg = this.otsBankConfigs[k];
            if (!cfg) return;
            if (Array.isArray(cfg.savedStyles)) {
              cfg.savedStyles = cfg.savedStyles.filter((s) => s && !deleted.has(String(s.id)));
            }
            if (cfg.styleId && deleted.has(String(cfg.styleId))) {
              cfg.styleId = null;
            }
            if (cfg.name && OTS_BANKS[Number(k)]) {
              OTS_BANKS[Number(k)].name = cfg.name;
            }
            if (Array.isArray(cfg.otsSlots) && OTS_BANKS[Number(k)]) {
              OTS_BANKS[Number(k)].slots = this._safeJsonClone(cfg.otsSlots, OTS_BANKS[Number(k)].slots);
            }
          });
          const firstCfg = this.otsBankConfigs[0];
          if (firstCfg?.assignments) {
            this.customOtsAssignments = this._safeJsonClone(firstCfg.assignments, {});
          }
          if (firstCfg?.slotAssets) {
            this.otsSlotAssets = this._safeJsonClone(firstCfg.slotAssets, {});
          }
        }
      } catch (_) {}
    }

    _init() {
      this._bindControls();
      this._renderKeyboard();
      this._renderOtsButtons();
      this._renderVoiceGrid();
      this._initWebMidi();

      if (this.sty) {
        this._applyStyleSnapshot(this._snapshotCurrentStyle(), null, null);
      }

      const initialCfg = this._getOtsBankConfig(this.otsBankIndex);
      if (initialCfg?.styleData || initialCfg?.styleId) {
        this._applyStyleSnapshot(initialCfg.styleData, initialCfg.styleId);
      }
      if (initialCfg?.sampleAssets && this.samples && typeof this.samples.importStyleAssetsState === "function") {
        this.samples.importStyleAssetsState(initialCfg.sampleAssets);
      }

      this._restoreMediaFromIdb(this.otsBankIndex);
      this._applyOtsSlot(0, false);
      this.refreshAllUI();
    }

    _bindControls() {
      const bindClick = (id, handler) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("click", handler);
      };

      bindClick("btnStartStop", () => this.toggleStartStop());
      bindClick("btnAcmp", () => {
        this.acmpEnabled = !this.acmpEnabled;
        if (!this.acmpEnabled) this.heldLeftNotes.clear();
        this.refreshAllUI();
      });
      bindClick("btnAutoFill", () => {
        this.autoFillEnabled = !this.autoFillEnabled;
        this.refreshAllUI();
      });
      bindClick("btnSyncStart", () => {
        this.syncStartEnabled = !this.syncStartEnabled;
        this.refreshAllUI();
      });
      bindClick("btnSyncStop", () => {
        this.syncStopEnabled = !this.syncStopEnabled;
        this.refreshAllUI();
      });

      bindClick("btnTempoDown", () => this.setTempo((this.sty?.tempo || 100) - 2));
      bindClick("btnTempoUp", () => this.setTempo((this.sty?.tempo || 100) + 2));
      bindClick("btnTapTempo", () => this.tapTempo());

      bindClick("btnPartR1", () => {
        this.partR1 = !this.partR1;
        this.activePart = "r1";
        this.refreshAllUI();
      });
      bindClick("btnPartR2", () => {
        this.partR2 = !this.partR2;
        this.activePart = "r2";
        this.refreshAllUI();
      });
      bindClick("btnPartLeft", () => {
        this.partLeft = !this.partLeft;
        this.activePart = "left";
        this.refreshAllUI();
      });
      bindClick("btnLeftHold", () => {
        this.leftHold = !this.leftHold;
        if (!this.leftHold) this.heldLeftNotes.clear();
        this.refreshAllUI();
      });
      bindClick("btnHarmony", () => {
        this.harmonyEnabled = !this.harmonyEnabled;
        this.refreshAllUI();
      });

      bindClick("btnTransposeDown", () => this.setTranspose(this.transpose - 1));
      bindClick("btnTransposeUp", () => this.setTranspose(this.transpose + 1));

      bindClick("btnOpenStyleCreator", () => {
        this.openStyleCreatorSafely();
      });

      bindClick("btnOpenSampleEditor", () => {
        this.openSampleEditor(this.activePart);
      });

      bindClick("btnMixer", () => {
        this.activeTab = this.activeTab === "mixer" ? "main" : "mixer";
        this.refreshAllUI();
        if (this.activeTab === "mixer") {
          this.openVerticalMixer();
        } else {
          this.closeVerticalMixer();
        }
      });

      const tabButtons = document.querySelectorAll(".lcd-tab-btn[data-tab]");
      tabButtons.forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const tab = btn.getAttribute("data-tab") || "main";
          this.activeTab = tab;
          this.refreshAllUI();
          if (tab === "mixer") {
            this.openVerticalMixer();
          } else {
            this.closeVerticalMixer();
          }
        });
      });

      bindClick("btnCloseLcdDrawer", () => {
        this.activeTab = "main";
        this.closeVerticalMixer();
        this.refreshAllUI();
      });

      bindClick("btnOtsBankPrev", () => {
        this.stepBank(-1);
      });
      bindClick("btnOtsBankNext", () => {
        this.stepBank(1);
      });

      const volSlider = document.getElementById("masterVolume");
      if (volSlider) {
        volSlider.addEventListener("input", (e) => {
          this.setMasterVolumeValue(Number(e.target.value));
        });
      }

      const volStage = document.getElementById("masterVolStage");
      if (volStage) {
        let draggingVol = false;
        const updateFromPointer = (clientX) => {
          const rect = volStage.getBoundingClientRect();
          if (!rect.width) return;
          const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
          this.setMasterVolumeValue(ratio);
        };
        volStage.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          draggingVol = true;
          try { volStage.setPointerCapture(e.pointerId); } catch (_) {}
          updateFromPointer(e.clientX);
        });
        volStage.addEventListener("pointermove", (e) => {
          if (!draggingVol) return;
          updateFromPointer(e.clientX);
        });
        const endDrag = (e) => {
          if (!draggingVol) return;
          draggingVol = false;
          try {
            if (volStage.hasPointerCapture(e.pointerId)) {
              volStage.releasePointerCapture(e.pointerId);
            }
          } catch (_) {}
        };
        volStage.addEventListener("pointerup", endDrag);
        volStage.addEventListener("pointercancel", endDrag);
      }

      this._syncConsoleVolumeUI(this.masterVolumeValue);

      document.querySelectorAll(".section-btn[data-section]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sec = btn.getAttribute("data-section");
          if (sec) this.triggerSection(sec);
        });
      });

      window.addEventListener("keydown", (e) => {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA")) {
          return;
        }
        if (e.code === "Space") {
          e.preventDefault();
          this.toggleStartStop();
        }
      });

      window.addEventListener("pointerup", () => this._releaseAllActiveKeys());
      window.addEventListener("pointercancel", () => this._releaseAllActiveKeys());
    }

    _initWebMidi() {
      if (typeof navigator === "undefined" || typeof navigator.requestMIDIAccess !== "function") return;
      navigator.requestMIDIAccess()
        .then((access) => {
          this._midiAccess = access;
          const attachInputs = () => {
            if (!this._midiAccess) return;
            this._midiAccess.inputs.forEach((input) => {
              input.onmidimessage = (msg) => this._onMidiMessage(msg);
            });
          };
          attachInputs();
          this._midiAccess.onstatechange = attachInputs;
        })
        .catch(() => {});
    }

    _onMidiMessage(msg) {
      const data = msg?.data;
      if (!data || data.length < 2) return;
      const status = data[0] & 0xf0;
      const note = data[1];
      const vel = data.length > 2 ? data[2] : 100;

      if (status === 0x90 && vel > 0) {
        this._handleNoteOn(note, vel);
      } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
        this._handleNoteOff(note);
      } else if (status === 0xe0 && data.length >= 3 && this.audio?.setPitchBend) {
        const bend14 = ((data[2] & 0x7f) << 7) | (data[1] & 0x7f);
        this.audio.setPitchBend((bend14 - 8192) / 8192);
      } else if (status === 0xb0 && data[1] === 1 && this.audio?.setModulation) {
        this.audio.setModulation((data[2] & 0x7f) / 127);
      }
    }

    setTempo(bpm) {
      this._ensureEngineAndCreator();
      const clamped = Math.max(40, Math.min(280, Math.round(Number(bpm) || 100)));
      if (this.sty) this.sty.tempo = clamped;
      if (this.audio && typeof this.audio.setTempo === "function") {
        this.audio.setTempo(clamped);
      }
      this.refreshAllUI();
    }

    tapTempo() {
      const now = performance.now();
      this._tapTimes = this._tapTimes.filter((t) => now - t < 2500);
      this._tapTimes.push(now);
      if (this._tapTimes.length >= 2) {
        let sum = 0;
        for (let i = 1; i < this._tapTimes.length; i++) {
          sum += this._tapTimes[i] - this._tapTimes[i - 1];
        }
        const avgMs = sum / (this._tapTimes.length - 1);
        if (avgMs > 180) {
          this.setTempo(60000 / avgMs);
        }
      }
    }

    setTranspose(semi) {
      this.transpose = Math.max(-12, Math.min(12, Math.round(Number(semi) || 0)));
      this.refreshAllUI();
    }

    toggleStartStop() {
      this._ensureEngineAndCreator();
      if (this.isPlaying) {
        this.stopPlayback();
      } else {
        this.startPlayback();
      }
    }

    startPlayback() {
      this._ensureEngineAndCreator();
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext(true);
      }
      this._applyMasterBusesAndEq(true);
      if (this.sty && this.audio && typeof this.sty.syncToAudioEngine === "function") {
        this.sty.syncToAudioEngine(this.audio);
      }
      if (this.creator && typeof this.creator._syncAudioAudibilityAndFx === "function") {
        this.creator._syncAudioAudibilityAndFx();
      }
      this.isPlaying = true;
      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      this._lastRafTime = performance.now();

      if (this._rafId) cancelAnimationFrame(this._rafId);
      const tick = (now) => {
        if (!this.isPlaying) return;
        const dt = Math.min(100, Math.max(0, now - this._lastRafTime));
        this._lastRafTime = now;
        this._stepAccumulatorMs += dt;

        const bpm = this.sty?.tempo || 100;
        const stepMs = (60 / bpm / 4) * 1000;

        while (this._stepAccumulatorMs >= stepMs) {
          this._stepAccumulatorMs -= stepMs;
          this._executeStep(this.stepIndex);
          const totalSteps = this._getCurrentSectionStepsCount();
          this.stepIndex = (this.stepIndex + 1) % Math.max(16, totalSteps);
        }

        this._rafId = requestAnimationFrame(tick);
      };
      this._rafId = requestAnimationFrame(tick);
      this.refreshAllUI();
    }

    stopPlayback() {
      this.isPlaying = false;
      this._clearSectionTimer();
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
      this.stepIndex = 0;
      if (this.creator && typeof this.creator.setActiveStep === "function") {
        this.creator.setActiveStep(-1);
      }
      this.refreshAllUI();
    }

    _getCurrentSectionStepsCount() {
      if (!this.sty) return 32;
      const sec = this.sty.currentSection || "MAIN A";
      if (typeof this.sty.getSectionSteps === "function") {
        return Number(this.sty.getSectionSteps(sec)) || 32;
      }
      const bars = Number(this.sty.sectionBars?.[sec]) || 2;
      return bars * 16;
    }

    triggerSection(sectionName) {
      this._ensureEngineAndCreator();
      if (!SECTIONS.includes(sectionName)) return;
      this._clearSectionTimer();

      const currentSec = this.sty?.currentSection || "MAIN A";
      const hasFill = Boolean(this.sty?.patterns?.["FILL A"]);

      if (this.autoFillEnabled && this.isPlaying && sectionName !== "FILL A" && sectionName !== currentSec && hasFill) {
        if (this.sty && typeof this.sty.setSection === "function") {
          this.sty.setSection("FILL A", this.audio);
        }
        this.refreshAllUI();
        this._sectionTimer = setTimeout(() => {
          this._sectionTimer = null;
          if (this.sty && typeof this.sty.setSection === "function") {
            this.sty.setSection(sectionName, this.audio);
          }
          this.refreshAllUI();
        }, 650);
        return;
      }

      if (this.sty && typeof this.sty.setSection === "function") {
        this.sty.setSection(sectionName, this.audio);
      }
      if (sectionName === "ENDING A" && this.syncStopEnabled && this.isPlaying) {
        this._sectionTimer = setTimeout(() => {
          this._sectionTimer = null;
          this.stopPlayback();
        }, 1200);
      }
      this.refreshAllUI();
    }

    _executeStep(stepIdx) {
      if (!this.sty) return;
      const sec = this.sty.currentSection || "MAIN A";

      if (this.creator && typeof this.creator.setActiveStep === "function") {
        this.creator.setActiveStep(stepIdx);
      }

      const channels = [10, 9, 11, 12, 13, 14, 15, 16];
      channels.forEach((ch) => {
        if (ch !== 10 && ch !== 9 && !this.acmpEnabled) return;
        const events = typeof this.sty.getStepEvents === "function"
          ? this.sty.getStepEvents(sec, ch, stepIdx)
          : (this.sty.patterns?.[sec]?.[ch]?.[stepIdx] || []);

        if (!Array.isArray(events) || events.length === 0) return;

        events.forEach((rawEv) => {
          const ev = unpackStepEvent(rawEv);
          const transNote = (ch === 10 || ch === 9) ? ev.note : (ev.note + this.transpose);
          const mappedNote = (this.acmpEnabled && ch !== 10 && ch !== 9 && typeof this.sty.mapNoteForChord === "function")
            ? this.sty.mapNoteForChord(ch, transNote, this.sty.currentChord || "C")
            : transNote;

          this._triggerStyleChannelNote(ch, mappedNote, ev.vel, ev.gateSteps);
        });
      });
    }

    _triggerStyleChannelNote(channel, note, velocity = 92, gateSteps = 1) {
      this._ensureEngineAndCreator();
      const ch = Number(channel);
      if (this.creator && typeof this.creator.isChannelAudible === "function" && !this.creator.isChannelAudible(ch)) {
        return;
      }

      const fx = this.creator && typeof this.creator.getChannelFx === "function"
        ? this.creator.getChannelFx(ch)
        : { volume: 1.0, mute: false };

      if (fx.mute) return;
      const chVol = Number.isFinite(Number(fx.volume)) ? Number(fx.volume) : 1.0;
      if (chVol <= 0.005) return;

      const padVol = (ch === 10 || ch === 9) && this.creator && typeof this.creator.getDrumNoteVolume === "function"
        ? this.creator.getDrumNoteVolume(note)
        : 1.0;
      if (padVol <= 0.005) return;

      const bpm = this.sty?.tempo || 100;
      const stepSec = 60 / bpm / 4;
      const durSec = Math.max(0.06, (Number(gateSteps) || 1) * stepSec);
      const effVel = Math.max(1, Math.min(127, Math.round((Number(velocity) || 92) * chVol * padVol * this.styleMasterVol)));

      if (this.creator && typeof this.creator.playCustomSample === "function") {
        this.creator.playCustomSample(ch, note, effVel, durSec).then((played) => {
          if (!played) this._playFallbackChannelAudio(ch, note, effVel, durSec);
        }).catch(() => {
          this._playFallbackChannelAudio(ch, note, effVel, durSec);
        });
      } else {
        this._playFallbackChannelAudio(ch, note, effVel, durSec);
      }
    }

    _playFallbackChannelAudio(ch, note, effVel, durSec) {
      if (this.audio && typeof this.audio.triggerChannelNote === "function") {
        const isDrum = ch === 10 || ch === 9;
        this.audio.triggerChannelNote({
          channel: ch,
          note,
          velocity: effVel,
          durSec,
          prog: this.sty?.channelPrograms?.[ch] ?? 0,
          bank: this.sty?.channelBanks?.[ch] ?? 0,
          part: isDrum ? `ch${ch}` : `ch${ch}`,
          bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
          preScaledVel: true
        });
      } else if (this.audio && (ch === 10 || ch === 9) && typeof this.audio.playDrum === "function") {
        this.audio.playDrum(note, effVel, true);
      } else if (this.audio && typeof this.audio.playSynthInstrument === "function") {
        this.audio.playSynthInstrument(this.sty?.channelPrograms?.[ch] ?? 0, note, durSec, effVel, ch === 11 ? "accompaniment" : "lead", ch);
      }
    }

    _handleNoteOn(midiNote, velocity = 100) {
      this._ensureEngineAndCreator();
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext(true);
      }
      this._applyMasterBusesAndEq(true);

      if (this.creator && this.creator.isRecordingLive && typeof this.creator.recordLiveMidiNote === "function") {
        this.creator.recordLiveMidiNote(midiNote, velocity);
      }

      const transposed = midiNote + this.transpose;
      const isLeftZone = transposed < this.splitPointNote;

      if (isLeftZone) {
        this.heldLeftNotes.add(transposed);
        if (this.acmpEnabled && this.sty && typeof this.sty.detectChordFromNotes === "function") {
          const notesArr = Array.from(this.heldLeftNotes);
          const detected = this.sty.detectChordFromNotes(notesArr);
          if (detected && this.sty.currentChord !== detected) {
            this.sty.currentChord = detected;
            if (this.creator) this.creator.previewChord = detected;
            this.refreshAllUI();
          }
          if (this.syncStartEnabled && !this.isPlaying && notesArr.length >= 1) {
            this.startPlayback();
          }
        }
        if (this.partLeft && !this.partMuted.left) {
          this._playPartNote("left", transposed, velocity);
        }
      } else {
        this.heldRightNotes.add(transposed);
        if (this.partR1 && !this.partMuted.r1) {
          this._playPartNote("r1", transposed, velocity);
          if (this.harmonyEnabled) {
            this._playPartNote("r1", transposed + 4, Math.round(velocity * 0.72));
            this._playPartNote("r1", transposed + 7, Math.round(velocity * 0.68));
          }
        }
        if (this.partR2 && !this.partMuted.r2) {
          this._playPartNote("r2", transposed + 12, Math.round(velocity * 0.85));
        }
      }
    }

    _handleNoteOff(midiNote) {
      const transposed = midiNote + this.transpose;
      this.heldRightNotes.delete(transposed);
      if (!this.leftHold) {
        this.heldLeftNotes.delete(transposed);
      }
    }

    _playPartNote(part, note, velocity = 100) {
      if (!this.audio) return;
      const prog = part === "left" ? this.leftProgram : (part === "r2" ? this.r2Program : this.r1Program);
      const partVol = this.partVolumes[part] ?? 1.0;
      const bus = part === "left" ? "accompaniment" : "lead";
      const vel = Math.max(1, Math.min(127, Math.round(velocity * partVol * this.samplesMasterVol)));

      if (typeof this.audio.playCustomSampleNote === "function" && this.audio.playCustomSampleNote(note, 0.35, vel, bus, null, this.otsBankIndex, part)) {
        return;
      }
      if (typeof this.audio.playChannelSf2Preset === "function" && this.audio.playChannelSf2Preset(null, prog, note, 0.35, vel, bus, this.otsBankIndex, part)) {
        return;
      }
      if (typeof this.audio.playSynthInstrument === "function") {
        this.audio.playSynthInstrument(prog, note, 0.35, vel, bus, null);
      }
    }

    _renderKeyboard() {
      const kb = document.getElementById("psrKeyboard");
      if (!kb) return;
      kb.innerHTML = "";

      const startNote = 36;
      const endNote = 84;
      const blackSemis = new Set([1, 3, 6, 8, 10]);

      const whiteNotes = [];
      for (let n = startNote; n <= endNote; n++) {
        if (!blackSemis.has(n % 12)) whiteNotes.push(n);
      }
      const whiteCount = whiteNotes.length;
      const whiteWidthPct = 100 / whiteCount;

      whiteNotes.forEach((note, idx) => {
        const keyEl = document.createElement("div");
        keyEl.className = "key-white" + (note >= this.splitPointNote ? " zone-right" : " zone-left");
        keyEl.style.left = `${idx * whiteWidthPct}%`;
        keyEl.style.width = `${whiteWidthPct}%`;
        keyEl.dataset.note = String(note);
        if (note % 12 === 0) {
          keyEl.innerHTML = `<span class="key-label">C${Math.floor(note / 12) - 1}</span>`;
        }
        this._bindKeyPointer(keyEl, note);
        kb.appendChild(keyEl);
      });

      for (let n = startNote; n < endNote; n++) {
        if (!blackSemis.has(n % 12)) continue;
        let precedingWhites = 0;
        for (let w = startNote; w < n; w++) {
          if (!blackSemis.has(w % 12)) precedingWhites++;
        }
        const keyEl = document.createElement("div");
        keyEl.className = "key-black" + (n >= this.splitPointNote ? " zone-right" : " zone-left");
        keyEl.style.left = `${precedingWhites * whiteWidthPct - whiteWidthPct * 0.3}%`;
        keyEl.style.width = `${whiteWidthPct * 0.6}%`;
        keyEl.dataset.note = String(n);
        this._bindKeyPointer(keyEl, n);
        kb.appendChild(keyEl);
      }
    }

    _bindKeyPointer(keyEl, note) {
      keyEl.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        try { keyEl.setPointerCapture(e.pointerId); } catch (_) {}
        keyEl.classList.add("active");
        this.activeKeyElements.set(note, keyEl);
        this._handleNoteOn(note, 105);
      });

      const release = () => {
        keyEl.classList.remove("active");
        if (this.activeKeyElements.get(note) === keyEl) {
          this.activeKeyElements.delete(note);
        }
        this._handleNoteOff(note);
      };

      keyEl.addEventListener("pointerup", release);
      keyEl.addEventListener("pointercancel", release);
    }

    _releaseAllActiveKeys() {
      this.activeKeyElements.forEach((el, note) => {
        el.classList.remove("active");
        this._handleNoteOff(note);
      });
      this.activeKeyElements.clear();
    }

    _renderOtsButtons() {
      const container = document.getElementById("otsButtons");
      if (!container) return;
      container.innerHTML = "";

      const bankObj = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const slots = Array.isArray(cfg.otsSlots) && cfg.otsSlots.length ? cfg.otsSlots : (bankObj?.slots || []);

      slots.forEach((slot, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ots-btn" + (idx === this.otsSlotIndex ? " active" : "");
        btn.textContent = slot.label || `OTS ${idx + 1}`;
        btn.addEventListener("click", () => {
          this._applyOtsSlot(idx, true);
        });
        container.appendChild(btn);
      });
    }

    _applyOtsSlot(slotIdx, showToast = false) {
      const bankObj = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      const slots = Array.isArray(cfg.otsSlots) && cfg.otsSlots.length ? cfg.otsSlots : (bankObj?.slots || []);
      const idx = Math.max(0, Math.min(Math.max(0, slots.length - 1), Number(slotIdx) || 0));
      this.otsSlotIndex = idx;
      this.activeOtsSlot = idx;

      const slot = slots[idx];
      if (slot) {
        if (slot.r1Prog !== undefined) this.r1Program = Number(slot.r1Prog);
        if (slot.r2Prog !== undefined) this.r2Program = Number(slot.r2Prog);
        if (slot.leftProg !== undefined) this.leftProgram = Number(slot.leftProg);
        if (slot.harmony !== undefined) this.harmonyEnabled = Boolean(slot.harmony);
      }

      if (showToast) {
        this.lastOtsStatus = `${cfg.name} • ${slot?.label || `OTS ${idx + 1}`}`;
      }
      this._renderOtsButtons();
      this.refreshAllUI();
    }

    _renderVoiceGrid() {
      const grid = document.getElementById("voiceGrid");
      if (!grid) return;
      grid.innerHTML = "";

      const catalog = getGmCatalog().slice(0, 24);
      const currentProg = this.activePart === "left"
        ? this.leftProgram
        : (this.activePart === "r2" ? this.r2Program : this.r1Program);

      catalog.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "voice-btn" + (Number(item.prog) === Number(currentProg) ? " active" : "");
        btn.textContent = `${String(item.prog).padStart(3, "0")} ${item.name}`;
        btn.addEventListener("click", () => {
          if (this.activePart === "left") this.leftProgram = item.prog;
          else if (this.activePart === "r2") {
            this.r2Program = item.prog;
            this.partR2 = true;
          } else {
            this.r1Program = item.prog;
            this.partR1 = true;
          }
          this._renderVoiceGrid();
          this.refreshAllUI();
        });
        grid.appendChild(btn);
      });
    }

    refreshAllUI() {
      this._ensureEngineAndCreator();
      const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
      };
      const setClassActive = (id, active) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle("active", Boolean(active));
      };

      setClassActive("btnStartStop", this.isPlaying);
      setText("btnStartStop", this.isPlaying ? "STOP" : "START / STOP");

      setClassActive("btnAcmp", this.acmpEnabled);
      setClassActive("btnAutoFill", this.autoFillEnabled);
      setClassActive("btnSyncStart", this.syncStartEnabled);
      setClassActive("btnSyncStop", this.syncStopEnabled);

      setClassActive("btnPartR1", this.partR1);
      setClassActive("btnPartR2", this.partR2);
      setClassActive("btnPartLeft", this.partLeft);
      setClassActive("btnLeftHold", this.leftHold);
      setClassActive("btnHarmony", this.harmonyEnabled);

      setText("lcdStyleName", this.sty?.styleName || "Style");
      setText("lcdSection", this.sty?.currentSection || "MAIN A");
      setText("lcdChord", this.sty?.currentChord || "C");
      setText("lcdTempo", String(this.sty?.tempo || 100));
      setText("transposeVal", this.transpose > 0 ? `+${this.transpose}` : String(this.transpose));

      setText("lcdVoiceR1", getVoiceName(this.r1Program));
      setText("lcdVoiceR2", this.partR2 ? getVoiceName(this.r2Program) : "OFF");
      setText("lcdVoiceLeft", this.partLeft ? getVoiceName(this.leftProgram) : "OFF");

      const cfg = this._getOtsBankConfig(this.otsBankIndex);
      setText("lcdOtsBank", cfg.name || `Bank ${this.otsBankIndex + 1}`);
      setText("lcdOtsSlot", `OTS ${this.otsSlotIndex + 1}`);

      document.querySelectorAll(".section-btn[data-section]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-section") === (this.sty?.currentSection || "MAIN A"));
      });

      this._syncConsoleVolumeUI(this.masterVolumeValue);
      this._renderVoiceGrid();
    }
  }

  window.PSRWorkstationApp = PSRWorkstationApp;
  window.addEventListener("DOMContentLoaded", () => {
    if (!window.psrApp) {
      window.psrApp = new PSRWorkstationApp();
    }
  });
})();
