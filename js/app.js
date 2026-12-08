// ============================================================================
// app.js - Controlador de aplicación sobre AudioEngine (PSR-SX / GM-XG / SF2)
// ============================================================================

class PsrSxApp {
  constructor(engine = null) {
    if (engine) {
      this.engine = engine;
    } else if (typeof window !== "undefined" && typeof window.AudioEngine === "function") {
      this.engine = new window.AudioEngine();
    } else if (typeof AudioEngine === "function") {
      this.engine = new AudioEngine();
    } else {
      throw new Error("No se encontró AudioEngine. Asegúrate de cargar audio-engine.js antes de app.js.");
    }

    // Estado del secuenciador / arreglador de estilo
    this.bpm = 120;
    this.isPlayingStyle = false;
    this.currentStep = 0;
    this.totalSteps = 32; // 2 compases en semicorcheas (1/16)
    this._stepTimer = null;

    // Patrón base editable por canal
    this.pattern = {
      drums: {
        36: [0, 8, 16, 24],
        38: [8, 24],
        42: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30]
      },
      bass: {
        0: 36,
        6: 36,
        8: 43,
        14: 41,
        16: 36,
        22: 38,
        24: 43,
        30: 39
      },
      chord: {
        0: [60, 64, 67],
        16: [57, 60, 64]
      }
    };

    // Estado Web MIDI
    this.midiAccess = null;
    this.midiInputs = [];
    this.activeMidiNotes = new Set();

