(function () {
  "use strict";

  const DEFAULT_SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const STYLE_CHANNELS = [11, 12, 13, 14, 15, 16];
  const ALL_PATTERN_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];

  const PSR_BASS_MIN_NOTE = 28; // E1
  const PSR_BASS_MAX_NOTE = 55; // G3
  const PSR_BASS_DEFAULT_NOTE = 36; // C2

  const NOTE_NAME_TO_SEMI = {
    C: 0, "C#": 1, DB: 1,
    D: 2, "D#": 3, EB: 3,
    E: 4, FB: 4,
    F: 5, "F#": 6, GB: 6,
    G: 7, "G#": 8, AB: 8,
    A: 9, "A#": 10, BB: 10,
    B: 11, CB: 11
  };

  const SEMI_TO_NOTE_NAME = {
    0: "C", 1: "C#", 2: "D", 3: "Eb", 4: "E", 5: "F",
    6: "F#", 7: "G", 8: "Ab", 9: "A", 10: "Bb", 11: "B"
  };

  const CHORD_QUALITIES = {
    maj:  { intervals: [0, 4, 7],       third: 4, fifth: 7, seventh: null },
    m:    { intervals: [0, 3, 7],       third: 3, fifth: 7, seventh: null },
    "7":  { intervals: [0, 4, 7, 10],   third: 4, fifth: 7, seventh: 10 },
    maj7: { intervals: [0, 4, 7, 11],   third: 4, fifth: 7, seventh: 11 },
    m7:   { intervals: [0, 3, 7, 10],   third: 3, fifth: 7, seventh: 10 },
    m7b5: { intervals: [0, 3, 6, 10],   third: 3, fifth: 6, seventh: 10 },
    dim:  { intervals: [0, 3, 6],       third: 3, fifth: 6, seventh: null },
    aug:  { intervals: [0, 4, 8],       third: 4, fifth: 8, seventh: null },
    sus2: { intervals: [0, 2, 7],       third: 2, fifth: 7, seventh: null },
    sus4: { intervals: [0, 5, 7],       third: 5, fifth: 7, seventh: null },
    "6":  { intervals: [0, 4, 7, 9],    third: 4, fifth: 7, seventh: 9 },
    m6:   { intervals: [0, 3, 7, 9],    third: 3, fifth: 7, seventh: 9 },
    add9: { intervals: [0, 4, 7, 14],   third: 4, fifth: 7, seventh: null },
    "9":  { intervals: [0, 4, 7, 10, 14], third: 4, fifth: 7, seventh: 10 }
  };

  const CHORD_OFFSETS = {
    C: 0, "C#": 1, Db: 1,
    D: 2, "D#": 3, Eb: 3,
    E: 4,
    F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8,
    A: 9, "A#": 10, Bb: 10,
    B: 11
  };

  function clampNum(v, min, max, fallback = min) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function fitBassToRange(midiNote) {
    let n = Math.round(Number(midiNote));
    if (!Number.isFinite(n)) return PSR_BASS_DEFAULT_NOTE;
    while (n < PSR_BASS_MIN_NOTE) n += 12;
    while (n > PSR_BASS_MAX_NOTE) n -= 12;
    return clampNum(n, PSR_BASS_MIN_NOTE, PSR_BASS_MAX_NOTE, PSR_BASS_DEFAULT_NOTE);
  }

  function normalizeRootToken(token) {
    if (!token) return null;
    const clean = String(token).trim().toUpperCase();
    const match = clean.match(/^([A-G])([#B])?$/);
    if (!match) return null;
    const key = `${match[1]}${match[2] || ""}`;
    return Object.prototype.hasOwnProperty.call(NOTE_NAME_TO_SEMI, key) ? key : null;
  }

  function formatRootDisplay(rootKey) {
    const semi = NOTE_NAME_TO_SEMI[rootKey];
    if (semi === undefined) return "C";
    if (rootKey.includes("B") && rootKey.length > 1) {
      return `${rootKey[0]}b`;
    }
    return SEMI_TO_NOTE_NAME[semi] || rootKey;
  }

  function parseChordSymbol(symbol = "C") {
    const raw = String(symbol || "C").trim();
    const slashParts = raw.split("/");
    const mainPart = slashParts[0].trim();
    const bassPart = slashParts[1] ? slashParts[1].trim() : "";

    const m = mainPart.match(/^([A-Ga-g])([#b♯♭])?(.*)$/);
    if (!m) {
      return {
        symbol: "C",
        root: "C",
        rootSemi: 0,
        quality: "maj",
        bass: "C",
        bassSemi: 0,
        intervals: CHORD_QUALITIES.maj.intervals
      };
    }

    const acc = m[2] === "♯" ? "#" : m[2] === "♭" ? "b" : (m[2] || "");
    const rootToken = normalizeRootToken(`${m[1]}${acc}`) || "C";
    const root = formatRootDisplay(rootToken);
    const rootSemi = NOTE_NAME_TO_SEMI[rootToken];

    let suffix = (m[3] || "").trim().toLowerCase();
    if (suffix === "" || suffix === "maj") suffix = "maj";
    else if (suffix === "min" || suffix === "-") suffix = "m";
    else if (suffix === "min7" || suffix === "-7") suffix = "m7";
    else if (suffix === "mmaj7") suffix = "maj7";
    else if (suffix === "dim7" || suffix === "o") suffix = "dim";
    else if (suffix === "+") suffix = "aug";

    const quality = Object.prototype.hasOwnProperty.call(CHORD_QUALITIES, suffix) ? suffix : "maj";

    let bass = root;
    let bassSemi = rootSemi;
    if (bassPart) {
      const bm = bassPart.match(/^([A-Ga-g])([#b♯♭])?$/);
      if (bm) {
        const bAcc = bm[2] === "♯" ? "#" : bm[2] === "♭" ? "b" : (bm[2] || "");
        const bToken = normalizeRootToken(`${bm[1]}${bAcc}`);
        if (bToken) {
          bass = formatRootDisplay(bToken);
          bassSemi = NOTE_NAME_TO_SEMI[bToken];
        }
      }
    }

    const qDef = CHORD_QUALITIES[quality] || CHORD_QUALITIES.maj;
    const cleanSymbol = bassSemi !== rootSemi
      ? `${root}${quality === "maj" ? "" : quality}/${bass}`
      : `${root}${quality === "maj" ? "" : quality}`;

    return {
      symbol: cleanSymbol,
      root,
      rootSemi,
      quality,
      bass,
      bassSemi,
      intervals: qDef.intervals.slice()
    };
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
          mainA[11][s].push(36); // C2
        } else if (beatStep === 2) {
          mainA[11][s].push(31); // G1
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
        { id: "cumbia_pop", name: "Cumbia / Ritmo", bpm: 96, chord: "Am" },
        { id: "balada_suave", name: "Balada Suave", bpm: 76, chord: "Cmaj7" }
      ];
    }

    parseChord(chordSymbol = this.currentChord) {
      return parseChordSymbol(chordSymbol);
    }

    getChordOffsetSemitones(chordSymbol = this.currentChord) {
      if (Object.prototype.hasOwnProperty.call(CHORD_OFFSETS, chordSymbol)) {
        return CHORD_OFFSETS[chordSymbol];
      }
      return parseChordSymbol(chordSymbol).rootSemi;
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
      const parsed = parseChordSymbol(chordSymbol);
      this.currentChord = parsed.symbol;
      return parsed;
    }

    detectChordFromNotes(midiNotes = []) {
      const nums = Array.isArray(midiNotes)
        ? midiNotes.map((n) => Number(n)).filter((n) => Number.isFinite(n))
        : [];
      if (!nums.length) return this.parseChord(this.currentChord);

      const lowestMidi = Math.min(...nums);
      const lowestPc = (((lowestMidi % 12) + 12) % 12);
      const pcs = Array.from(new Set(nums.map((n) => (((Math.round(n) % 12) + 12) % 12))));

      if (pcs.length === 1) {
        const singleRoot = SEMI_TO_NOTE_NAME[pcs[0]] || "C";
        return parseChordSymbol(singleRoot);
      }

      const qualityPatterns = [
        { q: "m7b5", set: [0, 3, 6, 10] },
        { q: "maj7", set: [0, 4, 7, 11] },
        { q: "m7",   set: [0, 3, 7, 10] },
        { q: "7",    set: [0, 4, 7, 10] },
        { q: "m6",   set: [0, 3, 7, 9] },
        { q: "6",    set: [0, 4, 7, 9] },
        { q: "sus4", set: [0, 5, 7] },
        { q: "sus2", set: [0, 2, 7] },
        { q: "aug",  set: [0, 4, 8] },
        { q: "dim",  set: [0, 3, 6] },
        { q: "m",    set: [0, 3, 7] },
        { q: "maj",  set: [0, 4, 7] }
      ];

      let best = { rootPc: pcs[0], quality: "maj", score: -999 };
      for (const candRoot of pcs) {
        const rel = pcs.map((p) => (((p - candRoot) % 12) + 12) % 12);
        for (const pat of qualityPatterns) {
          const matches = pat.set.filter((iv) => rel.includes(iv)).length;
          const extra = rel.filter((iv) => !pat.set.includes(iv)).length;
          const score = matches * 12 - extra * 4 + (candRoot === lowestPc ? 3 : 0);
          if (matches >= Math.min(2, pat.set.length) && score > best.score) {
            best = { rootPc: candRoot, quality: pat.q, score };
          }
        }
      }

      const rootName = SEMI_TO_NOTE_NAME[best.rootPc] || "C";
      const bassName = SEMI_TO_NOTE_NAME[lowestPc] || rootName;
      const qSuffix = best.quality === "maj" ? "" : best.quality;
      const symbol = lowestPc !== best.rootPc ? `${rootName}${qSuffix}/${bassName}` : `${rootName}${qSuffix}`;
      return parseChordSymbol(symbol);
    }

    getChordVoicing(chordSymbol = this.currentChord, baseRootMidi = 48, globalTranspose = 0) {
      const info = parseChordSymbol(chordSymbol);
      const qDef = CHORD_QUALITIES[info.quality] || CHORD_QUALITIES.maj;
      const root = clampNum(Number(baseRootMidi) + info.rootSemi + (Number(globalTranspose) || 0), 24, 96, 48);
      return qDef.intervals.map((semi) => Math.round(clampNum(root + semi, 0, 127, 60)));
    }

    resolvePatternNote(rawNote, ch, chordSymbol = this.currentChord, globalTranspose = 0, octDelta = 0) {
      const channel = Number(ch);
      const base = Number(rawNote);
      if (!Number.isFinite(base)) return channel === 11 ? PSR_BASS_DEFAULT_NOTE : 60;
      if (channel === 10 || channel === 9) return Math.round(clampNum(base, 0, 127, 36));

      const cfg = this.getChannelEditConfig(channel);
      const info = parseChordSymbol(chordSymbol);
      const qDef = CHORD_QUALITIES[info.quality] || CHORD_QUALITIES.maj;
      const transSemi = cfg?.transposeEnable !== false ? (Number(globalTranspose) || 0) : 0;
      const totalOct = (Number(cfg?.octaveShift) || 0) + (Number(octDelta) || 0);

      const activeSemi = (channel === 11 && info.bassSemi !== info.rootSemi)
        ? info.bassSemi
        : info.rootSemi;

      let resolved = base + activeSemi + transSemi + totalOct * 12;

      if (channel >= 12 && channel <= 16) {
        const pcInC = (((Math.round(base) % 12) + 12) % 12);
        if (pcInC === 4 && qDef.third !== 4) {
          resolved += (qDef.third - 4);
        } else if (pcInC === 7 && qDef.fifth !== 7) {
          resolved += (qDef.fifth - 7);
        }
      }

      if (channel === 11) {
        return fitBassToRange(resolved);
      }
      return Math.round(clampNum(resolved, 21, 108, Math.round(base)));
    }

    transposeNote(midiNote, chordSymbol = this.currentChord, ch = null) {
      return this.resolvePatternNote(midiNote, ch ?? 13, chordSymbol, 0, 0);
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
      const note = Number(ch) === 11 ? fitBassToRange(raw) : raw;
      const pos = arr[idx].indexOf(note);
      if (pos >= 0) arr[idx].splice(pos, 1);
      else arr[idx].push(note);
    }

    recordLiveNote(sectionName, ch, stepIdx, noteNum) {
      const arr = this._ensureChannelArray(sectionName, ch);
      const idx = Math.max(0, Math.floor(Number(stepIdx) || 0));
      while (arr.length <= idx) arr.push([]);
      const raw = Math.round(clampNum(noteNum, 0, 127, 60));
      const note = Number(ch) === 11 ? fitBassToRange(raw) : raw;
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
      const note = channel === 11 ? fitBassToRange(raw) : raw;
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
      if (item.chord) {
        this.setChord(item.chord);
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
      if (typeof parsed.currentChord === "string" && parsed.currentChord.trim()) {
        this.setChord(parsed.currentChord.trim());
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
        currentChord: this.currentChord,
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
