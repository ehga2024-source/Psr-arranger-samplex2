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
      this._eqNodes = null;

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
                await this.audio.loadSf2Buffer(row.data, b, this.activePart || "r1", row.fileName);
                changed = true;
              }
            } else if (typeof this.audio.loadAudioBuffer === "function") {
              const decoded = await this.audio.loadAudioBuffer(row.data, b, "*", row.fileName, true);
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
      this._applyMasterBusesAndEq();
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
        this._importStyleWavSamples(b, target.wavSamples);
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

    _applyMasterBusesAndEq() {
      if (this.audio) {
        if (this.audio.acmpGain?.gain) {
          this.audio.acmpGain.gain.value = this.styleMasterVol;
        }
        if (this.audio.ctx && typeof this.audio.ctx.createBiquadFilter === "function") {
          if (!this._eqNodes) {
            const low = this.audio.ctx.createBiquadFilter();
            low.type = "lowshelf";
            low.frequency.value = 180;

            const mid = this.audio.ctx.createBiquadFilter();
            mid.type = "peaking";
            mid.frequency.value = 1100;
            mid.Q.value = 1.0;

            const high = this.audio.ctx.createBiquadFilter();
            high.type = "highshelf";
            high.frequency.value = 4200;

            if (this.audio.masterGain && typeof this.audio.masterGain.disconnect === "function") {
              try {
                this.audio.masterGain.disconnect();
                low.connect(mid);
                mid.connect(high);
                high.connect(this.audio.ctx.destination);
                this.audio.masterGain.connect(low);
                this._eqNodes = { low, mid, high };
              } catch (_) {}
            }
          }
          if (this._eqNodes) {
            this._eqNodes.low.gain.value = Number(this.masterEq.low) || 0;
            this._eqNodes.mid.gain.value = Number(this.masterEq.mid) || 0;
            this._eqNodes.high.gain.value = Number(this.masterEq.high) || 0;
          }
        }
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
      if (this.audio && typeof this.audio.setMasterVolume === "function") {
        this.audio.setMasterVolume(clamped);
      }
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
            await this.audio.loadSf2File(fileObj, b, this.activePart);
          } else if (!/\.sf2$/i.test(item.name) && this.audio?.ctx && typeof this.audio.ctx.decodeAudioData === "function") {
            try {
              const decoded = await this.audio.ctx.decodeAudioData(arrBuf.slice(0));
              if (this.samples?.customBuffers && !this.samples.customBuffers.has(item.name)) {
                this.samples.customBuffers.set(item.name, decoded);
              }
            } catch (_) {}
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
            if (this.audio && typeof this.audio.setChannelFx === "function") this.audio.setChannelFx(ch, nextFx);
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
            if (this.audio && typeof this.audio.setChannelFx === "function") this.audio.setChannelFx(ch, nextFx);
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
        channelPrograms: this.sty.channelPrograms ? this._safeJsonClone(this.sty.channelPrograms, {}) : {},
        channelBanks: this.sty.channelBanks ? this._safeJsonClone(this.sty.channelBanks, {}) : {},
        channelFx,
        drumNoteVolumes,
        drumPadMap,
        midiMap,
        noteMap,
        patterns: this.sty.patterns ? this._safeJsonClone(this.sty.patterns, {}) : {},
        sectionBars: this.sty.sectionBars ? this._safeJsonClone(this.sty.sectionBars, {}) : {}
      };
    }

    _applyStyleSnapshot(snapshot, fallbackStyleId = null, extraMidiMapping = null) {
      if (!this.sty) return;
      if (fallbackStyleId && typeof this.sty.selectLibraryStyle === "function") {
        const foundPreset = (this.sty.library || []).find(
          (p) => p.id === fallbackStyleId || p.key === fallbackStyleId || p.name === fallbackStyleId
        );
        if (foundPreset) {
          this.sty.selectLibraryStyle(foundPreset.id || foundPreset.key, this.audio);
        }
      }
      if (snapshot && typeof snapshot === "object") {
        if (snapshot.styleName) this.sty.styleName = snapshot.styleName;
        if (snapshot.tempo) {
          this.sty.tempo = Number(snapshot.tempo) || 150;
          if (this.audio && typeof this.audio.setTempo === "function") {
            this.audio.setTempo(this.sty.tempo);
          }
        }
        if (snapshot.timeSignature) this.sty.timeSignature = snapshot.timeSignature;
        if (snapshot.currentChord) this.sty.currentChord = snapshot.currentChord;
        if (snapshot.channelPrograms) this.sty.channelPrograms = this._safeJsonClone(snapshot.channelPrograms, {});
        if (snapshot.channelBanks) this.sty.channelBanks = this._safeJsonClone(snapshot.channelBanks, {});
        if (snapshot.drumPadMap) {
          this.sty.drumPadMap = this._safeJsonClone(snapshot.drumPadMap, null);
          if (this.creator) this.creator.drumPadMap = this._safeJsonClone(snapshot.drumPadMap, null);
        }

        const effectiveMidiMap = snapshot.midiMap || extraMidiMapping?.midiMap || null;
        const effectiveNoteMap = snapshot.noteMap || extraMidiMapping?.noteMap || null;
        if (effectiveMidiMap) {
          this.sty.midiMap = this._safeJsonClone(effectiveMidiMap, null);
          if (this.creator) this.creator.midiMap = this._safeJsonClone(effectiveMidiMap, null);
        }
        if (effectiveNoteMap) {
          this.sty.noteMap = this._safeJsonClone(effectiveNoteMap, null);
          if (this.creator) this.creator.noteMap = this._safeJsonClone(effectiveNoteMap, null);
        }

        if (snapshot.drumNoteVolumes && this.creator) {
          this.creator.drumNoteVolumes = this._safeJsonClone(snapshot.drumNoteVolumes, {});
          Object.entries(snapshot.drumNoteVolumes).forEach(([noteStr, vol]) => {
            if (this.audio && typeof this.audio.setDrumPadVolume === "function") {
              this.audio.setDrumPadVolume(Number(noteStr), Number(vol));
            }
          });
        }
        if (snapshot.channelFx && typeof snapshot.channelFx === "object") {
          Object.entries(snapshot.channelFx).forEach(([chStr, fx]) => {
            const ch = Number(chStr);
            if (!Number.isFinite(ch) || !fx) return;
            if (this.creator && typeof this.creator.setChannelFx === "function") {
              this.creator.setChannelFx(ch, fx);
            }
            if (this.audio && typeof this.audio.setChannelFx === "function") {
              this.audio.setChannelFx(ch, fx);
            }
          });
        }
        if (snapshot.patterns) this.sty.patterns = this._safeJsonClone(snapshot.patterns, {});
        if (snapshot.sectionBars) this.sty.sectionBars = this._safeJsonClone(snapshot.sectionBars, {});
        if (snapshot.currentSection && typeof this.sty.setSection === "function") {
          this.sty.setSection(snapshot.currentSection, this.audio);
        }
        if (this.audio) {
          if (this.sty.channelPrograms && typeof this.audio.setChannelProgram === "function") {
            Object.entries(this.sty.channelPrograms).forEach(([ch, prog]) => {
              const bank = this.sty.channelBanks?.[ch] ?? 0;
              this.audio.setChannelProgram(Number(ch), Number(prog), Number(bank));
            });
          }
          if (typeof this.audio.refreshStyle === "function") {
            this.audio.refreshStyle(this.sty);
          }
        }
        if (typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
      }
    }

    _arrayBufferToBase64(arrBuf) {
      if (!arrBuf) return null;
      const bytes = arrBuf instanceof ArrayBuffer
        ? new Uint8Array(arrBuf)
        : (ArrayBuffer.isView(arrBuf) ? new Uint8Array(arrBuf.buffer, arrBuf.byteOffset, arrBuf.byteLength) : null);
      if (!bytes || !bytes.length) return null;
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    }

    _audioBufferToWavBase64(audioBuffer) {
      if (!audioBuffer || typeof audioBuffer.getChannelData !== "function") return null;
      const numChannels = Math.max(1, Math.min(2, audioBuffer.numberOfChannels || 1));
      const sampleRate = audioBuffer.sampleRate || 44100;
      const length = audioBuffer.length || 0;
      if (!length) return null;

      const bytesPerSample = 2;
      const blockAlign = numChannels * bytesPerSample;
      const dataSize = length * blockAlign;
      const buffer = new ArrayBuffer(44 + dataSize);
      const view = new DataView(buffer);

      const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) {
          view.setUint8(offset + i, str.charCodeAt(i));
        }
      };

      writeStr(0, "RIFF");
      view.setUint32(4, 36 + dataSize, true);
      writeStr(8, "WAVE");
      writeStr(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, numChannels, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * blockAlign, true);
      view.setUint16(32, blockAlign, true);
      view.setUint16(34, 16, true);
      writeStr(36, "data");
      view.setUint32(40, dataSize, true);

      const channels = [];
      for (let c = 0; c < numChannels; c++) {
        channels.push(audioBuffer.getChannelData(c));
      }

      let offset = 44;
      for (let i = 0; i < length; i++) {
        for (let c = 0; c < numChannels; c++) {
          let s = Math.max(-1, Math.min(1, channels[c][i] || 0));
          s = s < 0 ? s * 0x8000 : s * 0x7fff;
          view.setInt16(offset, s, true);
          offset += 2;
        }
      }

      return this._arrayBufferToBase64(buffer);
    }

    async _exportStyleWavSamples(bankIdx) {
      const wavEntries = [];
      const seenKeys = new Set();
      const b = Math.max(0, Number(bankIdx) || 0);

      const extractBase64 = (val) => {
        if (!val) return null;
        if (typeof val === "string") {
          if (val.startsWith("data:")) {
            const idx = val.indexOf(",");
            return idx >= 0 ? val.slice(idx + 1) : null;
          }
          return val.length > 32 ? val : null;
        }
        if (val instanceof ArrayBuffer || ArrayBuffer.isView(val)) {
          return this._arrayBufferToBase64(val);
        }
        if (val && typeof val.getChannelData === "function") {
          return this._audioBufferToWavBase64(val);
        }
        return null;
      };

      const addEntry = (keyName, fileName, rawSource, meta = {}) => {
        const cleanB64 = extractBase64(rawSource);
        if (!cleanB64) return;
        const cleanName = fileName || `${keyName}.wav`;
        const dedupKey = `${keyName}::${cleanName}::${meta.channel ?? ""}::${meta.midiNote ?? ""}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        wavEntries.push({
          key: keyName,
          fileName: cleanName,
          mimeType: meta.mimeType || "audio/wav",
          wavBase64: cleanB64,
          meta
        });
      };

      const idbRows = await this._readAllIdbMediaRows();
      for (const row of idbRows) {
        if (!row?.fileName || !row?.data) continue;
        if (/\.sf2$/i.test(row.fileName)) continue;
        if (row.bank !== undefined && Number(row.bank) !== b) continue;
        addEntry(row.fileName, row.fileName, row.data, {
          fromIdb: true,
          mimeType: row.mimeType || "audio/wav"
        });
      }

      if (this.bankRawFiles?.[b]) {
        Object.entries(this.bankRawFiles[b]).forEach(([fname, info]) => {
          if (!/\.sf2$/i.test(fname)) {
            addEntry(fname, fname, info?.base64 || info?.data || info?.buffer, { raw: true });
          }
        });
      }

      const scanMapOrObj = (collection, defaultPrefix = "") => {
        if (!collection) return;
        const pairs = typeof collection.forEach === "function"
          ? (() => { const arr = []; collection.forEach((v, k) => arr.push([k, v])); return arr; })()
          : (typeof collection === "object" ? Object.entries(collection) : []);

        pairs.forEach(([k, entry]) => {
          if (!entry) return;
          const keyStr = defaultPrefix ? `${defaultPrefix}.${String(k)}` : String(k);
          if (typeof entry.getChannelData === "function") {
            const fname = /\.wav$/i.test(keyStr) ? keyStr : `${keyStr}.wav`;
            addEntry(keyStr, fname, entry);
            return;
          }
          const b64 =
            entry.base64 ||
            entry.wavBase64 ||
            entry.dataUrl ||
            entry.audioData ||
            entry.arrayBuffer ||
            (entry.audioBuffer ? this._audioBufferToWavBase64(entry.audioBuffer) : null) ||
            (entry.buffer ? this._audioBufferToWavBase64(entry.buffer) : null);
          if (b64) {
            const outName = entry.fileName || entry.name || (/\.wav$/i.test(keyStr) ? keyStr : `${keyStr}.wav`);
            addEntry(keyStr, outName, b64, {
              channel: entry.channel,
              midiNote: entry.midiNote,
              loop: entry.loop,
              loopStart: entry.loopStart,
              loopEnd: entry.loopEnd
            });
          }
        });
      };

      scanMapOrObj(this.creator?.customSamples, "creator");
      scanMapOrObj(this.samples?.customBuffers, "samples");
      scanMapOrObj(this.samples?.assetRegistry, "asset");
      scanMapOrObj(this.audio?.customSamples, "audio_custom");
      scanMapOrObj(this.audio?.sampleBuffers, "audio_buf");

      const exportedAssets = this.samples && typeof this.samples.exportStyleAssetsState === "function"
        ? this.samples.exportStyleAssetsState()
        : null;
      if (exportedAssets && typeof exportedAssets === "object") {
        const scanObj = (obj, prefix = "") => {
          if (!obj || typeof obj !== "object") return;
          Object.entries(obj).forEach(([k, v]) => {
            if (!v) return;
            const nextKey = prefix ? `${prefix}.${k}` : k;
            if (typeof v === "string" && (v.startsWith("data:audio") || v.length > 200)) {
              addEntry(nextKey, `${k}.wav`, v, { fromAssets: true });
            } else if (typeof v === "object") {
              const maybeB64 = v.base64 || v.wavBase64 || v.dataUrl || v.audioData || v.arrayBuffer;
              if (maybeB64) {
                addEntry(nextKey, v.fileName || v.name || `${k}.wav`, maybeB64, {
                  channel: v.channel,
                  midiNote: v.midiNote,
                  loop: v.loop,
                  loopStart: v.loopStart,
                  loopEnd: v.loopEnd,
                  fromAssets: true
                });
              } else {
                scanObj(v, nextKey);
              }
            }
          });
        };
        scanObj(exportedAssets);
      }

      return wavEntries;
    }

    async _importStyleWavSamples(bankIdx, wavEntries = []) {
      if (!Array.isArray(wavEntries) || !wavEntries.length) return;
      this._ensureEngineAndCreator();
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext();
      }
      if (this.samples && !(this.samples.customBuffers instanceof Map)) {
        this.samples.customBuffers = new Map();
      }
      if (this.creator && !(this.creator.customSamples instanceof Map)) {
        this.creator.customSamples = new Map();
      }

      const b = Math.max(0, Number(bankIdx) || 0);

      for (const item of wavEntries) {
        if (!item?.wavBase64) continue;
        try {
          const arrBuf = base64ToArrayBuffer(item.wavBase64);
          const fileName = item.fileName || `${item.key || "sample"}.wav`;
          const keyName = item.key || fileName;
          const meta = item.meta || {};

          await this._saveMediaFileToIdb(b, fileName, arrBuf, item.mimeType || "audio/wav");

          if (!this.loadedSf2AndSamples.includes(fileName)) {
            this.loadedSf2AndSamples.push(fileName);
          }

          let decodedBuffer = null;
          if (this.audio && typeof this.audio.loadAudioBuffer === "function") {
            const decoded = await this.audio.loadAudioBuffer(arrBuf.slice(0), b, "*", fileName, true);
            decodedBuffer = decoded?.audioBuffer || null;
          }
          if (!decodedBuffer && this.audio?.ctx && typeof this.audio.ctx.decodeAudioData === "function") {
            decodedBuffer = await this.audio.ctx.decodeAudioData(arrBuf.slice(0));
          }

          if (decodedBuffer) {
            if (meta.loopStart !== undefined) decodedBuffer.loopStart = Number(meta.loopStart) || 0;
            if (meta.loopEnd !== undefined) decodedBuffer.loopEnd = Number(meta.loopEnd) || decodedBuffer.duration;
            if (meta.loop !== undefined) decodedBuffer.loop = Boolean(meta.loop);

            this.samples?.customBuffers?.set(keyName, decodedBuffer);
            this.samples?.customBuffers?.set(fileName, decodedBuffer);

            const sampleRecord = {
              ...meta,
              name: fileName,
              fileName,
              audioBuffer: decodedBuffer,
              buffer: decodedBuffer,
              base64: item.wavBase64
            };

            this.creator?.customSamples?.set(keyName, sampleRecord);
            this.creator?.customSamples?.set(fileName, sampleRecord);

            if (meta.channel !== undefined && meta.midiNote !== undefined) {
              const ch = Number(meta.channel);
              const note = Number(meta.midiNote);
              if (Number.isFinite(ch) && Number.isFinite(note)) {
                this.creator?.customSamples?.set(`${ch}:${note}`, sampleRecord);
                this.creator?.customSamples?.set(`ch${ch}_${note}`, sampleRecord);
                this.creator?.customSamples?.set(`${ch}-${note}`, sampleRecord);
              }
            }

            if (this.samples && typeof this.samples.setSampleEdit === "function" && (meta.loop !== undefined || meta.loopStart !== undefined || meta.loopEnd !== undefined)) {
              try {
                this.samples.setSampleEdit(keyName, {
                  loop: meta.loop,
                  loopStart: meta.loopStart,
                  loopEnd: meta.loopEnd
                });
              } catch (_) {}
            }
          }
        } catch (err) {
          console.warn("Error restaurando WAV:", item?.fileName, err);
        }
      }
    }

    saveBank(bankIdx = this.otsBankIndex, customStyleName = null) {
      try {
        this._ensureEngineAndCreator();
        const b = Math.max(0, Number(bankIdx) || 0);
        const cfg = this._getOtsBankConfig(b);
        const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();

        const inputEl = document.getElementById("inputRenameBank");
        if (inputEl && String(inputEl.value || "").trim()) {
          cfg.name = String(inputEl.value).trim();
          if (OTS_BANKS[b]) OTS_BANKS[b].name = cfg.name;
        }

        const snapshot = this._snapshotCurrentStyle() || { styleName: cfg.styleName || "Estilo" };
        if (customStyleName && String(customStyleName).trim()) {
          snapshot.styleName = String(customStyleName).trim();
          if (this.sty) this.sty.styleName = snapshot.styleName;
        }

        const sampleAssets = this.samples && typeof this.samples.exportStyleAssetsState === "function"
          ? this._safeJsonClone(this.samples.exportStyleAssetsState(), null)
          : null;

        const bankAssignments = {};
        const bankSlotAssets = {};
        Object.entries(this.customOtsAssignments || {}).forEach(([k, v]) => {
          if (k.startsWith(`${b}:`)) bankAssignments[k] = v;
        });
        Object.entries(this.otsSlotAssets || {}).forEach(([k, v]) => {
          if (k.startsWith(`${b}:`)) bankSlotAssets[k] = v;
        });

        cfg.styleId = cfg.styleId || this.sty?.currentStyleId || this.sty?.styleId || null;
        cfg.styleName = snapshot.styleName;
        cfg.styleData = this._safeJsonClone(snapshot, snapshot);
        cfg.sampleAssets = sampleAssets;
        cfg.loadedFiles = Array.isArray(this.loadedSf2AndSamples) ? this.loadedSf2AndSamples.slice() : [];
        cfg.otsSlots = OTS_BANKS[b]?.slots ? this._safeJsonClone(OTS_BANKS[b].slots, []) : cfg.otsSlots;
        cfg.assignments = this._safeJsonClone(bankAssignments, {});
        cfg.slotAssets = this._safeJsonClone(bankSlotAssets, {});
        cfg.savedAt = new Date().toISOString();

        if (this.creator) {
          if (!Array.isArray(this.creator.savedStyles)) this.creator.savedStyles = [];
          this.creator.savedStyles = this.creator.savedStyles.filter((s) => s && !deleted.has(String(s.id)));
          const id = cfg.styleId || `style_bank_${b + 1}_${Date.now()}`;
          cfg.styleId = id;
          const existingIdx = this.creator.savedStyles.findIndex((s) => s.id === id);
          const entry = {
            id,
            label: `${cfg.name} • ${snapshot.styleName}`,
            styleData: this._safeJsonClone(snapshot, {}),
            sampleAssets
          };
          if (existingIdx >= 0) this.creator.savedStyles[existingIdx] = entry;
          else this.creator.savedStyles.push(entry);
          cfg.savedStyles = this._safeJsonClone(this.creator.savedStyles, []);
        }

        if (this.sty && typeof this.sty.saveDraftToStorage === "function") {
          try { this.sty.saveDraftToStorage(); } catch (_) {}
        }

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
      const b = Math.max(0, Number(this.otsBankIndex) || 0);
      const s = Math.max(0, Math.min(3, Number(slotIdx) || 0));
      const part = String(this.activePart || "r1").toLowerCase();
      const bankObj = OTS_BANKS[b] || OTS_BANKS[0];
      const slotCfg = bankObj?.slots?.[s];
      const key = `${b}:${s}:${part}`;

      if (voiceOrSample && typeof voiceOrSample.prog === "number") {
        const prog = Number(voiceOrSample.prog);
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
        this.customOtsAssignments[key] = voiceOrSample.name;
        this.otsSlotAssets[key] = { type: "gm", prog, name: voiceOrSample.name };
        this.lastOtsStatus = `${voiceOrSample.name} -> OTS ${s + 1} (${part.toUpperCase()})`;
      } else if (voiceOrSample && voiceOrSample.id) {
        const label = voiceOrSample.name || voiceOrSample.id;
        this.customOtsAssignments[key] = label;
        this.otsSlotAssets[key] = { type: "file", fileName: label, name: label };
        if (this.samples?.customBuffers?.has(label)) {
          this.samples.customBuffers.set(`ots_${part}`, this.samples.customBuffers.get(label));
        }
        this.lastOtsStatus = `"${label}" -> OTS ${s + 1} (${part.toUpperCase()})`;
      }

      const cfg = this._getOtsBankConfig(b);
      cfg.otsSlots = bankObj?.slots ? this._safeJsonClone(bankObj.slots, null) : cfg.otsSlots;
      cfg.assignments = cfg.assignments || {};
      cfg.assignments[key] = this.customOtsAssignments[key];
      cfg.slotAssets = cfg.slotAssets || {};
      cfg.slotAssets[key] = this.otsSlotAssets[key];

      this._persistBankConfigs();
      this.refreshAllUI();
    }

    deleteLoadedFileOrAsset(fileNameOrPart) {
      if (!fileNameOrPart) return;
      const target = String(fileNameOrPart);
      const b = Math.max(0, Number(this.otsBankIndex) || 0);

      this.loadedSf2AndSamples = this.loadedSf2AndSamples.filter((f) => f !== target);
      this._deleteMediaFileFromIdb(b, target);

      Object.keys(this.otsSlotAssets || {}).forEach((k) => {
        const val = this.otsSlotAssets[k];
        if (val?.fileName === target || k.endsWith(`:${target.toLowerCase()}`)) {
          delete this.otsSlotAssets[k];
          delete this.customOtsAssignments[k];
        }
      });

      if (this.audio?.sf2ByFileName?.has(target)) {
        this.audio.sf2ByFileName.delete(target);
      }

      if (this.samples) {
        if (["r1", "r2", "left"].includes(target.toLowerCase())) {
          const p = target.toLowerCase();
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
      if (this.stagedSample && this.stagedSample.name === target) {
        this.stagedSample = null;
      }
      if (this.bankRawFiles[b]?.[target]) {
        delete this.bankRawFiles[b][target];
      }
      const cfg = this._getOtsBankConfig(b);
      cfg.loadedFiles = this.loadedSf2AndSamples.slice();
      cfg.slotAssets = { ...(this.otsSlotAssets || {}) };
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    assignStyleToOtsBank(bankIdx, styleRefId, applyImmediately = true) {
      const cfg = this._getOtsBankConfig(bankIdx);
      const lib = this.sty?.library || [];
      const saved = this._getAllSavedStylesForView();

      const preset = lib.find((p) => p.id === styleRefId || p.key === styleRefId);
      const customSaved = saved.find((s) => s.id === styleRefId);

      if (preset) {
        if (applyImmediately && typeof this.sty.selectLibraryStyle === "function") {
          this.sty.selectLibraryStyle(preset.id || preset.key, this.audio);
        }
        cfg.styleId = preset.id || preset.key;
        cfg.styleName = preset.name;
        cfg.styleData = this._snapshotCurrentStyle();
      } else if (customSaved) {
        cfg.styleId = customSaved.id;
        cfg.styleName = customSaved.label || customSaved.styleData?.styleName || "Estilo Guardado";
        cfg.styleData = this._safeJsonClone(customSaved.styleData || {}, {});
        if (customSaved.sampleAssets && this.samples && typeof this.samples.importStyleAssetsState === "function") {
          cfg.sampleAssets = this._safeJsonClone(customSaved.sampleAssets, null);
          this.samples.importStyleAssetsState(cfg.sampleAssets);
        }
        if (Array.isArray(customSaved.wavSamples) && customSaved.wavSamples.length) {
          this._importStyleWavSamples(bankIdx, customSaved.wavSamples);
        }
        if (applyImmediately) {
          this._applyStyleSnapshot(cfg.styleData, null, customSaved.midiMapping || null);
        }
      } else {
        cfg.styleId = null;
        cfg.styleName = this.sty?.styleName || "Estilo Actual";
        cfg.styleData = this._snapshotCurrentStyle();
        cfg.sampleAssets = this.samples && typeof this.samples.exportStyleAssetsState === "function"
          ? this._safeJsonClone(this.samples.exportStyleAssetsState(), null)
          : null;
      }

      this._persistBankConfigs();
      this.lastOtsStatus = `Bank ${bankIdx + 1} -> Style: ${cfg.styleName}`;
      this.refreshAllUI();
    }

    async exportOtsBankBackup(bankIdx = this.otsBankIndex) {
      try {
        const b = Math.max(0, Number(bankIdx) || 0);
        this.saveBank(b);
        const cfg = this._getOtsBankConfig(b);

        let media = { sf2Entries: [], sampleEntries: [] };
        if (this.audio && typeof this.audio.exportBankMedia === "function") {
          try {
            media = this._safeJsonClone(await this.audio.exportBankMedia(b), media) || media;
          } catch (err) {
            console.warn("exportBankMedia falló, continuando sin media extra:", err);
          }
        }

        let wavSamples = [];
        try {
          wavSamples = await this._exportStyleWavSamples(b);
        } catch (err) {
          console.warn("_exportStyleWavSamples falló, continuando:", err);
        }

        const sampleAssets = this.samples && typeof this.samples.exportStyleAssetsState === "function"
          ? this._safeJsonClone(this.samples.exportStyleAssetsState(), null)
          : this._safeJsonClone(cfg.sampleAssets, null);

        const bankAssignments = {};
        const bankSlotAssets = {};
        Object.entries(this.customOtsAssignments || {}).forEach(([k, v]) => {
          if (k.startsWith(`${b}:`)) bankAssignments[k] = v;
        });
        Object.entries(this.otsSlotAssets || {}).forEach(([k, v]) => {
          if (k.startsWith(`${b}:`)) bankSlotAssets[k] = v;
        });

        const styleSnapshot = this._safeJsonClone(this._snapshotCurrentStyle() || cfg.styleData, {});

        const payload = {
          format: "psr-ots-bank-backup-v5",
          exportedAt: new Date().toISOString(),
          bankIndex: b,
          bankName: cfg.name,
          loadedFiles: Array.isArray(this.loadedSf2AndSamples) ? this.loadedSf2AndSamples.slice() : [],
          otsSlots: cfg.otsSlots || (OTS_BANKS[b]?.slots ? this._safeJsonClone(OTS_BANKS[b].slots, []) : []),
          styleId: cfg.styleId,
          styleName: styleSnapshot?.styleName || cfg.styleName,
          styleData: styleSnapshot,
          midiMapping: {
            channelPrograms: styleSnapshot?.channelPrograms || {},
            channelBanks: styleSnapshot?.channelBanks || {},
            channelFx: styleSnapshot?.channelFx || {},
            drumNoteVolumes: styleSnapshot?.drumNoteVolumes || {},
            drumPadMap: styleSnapshot?.drumPadMap || null,
            midiMap: styleSnapshot?.midiMap || null,
            noteMap: styleSnapshot?.noteMap || null
          },
          savedStyles: this._safeJsonClone(this._getAllSavedStylesForView(), []),
          sampleAssets,
          wavSamples: Array.isArray(wavSamples) ? wavSamples : [],
          rawFiles: this._safeJsonClone(this.bankRawFiles?.[b] || {}, {}),
          assignments: bankAssignments,
          slotAssets: bankSlotAssets,
          media
        };

        const jsonStr = JSON.stringify(payload);
        const blob = new Blob([jsonStr], { type: "application/json" });
        const safeName = (cfg.name || `bank_${b + 1}`).replace(/[^\w\-]+/g, "_");
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeName}.otsbank.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);

        this.lastOtsStatus = `Respaldo exportado (${payload.wavSamples.length} WAV): ${safeName}.otsbank.json`;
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
        if (!file) {
          this.lastOtsStatus = "No se seleccionó ningún archivo de respaldo.";
          this.refreshAllUI();
          return false;
        }
        this._ensureEngineAndCreator();
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || typeof data !== "object") {
          this.lastOtsStatus = "El archivo de respaldo no tiene un JSON válido.";
          this.refreshAllUI();
          return false;
        }

        const b = Math.max(0, Number(targetBankIdx ?? data.bankIndex ?? 0) || 0);
        const cfg = this._getOtsBankConfig(b);
        const deleted = this.deletedStyleIds instanceof Set ? this.deletedStyleIds : new Set();

        if (data.bankName) {
          cfg.name = String(data.bankName).trim();
          if (OTS_BANKS[b]) OTS_BANKS[b].name = cfg.name;
        }

        if (Array.isArray(data.loadedFiles)) {
          data.loadedFiles.forEach((fname) => {
            if (fname && !this.loadedSf2AndSamples.includes(fname)) {
              this.loadedSf2AndSamples.push(fname);
            }
          });
        }

        if (Array.isArray(data.otsSlots) && data.otsSlots.length) {
          cfg.otsSlots = this._safeJsonClone(data.otsSlots, []);
          if (OTS_BANKS[b]) OTS_BANKS[b].slots = this._safeJsonClone(data.otsSlots, []);
        }

        if (data.rawFiles && typeof data.rawFiles === "object") {
          this.bankRawFiles[b] = this._safeJsonClone(data.rawFiles, {});
          await this._restoreRawFilesForBank(b);
        }

        if (Array.isArray(data.wavSamples) && data.wavSamples.length) {
          await this._importStyleWavSamples(b, data.wavSamples);
        }

        if (data.media && this.audio) {
          if (typeof this.audio.importBankMedia === "function") {
            await this.audio.importBankMedia(b, data.media);
          }
          for (const sf of (data.media.sf2Entries || [])) {
            if (sf?.fileName && sf?.base64) {
              const arrBuf = base64ToArrayBuffer(sf.base64);
              await this._saveMediaFileToIdb(b, sf.fileName, arrBuf, "application/octet-stream");
              if (!this.loadedSf2AndSamples.includes(sf.fileName)) {
                this.loadedSf2AndSamples.push(sf.fileName);
              }
              if (typeof this.audio.loadSf2Buffer === "function" && !this.audio.sf2ByFileName?.has(sf.fileName)) {
                await this.audio.loadSf2Buffer(arrBuf.slice(0), b, sf.part || this.activePart || "r1", sf.fileName);
              }
            }
          }
        }

        const mergedStyleData = data.styleData ? this._safeJsonClone(data.styleData, {}) : {};
        if (data.midiMapping && typeof data.midiMapping === "object") {
          if (data.midiMapping.channelPrograms) mergedStyleData.channelPrograms = data.midiMapping.channelPrograms;
          if (data.midiMapping.channelBanks) mergedStyleData.channelBanks = data.midiMapping.channelBanks;
          if (data.midiMapping.channelFx) mergedStyleData.channelFx = data.midiMapping.channelFx;
          if (data.midiMapping.drumNoteVolumes) mergedStyleData.drumNoteVolumes = data.midiMapping.drumNoteVolumes;
          if (data.midiMapping.drumPadMap) mergedStyleData.drumPadMap = data.midiMapping.drumPadMap;
          if (data.midiMapping.midiMap) mergedStyleData.midiMap = data.midiMapping.midiMap;
          if (data.midiMapping.noteMap) mergedStyleData.noteMap = data.midiMapping.noteMap;
        }

        if (data.styleData || data.midiMapping || data.styleId) {
          cfg.styleId = data.styleId || `imported_${Date.now()}`;
          cfg.styleName = data.styleName || mergedStyleData.styleName || file.name.replace(/\.otsbank\.json$/i, "") || "Style Respaldado";
          cfg.styleData = mergedStyleData;

          if (!deleted.has(String(cfg.styleId))) {
            const importedEntry = {
              id: cfg.styleId,
              label: `${cfg.name} • ${cfg.styleName}`,
              styleData: this._safeJsonClone(mergedStyleData, {}),
              sampleAssets: data.sampleAssets ? this._safeJsonClone(data.sampleAssets, null) : null,
              wavSamples: Array.isArray(data.wavSamples) ? this._safeJsonClone(data.wavSamples, []) : null,
              midiMapping: data.midiMapping ? this._safeJsonClone(data.midiMapping, null) : null
            };
            if (this.creator) {
              if (!Array.isArray(this.creator.savedStyles)) this.creator.savedStyles = [];
              const existingIdx = this.creator.savedStyles.findIndex((s) => s.id === importedEntry.id);
              if (existingIdx >= 0) this.creator.savedStyles[existingIdx] = importedEntry;
              else this.creator.savedStyles.push(importedEntry);
            }
            cfg.savedStyles = Array.isArray(this.creator?.savedStyles)
              ? this._safeJsonClone(this.creator.savedStyles.filter((s) => s && !deleted.has(String(s.id))), [])
              : [importedEntry];
          }

          this._applyStyleSnapshot(cfg.styleData, null, data.midiMapping || null);
        }

        if (data.sampleAssets && this.samples && typeof this.samples.importStyleAssetsState === "function") {
          cfg.sampleAssets = this._safeJsonClone(data.sampleAssets, null);
          this.samples.importStyleAssetsState(cfg.sampleAssets);
        }

        if (Array.isArray(data.savedStyles) && data.savedStyles.length) {
          if (this.creator && Array.isArray(this.creator.savedStyles)) {
            data.savedStyles.forEach((st) => {
              if (!st || !st.id || deleted.has(String(st.id))) return;
              const idx = this.creator.savedStyles.findIndex((x) => x.id === st.id);
              if (idx >= 0) this.creator.savedStyles[idx] = this._safeJsonClone(st, st);
              else this.creator.savedStyles.push(this._safeJsonClone(st, st));
            });
          }
          cfg.savedStyles = Array.isArray(this.creator?.savedStyles)
            ? this._safeJsonClone(this.creator.savedStyles.filter((s) => s && !deleted.has(String(s.id))), [])
            : this._safeJsonClone(data.savedStyles.filter((s) => s && !deleted.has(String(s.id))), []);
        }

        if (data.assignments && typeof data.assignments === "object") {
          if (!this.customOtsAssignments) this.customOtsAssignments = {};
          Object.entries(data.assignments).forEach(([k, v]) => {
            this.customOtsAssignments[k] = v;
          });
          cfg.assignments = { ...data.assignments };
        }

        if (data.slotAssets && typeof data.slotAssets === "object") {
          if (!this.otsSlotAssets) this.otsSlotAssets = {};
          Object.entries(data.slotAssets).forEach(([k, v]) => {
            this.otsSlotAssets[k] = v;
          });
          cfg.slotAssets = { ...data.slotAssets };
        }

        this.otsBankIndex = b;
        this.activeOtsBank = b;
        this._persistBankConfigs();
        const wavCount = Array.isArray(data.wavSamples) ? data.wavSamples.length : 0;
        this.lastOtsStatus = `Respaldo cargado (${wavCount} WAV) en ${cfg.name}.`;
        this.refreshAllUI();
        if (this.creator && this.creator.isOpen) this.creator.render();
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
        const deleted = this.deletedStyleIds instanceof Set ? Array.from(this.deletedStyleIds) : [];
        const deletedSet = new Set(deleted);
        const lightweight = {};
        Object.entries(this.otsBankConfigs || {}).forEach(([k, v]) => {
          if (!v || typeof v !== "object") return;
          const cleanSaved = Array.isArray(v.savedStyles)
            ? v.savedStyles.filter((s) => s && !deletedSet.has(String(s.id)))
            : [];
          lightweight[k] = {
            bank: v.bank,
            name: v.name,
            styleId: deletedSet.has(String(v.styleId)) ? null : v.styleId,
            styleName: v.styleName,
            styleData: this._safeJsonClone(v.styleData, null),
            sampleAssets: this._safeJsonClone(v.sampleAssets, null),
            savedStyles: this._safeJsonClone(cleanSaved, []),
            loadedFiles: Array.isArray(v.loadedFiles) ? v.loadedFiles.slice() : null,
            otsSlots: this._safeJsonClone(v.otsSlots, null),
            assignments: this._safeJsonClone(v.assignments, null),
            slotAssets: this._safeJsonClone(v.slotAssets, null),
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
        const rawDeleted = localStorage.getItem("psr_deleted_style_ids_v1");
        if (rawDeleted) {
          const parsedDeleted = JSON.parse(rawDeleted);
          if (Array.isArray(parsedDeleted)) {
            this.deletedStyleIds = new Set(parsedDeleted.map(String));
          }
        }
      } catch (_) {}

      try {
        const raw = localStorage.getItem("psr_ots_bank_configs_v1");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return;
        this.otsBankConfigs = parsed;
        Object.entries(parsed).forEach(([idxStr, cfg]) => {
          const idx = Number(idxStr);
          if (Number.isFinite(idx) && OTS_BANKS[idx]) {
            if (cfg?.name) OTS_BANKS[idx].name = cfg.name;
            if (Array.isArray(cfg?.otsSlots) && cfg.otsSlots.length) {
              OTS_BANKS[idx].slots = this._safeJsonClone(cfg.otsSlots, OTS_BANKS[idx].slots);
            }
          }
          if (Array.isArray(cfg?.loadedFiles)) {
            cfg.loadedFiles.forEach((fname) => {
              if (fname && !this.loadedSf2AndSamples.includes(fname)) {
                this.loadedSf2AndSamples.push(fname);
              }
            });
          }
          if (cfg?.assignments && typeof cfg.assignments === "object") {
            Object.entries(cfg.assignments).forEach(([k, v]) => {
              this.customOtsAssignments[k] = v;
            });
          }
          if (cfg?.slotAssets && typeof cfg.slotAssets === "object") {
            Object.entries(cfg.slotAssets).forEach(([k, v]) => {
              this.otsSlotAssets[k] = v;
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
      this._applyOtsSlot(0, false);
      this._restoreMediaFromIdb(this.otsBankIndex);

      if (this.creator && this.audio) {
        [10, 9, 11, 12, 13, 14, 15, 16].forEach((ch) => {
          if (typeof this.audio.setChannelFx === "function") {
            this.audio.setChannelFx(ch, this.creator.getChannelFx(ch));
          }
        });
        Object.keys(this.creator.drumNoteVolumes || {}).forEach((noteStr) => {
          if (typeof this.audio.setDrumPadVolume === "function") {
            this.audio.setDrumPadVolume(Number(noteStr), this.creator.drumNoteVolumes[noteStr]);
          }
        });
      }

      window.addEventListener("pagehide", () => {
        this._syncSavedStylesToBankConfig(this.otsBankIndex);
        this._persistBankConfigs();
        if (this.sty && typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
        if (this.creator && typeof this.creator._saveFxState === "function") {
          this.creator._saveFxState();
        }
      });

      this.setMasterVolumeValue(this.masterVolumeValue);
      this.refreshAllUI();
      this._startLoop();
    }

    _bindConsoleVolumeFader() {
      const stage = document.getElementById("masterVolStage");
      if (!stage) return;

      let dragging = false;

      const setFromClientY = (clientY) => {
        const rect = stage.getBoundingClientRect();
        const pad = 10;
        const top = rect.top + pad;
        const bottom = rect.bottom - pad;
        const span = Math.max(1, bottom - top);
        const ratio = (bottom - clientY) / span;
        this.setMasterVolumeValue(Math.max(0, Math.min(1, ratio)));
      };

      stage.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        dragging = true;
        stage.setPointerCapture(e.pointerId);
        setFromClientY(e.clientY);
      });

      stage.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        setFromClientY(e.clientY);
      });

      const endDrag = () => {
        dragging = false;
      };
      stage.addEventListener("pointerup", endDrag);
      stage.addEventListener("pointercancel", endDrag);

      stage.addEventListener("wheel", (e) => {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.04 : -0.04;
        this.setMasterVolumeValue(this.masterVolumeValue + step);
      }, { passive: false });

      stage.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowRight") {
          e.preventDefault();
          this.setMasterVolumeValue(this.masterVolumeValue + 0.05);
        } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
          e.preventDefault();
          this.setMasterVolumeValue(this.masterVolumeValue - 0.05);
        }
      });
    }

    _bindEditorCloseHandlers() {
      document.addEventListener(
        "click",
        (e) => {
          const el = e.target instanceof Element ? e.target : null;
          if (!el) return;
          const closeBtn = el.closest(
            "button, [role='button'], .close, .btn-close, .modal-close, .close-btn, .editor-close, [data-close-editor], [data-close]"
          );
          if (!closeBtn) return;

          const editorContainer = el.closest(
            "#sampleEditorOverlay, #korgSampleEditorModal, #korgSampleEditor, [id*='sampleEditor' i], [id*='SampleEditor' i], [class*='sample-editor' i], [class*='sampleEditor' i], [class*='korg-editor' i], [class*='korgEditor' i]"
          );
          if (!editorContainer) return;

          const txt = (closeBtn.textContent || "").trim().toLowerCase();
          const aria = (closeBtn.getAttribute("aria-label") || "").trim().toLowerCase();
          const title = (closeBtn.getAttribute("title") || "").trim().toLowerCase();

          if (
            closeBtn.hasAttribute("data-close-editor") ||
            closeBtn.hasAttribute("data-close") ||
            closeBtn.classList.contains("modal-close") ||
            closeBtn.classList.contains("close-btn") ||
            closeBtn.classList.contains("btn-close") ||
            closeBtn.classList.contains("close") ||
            closeBtn.classList.contains("editor-close") ||
            txt === "×" ||
            txt === "✕" ||
            txt === "x" ||
            txt === "cerrar" ||
            txt === "close" ||
            aria.includes("close") ||
            aria.includes("cerrar") ||
            title.includes("close") ||
            title.includes("cerrar")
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
      const btnPrev = document.getElementById("btnBankPrev");
      const btnNext = document.getElementById("btnBankNext");
      if (btnPrev) {
        btnPrev.addEventListener("click", () => this.stepBank(-1));
      }
      if (btnNext) {
        btnNext.addEventListener("click", () => this.stepBank(1));
      }
    }

    _getCurrentSectionBars() {
      if (!this.sty) return 2;
      const sec = this.sty.currentSection || "MAIN A";
      return typeof this.sty.getSectionBars === "function" ? this.sty.getSectionBars(sec) : 2;
    }

    _getCurrentSectionTotalSteps() {
      return Math.max(16, this._getCurrentSectionBars() * 16);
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
      const bpm = Number(this.sty?.tempo) || 150;
      const stepDurationMs = (60 / bpm / 4) * 1000;
      this._stepAccumulatorMs += dtMs;

      while (this._stepAccumulatorMs >= stepDurationMs) {
        this._stepAccumulatorMs -= stepDurationMs;
        const totalSteps = this._getCurrentSectionTotalSteps();
        const currentStep = this.stepIndex % totalSteps;
        this._playStep(currentStep);
        this._updateBeatLeds(currentStep);
        if (this.creator && this.creator.isOpen) {
          this.creator.setActiveStep(currentStep);
        }
        this.stepIndex = (currentStep + 1) % totalSteps;
      }
    }

    _updateBeatLeds(stepIdx) {
      const beat = Math.floor((stepIdx % 16) / 4);
      const dots = document.querySelectorAll(".beat-leds .beat-dot");
      dots.forEach((dot, idx) => {
        dot.classList.toggle("active", idx === beat && stepIdx % 4 === 0);
      });
    }

    _playStep(stepIdx) {
      if (!this.sty) return;
      const sec = this.sty.currentSection || "MAIN A";
      const secPatterns = this.sty.patterns?.[sec];
      if (!secPatterns) return;

      const channels = [10, 9];
      if (this.acmpEnabled) {
        channels.push(11, 12, 13, 14, 15, 16);
      }

      channels.forEach((ch) => {
        const stepNotes = secPatterns[ch]?.[stepIdx];
        if (!Array.isArray(stepNotes) || !stepNotes.length) return;
        stepNotes.forEach((rawItem) => {
          const ev = unpackStepEvent(rawItem);
          this._triggerStyleChannelNote(ch, ev.note, ev.vel, ev.gateSteps);
        });
      });
    }

    _triggerStyleChannelNote(ch, rawNote, velocity = 92, gateSteps = 1) {
      const channel = Number(ch);
      if (this.creator && typeof this.creator.isChannelAudible === "function" && !this.creator.isChannelAudible(channel)) {
        return;
      }

      const isDrum = channel === 10 || channel === 9;
      const chordSym = this.sty?.currentChord || "C";
      const bpm = Number(this.sty?.tempo) || 150;
      const stepSec = 60 / bpm / 4;

      const fx = this.creator && typeof this.creator.getChannelFx === "function"
        ? this.creator.getChannelFx(channel)
        : { volume: 1.0, release: 0.12, cutTail: false };

      if (fx.volume <= 0.005 || fx.mute) return;

      const resolvedNote = isDrum
        ? Number(rawNote)
        : (this.sty && typeof this.sty.resolvePatternNote === "function"
            ? this.sty.resolvePatternNote(rawNote, channel, chordSym, this.transpose, 0)
            : Number(rawNote));

      if (!Number.isFinite(resolvedNote)) return;

      const padVol = isDrum && this.creator && typeof this.creator.getDrumNoteVolume === "function"
        ? this.creator.getDrumNoteVolume(resolvedNote)
        : 1.0;

      if (isDrum && padVol <= 0.005) return;

      const styleScale = Number(this.styleMasterVol ?? 1.0);
      const effVel = Math.max(1, Math.min(127, Math.round(Number(velocity || 92) * (Number(fx.volume) || 1.0) * padVol * styleScale)));
      if (effVel <= 1 && styleScale <= 0.01) return;

      const minGate = channel === 11 && !fx.cutTail ? Math.max(2.1, Number(gateSteps) || 2.2) : (Number(gateSteps) || 1);
      const effGate = fx.cutTail ? Math.min(Number(gateSteps) || 0.5, 0.5) : minGate;
      const durSec = fx.cutTail
        ? Math.max(0.05, stepSec * 0.45)
        : Math.max(0.08, effGate * stepSec + (Number(fx.release) || 0) * 0.45);

      if (this.creator && typeof this.creator.playCustomSample === "function") {
        this.creator.playCustomSample(channel, resolvedNote, effVel).then((playedWav) => {
          if (playedWav) return;
          this._playFallbackChannelAudio(channel, resolvedNote, effVel, isDrum, durSec, fx.cutTail);
        });
      } else {
        this._playFallbackChannelAudio(channel, resolvedNote, effVel, isDrum, durSec, fx.cutTail);
      }
    }

    _playFallbackChannelAudio(channel, note, velocity, isDrum, durSec = 0.35, cutTail = false) {
      const prog = this.sty?.channelPrograms?.[channel] ?? (channel === 11 ? 33 : 0);
      const rawBank = this.sty?.channelBanks?.[channel];
      const bank = Number.isFinite(Number(rawBank)) ? Number(rawBank) : (Number(this.activeOtsBank) || 0);
      const bus = isDrum ? "drums" : "accompaniment";

      if (!isDrum && channel === 11 && this.creator?.bassSynth && typeof this.creator.bassSynth.playNote === "function") {
        this.creator.bassSynth.playNote(note, durSec * (cutTail ? 0.75 : 1.08), velocity, prog);
        return;
      }

      if (!this.audio) return;
      if (typeof this.audio.ensureContext === "function") this.audio.ensureContext();

      if (isDrum) {
        if (typeof this.audio.playDrum === "function") {
          this.audio.playDrum(note, velocity);
          return;
        }
      } else if (
        (this.audio.sf2Loaded || this.audio.defaultSf2 || this.audio.sf2Banks?.size > 0 || this.audio.sf2ByFileName?.size > 0) &&
        typeof this.audio.playChannelSf2Preset === "function"
      ) {
        const ok =
          this.audio.playChannelSf2Preset(channel, prog, note, durSec, velocity, bus, bank) ||
          (bank !== 0 ? this.audio.playChannelSf2Preset(channel, prog, note, durSec, velocity, bus, 0) : false);
        if (ok) return;
      }

      if (typeof this.audio.playSynthInstrument === "function") {
        this.audio.playSynthInstrument(prog, note, isDrum ? Math.min(0.25, durSec) : durSec, velocity, bus, channel);
      }
    }

    startPlayback(fromSync = false) {
      this._ensureEngineAndCreator();
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext();
      }
      if (this.isPlaying && !fromSync) return;
      this.isPlaying = true;
      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      this._lastRafTime = performance.now();
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) this.creator.render();
    }

    stopPlayback() {
      this.isPlaying = false;
      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      if (this.creator && typeof this.creator.setActiveStep === "function") {
        this.creator.setActiveStep(-1);
      }
      if (this.creator && typeof this.creator.stopActiveSampleLoop === "function") {
        this.creator.stopActiveSampleLoop();
      }
      document.querySelectorAll(".beat-leds .beat-dot").forEach((d) => d.classList.remove("active"));
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) this.creator.render();
    }

    toggleStartStop() {
      if (this.isPlaying) {
        this.stopPlayback();
      } else {
        this.startPlayback(false);
      }
    }

    triggerSection(sectionName) {
      if (!SECTIONS.includes(sectionName) || !this.sty) return;

      const isFillOrBreak = sectionName === "FILL A" || sectionName === "BREAK";
      if (this.autoFillEnabled && this.isPlaying && !isFillOrBreak && sectionName !== this.sty.currentSection) {
        this.sty.setSection("FILL A", this.audio);
        this.stepIndex = 0;
        this.refreshAllUI();
        setTimeout(() => {
          if (!this.isPlaying) return;
          this.sty.setSection(sectionName, this.audio);
          this.stepIndex = 0;
          this.refreshAllUI();
        }, Math.max(350, (60 / (Number(this.sty.tempo) || 150)) * 1000));
        return;
      }

      this.sty.setSection(sectionName, this.audio);
      this.stepIndex = 0;
      this.refreshAllUI();
    }

    setChordSymbol(chordSymbol) {
      if (!this.sty) return;
      if (typeof this.sty.setChord === "function") {
        this.sty.setChord(chordSymbol);
      } else {
        this.sty.currentChord = chordSymbol || "C";
      }
      this.refreshAllUI();
    }

    _handleLeftChordZoneChange() {
      if (!this.sty) return;
      if (this.heldLeftNotes.size > 0) {
        const notes = Array.from(this.heldLeftNotes).sort((a, b) => a - b);
        const detected = typeof this.sty.detectChordFromNotes === "function"
          ? this.sty.detectChordFromNotes(notes)
          : null;
        if (detected && detected.symbol) {
          this.sty.setChord(detected.symbol);
        }
        if (this.syncStartEnabled && !this.isPlaying) {
          this.startPlayback(true);
        }
        this.refreshAllUI();
      } else if (this.syncStopEnabled && !this.leftHold && this.isPlaying) {
        this.stopPlayback();
      }
    }

    _playSpecificSf2Entry(sfEntry, prog, note, durSec, vel, bus, ch) {
      if (!sfEntry || !this.audio?.ctx) return false;
      const ctx = this.audio.ctx;
      const chosen = typeof this.audio._pickSf2SampleForNote === "function"
        ? this.audio._pickSf2SampleForNote(sfEntry, prog, note)
        : (sfEntry.samples?.[0] || null);
      if (!chosen?.buffer) return false;

      try {
        const now = ctx.currentTime;
        const rootNote = Number(chosen.rootNote ?? sfEntry.defaultRootNote ?? 60);
        const pitchCorr = Number(chosen.pitchCorrection ?? 0) / 100;
        const semitones = Number(note) - rootNote + pitchCorr;
        const rate = Math.max(0.25, Math.min(4.0, Math.pow(2, semitones / 12)));

        const src = ctx.createBufferSource();
        src.buffer = chosen.buffer;
        src.playbackRate.setValueAtTime(rate, now);

        const gain = ctx.createGain();
        const peak = Math.max(0.02, Math.min(1.2, ((Number(vel) || 100) / 127) * 0.85));
        const endAt = now + Math.max(0.06, Number(durSec) || 0.45);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.01);
        gain.gain.setValueAtTime(peak, Math.max(now + 0.015, endAt - 0.04));
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

        const dest =
          (bus === "accompaniment" && this.audio.acmpGain) ||
          this.audio.masterGain ||
          ctx.destination;

        src.connect(gain);
        gain.connect(dest);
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

      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext();
      }

      const bank = Number(this.activeOtsBank || 0) || 0;
      const slot = Number(this.otsSlotIndex || 0) || 0;
      const slotAsset = this.otsSlotAssets?.[`${bank}:${slot}:${p}`];

      if (slotAsset?.type === "file" && slotAsset.fileName) {
        const fname = slotAsset.fileName;

        if (this.samples?.customBuffers?.has(fname)) {
          const sampleVel = Math.max(1, Math.min(127, Math.round(scaledVel * Number(this.samplesMasterVol ?? 1.0))));
          if (this.samples.playSample(fname, sampleVel, ch)) return true;
        }

        if (this.audio?.sf2ByFileName?.has(fname)) {
          const sfEntry = this.audio.sf2ByFileName.get(fname);
          if (this._playSpecificSf2Entry(sfEntry, prog, note, durSec, scaledVel, bus, ch)) {
            return true;
          }
        }
      }

      if (!slotAsset && this.samples && this.samples.customBuffers?.has(`ots_${p}`)) {
        const sampleVel = Math.max(1, Math.min(127, Math.round(scaledVel * Number(this.samplesMasterVol ?? 1.0))));
        const played = this.samples.playSample(`ots_${p}`, sampleVel, ch);
        if (played) return true;
      }

      if (!slotAsset && this.audio && typeof this.audio.getSampleEntry === "function" && typeof this.audio.playCustomSampleNote === "function") {
        const sampleEntry = this.audio.getSampleEntry(bank, p);
        if (sampleEntry) {
          const sampleVel = Math.max(1, Math.min(127, Math.round(scaledVel * Number(this.samplesMasterVol ?? 1.0))));
          if (this.audio.playCustomSampleNote(note, durSec, sampleVel, bus, ch, bank, p)) {
            return true;
          }
        }
      }

      if (
        !slotAsset &&
        this.audio &&
        (this.audio.sf2Loaded || this.audio.defaultSf2 || this.audio.sf2Banks?.size > 0 || this.audio.sf2ByFileName?.size > 0) &&
        typeof this.audio.playChannelSf2Preset === "function"
      ) {
        const playedSf2 =
          this.audio.playChannelSf2Preset(ch, prog, note, durSec, scaledVel, bus, bank, p) ||
          (bank !== 0 ? this.audio.playChannelSf2Preset(ch, prog, note, durSec, scaledVel, bus, 0, p) : false);
        if (playedSf2) return true;
      }

      if (this.audio && typeof this.audio.playSynthInstrument === "function") {
        this.audio.playSynthInstrument(prog, note, durSec, scaledVel, bus, ch);
        return true;
      }
      return false;
    }

    _playRightHandNote(midiNote, velocity = 100) {
      if (!this.audio && !this.samples) return;
      const shifted = Math.max(21, Math.min(108, midiNote + this.transpose));
      const parts = [];
      if (this.partR1) parts.push({ part: "r1", prog: this.r1Program, ch: 1, vel: velocity });
      if (this.partR2) parts.push({ part: "r2", prog: this.r2Program, ch: 2, vel: Math.round(velocity * 0.78) });

      parts.forEach((p) => {
        this._playPartWithCustomOrEngine(p.part, p.ch, p.prog, shifted, 0.45, p.vel, "lead");

        if (this.harmonyEnabled && this.sty && typeof this.sty.getChordVoicing === "function") {
          const voicing = this.sty.getChordVoicing(this.sty.currentChord, shifted, 0);
          voicing.slice(1, 3).forEach((harmNote) => {
            if (harmNote !== shifted) {
              this._playPartWithCustomOrEngine(p.part, p.ch, p.prog, harmNote, 0.4, Math.round(p.vel * 0.65), "lead");
            }
          });
        }
      });
    }

    _playLeftHandNote(midiNote, velocity = 90) {
      if ((!this.audio && !this.samples) || !this.partLeft) return;
      const shifted = Math.max(21, Math.min(96, midiNote + this.transpose));
      this._playPartWithCustomOrEngine("left", 3, this.leftProgram, shifted, 0.45, velocity, "accompaniment");
    }

    onKeyDown(midiNote, velocity = 100) {
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext();
      }
      if (this.creator && this.creator.isOpen && this.creator.isRecordingLive) {
        this.creator.recordLiveMidiNote(midiNote, velocity);
      }

      const isLeft = this.acmpEnabled && midiNote < this.splitPointNote;
      if (isLeft) {
        this.heldLeftNotes.add(midiNote);
        this._playLeftHandNote(midiNote, velocity);
        this._handleLeftChordZoneChange();
      } else {
        this.heldRightNotes.add(midiNote);
        this._playRightHandNote(midiNote, velocity);
      }

      const keyEl = this.activeKeyElements.get(midiNote);
      if (keyEl) keyEl.classList.add("is-pressed");
    }

    onKeyUp(midiNote) {
      this.heldLeftNotes.delete(midiNote);
      this.heldRightNotes.delete(midiNote);
      const keyEl = this.activeKeyElements.get(midiNote);
      if (keyEl) keyEl.classList.remove("is-pressed");
      if (midiNote < this.splitPointNote) {
        this._handleLeftChordZoneChange();
      }
    }

    _buildKeyboard61() {
      const container = document.getElementById("keyboard");
      if (!container) return;
      container.innerHTML = "";
      this.activeKeyElements.clear();

      const startNote = 36;
      const endNote = 96;
      const blackSemis = new Set([1, 3, 6, 8, 10]);

      for (let n = startNote; n <= endNote; n++) {
        const semi = n % 12;
        const isBlack = blackSemis.has(semi);
        const key = document.createElement("button");
        key.type = "button";
        key.dataset.note = String(n);
        key.className = isBlack ? "key-black" : "key-white";
        if (n === this.splitPointNote) {
          key.classList.add("is-split");
        }

        key.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          key.setPointerCapture(e.pointerId);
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
      const btnStartStop = document.getElementById("btnStartStop");
      if (btnStartStop) {
        btnStartStop.addEventListener("click", () => this.toggleStartStop());
      }

      const inputTempo = document.getElementById("inputTempo");
      const btnTempoDown = document.getElementById("btnTempoDown");
      const btnTempoUp = document.getElementById("btnTempoUp");
      const btnTransportBpmDown = document.getElementById("btnTransportBpmDown");
      const btnTransportBpmUp = document.getElementById("btnTransportBpmUp");

      const applyTempo = (val) => {
        const bpm = Math.max(40, Math.min(280, Math.round(Number(val) || 150)));
        if (this.sty) {
          this.sty.tempo = bpm;
          if (typeof this.sty.saveDraftToStorage === "function") this.sty.saveDraftToStorage();
        }
        if (this.audio && typeof this.audio.setTempo === "function") this.audio.setTempo(bpm);
        this.refreshAllUI();
      };

      if (inputTempo) inputTempo.addEventListener("change", () => applyTempo(inputTempo.value));
      if (btnTempoDown) btnTempoDown.addEventListener("click", () => applyTempo((this.sty?.tempo || 150) - 1));
      if (btnTempoUp) btnTempoUp.addEventListener("click", () => applyTempo((this.sty?.tempo || 150) + 1));
      if (btnTransportBpmDown) btnTransportBpmDown.addEventListener("click", () => applyTempo((this.sty?.tempo || 150) - 1));
      if (btnTransportBpmUp) btnTransportBpmUp.addEventListener("click", () => applyTempo((this.sty?.tempo || 150) + 1));

      const btnTransDown = document.getElementById("btnTransDown");
      const btnTransUp = document.getElementById("btnTransUp");
      if (btnTransDown) {
        btnTransDown.addEventListener("click", () => {
          this.transpose = Math.max(-12, Math.min(12, this.transpose - 1));
          this.refreshAllUI();
        });
      }
      if (btnTransUp) {
        btnTransUp.addEventListener("click", () => {
          this.transpose = Math.max(-12, Math.min(12, this.transpose + 1));
          this.refreshAllUI();
        });
      }

      const masterVol = document.getElementById("masterVolume");
      if (masterVol) {
        masterVol.addEventListener("input", () => {
          this.setMasterVolumeValue(Number(masterVol.value));
        });
      }
    }

    _bindRightPanel() {
      const bindToggle = (id, partKey, getVal, setVal) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("click", () => {
          const next = !getVal();
          setVal(next);
          if (next && partKey) this.activePart = partKey;
          this.refreshAllUI();
        });
      };

      bindToggle("btnPartR1", "r1", () => this.partR1, (v) => { this.partR1 = v; });
      bindToggle("btnPartR2", "r2", () => this.partR2, (v) => { this.partR2 = v; });
      bindToggle("btnPartLeft", "left", () => this.partLeft, (v) => { this.partLeft = v; });
      bindToggle("btnLeftHold", null, () => this.leftHold, (v) => { this.leftHold = v; });
      bindToggle("btnHarmony", null, () => this.harmonyEnabled, (v) => { this.harmonyEnabled = v; });

      document.querySelectorAll(".ots-big-btn[data-ots]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.getAttribute("data-ots")) || 0;
          this._applyOtsSlot(idx, true);
        });
      });

      document.querySelectorAll(".chord-btn[data-chord]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sym = btn.getAttribute("data-chord") || "C";
          this.setChordSymbol(sym);
          if (this.syncStartEnabled && !this.isPlaying) {
            this.startPlayback(true);
          }
        });
      });
    }

    _applyOtsSlot(slotIdx, updateUi = true) {
      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      const bank = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const slotsList = Array.isArray(bankCfg.otsSlots) && bankCfg.otsSlots.length ? bankCfg.otsSlots : bank.slots;
      const clampedSlot = Math.max(0, Math.min(slotsList.length - 1, Number(slotIdx) || 0));
      this.otsSlotIndex = clampedSlot;
      this.activeOtsBank = this.otsBankIndex;
      this.activeOtsSlot = clampedSlot;

      const slot = slotsList[clampedSlot];
      if (slot) {
        this.r1Program = slot.r1Prog;
        this.r2Program = slot.r2Prog;
        this.leftProgram = slot.leftProg;
        this.harmonyEnabled = Boolean(slot.harmony);
      }

      if (bankCfg.assignments && typeof bankCfg.assignments === "object") {
        Object.entries(bankCfg.assignments).forEach(([k, v]) => {
          this.customOtsAssignments[k] = v;
        });
      }
      if (bankCfg.slotAssets && typeof bankCfg.slotAssets === "object") {
        Object.entries(bankCfg.slotAssets).forEach(([k, v]) => {
          this.otsSlotAssets[k] = v;
        });
      }

      if (updateUi) this.refreshAllUI();
    }

    _bindArrangerDeck() {
      const bindMode = (id, getVal, setVal) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("click", () => {
          setVal(!getVal());
          this.refreshAllUI();
        });
      };

      bindMode("btnAcmp", () => this.acmpEnabled, (v) => { this.acmpEnabled = v; });
      bindMode("btnAutoFill", () => this.autoFillEnabled, (v) => { this.autoFillEnabled = v; });
      bindMode("btnSyncStart", () => this.syncStartEnabled, (v) => { this.syncStartEnabled = v; });
      bindMode("btnSyncStop", () => this.syncStopEnabled, (v) => { this.syncStopEnabled = v; });

      document.querySelectorAll(".style-sec[data-section]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sec = btn.getAttribute("data-section");
          if (sec) this.triggerSection(sec);
        });
      });

      const btnStopAll = document.getElementById("btnPadStop");
      if (btnStopAll) {
        btnStopAll.addEventListener("click", () => {
          this.stopPlayback();
          this.heldLeftNotes.clear();
          this.heldRightNotes.clear();
          document.querySelectorAll(".keyboard-61 .is-pressed").forEach((el) => el.classList.remove("is-pressed"));
        });
      }
    }

    _bindTabs() {
      document.querySelectorAll(".tft-tab[data-tab]").forEach((tab) => {
        tab.addEventListener("click", () => {
          const t = tab.getAttribute("data-tab") || "main";
          this.activeTab = t;
          if (t === "creator") {
            this.closeVerticalMixer();
            this.openStyleCreatorSafely();
          } else if (t === "mixer") {
            this.openVerticalMixer();
          } else {
            const vmx = document.getElementById("psrVerticalMixerModal");
            if (vmx) vmx.style.display = "none";
          }
          this.refreshAllUI();
        });
      });
    }

    _renderTabDrawer(lcdScreen) {
      if (!lcdScreen) return;
      this._ensureEngineAndCreator();
      let drawer = document.getElementById("lcdTabDrawer");
      if (!drawer) {
        drawer = document.createElement("div");
        drawer.id = "lcdTabDrawer";
        drawer.style.cssText =
          "position:relative;z-index:3;background:rgba(4,16,30,0.97);border:1px solid #38bdf8;border-radius:8px;padding:8px;display:none;flex-direction:column;gap:8px;max-height:255px;overflow-y:auto;";
        lcdScreen.appendChild(drawer);
      }

      if (this.activeTab !== "mixer") {
        const vmx = document.getElementById("psrVerticalMixerModal");
        if (vmx) vmx.style.display = "none";
      }

      if (this.activeTab === "main" || this.activeTab === "creator" || this.activeTab === "mixer") {
        drawer.style.display = "none";
        drawer.innerHTML = "";
        return;
      }

      drawer.style.display = "flex";
      const headerHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid rgba(125,211,252,0.25);padding-bottom:4px;">
          <strong style="font-size:11px;color:#7dd3fc;">${this.activeTab.toUpperCase()}</strong>
          <button type="button" id="btnBackToMainTab" class="hw-btn small" style="padding:3px 8px;font-size:10px;">MAIN</button>
        </div>
      `;

      if (this.activeTab === "sounds") {
        const loadedSamples = [];
        if (Array.isArray(this.loadedSf2AndSamples)) {
          this.loadedSf2AndSamples.forEach((fname) => {
            loadedSamples.push({ id: fname, name: fname, isLoadedSample: true });
          });
        }
        if (this.samples?.assetRegistry) {
          this.samples.assetRegistry.forEach((v, k) => {
            const name = v?.fileName || k;
            if (!loadedSamples.some((x) => x.id === name || x.name === name)) {
              loadedSamples.push({ id: name, name, isLoadedSample: true });
            }
          });
        }
        if (this.samples?.customBuffers) {
          this.samples.customBuffers.forEach((_, k) => {
            if (!String(k).startsWith("ots_") && !loadedSamples.some((x) => x.id === k)) {
              loadedSamples.push({ id: k, name: String(k), isLoadedSample: true });
            }
          });
        }
        if (this.samples?.samples) {
          this.samples.samples.forEach((s) => {
            if (!s.isCustom) return;
            if (!loadedSamples.some((x) => x.id === s.id || x.name === s.name)) {
              loadedSamples.push({ id: s.id, name: s.name, midiNote: s.midiNote, channel: s.channel, isLoadedSample: true });
            }
          });
        }

        const quickVoices = getGmCatalog().slice(0, 24);
        const targetOtsLabel = `OTS ${this.otsSlotIndex + 1} (${this.activePart.toUpperCase()})`;

        const loadedHtml = loadedSamples.length
          ? loadedSamples.map((s) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);border-radius:5px;padding:3px 6px;font-size:10px;">
                <button type="button" data-play-sample="${encodeURIComponent(s.id)}" data-ch="${s.channel || 10}" data-note="${s.midiNote || 60}" style="background:none;border:none;color:#a7f3d0;text-align:left;cursor:pointer;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">▶ ${s.name}</button>
                <button type="button" data-assign-sample="${encodeURIComponent(s.id)}" data-sname="${encodeURIComponent(s.name)}" class="hw-btn small active" style="padding:1px 6px;font-size:9px;">→ ${targetOtsLabel}</button>
              </div>
            `).join("")
          : `<div style="font-size:10px;color:#94a3b8;">Sin samples cargados aún (cárgalos en FILES).</div>`;

        const voicesHtml = quickVoices.map((v) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(15,23,42,0.75);border:1px solid rgba(148,163,184,0.2);border-radius:5px;padding:2px 5px;font-size:10px;">
            <button type="button" data-audition-prog="${v.prog}" style="background:none;border:none;color:#e2e8f0;text-align:left;cursor:pointer;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${v.prog} • ${v.name}</button>
            <button type="button" data-assign-prog="${v.prog}" data-vname="${encodeURIComponent(v.name)}" class="hw-btn small" style="padding:1px 5px;font-size:9px;">OTS ${this.otsSlotIndex + 1}</button>
          </div>
        `).join("");

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:10px;">
            <div style="display:flex;gap:4px;">
              <button type="button" id="sndPartR1" class="hw-btn small ${this.activePart === "r1" ? "active" : ""}">R1</button>
              <button type="button" id="sndPartR2" class="hw-btn small ${this.activePart === "r2" ? "active" : ""}">R2</button>
              <button type="button" id="sndPartLeft" class="hw-btn small ${this.activePart === "left" ? "active" : ""}">LEFT</button>
            </div>
            <div style="display:flex;gap:3px;">
              ${[0, 1, 2, 3].map((idx) => `<button type="button" data-sel-ots="${idx}" class="hw-btn small ${this.otsSlotIndex === idx ? "active" : ""}" style="padding:2px 5px;font-size:9px;">OTS${idx + 1}</button>`).join("")}
            </div>
          </div>
          <div style="font-size:10px;color:#34d399;font-weight:600;">SAMPLES / SF2 CARGADOS</div>
          <div style="display:flex;flex-direction:column;gap:3px;">${loadedHtml}</div>
          <div style="font-size:10px;color:#7dd3fc;font-weight:600;">ACCESO RÁPIDO SONIDOS → ${targetOtsLabel}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px;">${voicesHtml}</div>
          ${this.lastOtsStatus ? `<div style="font-size:10px;color:#4ade80;">${this.lastOtsStatus}</div>` : ""}
        `;

        drawer.querySelector("#sndPartR1")?.addEventListener("click", () => { this.activePart = "r1"; this.refreshAllUI(); });
        drawer.querySelector("#sndPartR2")?.addEventListener("click", () => { this.activePart = "r2"; this.refreshAllUI(); });
        drawer.querySelector("#sndPartLeft")?.addEventListener("click", () => { this.activePart = "left"; this.refreshAllUI(); });

        drawer.querySelectorAll("[data-sel-ots]").forEach((btn) => {
          btn.addEventListener("click", () => {
            this._applyOtsSlot(Number(btn.getAttribute("data-sel-ots")) || 0, true);
          });
        });

        drawer.querySelectorAll("[data-play-sample]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const sid = decodeURIComponent(btn.getAttribute("data-play-sample") || "");
            const ch = Number(btn.getAttribute("data-ch")) || 10;
            const note = Number(btn.getAttribute("data-note")) || 60;
            if (this.audio?.sf2ByFileName?.has(sid)) {
              this._playSpecificSf2Entry(this.audio.sf2ByFileName.get(sid), this.r1Program, note, 0.45, 100, "lead", ch);
              return;
            }
            if (this.samples?.playSample) {
              const ok = this.samples.playSample(sid, 100, ch);
              if (!ok && this.audio?.playDrum) this.audio.playDrum(note, 100);
            }
          });
        });

        drawer.querySelectorAll("[data-assign-sample]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const sid = decodeURIComponent(btn.getAttribute("data-assign-sample") || "");
            const sname = decodeURIComponent(btn.getAttribute("data-sname") || sid);
            this.assignVoiceOrSampleToOts(this.otsSlotIndex, { id: sid, name: sname });
          });
        });

        drawer.querySelectorAll("[data-audition-prog]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const prog = Number(btn.getAttribute("data-audition-prog")) || 0;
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
          });
        });

        drawer.querySelectorAll("[data-assign-prog]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const prog = Number(btn.getAttribute("data-assign-prog")) || 0;
            const vname = decodeURIComponent(btn.getAttribute("data-vname") || getVoiceName(prog));
            this.assignVoiceOrSampleToOts(this.otsSlotIndex, { prog, name: vname });
          });
        });
      } else if (this.activeTab === "files") {
        const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
        const curStyleName = this.sty?.styleName || bankCfg.styleName || "Estilo";
        const savedStylesList = this._getAllSavedStylesForView();

        const presetOptions = (this.sty?.library || [])
          .map((p) => `<option value="${p.id || p.key}" ${bankCfg.styleId === (p.id || p.key) ? "selected" : ""}>Preset: ${p.name}</option>`)
          .join("");
        const savedOptions = savedStylesList
          .map((s) => `<option value="${s.id}" ${bankCfg.styleId === s.id ? "selected" : ""}>Guardado: ${s.label || s.styleData?.styleName || s.id}</option>`)
          .join("");

        const filesList = [];
        if (Array.isArray(this.loadedSf2AndSamples)) {
          this.loadedSf2AndSamples.forEach((fname) => {
            if (fname && !filesList.includes(fname)) filesList.push(fname);
          });
        }
        if (this.samples?.assetRegistry) {
          this.samples.assetRegistry.forEach((v, k) => {
            const fname = v?.fileName || k;
            if (fname && !filesList.includes(fname)) filesList.push(fname);
          });
        }
        if (this.bankRawFiles[this.otsBankIndex]) {
          Object.keys(this.bankRawFiles[this.otsBankIndex]).forEach((fname) => {
            if (fname && !filesList.includes(fname)) filesList.push(fname);
          });
        }

        const stagedHtml = this.stagedSample
          ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:rgba(56,189,248,0.14);border:1px solid #38bdf8;border-radius:6px;padding:4px 6px;font-size:10px;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e0f2fe;">
                Sample: <strong>${this.stagedSample.name}</strong>
              </span>
              <div style="display:flex;gap:4px;">
                <button type="button" id="btnEditStagedSample" class="hw-btn small" style="padding:2px 6px;font-size:9px;">Editar</button>
                <button type="button" id="btnAssignStagedToOts" class="hw-btn small active" style="padding:2px 6px;font-size:9px;">Asignar OTS ${this.otsSlotIndex + 1}</button>
              </div>
            </div>
          `
          : "";

        const savedStylesHtml = savedStylesList.length
          ? savedStylesList.map((st) => {
              const isCurrent = bankCfg.styleId === st.id;
              return `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;background:rgba(14,165,233,0.12);border:1px solid rgba(125,211,252,0.3);padding:3px 6px;border-radius:4px;">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#bae6fd;">
                    <strong>STYLE:</strong> ${st.label}${isCurrent ? " • ACTIVO" : ""}
                  </span>
                  <div style="display:flex;gap:4px;">
                    <button type="button" data-load-style="${encodeURIComponent(st.id)}" class="hw-btn small active" style="padding:1px 6px;font-size:9px;">Cargar</button>
                    <button type="button" data-del-style="${encodeURIComponent(st.id)}" class="hw-btn small" style="padding:1px 6px;font-size:9px;color:#fca5a5;">Borrar</button>
                  </div>
                </div>
              `;
            }).join("")
          : `<div style="font-size:10px;color:#94a3b8;">No hay styles creados o cargados aún.</div>`;

        const filesRowsHtml = filesList.length
          ? filesList.map((fname) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;background:rgba(15,23,42,0.7);padding:3px 6px;border-radius:4px;">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;">${fname}</span>
                <div style="display:flex;gap:4px;">
                  <button type="button" data-assign-file="${encodeURIComponent(fname)}" class="hw-btn small active" style="padding:1px 6px;font-size:9px;">→ OTS ${this.otsSlotIndex + 1}</button>
                  <button type="button" data-del-file="${encodeURIComponent(fname)}" class="hw-btn small" style="padding:1px 6px;font-size:9px;color:#fca5a5;">Borrar</button>
                </div>
              </div>
            `).join("")
          : `<div style="font-size:10px;color:#94a3b8;">No hay archivos SF2/WAV cargados.</div>`;

        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;font-size:10px;">
            <input type="text" id="inputRenameBank" value="${bankCfg.name}" placeholder="Nombre del bank" style="flex:1;min-width:95px;background:#081322;color:#f1f5f9;border:1px solid #38bdf8;border-radius:5px;padding:3px 6px;font-size:10px;" />
            <button type="button" id="btnRenameBank" class="hw-btn small" style="padding:2px 6px;">Renombrar</button>
            <button type="button" id="btnOpenEditorInFiles" class="hw-btn small active" style="padding:2px 7px;">Sample Editor</button>
          </div>
          <div style="display:flex;gap:4px;align-items:center;font-size:10px;">
            <span style="color:#7dd3fc;">OTS:</span>
            ${[0, 1, 2, 3].map((idx) => `<button type="button" data-files-ots="${idx}" class="hw-btn small ${this.otsSlotIndex === idx ? "active" : ""}" style="padding:2px 6px;">OTS ${idx + 1}</button>`).join("")}
            <select id="selectBankStyle" style="flex:1;background:#081322;color:#f1f5f9;border:1px solid #38bdf8;border-radius:5px;padding:2px;font-size:10px;">
              <option value="">Style: ${curStyleName}</option>
              ${presetOptions}
              ${savedOptions}
            </select>
          </div>
          ${stagedHtml}
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" id="btnSaveBank" class="hw-btn small active" style="padding:2px 7px;">Guardar en Bank</button>
            <button type="button" id="btnExportBankFile" class="hw-btn small" style="padding:2px 7px;">Respaldar en Dispositivo</button>
            <label class="hw-btn small" style="cursor:pointer;padding:2px 7px;">
              Cargar File (SF2/WAV)
              <input type="file" id="inputLoadMediaFile" accept="*/*" style="display:none;" />
            </label>
            <label class="hw-btn small" style="cursor:pointer;padding:2px 7px;">
              Cargar Respaldo
              <input type="file" id="inputLoadStyleBackup" accept="*/*" style="display:none;" />
            </label>
          </div>
          <div style="font-size:10px;color:#7dd3fc;font-weight:700;">STYLES CREADOS / CARGADOS</div>
          <div style="display:flex;flex-direction:column;gap:3px;">${savedStylesHtml}</div>
          <div style="font-size:10px;color:#34d399;font-weight:700;">ARCHIVOS SF2 / SAMPLES</div>
          <div style="display:flex;flex-direction:column;gap:3px;">${filesRowsHtml}</div>
          ${this.lastOtsStatus ? `<div style="font-size:10px;color:#4ade80;">${this.lastOtsStatus}</div>` : ""}
        `;

        drawer.querySelector("#btnRenameBank")?.addEventListener("click", () => {
          const val = drawer.querySelector("#inputRenameBank")?.value || "";
          this.setOtsBankName(this.otsBankIndex, val);
        });

        drawer.querySelector("#btnOpenEditorInFiles")?.addEventListener("click", () => {
          this.openSampleEditor(this.activePart);
        });

        drawer.querySelector("#btnEditStagedSample")?.addEventListener("click", () => {
          this.openSampleEditor(this.stagedSample?.part || this.activePart);
        });

        drawer.querySelector("#btnAssignStagedToOts")?.addEventListener("click", () => {
          if (!this.stagedSample) return;
          this.assignVoiceOrSampleToOts(this.otsSlotIndex, {
            id: this.stagedSample.name,
            name: this.stagedSample.name
          });
          this.lastOtsStatus = `"${this.stagedSample.name}" asignado a OTS ${this.otsSlotIndex + 1}`;
          this.refreshAllUI();
        });

        drawer.querySelectorAll("[data-files-ots]").forEach((btn) => {
          btn.addEventListener("click", () => {
            this._applyOtsSlot(Number(btn.getAttribute("data-files-ots")) || 0, true);
          });
        });

        drawer.querySelector("#selectBankStyle")?.addEventListener("change", (ev) => {
          this.assignStyleToOtsBank(this.otsBankIndex, ev.target.value, true);
        });

        drawer.querySelector("#btnSaveBank")?.addEventListener("click", () => {
          this.saveBank(this.otsBankIndex);
        });

        drawer.querySelectorAll("[data-load-style]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const sid = decodeURIComponent(btn.getAttribute("data-load-style") || "");
            if (sid) this.loadSavedStyleById(sid);
          });
        });

        drawer.querySelectorAll("[data-del-style]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const sid = decodeURIComponent(btn.getAttribute("data-del-style") || "");
            if (sid) this.deleteSavedStyleById(sid);
          });
        });

        drawer.querySelector("#inputLoadStyleBackup")?.addEventListener("change", async (ev) => {
          const file = ev.target.files?.[0];
          ev.target.value = "";
          if (!file) return;
          await this.importOtsBankBackup(file, this.otsBankIndex);
        });

        drawer.querySelector("#inputLoadMediaFile")?.addEventListener("change", async (ev) => {
          const file = ev.target.files?.[0];
          ev.target.value = "";
          if (!file) return;

          if (!this._isValidMediaFile(file)) {
            this.lastOtsStatus = `Formato no soportado (${file.name}). Usa .sf2, .wav, .mp3 o .ogg.`;
            this.refreshAllUI();
            return;
          }

          if (!Array.isArray(this.loadedSf2AndSamples)) this.loadedSf2AndSamples = [];
          if (!this.loadedSf2AndSamples.includes(file.name)) {
            this.loadedSf2AndSamples.push(file.name);
          }

          const b = Math.max(0, Number(this.otsBankIndex) || 0);
          const slot = Math.max(0, Math.min(3, Number(this.otsSlotIndex) || 0));
          const part = String(this.activePart || "r1").toLowerCase();

          let rawBuf = null;
          try {
            rawBuf = await file.arrayBuffer();
            await this._saveMediaFileToIdb(b, file.name, rawBuf, file.type || "application/octet-stream");
          } catch (_) {}

          this.stagedSample = {
            name: file.name,
            part,
            bank: b
          };

          if (/\.sf2$/i.test(file.name) && rawBuf && this.audio && typeof this.audio.loadSf2Buffer === "function") {
            await this.audio.loadSf2Buffer(rawBuf.slice(0), b, part, file.name);
          } else if (rawBuf && this.audio && typeof this.audio.loadAudioBuffer === "function") {
            const decoded = await this.audio.loadAudioBuffer(rawBuf.slice(0), b, part, file.name, true);
            if (decoded?.audioBuffer && this.samples?.customBuffers) {
              this.samples.customBuffers.set(file.name, decoded.audioBuffer);
            }
          }

          const prevSlot = this.otsSlotIndex;
          this.otsSlotIndex = slot;
          this.assignVoiceOrSampleToOts(slot, { id: file.name, name: file.name });
          this.otsSlotIndex = prevSlot;
          this.lastOtsStatus = `Cargado "${file.name}" en OTS ${slot + 1} (${part.toUpperCase()})`;
          this.refreshAllUI();
        });

        drawer.querySelector("#btnExportBankFile")?.addEventListener("click", () => this.exportOtsBankBackup(this.otsBankIndex));

        drawer.querySelectorAll("[data-assign-file]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const fname = decodeURIComponent(btn.getAttribute("data-assign-file") || "");
            if (!fname) return;
            this.assignVoiceOrSampleToOts(this.otsSlotIndex, { id: fname, name: fname });
          });
        });

        drawer.querySelectorAll("[data-del-file]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const fname = decodeURIComponent(btn.getAttribute("data-del-file") || "");
            this.deleteLoadedFileOrAsset(fname);
          });
        });
      } else if (this.activeTab === "latency") {
        const sr = this.audio?.ctx?.sampleRate ? `${this.audio.ctx.sampleRate} Hz` : "Auto";
        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#bae6fd;">
            <span>BUFFER HINT: <strong id="lblLatHint">${this.latencyHintMs} ms</strong></span>
            <input type="range" id="latSlider" min="4" max="64" step="2" value="${this.latencyHintMs}" style="width:120px;touch-action:none;" />
          </div>
          <div style="font-size:10px;color:#7dd3fc;">Audio SR: ${sr} • Split MIDI: ${this.splitPointNote}</div>
        `;
        drawer.querySelector("#latSlider")?.addEventListener("input", (ev) => {
          this.latencyHintMs = Number(ev.target.value) || 12;
          const lbl = drawer.querySelector("#lblLatHint");
          if (lbl) lbl.textContent = `${this.latencyHintMs} ms`;
        });
      }

      drawer.querySelector("#btnBackToMainTab")?.addEventListener("click", () => {
        this.activeTab = "main";
        this.refreshAllUI();
      });
    }

    _bindJoystick() {
      const pad = document.getElementById("joystickPad");
      const stick = document.getElementById("joystickStick");
      if (!pad || !stick) return;

      let dragging = false;
      const updateStick = (clientX, clientY) => {
        const rect = pad.getBoundingClientRect();
        const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
        const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height) * 2 - 1));
        stick.style.transform = `translate(${nx * 20}px, ${ny * 20}px)`;
        if (this.audio) {
          if (typeof this.audio.setPitchBend === "function") this.audio.setPitchBend(nx * 2);
          if (typeof this.audio.setModulation === "function") this.audio.setModulation(Math.max(0, -ny));
        }
      };

      const resetStick = () => {
        dragging = false;
        stick.style.transform = "translate(0px, 0px)";
        if (this.audio) {
          if (typeof this.audio.setPitchBend === "function") this.audio.setPitchBend(0);
          if (typeof this.audio.setModulation === "function") this.audio.setModulation(0);
        }
      };

      pad.addEventListener("pointerdown", (e) => {
        dragging = true;
        pad.setPointerCapture(e.pointerId);
        updateStick(e.clientX, e.clientY);
      });
      pad.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        updateStick(e.clientX, e.clientY);
      });
      pad.addEventListener("pointerup", resetStick);
      pad.addEventListener("pointercancel", resetStick);
    }

    _initMIDI() {
      if (!navigator.requestMIDIAccess) return;
      navigator.requestMIDIAccess().then((access) => {
        this._midiAccess = access;
        const attachInputs = () => {
          access.inputs.forEach((input) => {
            input.onmidimessage = (msg) => this._handleMidiMessage(msg.data);
          });
        };
        attachInputs();
        access.onstatechange = attachInputs;
      }).catch(() => {});
    }

    _handleMidiMessage(data) {
      if (!data || data.length < 2) return;
      const status = data[0] & 0xf0;
      const d1 = data[1];
      const d2 = data[2] || 0;
      if (status === 0x90 && d2 > 0) {
        this.onKeyDown(d1, d2);
      } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
        this.onKeyUp(d1);
      } else if (status === 0xe0 && this.audio && typeof this.audio.setPitchBend === "function") {
        const bend = ((d2 << 7) + d1 - 8192) / 8192;
        this.audio.setPitchBend(bend * 2);
      } else if (status === 0xb0 && d1 === 1 && this.audio && typeof this.audio.setModulation === "function") {
        this.audio.setModulation(d2 / 127);
      }
    }

    _getOtsSlotSummary(slotIdx) {
      const bank = Number(this.activeOtsBank ?? this.otsBankIndex ?? 0) || 0;
      const part = this.activePart || (this.partR1 ? "r1" : (this.partLeft ? "left" : "r1"));
      const customKey = `${bank}:${slotIdx}:${part}`;
      if (this.customOtsAssignments && this.customOtsAssignments[customKey]) {
        return this.customOtsAssignments[customKey];
      }
      if (this.otsSlotAssets && this.otsSlotAssets[customKey]?.name) {
        return this.otsSlotAssets[customKey].name;
      }

      if (this.samples && typeof this.samples.getOtsPartConfig === "function") {
        const partCfg = this.samples.getOtsPartConfig(part);
        if (partCfg && partCfg.fileName) {
          return partCfg.fileName;
        }
      }

      if (this.audio && typeof this.audio.getSampleEntry === "function") {
        const entry = this.audio.getSampleEntry(bank, part);
        if (entry) {
          return entry.name || entry.label || "Sample cargado";
        }
      }

      const bankObj = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const slotCfg = bankObj?.slots?.[slotIdx];
      if (slotCfg) {
        return getVoiceName(slotCfg.r1Prog);
      }
      return "Vacío";
    }

    refreshAllUI() {
      const styleName = this.sty?.styleName || "Polka Paraguaya";
      const section = this.sty?.currentSection || "MAIN A";
      const bars = this._getCurrentSectionBars();
      const chord = this.sty?.currentChord || "C";
      const tempo = Number(this.sty?.tempo) || 150;
      const timeSig = this.sty?.timeSignature || "2/4";

      const elStyle = document.getElementById("lcdStyleName");
      const elSecBadge = document.getElementById("lcdSectionBadge");
      const elChord = document.getElementById("chordDisplay");
      const elTempo = document.getElementById("inputTempo");
      const elTransportBpmLcd = document.getElementById("transportBpmLcd");
      const elTrans = document.getElementById("transposeText");
      const elBtnStart = document.getElementById("btnStartStop");
      const elBankNameDisplay = document.getElementById("lcdBankNameDisplay");
      const elBankSelectorCaption = document.getElementById("bankSelectorCaption");
      const elOtsGrid = document.getElementById("lcdOtsSamplesGrid");
      const elRunState = document.getElementById("lcdRunState");
      const elMetaTempo = document.getElementById("lcdMetaTempo");
      const elMetaAcmp = document.getElementById("lcdMetaAcmp");
      const elMetaTrans = document.getElementById("lcdMetaTrans");

      if (elStyle) elStyle.textContent = styleName;
      if (elSecBadge) elSecBadge.textContent = `${section} (${bars}B)`;
      if (elChord) elChord.textContent = chord;
      if (elTempo && document.activeElement !== elTempo) elTempo.value = String(tempo);
      if (elTransportBpmLcd) elTransportBpmLcd.textContent = String(tempo);
      const transText = this.transpose > 0 ? `+${this.transpose}` : String(this.transpose);
      if (elTrans) elTrans.textContent = transText;
      if (elBtnStart) {
        elBtnStart.classList.toggle("active", this.isPlaying);
        elBtnStart.textContent = this.isPlaying ? "STOP" : "START / STOP";
      }
      if (elRunState) {
        elRunState.textContent = this.isPlaying ? "PLAYING" : "STOP";
        elRunState.classList.toggle("playing", this.isPlaying);
      }
      if (elMetaTempo) elMetaTempo.textContent = `${tempo} BPM • ${timeSig}`;
      if (elMetaAcmp) elMetaAcmp.textContent = `ACMP: ${this.acmpEnabled ? "ON" : "OFF"}`;
      if (elMetaTrans) elMetaTrans.textContent = `TR: ${transText}`;

      this._syncConsoleVolumeUI(this.masterVolumeValue);

      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      const bankDisplay = bankCfg.name || (OTS_BANKS[this.otsBankIndex]?.name) || `Bank ${this.otsBankIndex + 1}`;
      if (elBankNameDisplay) elBankNameDisplay.textContent = bankDisplay;
      if (elBankSelectorCaption) elBankSelectorCaption.textContent = bankDisplay;

      if (elOtsGrid) {
        elOtsGrid.innerHTML = [0, 1, 2, 3].map((idx) => {
          const sampleLabel = this._getOtsSlotSummary(idx);
          return `<div class="lcd-ots-item"><strong>OTS ${idx + 1}:</strong> ${sampleLabel}</div>`;
        }).join("");
      }

      document.querySelectorAll(".ots-big-btn[data-ots]").forEach((btn) => {
        const idx = Number(btn.getAttribute("data-ots"));
        btn.classList.toggle("active", idx === this.otsSlotIndex);
      });

      document.querySelectorAll(".style-sec[data-section]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-section") === section);
      });

      const rootOnly = chord.replace(/[^A-G#b]/g, "").slice(0, 2);
      document.querySelectorAll(".chord-btn[data-chord]").forEach((btn) => {
        const c = btn.getAttribute("data-chord");
        btn.classList.toggle("active", c === chord || c === rootOnly);
      });

      const setActiveState = (id, flag) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle("active", Boolean(flag));
      };
      setActiveState("btnPartR1", this.partR1 && !this.partMuted?.r1);
      setActiveState("btnPartR2", this.partR2 && !this.partMuted?.r2);
      setActiveState("btnPartLeft", this.partLeft && !this.partMuted?.left);
      setActiveState("btnLeftHold", this.leftHold);
      setActiveState("btnHarmony", this.harmonyEnabled);
      setActiveState("btnAcmp", this.acmpEnabled);
      setActiveState("btnAutoFill", this.autoFillEnabled);
      setActiveState("btnSyncStart", this.syncStartEnabled);
      setActiveState("btnSyncStop", this.syncStopEnabled);

      document.querySelectorAll(".tft-tab[data-tab]").forEach((t) => {
        t.classList.toggle("active", t.getAttribute("data-tab") === this.activeTab);
      });

      this._renderTabDrawer(document.getElementById("lcdScreen"));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.psrApp = new PSRWorkstationApp();
  });
})();
