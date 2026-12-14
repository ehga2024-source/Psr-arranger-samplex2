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
      this.samples = null;
      this._lastInitError = "";
      this._lastOtsAssetLabel = "";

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

      this.otsBankIndex = 0;
      this.otsSlotIndex = 0;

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
        if (!this.samples && window.SampleSupport) {
          this.samples = new window.SampleSupport(this.audio);
        } else if (this.samples && this.audio && !this.samples.audio) {
          this.samples.audio = this.audio;
        }
      } catch (_) {}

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

      return Boolean(this.sty && this.creator);
    }

    openStyleCreatorSafely() {
      this._ensureEngineAndCreator();
      if (this.creator && this.sty) {
        this.creator.sty = this.sty;
        this.creator.audio = this.audio;
        this.creator.open();
        return true;
      }

      const overlay = document.getElementById("styleCreatorOverlay");
      if (overlay) {
        overlay.hidden = false;
        overlay.classList.add("open");
        const detail = !window.StyEngine
          ? "No se cargó window.StyEngine (revisa la ruta y el orden de js/sty-engine.js en index.html)."
          : (!window.StyleCreatorApp
              ? "No se cargó window.StyleCreatorApp (revisa js/style-creator.js)."
              : (this._lastInitError || "Error al crear la instancia del motor de estilos."));
        overlay.innerHTML = `
          <div class="sc-window">
            <div class="sc-header">
              <h2>Style Creator</h2>
              <button type="button" class="sc-btn" id="scRetryInitBtn">↻ Reintentar</button>
              <button type="button" class="sc-btn" onclick="document.getElementById('styleCreatorOverlay').hidden=true;document.getElementById('styleCreatorOverlay').classList.remove('open');">✕ Cerrar</button>
            </div>
            <p class="sc-muted">Motor de estilos no inicializado.</p>
            <p class="sc-muted">${detail}</p>
          </div>
        `;
        const retryBtn = overlay.querySelector("#scRetryInitBtn");
        if (retryBtn) {
          retryBtn.addEventListener("click", () => {
            this._ensureEngineAndCreator();
            if (this.creator && this.sty) {
              this.refreshAllUI();
              this.creator.open();
            } else {
              this.openStyleCreatorSafely();
            }
          });
        }
      }
      return false;
    }

    _init() {
      this._buildKeyboard61();
      this._bindTopBar();
      this._bindRightPanel();
      this._bindArrangerDeck();
      this._bindTabs();
      this._bindJoystick();
      this._initMIDI();
      this._syncOtsWithCurrentStyle(false);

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

    _syncOtsWithCurrentStyle(persistToStyle = false) {
      if (!this.sty) {
        this._applyOtsSlot(0, true, false);
        return;
      }
      const saved = this.sty.otsState || {};
      this.otsBankIndex = Math.max(0, Math.min(OTS_BANKS.length - 1, Number(saved.bankIndex) || 0));
      const bank = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      this.otsSlotIndex = Math.max(0, Math.min(bank.slots.length - 1, Number(saved.slotIndex) || 0));
      this._applyOtsSlot(this.otsSlotIndex, true, persistToStyle);
    }

    _getActiveOtsPart() {
      if (this.partR1) return "r1";
      if (this.partR2) return "r2";
      if (this.partLeft) return "left";
      return "r1";
    }

    async _assignFileToCurrentOts(file, explicitPart = null, explicitBank = null) {
      if (!file) return false;
      this._ensureEngineAndCreator();
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext();
      }

      const part = String(explicitPart || this._getActiveOtsPart()).toLowerCase();
      const bank = Math.max(0, Number(explicitBank ?? this.otsBankIndex ?? 0) || 0);
      this.otsBankIndex = bank;

      let ok = false;
      if (this.samples && typeof this.samples.registerAssetForOtsPart === "function") {
        const res = await this.samples.registerAssetForOtsPart(part, file, bank);
        ok = Boolean(res && res.ok);
      }

      if (!ok && this.audio) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".ncw") && typeof this.audio.loadNcwFile === "function") {
          ok = Boolean(await this.audio.loadNcwFile(file, bank, part));
        } else if (lower.endsWith(".sf2") && typeof this.audio.loadSf2File === "function") {
          ok = Boolean(await this.audio.loadSf2File(file, bank, part));
        }
      }

      if (this.sty) {
        this.sty.otsState = {
          bankIndex: bank,
          slotIndex: Math.max(0, Number(this.otsSlotIndex) || 0),
          lastAssetPart: part,
          lastAssetFile: file.name
        };
        if (typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
      }

      this._lastOtsAssetLabel = ok
        ? `${part.toUpperCase()} • ${file.name} (B${bank})`
        : `Error: ${file.name}`;
      this.refreshAllUI();
      return ok;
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
      const bank = this.sty?.channelBanks?.[channel] ?? this.otsBankIndex ?? 0;
      const bus = isDrum ? "drums" : "accompaniment";

      if (this.audio && typeof this.audio.playNcwNote === "function") {
        const playedNcw = this.audio.playNcwNote(note, durSec, velocity, bus, channel, bank, null);
        if (playedNcw) return;
      }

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

    _playRightHandNote(midiNote, velocity = 100) {
      if (!this.audio) return;
      const shifted = Math.max(21, Math.min(108, midiNote + this.transpose));
      const parts = [];
      if (this.partR1) parts.push({ part: "r1", prog: this.r1Program, ch: 1, vel: velocity });
      if (this.partR2) parts.push({ part: "r2", prog: this.r2Program, ch: 2, vel: Math.round(velocity * 0.78) });

      parts.forEach((p) => {
        if (typeof this.audio.playNcwNote === "function") {
          const playedNcw = this.audio.playNcwNote(shifted, 0.45, p.vel, "lead", p.ch, this.otsBankIndex, p.part);
          if (playedNcw) return;
        }

        if (this.audio.sf2Loaded && typeof this.audio.playChannelSf2Preset === "function") {
          const played = this.audio.playChannelSf2Preset(p.ch, p.prog, shifted, 0.45, p.vel, "lead");
          if (!played && typeof this.audio.playSynthInstrument === "function") {
            this.audio.playSynthInstrument(p.prog, shifted, 0.45, p.vel, "lead", p.ch);
          }
        } else if (typeof this.audio.playSynthInstrument === "function") {
          this.audio.playSynthInstrument(p.prog, shifted, 0.45, p.vel, "lead", p.ch);
        }

        if (this.harmonyEnabled && this.sty && typeof this.sty.getChordVoicing === "function") {
          const voicing = this.sty.getChordVoicing(this.sty.currentChord, shifted, 0);
          voicing.slice(1, 3).forEach((harmNote) => {
            if (harmNote !== shifted && typeof this.audio.playSynthInstrument === "function") {
              this.audio.playSynthInstrument(p.prog, harmNote, 0.4, Math.round(p.vel * 0.65), "lead", p.ch);
            }
          });
        }
      });
    }

    _playLeftHandNote(midiNote, velocity = 90) {
      if (!this.audio || !this.partLeft) return;
      const shifted = Math.max(21, Math.min(96, midiNote + this.transpose));
      if (typeof this.audio.playNcwNote === "function") {
        const playedNcw = this.audio.playNcwNote(shifted, 0.45, velocity, "accompaniment", 3, this.otsBankIndex, "left");
        if (playedNcw) return;
      }
      if (typeof this.audio.playSynthInstrument === "function") {
        this.audio.playSynthInstrument(this.leftProgram, shifted, 0.45, velocity, "accompaniment", 3);
      }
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

    _ensureDirectOtsLoaderControl() {
      let directInput = document.getElementById("directOtsFileInput");
      if (!directInput) {
        directInput = document.createElement("input");
        directInput.type = "file";
        directInput.id = "directOtsFileInput";
        directInput.hidden = true;
        directInput.addEventListener("change", async (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) {
            await this._assignFileToCurrentOts(file);
          }
          e.target.value = "";
        });
        document.body.appendChild(directInput);
      }

      const otsScreen = document.getElementById("otsBankScreen");
      const host = otsScreen?.parentElement || document.querySelector(".ots-panel, .right-panel");
      if (host && !document.getElementById("btnDirectOtsLoad")) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "btnDirectOtsLoad";
        btn.className = "hw-btn small led-blue";
        btn.textContent = "📂 OTS Sample/SF2";
        btn.addEventListener("click", () => directInput.click());
        if (otsScreen && otsScreen.nextSibling) {
          host.insertBefore(btn, otsScreen.nextSibling);
        } else {
          host.appendChild(btn);
        }
      }
    }

    _bindRightPanel() {
      this._ensureDirectOtsLoaderControl();

      const bindToggle = (id, getVal, setVal) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("click", () => {
          setVal(!getVal());
          this.refreshAllUI();
        });
      };

      bindToggle("btnPartR1", () => this.partR1, (v) => { this.partR1 = v; });
      bindToggle("btnPartR2", () => this.partR2, (v) => { this.partR2 = v; });
      bindToggle("btnPartLeft", () => this.partLeft, (v) => { this.partLeft = v; });
      bindToggle("btnLeftHold", () => this.leftHold, (v) => { this.leftHold = v; });
      bindToggle("btnHarmony", () => this.harmonyEnabled, (v) => { this.harmonyEnabled = v; });

      const btnPrev = document.getElementById("btnOtsBankPrev");
      const btnNext = document.getElementById("btnOtsBankNext");
      if (btnPrev) {
        btnPrev.addEventListener("click", () => {
          this.otsBankIndex = (this.otsBankIndex - 1 + OTS_BANKS.length) % OTS_BANKS.length;
          this._applyOtsSlot(this.otsSlotIndex, true, true);
        });
      }
      if (btnNext) {
        btnNext.addEventListener("click", () => {
          this.otsBankIndex = (this.otsBankIndex + 1) % OTS_BANKS.length;
          this._applyOtsSlot(this.otsSlotIndex, true, true);
        });
      }

      document.querySelectorAll(".ots-big-btn[data-ots]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.getAttribute("data-ots")) || 0;
          this._applyOtsSlot(idx, true, true);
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

    _applyOtsSlot(slotIdx, updateUi = true, persistToStyle = true) {
      const bank = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const clampedSlot = Math.max(0, Math.min(bank.slots.length - 1, Number(slotIdx) || 0));
      this.otsSlotIndex = clampedSlot;
      const slot = bank.slots[clampedSlot];
      if (slot) {
        this.r1Program = slot.r1Prog;
        this.r2Program = slot.r2Prog;
        this.leftProgram = slot.leftProg;
        this.harmonyEnabled = Boolean(slot.harmony);
      }
      if (persistToStyle && this.sty) {
        this.sty.otsState = {
          ...(this.sty.otsState || {}),
          bankIndex: this.otsBankIndex,
          slotIndex: this.otsSlotIndex
        };
        if (typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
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
          if (t === "creator") {
            this.openStyleCreatorSafely();
            return;
          }
          this.activeTab = t;
          this.refreshAllUI();
        });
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

    refreshAllUI() {
      this._ensureDirectOtsLoaderControl();

      const styleName = this.sty?.styleName || "Polka Paraguaya";
      const section = this.sty?.currentSection || "MAIN A";
      const bars = this._getCurrentSectionBars();
      const chord = this.sty?.currentChord || "C";
      const tempo = Number(this.sty?.tempo) || 128;

      const elStyle = document.getElementById("lcdStyleName");
      const elSecBadge = document.getElementById("lcdSectionBadge");
      const elChord = document.getElementById("chordDisplay");
      const elTempo = document.getElementById("inputTempo");
      const elTrans = document.getElementById("transposeVal");
      const elBtnStart = document.getElementById("btnStartStop");
      const elOtsScreen = document.getElementById("otsBankScreen");

      if (elStyle) elStyle.textContent = styleName;
      if (elSecBadge) elSecBadge.textContent = `${section} (${bars}B)`;
      if (elChord) elChord.textContent = chord;
      if (elTempo && document.activeElement !== elTempo) elTempo.value = String(tempo);
      if (elTrans) elTrans.textContent = this.transpose > 0 ? `+${this.transpose}` : String(this.transpose);
      if (elBtnStart) {
        elBtnStart.classList.toggle("active", this.isPlaying);
        elBtnStart.textContent = this.isPlaying ? "■ STOP" : "▶ / ■ START-STOP";
      }

      const bank = OTS_BANKS[this.otsBankIndex] || OTS_BANKS[0];
      const extraTag = this._lastOtsAssetLabel ? ` • ${this._lastOtsAssetLabel}` : "";
      if (elOtsScreen) elOtsScreen.textContent = `${bank.name} • OTS ${this.otsSlotIndex + 1}${extraTag}`;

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

      this._renderTabContent();
    }

    _renderTabContent() {
      const container = document.getElementById("tabContent");
      if (!container) return;

      if (this.activeTab === "mixer") {
        const channels = [10, 11, 12, 13, 14, 15, 16];
        container.innerHTML = `
          <div class="tft-mixer-grid">
            ${channels.map((ch) => {
              const cfg = this.sty?.getChannelEditConfig ? this.sty.getChannelEditConfig(ch) : { volume: 0.9, pan: 0, octaveShift: 0 };
              return `
                <div class="tft-mixer-card">
                  <div class="tft-card-title">CH${ch}</div>
                  <label class="tft-mini-label">Vol
                    <input type="range" min="0" max="1.4" step="0.05" value="${cfg.volume ?? 0.9}" data-mixer-ch="${ch}" data-mixer-prop="volume" />
                  </label>
                  <label class="tft-mini-label">Oct (${cfg.octaveShift >= 0 ? `+${cfg.octaveShift}` : cfg.octaveShift})
                    <input type="range" min="-2" max="2" step="1" value="${cfg.octaveShift ?? 0}" data-mixer-ch="${ch}" data-mixer-prop="octaveShift" />
                  </label>
                </div>
              `;
            }).join("")}
          </div>
        `;
        container.querySelectorAll("[data-mixer-ch]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const ch = Number(inp.getAttribute("data-mixer-ch"));
            const prop = inp.getAttribute("data-mixer-prop");
            const val = Number(inp.value);
            if (this.sty && typeof this.sty.updateChannelEditConfig === "function") {
              this.sty.updateChannelEditConfig(ch, { [prop]: val }, this.audio);
              this.refreshAllUI();
            }
          });
        });
        return;
      }

      if (this.activeTab === "sounds") {
        const optsHtml = VOICE_CATALOG.map((v) => `<option value="${v.prog}">${v.prog} • ${v.name}</option>`).join("");
        const currentBank = Number(this.sty?.otsState?.bankIndex ?? this.otsBankIndex ?? 0);
        const r1Cfg = this.samples?.getOtsPartConfig ? this.samples.getOtsPartConfig("r1") : null;
        const r2Cfg = this.samples?.getOtsPartConfig ? this.samples.getOtsPartConfig("r2") : null;
        const leftCfg = this.samples?.getOtsPartConfig ? this.samples.getOtsPartConfig("left") : null;

        container.innerHTML = `
          <div class="tft-sounds-box" style="display:flex;flex-direction:column;gap:8px;">
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
              <label class="tft-field">Right 1 (R1)
                <select id="selR1Voice">${optsHtml}</select>
              </label>
              <label class="tft-field">Right 2 (R2)
                <select id="selR2Voice">${optsHtml}</select>
              </label>
              <label class="tft-field">Left (ACMP)
                <select id="selLeftVoice">${optsHtml}</select>
              </label>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
              <label class="tft-field" style="min-width:95px;">Parte OTS
                <select id="selOtsAssetPart">
                  <option value="r1">R1</option>
                  <option value="r2">R2</option>
                  <option value="left">Left</option>
                </select>
              </label>
              <label class="tft-field" style="width:90px;">Bank
                <input type="number" id="inputOtsAssetBank" min="0" max="127" value="${currentBank}" />
              </label>
              <label class="hw-btn small led-blue" style="cursor:pointer;">
                📂 Cargar .SF2 / .NCW / .WAV
                <input type="file" id="inputOtsAssetFile" hidden />
              </label>
              <span id="otsAssetStatus" style="font-size:11px;color:var(--text-muted);">
                R1: ${r1Cfg?.fileName ? `${r1Cfg.fileName} (B${r1Cfg.bank})` : "Base"} •
                R2: ${r2Cfg?.fileName ? `${r2Cfg.fileName} (B${r2Cfg.bank})` : "Base"} •
                L: ${leftCfg?.fileName ? `${leftCfg.fileName} (B${leftCfg.bank})` : "Base"}
              </span>
            </div>
          </div>
        `;

        const selR1 = container.querySelector("#selR1Voice");
        const selR2 = container.querySelector("#selR2Voice");
        const selLeft = container.querySelector("#selLeftVoice");
        const selPart = container.querySelector("#selOtsAssetPart");
        const inpBank = container.querySelector("#inputOtsAssetBank");
        const fileInp = container.querySelector("#inputOtsAssetFile");
        const statusEl = container.querySelector("#otsAssetStatus");

        if (selR1) {
          selR1.value = String(this.r1Program);
          selR1.addEventListener("change", () => { this.r1Program = Number(selR1.value) || 0; });
        }
        if (selR2) {
          selR2.value = String(this.r2Program);
          selR2.addEventListener("change", () => { this.r2Program = Number(selR2.value) || 0; });
        }
        if (selLeft) {
          selLeft.value = String(this.leftProgram);
          selLeft.addEventListener("change", () => { this.leftProgram = Number(selLeft.value) || 0; });
        }

        const persistBankToStyle = (bankNum) => {
          const cleanBank = Math.max(0, Number(bankNum) || 0);
          this.otsBankIndex = cleanBank;
          if (this.sty) {
            this.sty.otsState = {
              ...(this.sty.otsState || {}),
              bankIndex: cleanBank,
              slotIndex: Math.max(0, Number(this.otsSlotIndex) || 0)
            };
            if (typeof this.sty.saveDraftToStorage === "function") {
              this.sty.saveDraftToStorage();
            }
          }
        };

        if (inpBank) {
          inpBank.addEventListener("change", () => {
            const part = selPart ? selPart.value : "r1";
            const cleanBank = Math.max(0, Number(inpBank.value) || 0);
            if (this.samples && typeof this.samples.setOtsPartBank === "function") {
              this.samples.setOtsPartBank(part, cleanBank);
            }
            persistBankToStyle(cleanBank);
          });
        }

        if (fileInp) {
          fileInp.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const part = selPart ? selPart.value : "r1";
            const cleanBank = inpBank ? Math.max(0, Number(inpBank.value) || 0) : 0;
            const ok = await this._assignFileToCurrentOts(file, part, cleanBank);
            if (statusEl) {
              statusEl.textContent = ok
                ? `Asignado ${file.name} a ${part.toUpperCase()} (Bank ${cleanBank})`
                : `No se pudo cargar ${file.name}`;
            }
            e.target.value = "";
          });
        }
        return;
      }

      if (this.activeTab === "files") {
        const presets = this.sty?.library || [];
        const createdList = this.creator?.savedStyles || [];

        container.innerHTML = `
          <div class="tft-files-box" style="display:flex;flex-direction:column;gap:8px;">
            <div class="tft-row">
              <button type="button" id="btnNewStyleMain" class="hw-btn small led-blue">✚ New Style</button>
              ${presets.map((p) => `
                <button type="button" class="hw-btn small ${this.sty?.activePresetId === p.id ? "active" : ""}" data-preset-id="${p.id}">${p.name}</button>
              `).join("")}
              <button type="button" id="btnApplyPolkaBassNow" class="hw-btn small led-blue">♩ Aplicar Bajo Polka</button>
            </div>
            <div class="tft-row">
              <button type="button" id="btnSaveCurrentStyleToFolder" class="hw-btn small led-blue">💾 Guardar Estilo Actual</button>
              <label class="hw-btn small">
                Cargar .STY / .JSON
                <input type="file" id="inputLoadStyFile" accept=".sty,.json,application/json" hidden />
              </label>
              <button type="button" id="btnExportStyMain" class="hw-btn small">⬇ Respaldo .STY</button>
              <button type="button" id="btnRecordMixToggle" class="hw-btn small led-red ${this._isRecordingMix ? "active" : ""}">
                ${this._isRecordingMix ? "■ Detener Grabación" : "● Grabar Salida"}
              </button>
              ${this._lastRecordedBlob ? `<button type="button" id="btnDownloadMixWav" class="hw-btn small">⬇ Descargar Grabación</button>` : ""}
            </div>
            <div style="border-top:1px solid var(--border);padding-top:8px;">
              <div style="font-size:11px;font-weight:800;color:var(--accent);margin-bottom:6px;">
                📁 CARPETA: ESTILOS CREADOS (${createdList.length})
              </div>
              ${createdList.length === 0
                ? `<div style="font-size:11px;color:var(--text-muted);">No hay estilos guardados en esta carpeta todavía. Usa "Guardar Estilo Actual" o "Guardar en Carpeta" dentro del Style Creator.</div>`
                : `<div style="display:flex;flex-direction:column;gap:6px;max-height:140px;overflow-y:auto;">
                    ${createdList.map((item) => `
                      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;background:var(--bg-panel);border:1px solid var(--border);border-radius:6px;padding:6px 8px;">
                        <div style="font-size:11px;">
                          <strong>${item.label || "Estilo"}</strong>
                          <span style="color:var(--text-muted);margin-left:6px;">${item.savedAt || ""}</span>
                        </div>
                        <div style="display:flex;gap:6px;">
                          <button type="button" class="hw-btn small" data-saved-load="${item.id}">▶ Cargar</button>
                          <button type="button" class="hw-btn small" data-saved-backup="${item.id}">⬇ Respaldo</button>
                          <button type="button" class="hw-btn small led-red" data-saved-del="${item.id}">🗑 Borrar</button>
                        </div>
                      </div>
                    `).join("")}
                  </div>`
              }
            </div>
          </div>
        `;

        const btnNewMain = container.querySelector("#btnNewStyleMain");
        if (btnNewMain) {
          btnNewMain.addEventListener("click", () => {
            this._ensureEngineAndCreator();
            if (this.creator && typeof this.creator.createNewBlankStyle === "function") {
              this.creator.createNewBlankStyle();
            }
            this._syncOtsWithCurrentStyle(false);
          });
        }

        container.querySelectorAll("[data-preset-id]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const id = btn.getAttribute("data-preset-id");
            if (this.sty && typeof this.sty.selectLibraryStyle === "function") {
              this.sty.selectLibraryStyle(id, this.audio);
              this._syncOtsWithCurrentStyle(false);
              if (this.creator && this.creator.isOpen) this.creator.render();
            }
          });
        });

        const btnPolka = container.querySelector("#btnApplyPolkaBassNow");
        if (btnPolka) {
          btnPolka.addEventListener("click", () => {
            if (this.sty && typeof this.sty.applyPolkaParaguayaBassPattern === "function") {
              this.sty.applyPolkaParaguayaBassPattern(this.sty.currentSection, this._getCurrentSectionBars());
              if (this.audio && typeof this.audio.setTempo === "function") {
                this.audio.setTempo(this.sty.tempo);
              }
              this.refreshAllUI();
              if (this.creator && this.creator.isOpen) {
                this.creator.selectedChannel = 11;
                this.creator.statusMessage = "Bajo de Polka Paraguaya aplicado (128 BPM).";
                this.creator.render();
              }
            }
          });
        }

        const saveBtn = container.querySelector("#btnSaveCurrentStyleToFolder");
        if (saveBtn) {
          saveBtn.addEventListener("click", async () => {
            this._ensureEngineAndCreator();
            if (this.creator && typeof this.creator.saveStyleBackup === "function") {
              await this.creator.saveStyleBackup();
              this.refreshAllUI();
            }
          });
        }

        container.querySelectorAll("[data-saved-load]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const id = btn.getAttribute("data-saved-load");
            this._ensureEngineAndCreator();
            if (this.creator && id) {
              await this.creator.loadSavedStyleById(id);
              this._syncOtsWithCurrentStyle(false);
            }
          });
        });

        container.querySelectorAll("[data-saved-backup]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const id = btn.getAttribute("data-saved-backup");
            this._ensureEngineAndCreator();
            const list = this.creator ? await this.creator.refreshSavedStyles() : [];
            const found = list.find((x) => x.id === id);
            if (found && this.creator) {
              this.creator._exportSty(found.styleData, found.label);
            }
          });
        });

        container.querySelectorAll("[data-saved-del]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const id = btn.getAttribute("data-saved-del");
            this._ensureEngineAndCreator();
            if (this.creator && id) {
              await this.creator.deleteSavedStyle(id);
              this.refreshAllUI();
            }
          });
        });

        const fileInp = container.querySelector("#inputLoadStyFile");
        if (fileInp) {
          fileInp.addEventListener("change", async (e) => {
            const f = e.target.files && e.target.files[0];
            if (f && this.sty && typeof this.sty.loadStyFile === "function") {
              await this.sty.loadStyFile(f, this.audio);
              if (this.audio && typeof this.audio.setTempo === "function") {
                this.audio.setTempo(this.sty.tempo);
              }
              this._syncOtsWithCurrentStyle(false);
              if (this.creator && this.creator.isOpen) this.creator.render();
            }
          });
        }

        const expBtn = container.querySelector("#btnExportStyMain");
        if (expBtn) {
          expBtn.addEventListener("click", () => {
            this._ensureEngineAndCreator();
            if (this.creator && typeof this.creator._exportSty === "function") {
              this.creator._exportSty();
            }
          });
        }

        const recBtn = container.querySelector("#btnRecordMixToggle");
        if (recBtn) {
          recBtn.addEventListener("click", async () => {
            if (!this.audio) return;
            if (!this._isRecordingMix && typeof this.audio.startRecording === "function") {
              this.audio.startRecording();
              this._isRecordingMix = true;
              this.refreshAllUI();
            } else if (this._isRecordingMix && typeof this.audio.stopRecording === "function") {
              this._lastRecordedBlob = await this.audio.stopRecording();
              this._isRecordingMix = false;
              this.refreshAllUI();
            }
          });
        }

        const dlBtn = container.querySelector("#btnDownloadMixWav");
        if (dlBtn && this._lastRecordedBlob) {
          dlBtn.addEventListener("click", () => {
            const url = URL.createObjectURL(this._lastRecordedBlob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "workstation_mix.wav";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          });
        }
        return;
      }

      if (this.activeTab === "latency") {
        const ctxState = this.audio?.ctx?.state || this.audio?.audioCtx?.state || "init";
        const baseLat = this.audio?.ctx?.baseLatency ?? 0;
        const outLat = this.audio?.ctx?.outputLatency ?? 0;
        container.innerHTML = `
          <div class="tft-latency-box">
            <div><strong>AudioContext:</strong> ${ctxState}</div>
            <div><strong>Base Latency:</strong> ${(baseLat * 1000).toFixed(1)} ms</div>
            <div><strong>Output Latency:</strong> ${(outLat * 1000).toFixed(1)} ms</div>
            <div><strong>Split Point:</strong> MIDI ${this.splitPointNote}</div>
          </div>
        `;
        return;
      }

      container.innerHTML = `
        <div class="tft-main-summary">
          <div class="tft-main-line">
            <span><strong>Estilo:</strong> ${this.sty?.styleName || "Polka Paraguaya"}</span>
            <span><strong>Compás:</strong> ${this.sty?.timeSignature || "2/4"} (${this._getCurrentSectionBars()}B)</span>
            <span><strong>Acorde:</strong> ${this.sty?.currentChord || "C"}</span>
          </div>
          <div class="tft-main-actions">
            <button type="button" id="btnOpenStyleCreatorMain" class="hw-btn small led-blue">✎ Abrir Style Creator</button>
          </div>
        </div>
      `;
      const btnOpenSc = container.querySelector("#btnOpenStyleCreatorMain");
      if (btnOpenSc) {
        btnOpenSc.addEventListener("click", () => this.openStyleCreatorSafely());
      }
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.psrApp = new PSRWorkstationApp();
  });
})();
