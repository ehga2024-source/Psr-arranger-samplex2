(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const DRAFT_STORAGE_KEY = "WorkstationActiveStyleDraft_v1";

  const NOTE_TO_SEMI = {
    C: 0, "C#": 1, Db: 1,
    D: 2, "D#": 3, Eb: 3,
    E: 4, Fb: 4,
    F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8,
    A: 9, "A#": 10, Bb: 10,
    B: 11, Cb: 11
  };

  function parseChordSymbol(symbol) {
    const raw = String(symbol || "C").trim();
    let mainPart = raw;
    let slashBassNote = null;

    const slashIdx = raw.indexOf("/");
    if (slashIdx > 0) {
      mainPart = raw.slice(0, slashIdx).trim();
      const bassRaw = raw.slice(slashIdx + 1).trim();
      const mBass = bassRaw.match(/^([A-G][#b]?)/);
      if (mBass && NOTE_TO_SEMI[mBass[1]] !== undefined) {
        slashBassNote = NOTE_TO_SEMI[mBass[1]];
      }
    }

    const mRoot = mainPart.match(/^([A-G][#b]?)(.*)$/);
    const rootName = mRoot ? mRoot[1] : "C";
    const qualityRaw = mRoot ? mRoot[2].toLowerCase() : "";
    const rootSemi = NOTE_TO_SEMI[rootName] ?? 0;

    let intervals = [0, 4, 7];
    if (qualityRaw.includes("dim")) {
      intervals = [0, 3, 6];
    } else if (qualityRaw.includes("aug")) {
      intervals = [0, 4, 8];
    } else if (qualityRaw.includes("sus4")) {
      intervals = [0, 5, 7];
    } else if (qualityRaw.includes("sus2")) {
      intervals = [0, 2, 7];
    } else if (qualityRaw.startsWith("m") && !qualityRaw.startsWith("maj")) {
      intervals = qualityRaw.includes("7") ? [0, 3, 7, 10] : [0, 3, 7];
    } else if (qualityRaw.includes("maj7")) {
      intervals = [0, 4, 7, 11];
    } else if (qualityRaw.includes("7")) {
      intervals = [0, 4, 7, 10];
    }

    return {
      symbol: raw,
      rootSemi,
      bassSemi: slashBassNote !== null ? slashBassNote : rootSemi,
      intervals
    };
  }

  function createEmptySectionPatterns(bars) {
    const steps = bars * 16;
    const obj = {};
    CHANNELS.forEach((ch) => {
      obj[ch] = Array.from({ length: steps }, () => []);
    });
    return obj;
  }

  function buildPolkaBassBar(base, isTurnaround) {
    const bassNotes = Array.from({ length: 16 }, () => []);
    bassNotes[0].push({ note: 36, vel: 112, gateSteps: 2.8 });
    bassNotes[3].push({ note: 43, vel: 90, gateSteps: 2.6 });
    bassNotes[6].push({ note: 43, vel: 104, gateSteps: 2.2 });
    bassNotes[8].push({ note: isTurnaround ? 40 : 36, vel: 108, gateSteps: 2.8 });
    bassNotes[11].push({ note: 43, vel: 92, gateSteps: 2.6 });
    bassNotes[14].push({ note: isTurnaround ? 45 : 43, vel: 100, gateSteps: 2.2 });
    return { base, bassNotes };
  }

  function createPolkaParaguayaPatterns(bars) {
    const secObj = createEmptySectionPatterns(bars);
    const totalSteps = bars * 16;

    for (let s = 0; s < totalSteps; s++) {
      const stepInBar = s % 16;
      if (stepInBar === 0 || stepInBar === 8) {
        secObj[10][s].push({ note: 36, vel: 108, gateSteps: 1 });
        secObj[10][s].push({ note: 42, vel: 85, gateSteps: 1 });
      } else if (stepInBar === 4 || stepInBar === 12) {
        secObj[10][s].push({ note: 38, vel: 96, gateSteps: 1 });
        secObj[10][s].push({ note: 42, vel: 82, gateSteps: 1 });
      } else if (stepInBar === 2 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) {
        secObj[10][s].push({ note: 42, vel: 72, gateSteps: 1 });
      }
    }

    for (let b = 0; b < bars; b++) {
      const isTurnaround = (b === bars - 1) && bars > 1;
      const { base, bassNotes } = buildPolkaBassBar(b * 16, isTurnaround);
      for (let i = 0; i < 16; i++) {
        if (bassNotes[i].length > 0) {
          secObj[11][base + i].push(...bassNotes[i]);
        }
      }
    }

    return secObj;
  }

  class StyEngine {
    constructor() {
      this._initDefaults("Polka Paraguaya", 128, "2/4", "polka_py", true);
      this.loadDraftFromStorage();
    }

    _initDefaults(styleName, tempo, timeSignature, presetId, fillPolka) {
      this.styleName = styleName;
      this.tempo = tempo;
      this.timeSignature = timeSignature;
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.activePresetId = presetId;
      this.otsState = { bankIndex: 0, slotIndex: 0 };
      this._creatorFullScreen = false;
      this._clipboardChannel = null;

      this.sectionBars = {
        "INTRO A": 2,
        "MAIN A": 2,
        "MAIN B": 2,
        "FILL A": 1,
        "BREAK": 1,
        "ENDING A": 2
      };

      this.channelPrograms = {
        10: 0,
        9: 0,
        11: 33,
        12: 24,
        13: 21,
        14: 48,
        15: 56,
        16: 21
      };

      this.channelBanks = {};
      this.channelEditConfig = {};
      this.channelRules = {};
      CHANNELS.forEach((ch) => {
        this.channelEditConfig[ch] = { volume: 0.95, pan: 0, octaveShift: 0 };
        this.channelRules[ch] = {
          ntr: ch === 11 ? "root" : (ch >= 15 ? "melody" : "root"),
          ntt: ch >= 15 ? "melody" : "chord",
          followSlashBass: ch === 11,
          keepOctaveWindow: true
        };
      });

      this.patterns = {};
      SECTIONS.forEach((sec) => {
        this.patterns[sec] = fillPolka
          ? createPolkaParaguayaPatterns(this.sectionBars[sec] || 2)
          : createEmptySectionPatterns(this.sectionBars[sec] || 2);
      });

      this.library = [
        { id: "polka_py", name: "Polka Paraguaya (128 BPM)" },
        { id: "base_c", name: "Estilo Base C (100 BPM)" }
      ];
    }

    createNewStyle(name = "Nuevo Estilo", bpm = 120, timeSig = "2/4") {
      this._initDefaults(
        String(name || "Nuevo Estilo").trim() || "Nuevo Estilo",
        Math.max(40, Math.min(280, Number(bpm) || 120)),
        timeSig || "2/4",
        "custom_new",
        false
      );
      this.saveDraftToStorage();
    }

    exportSnapshot() {
      return {
        styleName: this.styleName,
        tempo: this.tempo,
        timeSignature: this.timeSignature,
        currentSection: this.currentSection,
        currentChord: this.currentChord,
        activePresetId: this.activePresetId,
        otsState: this.otsState
          ? {
              bankIndex: Math.max(0, Number(this.otsState.bankIndex) || 0),
              slotIndex: Math.max(0, Number(this.otsState.slotIndex) || 0)
            }
          : { bankIndex: 0, slotIndex: 0 },
        sectionBars: { ...this.sectionBars },
        channelPrograms: { ...this.channelPrograms },
        channelBanks: { ...this.channelBanks },
        channelEditConfig: JSON.parse(JSON.stringify(this.channelEditConfig)),
        channelRules: JSON.parse(JSON.stringify(this.channelRules)),
        patterns: JSON.parse(JSON.stringify(this.patterns))
      };
    }

    applySnapshot(parsed) {
      if (!parsed || typeof parsed !== "object") return false;
      if (parsed.styleName) this.styleName = String(parsed.styleName);
      if (parsed.tempo) this.tempo = Math.max(40, Math.min(280, Number(parsed.tempo) || this.tempo));
      if (parsed.timeSignature) this.timeSignature = String(parsed.timeSignature);
      if (parsed.currentSection && SECTIONS.includes(parsed.currentSection)) {
        this.currentSection = parsed.currentSection;
      }
      if (parsed.currentChord) this.currentChord = String(parsed.currentChord);
      if (parsed.activePresetId) this.activePresetId = parsed.activePresetId;
      if (parsed.otsState && typeof parsed.otsState === "object") {
        this.otsState = {
          bankIndex: Math.max(0, Number(parsed.otsState.bankIndex) || 0),
          slotIndex: Math.max(0, Number(parsed.otsState.slotIndex) || 0)
        };
      }
      if (parsed.sectionBars && typeof parsed.sectionBars === "object") {
        this.sectionBars = { ...this.sectionBars, ...parsed.sectionBars };
      }
      if (parsed.channelPrograms && typeof parsed.channelPrograms === "object") {
        this.channelPrograms = { ...this.channelPrograms, ...parsed.channelPrograms };
      }
      if (parsed.channelBanks && typeof parsed.channelBanks === "object") {
        this.channelBanks = { ...this.channelBanks, ...parsed.channelBanks };
      }
      if (parsed.channelEditConfig && typeof parsed.channelEditConfig === "object") {
        CHANNELS.forEach((ch) => {
          if (parsed.channelEditConfig[ch]) {
            this.channelEditConfig[ch] = {
              ...this.getChannelEditConfig(ch),
              ...parsed.channelEditConfig[ch]
            };
          }
        });
      }
      if (parsed.channelRules && typeof parsed.channelRules === "object") {
        this.channelRules = { ...this.channelRules, ...JSON.parse(JSON.stringify(parsed.channelRules)) };
      }
      if (parsed.patterns && typeof parsed.patterns === "object") {
        this.patterns = JSON.parse(JSON.stringify(parsed.patterns));
      }
      return true;
    }

    saveDraftToStorage() {
      try {
        if (!window.localStorage) return;
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.exportSnapshot()));
      } catch (_) {}
    }

    loadDraftFromStorage() {
      try {
        if (!window.localStorage) return false;
        const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return this.applySnapshot(parsed);
      } catch (_) {
        return false;
      }
    }

    setCreatorFullScreen(flag) {
      this._creatorFullScreen = Boolean(flag);
      this.saveDraftToStorage();
    }

    getSectionBars(sec) {
      return Number(this.sectionBars[sec] || 2);
    }

    setSectionBars(sec, bars) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const clamped = Math.max(1, Math.min(8, Number(bars) || 2));
      this.sectionBars[targetSec] = clamped;
      const targetLen = clamped * 16;

      if (!this.patterns[targetSec]) {
        this.patterns[targetSec] = createEmptySectionPatterns(clamped);
        this.saveDraftToStorage();
        return;
      }

      CHANNELS.forEach((ch) => {
        const cur = Array.isArray(this.patterns[targetSec][ch]) ? this.patterns[targetSec][ch] : [];
        if (cur.length < targetLen) {
          this.patterns[targetSec][ch] = [
            ...cur,
            ...Array.from({ length: targetLen - cur.length }, () => [])
          ];
        } else if (cur.length > targetLen) {
          this.patterns[targetSec][ch] = cur.slice(0, targetLen);
        }
      });
      this.saveDraftToStorage();
    }

    setSection(sec) {
      if (SECTIONS.includes(sec)) {
        this.currentSection = sec;
        this.saveDraftToStorage();
      }
    }

    setChord(symbol) {
      if (symbol) {
        this.currentChord = String(symbol).trim();
        this.saveDraftToStorage();
      }
    }

    getChannelRule(ch) {
      return this.channelRules[Number(ch)] || {
        ntr: "root",
        ntt: "chord",
        followSlashBass: Number(ch) === 11,
        keepOctaveWindow: true
      };
    }

    setChannelRule(ch, patch = {}) {
      const c = Number(ch);
      this.channelRules[c] = { ...this.getChannelRule(c), ...patch };
      this.saveDraftToStorage();
      return this.channelRules[c];
    }

    getChannelEditConfig(ch) {
      return this.channelEditConfig[Number(ch)] || { volume: 0.9, pan: 0, octaveShift: 0 };
    }

    updateChannelEditConfig(ch, patch = {}) {
      const c = Number(ch);
      const cur = this.getChannelEditConfig(c);
      const nextOct = patch.octaveShift !== undefined
        ? Math.max(-2, Math.min(2, Math.round(Number(patch.octaveShift) || 0)))
        : (cur.octaveShift ?? 0);
      this.channelEditConfig[c] = {
        ...cur,
        ...patch,
        octaveShift: nextOct
      };
      this.saveDraftToStorage();
      return this.channelEditConfig[c];
    }

    stepChannelOctave(ch, delta = 1) {
      const c = Number(ch);
      const cur = this.getChannelEditConfig(c);
      const nextOct = Math.max(-2, Math.min(2, (Number(cur.octaveShift) || 0) + Number(delta)));
      return this.updateChannelEditConfig(c, { octaveShift: nextOct });
    }

    applyPolkaParaguayaBassPattern(sec = null, barsCount = null) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const bars = Math.max(1, Math.min(8, Number(barsCount || this.getSectionBars(targetSec) || 2)));
      this.setSectionBars(targetSec, bars);
      this.tempo = 128;
      this.timeSignature = "2/4";
      this.styleName = "Polka Paraguaya";
      this.activePresetId = "polka_py";

      if (!this.patterns[targetSec]) {
        this.patterns[targetSec] = createEmptySectionPatterns(bars);
      }

      const totalSteps = bars * 16;
      const bassArr = Array.from({ length: totalSteps }, () => []);

      for (let b = 0; b < bars; b++) {
        const isLastBar = (b === bars - 1) && bars > 1;
        const { base, bassNotes } = buildPolkaBassBar(b * 16, isLastBar);
        for (let i = 0; i < 16; i++) {
          if (bassNotes[i].length > 0) {
            bassArr[base + i].push(...bassNotes[i]);
          }
        }
      }

      this.patterns[targetSec][11] = bassArr;
      this.channelPrograms[11] = 33;
      this.channelRules[11] = {
        ntr: "root",
        ntt: "chord",
        followSlashBass: true,
        keepOctaveWindow: true
      };
      this.saveDraftToStorage();
    }

    selectLibraryStyle(presetId) {
      this.activePresetId = presetId;
      if (presetId === "polka_py") {
        SECTIONS.forEach((sec) => {
          this.patterns[sec] = createPolkaParaguayaPatterns(this.getSectionBars(sec));
        });
        this.styleName = "Polka Paraguaya";
        this.tempo = 128;
        this.timeSignature = "2/4";
      } else {
        SECTIONS.forEach((sec) => {
          this.patterns[sec] = createEmptySectionPatterns(this.getSectionBars(sec));
        });
        this.styleName = "Estilo Base C";
        this.tempo = 100;
        this.timeSignature = "4/4";
      }
      this.saveDraftToStorage();
    }

    toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const bars = this.getSectionBars(targetSec);
      const totalSteps = bars * 16;
      if (!this.patterns[targetSec]) {
        this.patterns[targetSec] = createEmptySectionPatterns(bars);
      }
      if (!Array.isArray(this.patterns[targetSec][channel])) {
        this.patterns[targetSec][channel] = Array.from({ length: totalSteps }, () => []);
      }
      const arr = this.patterns[targetSec][channel];
      if (stepIdx < 0 || stepIdx >= arr.length) return;

      const list = Array.isArray(arr[stepIdx]) ? arr[stepIdx] : [];
      const existingIdx = list.findIndex((item) => {
        const n = (item && typeof item === "object") ? Number(item.note) : Number(item);
        return n === Number(note);
      });

      if (existingIdx >= 0) {
        list.splice(existingIdx, 1);
      } else {
        list.push({
          note: Number(note),
          vel: Math.max(1, Math.min(127, Math.round(Number(meta.vel ?? 100)))),
          gateSteps: Math.max(0.25, Math.min(32, Number(meta.gateSteps ?? 1) || 1))
        });
      }
      arr[stepIdx] = list;
      this.saveDraftToStorage();
    }

    updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const arr = this.patterns?.[targetSec]?.[channel];
      if (!Array.isArray(arr) || !Array.isArray(arr[stepIdx])) return;

      arr[stepIdx] = arr[stepIdx].map((item) => {
        const cur = (item && typeof item === "object")
          ? { note: Number(item.note), vel: Number(item.vel ?? 100), gateSteps: Number(item.gateSteps ?? 1) }
          : { note: Number(item), vel: 100, gateSteps: 1 };
        if (cur.note !== Number(note)) return item;
        return {
          ...cur,
          vel: patch.vel !== undefined ? Math.max(1, Math.min(127, Math.round(Number(patch.vel) || 100))) : cur.vel,
          gateSteps: patch.gateSteps !== undefined ? Math.max(0.25, Math.min(32, Number(patch.gateSteps) || 1)) : cur.gateSteps
        };
      });
      this.saveDraftToStorage();
    }

    duplicateBar1ToAll(sec, ch) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const bars = this.getSectionBars(targetSec);
      const arr = this.patterns?.[targetSec]?.[channel];
      if (!Array.isArray(arr) || bars <= 1) return;

      const bar1 = arr.slice(0, 16);
      for (let b = 1; b < bars; b++) {
        for (let i = 0; i < 16; i++) {
          arr[b * 16 + i] = JSON.parse(JSON.stringify(bar1[i] || []));
        }
      }
      this.saveDraftToStorage();
    }

    copyChannel(sec, ch) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const arr = this.patterns?.[targetSec]?.[channel];
      if (!Array.isArray(arr)) return;
      this._clipboardChannel = JSON.parse(JSON.stringify(arr));
    }

    pasteChannel(sec, ch) {
      if (!Array.isArray(this._clipboardChannel)) return;
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const totalSteps = this.getSectionBars(targetSec) * 16;
      const next = Array.from({ length: totalSteps }, (_, i) =>
        JSON.parse(JSON.stringify(this._clipboardChannel[i % this._clipboardChannel.length] || []))
      );
      if (!this.patterns[targetSec]) {
        this.patterns[targetSec] = createEmptySectionPatterns(this.getSectionBars(targetSec));
      }
      this.patterns[targetSec][channel] = next;
      this.saveDraftToStorage();
    }

    clearChannel(sec, ch, barIndex = null) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const arr = this.patterns?.[targetSec]?.[channel];
      if (!Array.isArray(arr)) return;
      if (barIndex === null || barIndex === undefined) {
        for (let i = 0; i < arr.length; i++) arr[i] = [];
      } else {
        const start = Number(barIndex) * 16;
        const end = Math.min(arr.length, start + 16);
        for (let i = start; i < end; i++) arr[i] = [];
      }
      this.saveDraftToStorage();
    }

    resolvePatternNote(rawNote, ch, chordSymbol, transpose = 0, octaveOffset = 0) {
      const noteNum = Number(rawNote);
      if (!Number.isFinite(noteNum)) return 60;

      const channel = Number(ch);
      const cfg = this.getChannelEditConfig(channel);
      const octShift = (Number(cfg.octaveShift) || 0) + (Number(octaveOffset) || 0);
      const totalTranspose = (Number(transpose) || 0) + octShift * 12;

      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const rule = this.getChannelRule(channel);

      if (rule.ntr === "fixed" || rule.ntt === "bypass") {
        return Math.max(24, Math.min(84, noteNum + totalTranspose));
      }

      const rawChordSemi = (channel === 11 && rule.followSlashBass)
        ? chord.bassSemi
        : chord.rootSemi;

      const normSemi = ((Number(rawChordSemi) % 12) + 12) % 12;
      const chordShift = normSemi >= 5 ? (normSemi - 12) : normSemi;

      let midi = noteNum + chordShift + totalTranspose;

      if (rule.keepOctaveWindow !== false) {
        while (midi < 24) midi += 12;
        while (midi > 84) midi -= 12;
      } else {
        midi = Math.max(0, Math.min(127, midi));
      }

      return midi;
    }

    getChordVoicing(chordSymbol, topNote = 72, octaveOffset = 0) {
      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const baseMidi = Math.max(48, Math.min(84, Number(topNote) || 72)) + (Number(octaveOffset) || 0) * 12;
      return chord.intervals.map((iv) => baseMidi + iv);
    }

    detectChordFromNotes(notes = []) {
      if (!Array.isArray(notes) || notes.length === 0) return null;
      const sorted = [...notes].sort((a, b) => a - b);
      const rootSemi = ((sorted[0] % 12) + 12) % 12;
      const rootName = Object.keys(NOTE_TO_SEMI).find((k) => NOTE_TO_SEMI[k] === rootSemi && k.length === 1) || "C";
      return { symbol: rootName };
    }

    syncToAudioEngine(audio) {
      if (!audio) return;
      if (typeof audio.setTempo === "function") {
        audio.setTempo(this.tempo);
      }
    }

    async loadStyFile(file) {
      if (!file) return false;
      const text = await file.text();
      const parsed = JSON.parse(text);
      const ok = this.applySnapshot(parsed);
      if (ok) this.saveDraftToStorage();
      return ok;
    }
  }

  window.StyEngine = StyEngine;
})();
