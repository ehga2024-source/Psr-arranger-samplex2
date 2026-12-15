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

  class PSRWorkstationApp {
    constructor() {
      this.audio = null;
      this.sty = null;
      this.creator = null;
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
      this.otsBankConfigs = {};
      this.lastOtsStatus = "";

      this.stepIndex = 0;
      this._stepAccumulatorMs = 0;
      this._lastRafTime = 0;
      this._rafId = null;

      this.heldLeftNotes = new Set();
      this.heldRightNotes = new Set();
      this.activeKeyElements = new Map();

      this._tapTimes = [];
      this._midiAccess = null;
      this._isRecordingMix = false;
      this._lastRecordedBlob = null;

      this._loadPersistedBankConfigs();
      this._ensureEngineAndCreator();
      this._init();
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
            onChange: () => this.refreshAllUI(),
            onTogglePlay: () => this.toggleStartStop(),
            isPlayingGetter: () => this.isPlaying
          });
        } else if (this.creator && this.sty && !this.creator.sty) {
          this.creator.sty = this.sty;
          this.creator.audio = this.audio;
        }
      } catch (err) {
        this._lastInitError = err?.message || String(err);
      }

      try {
        if (!this.sampleEditor && window.KorgSampleEditor) {
          this.sampleEditor = new window.KorgSampleEditor(this);
        }
      } catch (_) {}

      return Boolean(this.sty && this.creator);
    }

    _hideElement(node) {
      if (!node || !(node instanceof Element)) return;
      node.hidden = true;
      node.style.display = "none";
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
        ".sample-editor-overlay",
        ".sample-editor-modal",
        ".korg-sample-editor",
        ".korg-editor-overlay"
      ];
      document.querySelectorAll(selectors.join(",")).forEach((el) => this._hideElement(el));
    }

    openStyleCreatorSafely() {
      this._ensureEngineAndCreator();
      if (this.creator && typeof this.creator.open === "function") {
        this.creator.sty = this.sty;
        this.creator.audio = this.audio;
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
          styleData: null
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
      }
      this._persistBankConfigs();
      this.refreshAllUI();
    }

    stepBank(delta) {
      const total = Math.max(OTS_BANKS.length, Object.keys(this.otsBankConfigs || {}).length, 2);
      const nextIdx = (this.otsBankIndex + (Number(delta) || 0) + total) % total;
      this.otsBankIndex = nextIdx;
      this.activeOtsBank = nextIdx;
      this._applyOtsSlot(this.otsSlotIndex, true);
    }

    _snapshotCurrentStyle() {
      if (!this.sty) return null;
      return {
        styleName: this.sty.styleName || "Estilo",
        tempo: Number(this.sty.tempo) || 128,
        timeSignature: this.sty.timeSignature || "2/4",
        currentSection: this.sty.currentSection || "MAIN A",
        currentChord: this.sty.currentChord || "C",
        channelPrograms: this.sty.channelPrograms ? JSON.parse(JSON.stringify(this.sty.channelPrograms)) : {},
        channelBanks: this.sty.channelBanks ? JSON.parse(JSON.stringify(this.sty.channelBanks)) : {},
        patterns: this.sty.patterns ? JSON.parse(JSON.stringify(this.sty.patterns)) : {},
        sectionBars: this.sty.sectionBars ? JSON.parse(JSON.stringify(this.sty.sectionBars)) : {}
      };
    }

    _applyStyleSnapshot(snapshot, fallbackStyleId = null) {
      if (!this.sty) return;
      if (fallbackStyleId && typeof this.sty.selectLibraryStyle === "function") {
        const foundPreset = (this.sty.library || []).find((p) => p.id === fallbackStyleId);
        if (foundPreset) {
          this.sty.selectLibraryStyle(foundPreset.id, this.audio);
        }
      }
      if (snapshot && typeof snapshot === "object") {
        if (snapshot.styleName) this.sty.styleName = snapshot.styleName;
        if (snapshot.tempo) {
          this.sty.tempo = Number(snapshot.tempo) || 128;
          if (this.audio && typeof this.audio.setTempo === "function") {
            this.audio.setTempo(this.sty.tempo);
          }
        }
        if (snapshot.timeSignature) this.sty.timeSignature = snapshot.timeSignature;
        if (snapshot.currentChord) this.sty.currentChord = snapshot.currentChord;
        if (snapshot.channelPrograms) this.sty.channelPrograms = JSON.parse(JSON.stringify(snapshot.channelPrograms));
        if (snapshot.channelBanks) this.sty.channelBanks = JSON.parse(JSON.stringify(snapshot.channelBanks));
        if (snapshot.patterns) this.sty.patterns = JSON.parse(JSON.stringify(snapshot.patterns));
        if (snapshot.sectionBars) this.sty.sectionBars = JSON.parse(JSON.stringify(snapshot.sectionBars));
        if (snapshot.currentSection && typeof this.sty.setSection === "function") {
          this.sty.setSection(snapshot.currentSection, this.audio);
        }
        if (typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
      }
    }

    assignStyleToOtsBank(bankIdx, styleRefId, applyImmediately = true) {
      const cfg = this._getOtsBankConfig(bankIdx);
      const lib = this.sty?.library || [];
      const saved = this.creator?.savedStyles || [];

      const preset = lib.find((p) => p.id === styleRefId);
      const customSaved = saved.find((s) => s.id === styleRefId);

      if (preset) {
        if (applyImmediately && typeof this.sty.selectLibraryStyle === "function") {
          this.sty.selectLibraryStyle(preset.id, this.audio);
        }
        cfg.styleId = preset.id;
        cfg.styleName = preset.name;
        cfg.styleData = this._snapshotCurrentStyle();
      } else if (customSaved) {
        cfg.styleId = customSaved.id;
        cfg.styleName = customSaved.label || customSaved.styleData?.styleName || "Estilo Guardado";
        cfg.styleData = JSON.parse(JSON.stringify(customSaved.styleData || {}));
        if (applyImmediately) {
          this._applyStyleSnapshot(cfg.styleData, null);
        }
      } else {
        cfg.styleId = null;
        cfg.styleName = this.sty?.styleName || "Estilo Actual";
        cfg.styleData = this._snapshotCurrentStyle();
      }

      this._persistBankConfigs();
      this.lastOtsStatus = `Bank ${bankIdx + 1} -> Style: ${cfg.styleName}`;
      this.refreshAllUI();
    }

    exportOtsBankBackup(bankIdx = this.otsBankIndex) {
      const b = Math.max(0, Number(bankIdx) || 0);
      const cfg = this._getOtsBankConfig(b);
      const media = this.audio && typeof this.audio.exportBankMedia === "function"
        ? this.audio.exportBankMedia(b)
        : { sf2Entries: [], sampleEntries: [] };

      const bankAssignments = {};
      Object.entries(this.customOtsAssignments || {}).forEach(([k, v]) => {
        if (k.startsWith(`${b}:`)) bankAssignments[k] = v;
      });

      const payload = {
        format: "psr-ots-bank-backup-v1",
        exportedAt: new Date().toISOString(),
        bankIndex: b,
        bankName: cfg.name,
        styleId: cfg.styleId,
        styleName: cfg.styleName,
        styleData: cfg.styleData || this._snapshotCurrentStyle(),
        assignments: bankAssignments,
        media
      };

      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      const safeName = (cfg.name || `bank_${b + 1}`).replace(/[^\w\-]+/g, "_");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName}.otsbank.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async importOtsBankBackup(file, targetBankIdx = this.otsBankIndex) {
      if (!file) return false;
      this._ensureEngineAndCreator();
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || typeof data !== "object") return false;

      const b = Math.max(0, Number(targetBankIdx ?? data.bankIndex ?? 0) || 0);
      const cfg = this._getOtsBankConfig(b);

      if (data.bankName) {
        cfg.name = String(data.bankName).trim();
        if (OTS_BANKS[b]) OTS_BANKS[b].name = cfg.name;
      }

      if (data.media && this.audio && typeof this.audio.importBankMedia === "function") {
        await this.audio.importBankMedia(b, data.media);
      }

      if (data.assignments && typeof data.assignments === "object") {
        if (!this.customOtsAssignments) this.customOtsAssignments = {};
        Object.entries(data.assignments).forEach(([k, v]) => {
          this.customOtsAssignments[k] = v;
        });
      }

      if (data.styleData || data.styleId) {
        cfg.styleId = data.styleId || null;
        cfg.styleName = data.styleName || data.styleData?.styleName || "Style Respaldado";
        cfg.styleData = data.styleData || null;
        this._applyStyleSnapshot(cfg.styleData, cfg.styleId);
      }

      this.otsBankIndex = b;
      this.activeOtsBank = b;
      this._persistBankConfigs();
      this.lastOtsStatus = `Respaldo cargado: ${cfg.name}`;
      this.refreshAllUI();
      if (this.creator && this.creator.isOpen) this.creator.render();
      return true;
    }

    _persistBankConfigs() {
      try {
        const lightweight = {};
        Object.entries(this.otsBankConfigs || {}).forEach(([k, v]) => {
          lightweight[k] = {
            bank: v.bank,
            name: v.name,
            styleId: v.styleId,
            styleName: v.styleName,
            styleData: v.styleData
          };
        });
        localStorage.setItem("psr_ots_bank_configs_v1", JSON.stringify(lightweight));
      } catch (_) {}
    }

    _loadPersistedBankConfigs() {
      try {
        const raw = localStorage.getItem("psr_ots_bank_configs_v1");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return;
        this.otsBankConfigs = parsed;
        Object.entries(parsed).forEach(([idxStr, cfg]) => {
          const idx = Number(idxStr);
          if (Number.isFinite(idx) && OTS_BANKS[idx] && cfg?.name) {
            OTS_BANKS[idx].name = cfg.name;
          }
        });
      } catch (_) {}
    }

    _init() {
      this._buildKeyboard61();
      this._bindTopBar();
      this._bindBankCrystalSwitch();
      this._bindRightPanel();
      this._bindArrangerDeck();
      this._bindTabs();
      this._bindEditorCloseHandlers();
      this._bindJoystick();
      this._initMIDI();
      this._applyOtsSlot(0, false);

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
        this._persistBankConfigs();
        if (this.sty && typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
        if (this.creator && typeof this.creator._saveFxState === "function") {
          this.creator._saveFxState();
        }
      });

      this.refreshAllUI();
      this._startLoop();
    }

    _bindEditorCloseHandlers() {
      document.addEventListener("click", (e) => {
        const el = e.target instanceof Element ? e.target : null;
        if (!el) return;
        const editorContainer = el.closest(
          "#sampleEditorOverlay, #korgSampleEditorModal, #korgSampleEditor, .sample-editor-overlay, .sample-editor-modal, .korg-sample-editor, .korg-editor-overlay"
        );
        if (!editorContainer) return;
        const closeBtn = el.closest("button, [role='button']");
        if (!closeBtn) return;
        const txt = (closeBtn.textContent || "").trim().toLowerCase();
        if (
          closeBtn.hasAttribute("data-close-editor") ||
          closeBtn.hasAttribute("data-close") ||
          closeBtn.classList.contains("modal-close") ||
          closeBtn.classList.contains("close-btn") ||
          closeBtn.classList.contains("editor-close") ||
          txt === "×" ||
          txt === "✕" ||
          txt === "x" ||
          txt === "cerrar" ||
          txt === "close"
        ) {
          this.closeSampleEditorSafely();
        }
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          this.closeSampleEditorSafely();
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
      const bpm = Number(this.sty?.tempo) || 128;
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
      const bpm = Number(this.sty?.tempo) || 128;
      const stepSec = 60 / bpm / 4;

      const fx = this.creator && typeof this.creator.getChannelFx === "function"
        ? this.creator.getChannelFx(channel)
        : { volume: 1.0, release: 0.12, cutTail: false };

      if (fx.volume <= 0.005) return;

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

      const effVel = Math.max(1, Math.min(127, Math.round(Number(velocity || 92) * (Number(fx.volume) || 1.0) * padVol)));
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
      const bank = this.sty?.channelBanks?.[channel] || null;
      const bus = isDrum ? "drums" : "accompaniment";

      if (!isDrum && channel === 11 && this.creator?.bassSynth && typeof this.creator.bassSynth.playNote === "function") {
        this.creator.bassSynth.playNote(note, durSec * (cutTail ? 0.75 : 1.08), velocity, prog);
        return;
      }

      if (!this.audio) return;

      if (isDrum) {
        if (typeof this.audio.playDrum === "function") {
          this.audio.playDrum(note, velocity);
          return;
        }
      } else if (this.audio.sf2Loaded && typeof this.audio.playChannelSf2Preset === "function") {
        const ok = this.audio.playChannelSf2Preset(channel, prog, note, durSec, velocity, bus, bank);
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
        }, Math.max(350, (60 / (Number(this.sty.tempo) || 128)) * 1000));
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

    _playPartWithCustomOrEngine(partName, ch, prog, note, durSec, vel, bus) {
      const bank = Number(this.activeOtsBank || 0) || 0;
      if (this.audio && typeof this.audio.getSampleEntry === "function" && typeof this.audio.playCustomSampleNote === "function") {
        const sampleEntry = this.audio.getSampleEntry(bank, partName);
        if (sampleEntry && this.audio.playCustomSampleNote(note, durSec, vel, bus, ch, bank, partName)) {
          return true;
        }
      }

      if (this.audio && this.audio.sf2Loaded && typeof this.audio.playChannelSf2Preset === "function") {
        const playedSf2 = this.audio.playChannelSf2Preset(ch, prog, note, durSec, vel, bus, bank, partName);
        if (playedSf2) return true;
      }

      if (this.audio && typeof this.audio.playSynthInstrument === "function") {
        this.audio.playSynthInstrument(prog, note, durSec, vel, bus, ch);
        return true;
      }
      return false;
    }

    _playRightHandNote(midiNote, velocity = 100) {
      if (!this.audio) return;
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
      if (!this.audio || !this.partLeft) return;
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

      const btnTap = document.getElementById("btnTapTempo");
      if (btnTap) {
        btnTap.addEventListener("click", () => {
          const now = performance.now();
          this._tapTimes = this._tapTimes.filter((t) => now - t < 2500);
          this._tapTimes.push(now);
          if (this._tapTimes.length >= 2) {
            let sum = 0;
            for (let i = 1; i < this._tapTimes.length; i++) {
              sum += this._tapTimes[i] - this._tapTimes[i - 1];
            }
            const avgMs = sum / (this._tapTimes.length - 1);
            const bpm = Math.max(40, Math.min(280, Math.round(60000 / avgMs)));
            if (this.sty) {
              this.sty.tempo = bpm;
              if (typeof this.sty.saveDraftToStorage === "function") this.sty.saveDraftToStorage();
            }
            if (this.audio && typeof this.audio.setTempo === "function") this.audio.setTempo(bpm);
            this.refreshAllUI();
          }
        });
      }

      const inputTempo = document.getElementById("inputTempo");
      const btnTempoDown = document.getElementById("btnTempoDown");
      const btnTempoUp = document.getElementById("btnTempoUp");
      const applyTempo = (val) => {
        const bpm = Math.max(40, Math.min(280, Math.round(Number(val) || 128)));
        if (this.sty) {
          this.sty.tempo = bpm;
          if (typeof this.sty.saveDraftToStorage === "function") this.sty.saveDraftToStorage();
        }
        if (this.audio && typeof this.audio.setTempo === "function") this.audio.setTempo(bpm);
        this.refreshAllUI();
      };
      if (inputTempo) inputTempo.addEventListener("change", () => applyTempo(inputTempo.value));
      if (btnTempoDown) btnTempoDown.addEventListener("click", () => applyTempo((this.sty?.tempo || 128) - 1));
      if (btnTempoUp) btnTempoUp.addEventListener("click", () => applyTempo((this.sty?.tempo || 128) + 1));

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
          const v = Number(masterVol.value);
          if (this.audio && typeof this.audio.setMasterVolume === "function") {
            this.audio.setMasterVolume(v);
          }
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
      const bank = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const clampedSlot = Math.max(0, Math.min(bank.slots.length - 1, Number(slotIdx) || 0));
      this.otsSlotIndex = clampedSlot;
      this.activeOtsBank = this.otsBankIndex;
      this.activeOtsSlot = clampedSlot;
      const slot = bank.slots[clampedSlot];
      if (slot) {
        this.r1Program = slot.r1Prog;
        this.r2Program = slot.r2Prog;
        this.leftProgram = slot.leftProg;
        this.harmonyEnabled = Boolean(slot.harmony);
      }

      const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
      if (bankCfg && (bankCfg.styleData || bankCfg.styleId)) {
        this._applyStyleSnapshot(bankCfg.styleData, bankCfg.styleId);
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
            this.openStyleCreatorSafely();
          }
          this.refreshAllUI();
        });
      });
    }

    _renderTabDrawer(lcdScreen) {
      if (!lcdScreen) return;
      let drawer = document.getElementById("lcdTabDrawer");
      if (!drawer) {
        drawer = document.createElement("div");
        drawer.id = "lcdTabDrawer";
        drawer.style.cssText =
          "position:relative;z-index:3;background:rgba(4,16,30,0.95);border:1px solid #38bdf8;border-radius:8px;padding:8px;display:none;flex-direction:column;gap:8px;";
        lcdScreen.appendChild(drawer);
      }

      if (this.activeTab === "main" || this.activeTab === "creator") {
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

      if (this.activeTab === "mixer") {
        const vol = document.getElementById("masterVolume")?.value ?? "0.85";
        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:11px;">
            <button type="button" id="mxR1" class="hw-btn small ${this.partR1 ? "active" : ""}">R1: ${this.partR1 ? "ON" : "OFF"}</button>
            <button type="button" id="mxR2" class="hw-btn small ${this.partR2 ? "active" : ""}">R2: ${this.partR2 ? "ON" : "OFF"}</button>
            <button type="button" id="mxLeft" class="hw-btn small ${this.partLeft ? "active" : ""}">LEFT: ${this.partLeft ? "ON" : "OFF"}</button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#bae6fd;">
            <span>MASTER VOL (${Math.round(Number(vol) * 100)}%)</span>
            <input type="range" id="mxMasterVol" min="0" max="1" step="0.02" value="${vol}" style="width:120px;" />
          </div>
        `;
        drawer.querySelector("#mxR1")?.addEventListener("click", () => { this.partR1 = !this.partR1; this.refreshAllUI(); });
        drawer.querySelector("#mxR2")?.addEventListener("click", () => { this.partR2 = !this.partR2; this.refreshAllUI(); });
        drawer.querySelector("#mxLeft")?.addEventListener("click", () => { this.partLeft = !this.partLeft; this.refreshAllUI(); });
        drawer.querySelector("#mxMasterVol")?.addEventListener("input", (ev) => {
          const v = Number(ev.target.value);
          const mainVol = document.getElementById("masterVolume");
          if (mainVol) mainVol.value = String(v);
          if (this.audio && typeof this.audio.setMasterVolume === "function") this.audio.setMasterVolume(v);
          this.refreshAllUI();
        });
      } else if (this.activeTab === "sounds") {
        const currentProg = this.activePart === "left" ? this.leftProgram : (this.activePart === "r2" ? this.r2Program : this.r1Program);
        const optionsHtml = VOICE_CATALOG.map(
          (v) => `<option value="${v.prog}" ${v.prog === currentProg ? "selected" : ""}>${v.prog} • ${v.name}</option>`
        ).join("");
        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;gap:6px;font-size:11px;">
            <button type="button" id="sndPartR1" class="hw-btn small ${this.activePart === "r1" ? "active" : ""}">R1</button>
            <button type="button" id="sndPartR2" class="hw-btn small ${this.activePart === "r2" ? "active" : ""}">R2</button>
            <button type="button" id="sndPartLeft" class="hw-btn small ${this.activePart === "left" ? "active" : ""}">LEFT</button>
          </div>
          <select id="sndVoiceSelect" style="background:#081322;color:#f1f5f9;border:1px solid #38bdf8;border-radius:6px;padding:5px;font-size:11px;">
            ${optionsHtml}
          </select>
        `;
        drawer.querySelector("#sndPartR1")?.addEventListener("click", () => { this.activePart = "r1"; this.refreshAllUI(); });
        drawer.querySelector("#sndPartR2")?.addEventListener("click", () => { this.activePart = "r2"; this.refreshAllUI(); });
        drawer.querySelector("#sndPartLeft")?.addEventListener("click", () => { this.activePart = "left"; this.refreshAllUI(); });
        drawer.querySelector("#sndVoiceSelect")?.addEventListener("change", (ev) => {
          const prog = Number(ev.target.value);
          if (this.activePart === "left") this.leftProgram = prog;
          else if (this.activePart === "r2") this.r2Program = prog;
          else this.r1Program = prog;
          this.refreshAllUI();
        });
      } else if (this.activeTab === "files") {
        const bankCfg = this._getOtsBankConfig(this.otsBankIndex);
        drawer.innerHTML = `
          ${headerHtml}
          <div style="font-size:11px;color:#bae6fd;">Banco: <strong>${bankCfg.name}</strong></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btnExportBankFile" class="hw-btn small active">Exportar .otsbank</button>
            <label class="hw-btn small" style="cursor:pointer;">
              Importar .otsbank
              <input type="file" id="inputImportBankFile" accept=".json,.otsbank.json" style="display:none;" />
            </label>
          </div>
          ${this.lastOtsStatus ? `<div style="font-size:10px;color:#4ade80;">${this.lastOtsStatus}</div>` : ""}
        `;
        drawer.querySelector("#btnExportBankFile")?.addEventListener("click", () => this.exportOtsBankBackup(this.otsBankIndex));
        drawer.querySelector("#inputImportBankFile")?.addEventListener("change", async (ev) => {
          const file = ev.target.files?.[0];
          if (file) await this.importOtsBankBackup(file, this.otsBankIndex);
        });
      } else if (this.activeTab === "latency") {
        const sr = this.audio?.ctx?.sampleRate ? `${this.audio.ctx.sampleRate} Hz` : "Auto";
        drawer.innerHTML = `
          ${headerHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#bae6fd;">
            <span>BUFFER HINT: <strong>${this.latencyHintMs} ms</strong></span>
            <input type="range" id="latSlider" min="4" max="64" step="2" value="${this.latencyHintMs}" style="width:120px;" />
          </div>
          <div style="font-size:10px;color:#7dd3fc;">Audio SR: ${sr} • Split MIDI: ${this.splitPointNote}</div>
        `;
        drawer.querySelector("#latSlider")?.addEventListener("input", (ev) => {
          this.latencyHintMs = Number(ev.target.value) || 12;
          this.refreshAllUI();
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
        stick.style.transform = `translate(${nx * 28}px, ${ny * 28}px)`;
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
      const badge = document.getElementById("midiStatus");
      if (!navigator.requestMIDIAccess) {
        if (badge) badge.textContent = "MIDI: N/A";
        return;
      }
      navigator.requestMIDIAccess().then((access) => {
        this._midiAccess = access;
        if (badge) badge.textContent = "MIDI: OK";
        const attachInputs = () => {
          access.inputs.forEach((input) => {
            input.onmidimessage = (msg) => this._handleMidiMessage(msg.data);
          });
        };
        attachInputs();
        access.onstatechange = attachInputs;
      }).catch(() => {
        if (badge) badge.textContent = "MIDI: Off";
      });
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

      if (this.audio && typeof this.audio.getSampleEntry === "function") {
        const entry = this.audio.getSampleEntry(bank, part);
        if (entry) {
          return entry.name || entry.label || "Sample cargado";
        }
      }

      const bankObj = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const slotCfg = bankObj?.slots?.[slotIdx];
      if (slotCfg) {
        const voice = VOICE_CATALOG.find((v) => v.prog === slotCfg.r1Prog);
        return voice ? voice.name : `Prog ${slotCfg.r1Prog}`;
      }
      return "Vacío";
    }

    refreshAllUI() {
      const styleName = this.sty?.styleName || "Polka Paraguaya";
      const section = this.sty?.currentSection || "MAIN A";
      const bars = this._getCurrentSectionBars();
      const chord = this.sty?.currentChord || "C";
      const tempo = Number(this.sty?.tempo) || 128;
      const timeSig = this.sty?.timeSignature || "2/4";

      const elStyle = document.getElementById("lcdStyleName");
      const elSecBadge = document.getElementById("lcdSectionBadge");
      const elChord = document.getElementById("chordDisplay");
      const elTempo = document.getElementById("inputTempo");
      const elTrans = document.getElementById("transposeVal");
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
      const transText = this.transpose > 0 ? `+${this.transpose}` : String(this.transpose);
      if (elTrans) elTrans.textContent = transText;
      if (elBtnStart) {
        elBtnStart.classList.toggle("active", this.isPlaying);
        elBtnStart.textContent = this.isPlaying ? "■ STOP" : "▶ / ■ START-STOP";
      }
      if (elRunState) {
        elRunState.textContent = this.isPlaying ? "PLAYING" : "STOP";
        elRunState.classList.toggle("playing", this.isPlaying);
      }
      if (elMetaTempo) elMetaTempo.textContent = `${tempo} BPM • ${timeSig}`;
      if (elMetaAcmp) elMetaAcmp.textContent = `ACMP: ${this.acmpEnabled ? "ON" : "OFF"}`;
      if (elMetaTrans) elMetaTrans.textContent = `TR: ${transText}`;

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
      setActiveState("btnPartR1", this.partR1);
      setActiveState("btnPartR2", this.partR2);
      setActiveState("btnPartLeft", this.partLeft);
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
