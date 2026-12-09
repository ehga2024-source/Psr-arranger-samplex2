(function () {
  "use strict";

  const DEFAULT_SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const STYLE_CHANNELS = [11, 12, 13, 14, 15, 16];
  const ALL_PATTERN_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];

  const CHORD_OFFSETS = {
    C: 0,
    Db: 1,
    Dm: 2,
    Em: 4,
    F: 5,
    G: 7,
    Am: 9,
    Bdim: 11
  };

  function clampNum(v, min, max, fallback = min) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function cloneData(obj) {
    if (typeof structuredClone === "function") {
      try {
        return structuredClone(obj);
      } catch (_) {}
    }
    return JSON.parse(JSON.stringify(obj));
  }

  function createEmptyBarSteps(barsCount = 2) {
    const total = Math.max(16, Math.min(128, Math.round(barsCount) * 16));
    return Array.from({ length: total }, () => []);
  }

  function buildDefaultPatterns(barsCount = 2) {
    const out = {};
    DEFAULT_SECTIONS.forEach((sec) => {
      out[sec] = {};
      ALL_PATTERN_CHANNELS.forEach((ch) => {
        out[sec][ch] = createEmptyBarSteps(barsCount);
      });
    });

    // Patrón base inicial en MAIN A para tener ritmo y acompañamiento listos al arrancar
    const mainA = out["MAIN A"];
    if (mainA) {
      for (let s = 0; s < 32; s++) {
        const beatStep = s % 4;
        if (beatStep === 0 || beatStep === 2) {
          mainA[10][s].push(36); // Kick
        }
        if (beatStep === 1 || beatStep === 3) {
          mainA[10][s].push(38); // Snare
        }
        mainA[10][s].push(42); // HH Closed
        if (beatStep === 0) {
          mainA[11][s].push(36); // Bass root
        }
        if (beatStep === 2) {
          mainA[13][s].push(60); // Keys chord step
        }
      }
    }
    return out;
  }

  function buildDefaultStyleChannelEdits() {
    const edits = {};
    STYLE_CHANNELS.forEach((ch) => {
      edits[ch] = {
        octaveShift: 0,
        volume: 0.9,
        pan: 0,
        transposeEnable: true,
        eq: {
          low: 0,
          mid: 0,
          high: 0
        }
      };
    });
    return edits;
  }

  class StyEngine {
    constructor() {
      this.styleName = "Estilo Base C";
      this.activePresetId = "base_c";
      this.tempo = 100;
      this.timeSignature = "4/4";
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.midiOctaveShift = 0;
      this.creatorFullScreen = false;

      this.channelPrograms = {
        9: 0,
        10: 0,
        11: 33, // Finger Bass
        12: 25, // Steel Guitar
        13: 0,  // Grand Piano
        14: 48, // Strings Ensemble
        15: 56, // Trumpet / Brass
        16: 21  // Accordion
      };
      this.channelBanks = {};
      this.patterns = buildDefaultPatterns(2);
      this.clipboardChannel = null;

      // Soporte dedicado de edición y EQ exclusivamente para canales de estilo 11-16
      this.styleChannelEdits = buildDefaultStyleChannelEdits();
      this.styleEqConfig = { low: 0, mid: 0, high: 0 };

      this.library = [
        { id: "base_c", name: "Estilo Base C", bpm: 100, chord: "C" },
        { id: "cumbia_pop", name: "Cumbia / Ritmo", bpm: 96, chord: "Am" },
        { id: "balada_suave", name: "Balada Suave", bpm: 76, chord: "C" }
      ];
    }

    isStyleChannel(ch) {
      return STYLE_CHANNELS.includes(Number(ch));
    }

    _ensureChannelArray(sectionName, ch) {
      const sec = DEFAULT_SECTIONS.includes(sectionName) ? sectionName : "MAIN A";
      const channel = Number(ch);
      if (!this.patterns[sec]) {
        this.patterns[sec] = {};
      }
      if (!Array.isArray(this.patterns[sec][channel])) {
        this.patterns[sec][channel] = createEmptyBarSteps(2);
      }
      return this.patterns[sec][channel];
    }

    setSection(sectionName, audioEngine = null) {
      if (!DEFAULT_SECTIONS.includes(sectionName)) return;
      this.currentSection = sectionName;
      this._ensureChannelArray(sectionName, this.isStyleChannel(11) ? 11 : 10);
      if (audioEngine && typeof audioEngine.onStyleSectionChange === "function") {
        audioEngine.onStyleSectionChange(sectionName);
      }
    }

    setChord(chordSymbol) {
      if (Object.prototype.hasOwnProperty.call(CHORD_OFFSETS, chordSymbol)) {
        this.currentChord = chordSymbol;
      }
    }

    transposeNote(midiNote, chordSymbol = this.currentChord) {
      const base = clampNum(midiNote, 0, 127, 60);
      const rootSemi = CHORD_OFFSETS[chordSymbol] ?? 0;
      const offset = ((rootSemi + 6) % 12) - 6;
      return Math.round(clampNum(base + offset, 0, 127, 60));
    }

    getChannelEditConfig(ch) {
      const channel = Number(ch);
      if (!this.isStyleChannel(channel)) {
        return {
          octaveShift: 0,
          volume: 0.9,
          pan: 0,
          transposeEnable: true,
          eq: { low: 0, mid: 0, high: 0 }
        };
      }
      if (!this.styleChannelEdits[channel]) {
        this.styleChannelEdits[channel] = {
          octaveShift: 0,
          volume: 0.9,
          pan: 0,
          transposeEnable: true,
          eq: { low: 0, mid: 0, high: 0 }
        };
      }
      return this.styleChannelEdits[channel];
    }

    updateChannelEditConfig(ch, patch = {}, audioEngine = null) {
      const channel = Number(ch);
      if (!this.isStyleChannel(channel)) return null;
      const current = this.getChannelEditConfig(channel);
      const next = {
        ...current,
        ...patch,
        octaveShift: Math.round(clampNum(patch.octaveShift ?? current.octaveShift, -3, 3, 0)),
        volume: clampNum(patch.volume ?? current.volume, 0, 1.2, 0.9),
        pan: clampNum(patch.pan ?? current.pan, -1, 1, 0),
        transposeEnable: patch.transposeEnable !== undefined ? Boolean(patch.transposeEnable) : current.transposeEnable,
        eq: {
          low: clampNum(patch.eq?.low ?? current.eq?.low ?? 0, -12, 12, 0),
          mid: clampNum(patch.eq?.mid ?? current.eq?.mid ?? 0, -12, 12, 0),
          high: clampNum(patch.eq?.high ?? current.eq?.high ?? 0, -12, 12, 0)
        }
      };
      this.styleChannelEdits[channel] = next;

      // Delega el ajuste de ganancia/pan/EQ del canal al soporte Style si el motor de audio lo acepta
      if (audioEngine && typeof audioEngine.applyStyleChannelProfile === "function") {
        audioEngine.applyStyleChannelProfile(channel, next);
      }
      return next;
    }

    setChannelEq(ch, band, dbValue, audioEngine = null) {
      const channel = Number(ch);
      if (!this.isStyleChannel(channel)) return;
      const validBand = ["low", "mid", "high"].includes(band) ? band : "mid";
      const current = this.getChannelEditConfig(channel);
      const nextEq = {
        ...current.eq,
        [validBand]: clampNum(dbValue, -12, 12, 0)
      };
      this.updateChannelEditConfig(channel, { eq: nextEq }, audioEngine);
      this.styleEqConfig = { ...nextEq };
    }

    resetChannelEditConfig(ch, audioEngine = null) {
      const channel = Number(ch);
      if (!this.isStyleChannel(channel)) return;
      this.styleChannelEdits[channel] = {
        octaveShift: 0,
        volume: 0.9,
        pan: 0,
        transposeEnable: true,
        eq: { low: 0, mid: 0, high: 0 }
      };
      if (audioEngine && typeof audioEngine.applyStyleChannelProfile === "function") {
        audioEngine.applyStyleChannelProfile(channel, this.styleChannelEdits[channel]);
      }
    }

    setSectionBars(sectionName, barsCount) {
      const sec = DEFAULT_SECTIONS.includes(sectionName) ? sectionName : this.currentSection;
      const targetLen = Math.max(16, Math.min(128, Math.round(clampNum(barsCount, 1, 8, 2)) * 16));
      if (!this.patterns[sec]) this.patterns[sec] = {};

      ALL_PATTERN_CHANNELS.forEach((ch) => {
        const prev = Array.isArray(this.patterns[sec][ch]) ? this.patterns[sec][ch] : [];
        const next = Array.from({ length: targetLen }, (_, idx) => (Array.isArray(prev[idx]) ? [...prev[idx]] : []));
        this.patterns[sec][ch] = next;
      });
    }

    toggleStepNote(sectionName, ch, stepIdx, noteNum) {
      const arr = this._ensureChannelArray(sectionName, ch);
      const idx = Math.max(0, Math.floor(Number(stepIdx) || 0));
      while (arr.length <= idx) arr.push([]);
      const note = Math.round(clampNum(noteNum, 0, 127, 60));
      const pos = arr[idx].indexOf(note);
      if (pos >= 0) arr[idx].splice(pos, 1);
      else arr[idx].push(note);
    }

    recordLiveNote(sectionName, ch, stepIdx, noteNum) {
      const arr = this._ensureChannelArray(sectionName, ch);
      const idx = Math.max(0, Math.floor(Number(stepIdx) || 0));
      while (arr.length <= idx) arr.push([]);
      const note = Math.round(clampNum(noteNum, 0, 127, 60));
      if (!arr[idx].includes(note)) {
        arr[idx].push(note);
      }
    }

    duplicateBar1ToAll(sectionName, ch) {
      const arr = this._ensureChannelArray(sectionName, ch);
      const bar1 = arr.slice(0, 16);
      if (!bar1.length) return;
      for (let i = 0; i < arr.length; i++) {
        arr[i] = [...bar1[i % bar1.length]];
      }
    }

    copyChannel(sectionName, ch) {
      const arr = this._ensureChannelArray(sectionName, ch);
      this.clipboardChannel = cloneData(arr);
    }

    pasteChannel(sectionName, ch) {
      if (!Array.isArray(this.clipboardChannel)) return;
      const target = this._ensureChannelArray(sectionName, ch);
      for (let i = 0; i < target.length; i++) {
        target[i] = Array.isArray(this.clipboardChannel[i % this.clipboardChannel.length])
          ? [...this.clipboardChannel[i % this.clipboardChannel.length]]
          : [];
      }
    }

    clearChannel(sectionName, ch, barIndex = null) {
      const arr = this._ensureChannelArray(sectionName, ch);
      if (barIndex === null || barIndex === undefined) {
        for (let i = 0; i < arr.length; i++) arr[i] = [];
        return;
      }
      const start = Math.max(0, Math.floor(Number(barIndex) || 0)) * 16;
      const end = Math.min(arr.length, start + 16);
      for (let i = start; i < end; i++) {
        arr[i] = [];
      }
    }

    setChannelKeyNote(ch, slot, midiNote, audioEngine = null) {
      const channel = Number(ch);
      const note = Math.round(clampNum(midiNote, 0, 127, 60));
      const arr = this._ensureChannelArray(this.currentSection, channel);
      const step = Math.max(0, Math.min(arr.length - 1, Math.floor(Number(slot) || 0)));
      if (!arr[step].includes(note)) arr[step].push(note);
      if (audioEngine && typeof audioEngine.playSynthInstrument === "function") {
        audioEngine.playSynthInstrument(this.channelPrograms[channel] ?? 0, note, 0.2, 85, "accompaniment", channel);
      }
    }

    stepMidiOctave(delta) {
      this.midiOctaveShift = Math.round(clampNum((this.midiOctaveShift || 0) + Number(delta || 0), -3, 3, 0));
    }

    setCreatorFullScreen(flag) {
      this.creatorFullScreen = Boolean(flag);
    }

    selectLibraryStyle(presetId, audioEngine = null) {
      const item = this.library.find((x) => x.id === presetId);
      if (!item) return null;
      this.activePresetId = item.id;
      this.styleName = item.name;
      this.tempo = item.bpm || 100;
      if (item.chord && CHORD_OFFSETS[item.chord] !== undefined) {
        this.currentChord = item.chord;
      }
      this.syncToAudioEngine(audioEngine);
      return item;
    }

    applyParsedStyleData(parsed, audioEngine = null) {
      if (!parsed || typeof parsed !== "object") return;
      if (typeof parsed.name === "string" && parsed.name.trim()) {
        this.styleName = parsed.name.trim();
      }
      if (typeof parsed.tempo === "number") {
        this.tempo = Math.round(clampNum(parsed.tempo, 40, 280, 100));
      }
      if (typeof parsed.currentSection === "string" && DEFAULT_SECTIONS.includes(parsed.currentSection)) {
        this.currentSection = parsed.currentSection;
      }
      if (parsed.patterns && typeof parsed.patterns === "object") {
        this.patterns = cloneData(parsed.patterns);
      }
      if (parsed.channelPrograms && typeof parsed.channelPrograms === "object") {
        this.channelPrograms = { ...this.channelPrograms, ...cloneData(parsed.channelPrograms) };
      }
      if (parsed.channelBanks && typeof parsed.channelBanks === "object") {
        this.channelBanks = cloneData(parsed.channelBanks);
      }
      if (parsed.styleChannelEdits && typeof parsed.styleChannelEdits === "object") {
        STYLE_CHANNELS.forEach((ch) => {
          if (parsed.styleChannelEdits[ch]) {
            this.updateChannelEditConfig(ch, parsed.styleChannelEdits[ch], audioEngine);
          }
        });
      }
      this.syncToAudioEngine(audioEngine);
    }

    async loadStyFile(file, audioEngine = null) {
      if (!file) return null;
      const text = await file.text();
      try {
        const parsed = JSON.parse(text);
        this.applyParsedStyleData(parsed, audioEngine);
        return parsed;
      } catch (_) {
        this.styleName = file.name.replace(/\.[^.]+$/, "") || "Estilo Cargado";
        this.syncToAudioEngine(audioEngine);
        return null;
      }
    }

    exportStyBlob(tempoOverride = null) {
      const payload = {
        format: "workstation_sty_v1",
        name: this.styleName,
        tempo: Math.round(clampNum(tempoOverride ?? this.tempo, 40, 280, 100)),
        timeSignature: this.timeSignature,
        currentSection: this.currentSection,
        patterns: cloneData(this.patterns),
        channelPrograms: cloneData(this.channelPrograms),
        channelBanks: cloneData(this.channelBanks),
        styleChannelEdits: cloneData(this.styleChannelEdits)
      };
      return new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    }

    syncToAudioEngine(audioEngine) {
      if (!audioEngine) return;
      STYLE_CHANNELS.forEach((ch) => {
        const cfg = this.getChannelEditConfig(ch);
        if (typeof audioEngine.applyStyleChannelProfile === "function") {
          audioEngine.applyStyleChannelProfile(ch, cfg);
        }
      });
    }
  }

  window.StyEngine = StyEngine;
})();
