(function () {
  "use strict";

  const DEFAULT_SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const STYLE_CHANNELS = [11, 12, 13, 14, 15, 16];
  const ALL_PATTERN_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];

  const BASS_MIN_NOTE = 24; // C1
  const BASS_MAX_NOTE = 43; // G2

  const BASS_FORMULAS_C1_TO_G2 = {
    C: { tonic: 36, dominant: 31 }, // C2 / G1
    D: { tonic: 38, dominant: 33 }, // D2 / A1
    E: { tonic: 28, dominant: 35 }, // E1 / B1
    F: { tonic: 29, dominant: 36 }, // F1 / C2
    G: { tonic: 31, dominant: 38 }, // G1 / D2
    A: { tonic: 33, dominant: 40 }, // A1 / E2
    B: { tonic: 35, dominant: 42 }  // B1 / F#2
  };

  const CHORD_OFFSETS = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11
  };

  function clampNum(v, min, max, fallback = min) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function fitBassToRange(midiNote) {
    let n = Math.round(Number(midiNote));
    if (!Number.isFinite(n)) return 36;
    while (n > BASS_MAX_NOTE) n -= 12;
    while (n < BASS_MIN_NOTE) n += 12;
    return clampNum(n, BASS_MIN_NOTE, BASS_MAX_NOTE, 36);
  }

  function foldBassToLowRange(midiNote, chordSymbol = "C") {
    const chordKey = BASS_FORMULAS_C1_TO_G2[chordSymbol] ? chordSymbol : "C";
    const formula = BASS_FORMULAS_C1_TO_G2[chordKey] || BASS_FORMULAS_C1_TO_G2.C;
    const tonic = fitBassToRange(formula.tonic);
    const dominant = fitBassToRange(formula.dominant);
    const pool = tonic === dominant ? [tonic] : [tonic, dominant];

    const target = fitBassToRange(midiNote);
    let best = pool[0];
    let bestDist = Math.abs(pool[0] - target);
    for (let i = 1; i < pool.length; i++) {
      const dist = Math.abs(pool[i] - target);
      if (dist < bestDist) {
        best = pool[i];
        bestDist = dist;
      }
    }
    return best;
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

    const mainA = out["MAIN A"];
    if (mainA) {
      const cTonic = foldBassToLowRange(36, "C");
      const cDominant = foldBassToLowRange(31, "C");
      for (let s = 0; s < 32; s++) {
        const beatStep = s % 4;
        if (beatStep === 0 || beatStep === 2) {
          mainA[10][s].push(36);
        }
        if (beatStep === 1 || beatStep === 3) {
          mainA[10][s].push(38);
        }
        mainA[10][s].push(42);
        if (beatStep === 0) {
          mainA[11][s].push(cTonic);
        } else if (beatStep === 2) {
          mainA[11][s].push(cDominant);
        }
        if (beatStep === 2) {
          mainA[13][s].push(60);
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
      this.sectionBars = {
        "INTRO A": 2,
        "MAIN A": 2,
        "MAIN B": 2,
        "FILL A": 2,
        "BREAK": 2,
        "ENDING A": 2
      };

      this.channelPrograms = {
        9: 0,
        10: 0,
        11: 33,
        12: 25,
        13: 0,
        14: 48,
        15: 56,
        16: 21
      };
      this.channelBanks = {};
      this.patterns = buildDefaultPatterns(2);
      this.clipboardChannel = null;

      this.styleChannelEdits = buildDefaultStyleChannelEdits();
      this.styleEqConfig = { low: 0, mid: 0, high: 0 };

      this.library = [
        { id: "base_c", name: "Estilo Base C", bpm: 100, chord: "C" },
        { id: "cumbia_pop", name: "Cumbia / Ritmo", bpm: 96, chord: "A" },
        { id: "balada_suave", name: "Balada Suave", bpm: 76, chord: "C" }
      ];
    }

    isStyleChannel(ch) {
      return STYLE_CHANNELS.includes(Number(ch));
    }

    getSectionBars(sectionName) {
      const sec = DEFAULT_SECTIONS.includes(sectionName) ? sectionName : this.currentSection;
      const b = Number(this.sectionBars?.[sec]);
      if (Number.isFinite(b) && b >= 1 && b <= 8) return Math.round(b);
      const arr = this.patterns?.[sec]?.[10] || this.patterns?.[sec]?.[11];
      if (Array.isArray(arr) && arr.length > 0) {
        return Math.max(1, Math.min(8, Math.ceil(arr.length / 16)));
      }
      return 2;
    }

    _ensureChannelArray(sectionName, ch) {
      const sec = DEFAULT_SECTIONS.includes(sectionName) ? sectionName : "MAIN A";
      const channel = Number(ch);
      if (!this.patterns[sec]) {
        this.patterns[sec] = {};
      }
      if (!Array.isArray(this.patterns[sec][channel])) {
        this.patterns[sec][channel] = createEmptyBarSteps(this.getSectionBars(sec));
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

    transposeNote(midiNote, chordSymbol = this.currentChord, ch = null) {
      const base = clampNum(midiNote, 0, 127, 60);
      if (Number(ch) === 11) {
        return foldBassToLowRange(base, chordSymbol);
      }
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
        volume: clampNum(patch.volume ?? current.volume, 0, 1.5, 0.9),
        pan: clampNum(patch.pan ?? current.pan, -1, 1, 0),
        transposeEnable: patch.transposeEnable !== undefined ? Boolean(patch.transposeEnable) : current.transposeEnable,
        eq: {
          low: clampNum(patch.eq?.low ?? current.eq?.low ?? 0, -12, 12, 0),
          mid: clampNum(patch.eq?.mid ?? current.eq?.mid ?? 0, -12, 12, 0),
          high: clampNum(patch.eq?.high ?? current.eq?.high ?? 0, -12, 12, 0)
        }
      };
      this.styleChannelEdits[channel] = next;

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
      const bars = Math.round(clampNum(barsCount, 1, 8, 2));
      this.sectionBars[sec] = bars;
      const targetLen = Math.max(16, Math.min(128, bars * 16));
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
      const raw = Math.round(clampNum(noteNum, 0, 127, 60));
      const note = Number(ch) === 11 ? foldBassToLowRange(raw, this.currentChord) : raw;
      const pos = arr[idx].indexOf(note);
      if (pos >= 0) arr[idx].splice(pos, 1);
      else arr[idx].push(note);
    }

    recordLiveNote(sectionName, ch, stepIdx, noteNum) {
      const arr = this._ensureChannelArray(sectionName, ch);
      const idx = Math.max(0, Math.floor(Number(stepIdx) || 0));
      while (arr.length <= idx) arr.push([]);
      const raw = Math.round(clampNum(noteNum, 0, 127, 60));
      const note = Number(ch) === 11 ? foldBassToLowRange(raw, this.currentChord) : raw;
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
      const raw = Math.round(clampNum(midiNote, 0, 127, 60));
      const note = channel === 11 ? foldBassToLowRange(raw, this.currentChord) : raw;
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
      if (parsed.sectionBars && typeof parsed.sectionBars === "object") {
        DEFAULT_SECTIONS.forEach((sec) => {
          if (parsed.sectionBars[sec] !== undefined) {
            this.sectionBars[sec] = Math.round(clampNum(parsed.sectionBars[sec], 1, 8, 2));
          }
        });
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
        sectionBars: cloneData(this.sectionBars),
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