    // Suscriptores de estado y desbloqueo de AudioContext
    this._listeners = new Set();
    this._boundAudioUnlock = this._unlockAudio.bind(this);
  }

  // -------------------------------------------------------------------------
  // ESTADO Y SUSCRIPCIÓN
  // -------------------------------------------------------------------------
  subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  emitState(eventName = "stateChange", detail = {}) {
    const snapshot = this.getSnapshot();
    for (const fn of this._listeners) {
      try {
        fn({ eventName, detail, state: snapshot });
      } catch (err) {
        console.warn("Error en listener de PsrSxApp:", err);
      }
    }
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent("psrapp:change", { detail: { eventName, detail, state: snapshot } })
      );
    }
  }

  getSnapshot() {
    const e = this.engine;
    return {
      bpm: this.bpm,
      isPlayingStyle: this.isPlayingStyle,
      currentStep: this.currentStep,
      activeStyleId: e.activeStyleId || "",
      isMuted: Boolean(e.isMuted),
      volumes: {
        master: e.masterVolume,
        drums: e.drumVolume,
        accompaniment: e.accompanimentVolume,
        lead: e.leadVolume,
        reverb: e.reverbAmount,
        delay: e.delayAmount
      },
      styleEq: { ...(e.styleEqConfig || {}) },
      channelPrograms: { ...(e.channelPrograms || {}) },
      channelBanks: JSON.parse(JSON.stringify(e.channelBanks || {})),
      selectedPrograms: { ...(e.selectedPrograms || {}) },
      sf2: {
        enabled: Boolean(e.sf2Enabled),
        activeBankId: e.activeSf2BankId || "",
        banks: (e.sf2Banks || []).map((b) => ({
          id: b.id,
          name: b.name,
          sizeMB: b.sizeMB,
          presetCount: (b.presets || []).length
        })),
        presets: (e.sf2Presets || []).map((p, idx) => ({
          index: idx,
          name: p.name,
          bank: p.bank,
          program: p.program
        })),
        assignments: { ...(e.sf2Assignments || {}) }
      },
      drumKit: {
        bank: { ...(e.activeDrumKitBank || {}) },
        mode: e.activeDrumKitMode || "standard",
        wavNotes: Object.keys(e.drumWavMap || {}).map(Number)
      },
      quantize: typeof e.getQuantizeConfig === "function" ? e.getQuantizeConfig() : null,
      song: {
        loaded: Boolean(e.songBuffer?.buffer),
        name: e.songBuffer?.name || "",
        playing: Boolean(e.songPlaying),
        duration: e.songMeta?.duration || 0
      },
      styles: typeof e.listSavedStyles === "function" ? e.listSavedStyles() : [],
      latency: typeof e.getLatencyMetrics === "function" ? e.getLatencyMetrics() : null,
      midiInputs: [...this.midiInputs]
    };
  }

  // -------------------------------------------------------------------------
  // INICIALIZACIÓN Y PERSISTENCIA
  // -------------------------------------------------------------------------
  async init(options = {}) {
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", this._boundAudioUnlock, { passive: true });
      window.addEventListener("keydown", this._boundAudioUnlock, { passive: true });
    }

    if (typeof this.engine.initPersistence === "function") {
      await this.engine.initPersistence();
    }

    const draft =
      typeof this.engine.getStyleCreatorDraft === "function"
        ? this.engine.getStyleCreatorDraft()
        : null;
    if (draft?.tempo) {
      this.bpm = this.engine.clamp(draft.tempo, 40, 260, 120);
    }

    if (options.enableMidi !== false) {
      await this.initMidi();
    }

    if (options.bindDom !== false && typeof document !== "undefined") {
      this.bindDomControls();
    }

    this.emitState("init");
    return this.getSnapshot();
  }

  _unlockAudio() {
    this.engine.ensureContext();
    if (this.engine.ctx && this.engine.ctx.state === "running" && typeof window !== "undefined") {
      window.removeEventListener("pointerdown", this._boundAudioUnlock);
      window.removeEventListener("keydown", this._boundAudioUnlock);
    }
  }

  // -------------------------------------------------------------------------
  // DISPARO DE NOTAS, PARTES, BATERÍA Y PADS
  // -------------------------------------------------------------------------
  noteOn(channel = 1, midiNote = 60, velocity = 100, program = null, busType = "lead", voiceId = null) {
    this._unlockAudio();
    this.engine.noteOn(channel, midiNote, velocity, program, busType, voiceId);
  }

  noteOff(channel = 1, midiNote = 60, voiceId = null, releaseSec = null) {
    this.engine.noteOff(channel, midiNote, voiceId, releaseSec);
  }

  allNotesOff() {
    this.engine.allNotesOff();
    this.activeMidiNotes.clear();
  }

  playPartNote(part = "r1", midiNote = 60, durationSec = 0.45, velocity = 0.85, program = null, voiceId = null) {
    this._unlockAudio();
    const prog =
      program !== null && program !== undefined
        ? program
        : this.engine.selectedPrograms?.[part] ?? 0;
    this.engine.playNote(midiNote, durationSec, velocity, prog, part, voiceId);
  }

  playDrum(midiNote = 36, velocity = 100, channel = 10) {
    this._unlockAudio();
    this.engine.playDrum(midiNote, velocity, channel);
  }

  play61KeyDrum(keyNote = 48, velocity = 100, channel = 10) {
    this._unlockAudio();
    return this.engine.play61KeyDrum(keyNote, velocity, channel);
  }

  get61KeyDrumMapping(startKeyNote = 36) {
    if (typeof window !== "undefined" && typeof window.get61KeyDrumTable === "function") {
      return window.get61KeyDrumTable(startKeyNote, this.engine.activeDrumKitBank);
    }
    return [];
  }

  setDrumKitBank(bank = { msb: 127, lsb: 0, program: 1 }) {
    const res = this.engine.setActiveDrumKitBank(bank);
    this.engine.persistEngineState();
    this.emitState("drumKitChanged", res);
    return res;
  }

  triggerPad(padIndex = 0, midiNote = 60, velocity = 100) {
    this._unlockAudio();
    const idx = Math.max(0, Math.min(3, Number(padIndex) || 0));

    if (typeof this.engine.triggerMultiSamplePad === "function") {
      const layers = this.engine.getPadLayers(idx);
      if (layers.length > 0) {
        return this.engine.triggerMultiSamplePad(idx, midiNote, velocity);
      }
    }

    const buf = this.engine.padBuffers?.[idx];
    if (!buf) return false;

    const now = this.engine.ctx.currentTime;
    const src = this.engine.ctx.createBufferSource();
    src.buffer = buf;

    const gain = this.engine.ctx.createGain();
    const velGain = this.engine.clamp(Number(velocity) / 127, 0.05, 1.0, 0.85);
    gain.gain.setValueAtTime(velGain * 0.9, now);

    src.connect(gain);
    gain.connect(this.engine.leadGain || this.engine.masterGain);
    src.start(now);
    return true;
  }

  // -------------------------------------------------------------------------
  // GM / XG, SOUNDFONTS (.SF2), WAV Y CANCIÓN
  // -------------------------------------------------------------------------
  setChannelProgram(channel, program, options = {}) {
    const info = this.engine.setChannelGmXgProgram(channel, program, options);
    this.emitState("channelProgramChanged", info);
    return info;
  }

  setPartProgram(part = "r1", program = 0, options = {}) {
    this.engine.selectGmXgProgram(program, part, options);
    this.emitState("partProgramChanged", { part, program });
  }

  getGmCatalog() {
    const map = typeof window !== "undefined" && window.GM_XG_MAP ? window.GM_XG_MAP : {};
    return Object.entries(map).map(([prog, meta]) => ({
      program: Number(prog),
      ...meta
    }));
  }

  async uploadSf2(file, targetChannel = null) {
    this._unlockAudio();
    const bank = await this.engine.loadSf2File(file, targetChannel);
    this.emitState("sf2Loaded", { bank, targetChannel });
    return bank;
  }

  selectSf2Bank(bankId, enable = true) {
    const ok = this.engine.activateSf2Bank(bankId, enable);
    this.emitState("sf2BankSelected", { bankId, enable, ok });
    return ok;
  }

  assignSf2PresetToPart(part = "r1", presetIndex = 0) {
    if (!this.engine.sf2Assignments) return false;
    this.engine.sf2Assignments[part] = Number(presetIndex);
    this.engine.sf2Enabled = Number(presetIndex) >= 0;
    this.engine.persistEngineState();
    this.emitState("sf2Assigned", { part, presetIndex });
    return true;
  }

  async uploadChannelWav(channel, file, rootKey = 60) {
    this._unlockAudio();
    const entry = await this.engine.loadChannelWavFile(channel, file, rootKey);
    this.emitState("channelWavLoaded", { channel, entry });
    return entry;
  }

  async uploadDrumWav(midiNote, file) {
    this._unlockAudio();
    const res = await this.engine.loadDrumWavFile(midiNote, file);
    this.emitState("drumWavLoaded", res);
    return res;
  }

  async uploadAudioAsset(file, targetType = "pad", slotIndex = 0) {
    this._unlockAudio();
    const res = await this.engine.loadAudioFile(file, targetType, slotIndex);
    this.emitState("audioAssetLoaded", { targetType, slotIndex, ...res });
    return res;
  }

  playSong(loop = false) {
    this._unlockAudio();
    const ok = this.engine.playSong(loop);
    this.emitState("songPlayState", { playing: ok, loop });
    return ok;
  }

  stopSong() {
    this.engine.stopSong();
    this.emitState("songPlayState", { playing: false });
  }

  // -------------------------------------------------------------------------
  // MEZCLADOR, EQ, CADENAS, QUANTIZE, SAMPLE EDIT Y PADS MULTICAPA
  // -------------------------------------------------------------------------
  setVolumes(vols = {}) {
    this._unlockAudio();
    this.engine.setChannelVolumes(vols);
    this.emitState("volumesChanged", vols);
  }

  toggleMute() {
    this._unlockAudio();
    const muted = this.engine.toggleMute();
    this.emitState("muteChanged", { muted });
    return muted;
  }

  setStyleEq(band, dbValue) {
    this._unlockAudio();
    this.engine.setStyleEq(band, dbValue);
    this.engine.persistEngineState();
    this.emitState("styleEqChanged", { band, dbValue });
  }

  setBassEdit(patch = {}) {
    this._unlockAudio();
    const cfg = this.engine.setBassEditConfig(patch);
    this.engine.persistEngineState();
    this.emitState("bassEditChanged", cfg);
    return cfg;
  }

  setGuitarEdit(patch = {}) {
    this._unlockAudio();
    const cfg = this.engine.setGuitarEditConfig(patch);
    this.engine.persistEngineState();
    this.emitState("guitarEditChanged", cfg);
    return cfg;
  }

  setChannelEdit(channel, patch = {}) {
    this._unlockAudio();
    const cfg = this.engine.setChannelEditConfig(channel, patch);
    this.engine.persistEngineState();
    this.emitState("channelEditChanged", { channel, cfg });
    return cfg;
  }

  setQuantize(patch = {}) {
    const cfg = this.engine.setQuantizeConfig(patch);
    this.emitState("quantizeChanged", cfg);
    return cfg;
  }

  setSampleEdit(targetKey, patch = {}) {
    const cfg = this.engine.setSampleEditConfig(targetKey, patch);
    this.emitState("sampleEditChanged", { targetKey, cfg });
    return cfg;
  }

  addPadLayer(padIndex, sampleSpec) {
    const res = this.engine.addSampleToPad(padIndex, sampleSpec);
    this.emitState("padLayersChanged", { padIndex, ...res });
    return res;
  }

  updatePadLayer(padIndex, layerId, patch) {
    const res = this.engine.updatePadLayer(padIndex, layerId, patch);
    this.emitState("padLayersChanged", { padIndex, layerId, patch });
    return res;
  }

  removePadLayer(padIndex, layerId) {
    const layers = this.engine.removePadLayer(padIndex, layerId);
    this.emitState("padLayersChanged", { padIndex, layers });
    return layers;
  }

  // -------------------------------------------------------------------------
  // SECUENCIADOR DE PATRÓN EN TIEMPO REAL
  // -------------------------------------------------------------------------
  setTempo(bpm) {
    this.bpm = this.engine.clamp(bpm, 40, 260, 120);
    if (typeof this.engine.setStyleCreatorDraft === "function") {
      this.engine.setStyleCreatorDraft({ tempo: this.bpm });
    }
    if (this.isPlayingStyle) {
      this.stopStyle();
      this.startStyle();
    } else {
      this.emitState("tempoChanged", { bpm: this.bpm });
    }
  }

  startStyle() {
    this._unlockAudio();
    if (this.isPlayingStyle) return;
    this.isPlayingStyle = true;
    this.currentStep = 0;

    const stepMs = Math.max(25, (60 / this.bpm / 4) * 1000);

    const tick = () => {
      if (!this.isPlayingStyle) return;
      this._triggerPatternStep(this.currentStep);
      this.emitState("stepTick", { step: this.currentStep, bpm: this.bpm });
      this.currentStep = (this.currentStep + 1) % this.totalSteps;
    };

    tick();
    this._stepTimer = setInterval(tick, stepMs);
    this.emitState("styleStarted", { bpm: this.bpm });
  }

  stopStyle() {
    this.isPlayingStyle = false;
    if (this._stepTimer) {
      clearInterval(this._stepTimer);
      this._stepTimer = null;
    }
    this.allNotesOff();
    this.emitState("styleStopped");
  }

  toggleStyle() {
    if (this.isPlayingStyle) {
      this.stopStyle();
    } else {
      this.startStyle();
    }
    return this.isPlayingStyle;
  }

  _triggerPatternStep(rawStep) {
    const step =
      typeof this.engine.quantizeStepIndex === "function"
        ? this.engine.quantizeStepIndex(rawStep, this.totalSteps)
        : rawStep;

    const stepSec = 60 / this.bpm / 4;

    const drumMap = this.pattern.drums || {};
    for (const [noteStr, stepsList] of Object.entries(drumMap)) {
      if (Array.isArray(stepsList) && stepsList.includes(step)) {
        const note = Number(noteStr);
        const vel = step % 8 === 0 ? 112 : step % 4 === 0 ? 94 : 74;
        this.engine.playDrum(note, vel, 10);
      }
    }

    const bassNote = this.pattern.bass?.[step];
    if (typeof bassNote === "number") {
      this.engine.playSynthInstrument(
        this.engine.getChannelProgram(11, 33),
        bassNote,
        stepSec * 1.4,
        102,
        "accompaniment",
        11
      );
    }

    const chordNotes = this.pattern.chord?.[step];
    if (Array.isArray(chordNotes) && chordNotes.length > 0) {
      for (const n of chordNotes) {
        this.engine.playSynthInstrument(
          this.engine.getChannelProgram(13, 0),
          n,
          stepSec * 3.5,
          78,
          "accompaniment",
          13
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // GUARDAR, EXPORTAR E IMPORTAR ESTILOS (.STY / .JSON)
  // -------------------------------------------------------------------------
  async saveCurrentStyle(meta = {}, includeFullMediaBackup = true) {
    const stylePayload = {
      id: meta.id || this.engine.activeStyleId || undefined,
      name: meta.name || "Estilo Usuario",
      tempo: Number(meta.tempo || this.bpm || 120),
      timeSignature: meta.timeSignature || "4/4",
      category: meta.category || "User Style",
      sections: { mainA: this.pattern },
      tracks: {
        drumsCh: 10,
        bassCh: 11,
        guitarCh: 12,
        accompanimentChs: [13, 14, 15, 16]
      }
    };

    const record = await this.engine.saveStyleDocumentWithBackup(stylePayload, {
      includeFullMediaBackup
    });
    this.emitState("styleSaved", record);
    return record;
  }

  async downloadStyleExport(meta = {}, extension = "sty") {
    const { fileName, blob, record } = await this.engine.exportStyleFile(
      {
        id: meta.id || this.engine.activeStyleId || undefined,
        name: meta.name || "Estilo Usuario",
        tempo: Number(meta.tempo || this.bpm || 120),
        timeSignature: meta.timeSignature || "4/4",
        category: meta.category || "User Style",
        sections: { mainA: this.pattern }
      },
      extension
    );

    if (typeof document !== "undefined") {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    this.emitState("styleExported", { fileName, record });
    return { fileName, record };
  }

  async importStyleFromFile(file) {
    this._unlockAudio();
    const doc = await this.engine.importStyleFile(file);
    if (doc?.tempo) {
      this.bpm = this.engine.clamp(doc.tempo, 40, 260, this.bpm);
    }
    if (doc?.sections?.mainA) {
      this.pattern = JSON.parse(JSON.stringify(doc.sections.mainA));
    }
    this.emitState("styleImported", doc);
    return doc;
  }

  // -------------------------------------------------------------------------
  // SOPORTE WEB MIDI
  // -------------------------------------------------------------------------
  async initMidi() {
    if (typeof navigator === "undefined" || typeof navigator.requestMIDIAccess !== "function") {
      return false;
    }
    try {
      this.midiAccess = await navigator.requestMIDIAccess();
      this._refreshMidiInputs();
      this.midiAccess.onstatechange = () => this._refreshMidiInputs();
      return true;
    } catch (_) {
      return false;
    }
  }

  _refreshMidiInputs() {
    if (!this.midiAccess) return;
    this.midiInputs = [];
    for (const input of this.midiAccess.inputs.values()) {
      input.onmidimessage = (msg) => this._handleMidiMessage(msg);
      this.midiInputs.push({ id: input.id, name: input.name });
    }
    this.emitState("midiDevicesChanged", { inputs: this.midiInputs });
  }

  _handleMidiMessage(event) {
    const data = event?.data;
    if (!data || data.length < 2) return;

    const status = data[0];
    const cmd = status & 0xf0;
    const ch = (status & 0x0f) + 1;
    const data1 = data[1];
    const data2 = data[2] ?? 0;

    if (cmd === 0x80 || (cmd === 0x90 && data2 === 0)) {
      this.activeMidiNotes.delete(`${ch}:${data1}`);
      this.engine.noteOff(ch, data1);
      return;
    }

    if (cmd === 0x90 && data2 > 0) {
      this._unlockAudio();
      this.activeMidiNotes.add(`${ch}:${data1}`);
      if (ch === 9 || ch === 10) {
        this.engine.playDrum(data1, data2, ch);
      } else {
        this.engine.noteOn(ch, data1, data2, null, ch <= 2 ? "lead" : "accompaniment");
      }
      return;
    }

    if (cmd === 0xc0) {
      this.setChannelProgram(ch, data1);
      return;
    }

    if (cmd === 0xb0 && (data1 === 120 || data1 === 123)) {
      this.allNotesOff();
    }
  }

  // -------------------------------------------------------------------------
  // AUTO-VINCULACIÓN OPCIONAL AL DOM (data-psr-*)
  // -------------------------------------------------------------------------
  bindDomControls(root = document) {
    if (!root || typeof root.querySelectorAll !== "function") return;

    root.querySelectorAll("[data-psr-note]").forEach((el) => {
      const note = Number(el.getAttribute("data-psr-note"));
      const ch = Number(el.getAttribute("data-psr-channel") || 1);
      const vel = Number(el.getAttribute("data-psr-vel") || 100);
      el.addEventListener("pointerdown", () => this.noteOn(ch, note, vel));
      el.addEventListener("pointerup", () => this.noteOff(ch, note));
      el.addEventListener("pointerleave", () => this.noteOff(ch, note));
    });

    root.querySelectorAll("[data-psr-drum]").forEach((el) => {
      const note = Number(el.getAttribute("data-psr-drum"));
      el.addEventListener("pointerdown", () => this.playDrum(note, 105, 10));
    });

    root.querySelectorAll("[data-psr-pad]").forEach((el) => {
      const idx = Number(el.getAttribute("data-psr-pad"));
      el.addEventListener("pointerdown", () => this.triggerPad(idx, 60, 105));
    });

    root.querySelectorAll("[data-psr-vol]").forEach((el) => {
      const bus = el.getAttribute("data-psr-vol");
      el.addEventListener("input", () => {
        this.setVolumes({ [bus]: Number(el.value) });
      });
    });

    root.querySelectorAll('input[type="file"][data-psr-file]').forEach((input) => {
      const kind = input.getAttribute("data-psr-file");
      const ch = input.getAttribute("data-psr-channel");
      const note = Number(input.getAttribute("data-psr-note") || 36);
      const slot = Number(input.getAttribute("data-psr-slot") || 0);

      input.addEventListener("change", async () => {
        const file = input.files?.[0];
        if (!file) return;
        if (kind === "sf2") {
          await this.uploadSf2(file, ch ? Number(ch) : null);
        } else if (kind === "channel-wav") {
          await this.uploadChannelWav(ch ? Number(ch) : 1, file, 60);
        } else if (kind === "drum-wav") {
          await this.uploadDrumWav(note, file);
        } else if (kind === "pad") {
          await this.uploadAudioAsset(file, "pad", slot);
        } else if (kind === "song") {
          await this.uploadAudioAsset(file, "song", 0);
        } else if (kind === "style") {
          await this.importStyleFromFile(file);
        }
        input.value = "";
      });
    });
  }
}

const app = new PsrSxApp();
if (typeof window !== "undefined") {
  window.PsrSxApp = PsrSxApp;
  window.app = app;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      app.init();
    });
  } else {
    app.init();
  }
}
