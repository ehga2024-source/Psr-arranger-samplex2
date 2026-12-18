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

  const SEMI_TO_NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  const clampNum = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  function cloneData(value, fallback = null) {
    try {
      return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
    } catch (_) {
      return fallback;
    }
  }

  function normalizeEvent(item) {
    if (item && typeof item === "object") {
      return {
        note: Number(item.note ?? 60),
        vel: Math.round(clampNum(item.vel ?? item.velocity, 1, 127, 100)),
        gateSteps: clampNum(item.gateSteps ?? item.gate, 0.25, 32, 1)
      };
    }
    return { note: Number(item), vel: 100, gateSteps: 1 };
  }

  function parseChordSymbol(symbol) {
    const raw = String(symbol || "C").trim();
    let mainPart = raw;
    let slashBassNote = null;

    const slashIdx = raw.indexOf("/");
    if (slashIdx > 0) {
      mainPart = raw.slice(0, slashIdx).trim();
      const mBass = raw.slice(slashIdx + 1).trim().match(/^([A-G][#b]?)/);
      if (mBass && NOTE_TO_SEMI[mBass[1]] !== undefined) slashBassNote = NOTE_TO_SEMI[mBass[1]];
    }

    const mRoot = mainPart.match(/^([A-G][#b]?)(.*)$/);
    const rootSemi = NOTE_TO_SEMI[mRoot?.[1] || "C"] ?? 0;
    const q = (mRoot?.[2] || "").toLowerCase();

    let intervals = [0, 4, 7];
    if (q.includes("dim7")) intervals = [0, 3, 6, 9];
    else if (q.includes("m7b5")) intervals = [0, 3, 6, 10];
    else if (q.includes("dim")) intervals = [0, 3, 6];
    else if (q.includes("aug")) intervals = [0, 4, 8];
    else if (q.includes("sus4")) intervals = [0, 5, 7];
    else if (q.includes("sus2")) intervals = [0, 2, 7];
    else if (q.startsWith("m") && !q.startsWith("maj")) intervals = q.includes("7") ? [0, 3, 7, 10] : [0, 3, 7];
    else if (q.includes("maj7")) intervals = [0, 4, 7, 11];
    else if (q.includes("7")) intervals = [0, 4, 7, 10];

    return {
      symbol: raw,
      rootSemi,
      bassSemi: slashBassNote !== null ? slashBassNote : rootSemi,
      intervals
    };
  }

  function createEmptySectionPatterns(bars) {
    const steps = Math.max(1, Number(bars) || 1) * 16;
    const obj = {};
    CHANNELS.forEach((ch) => {
      obj[ch] = Array.from({ length: steps }, () => []);
    });
    return obj;
  }

  class StyEngine {
    constructor() {
      this._initDefaults("New Style", 120, "4/4", null);
      this.loadDraftFromStorage();
    }

    _initDefaults(styleName, tempo, timeSignature, presetId) {
      this.styleName = styleName;
      this.tempo = tempo;
      this.timeSignature = timeSignature;
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.activePresetId = presetId;
      this.otsState = { bankIndex: 0, slotIndex: 0 };
      this._clipboardChannel = null;

      this.sectionBars = {
        "INTRO A": 2,
        "MAIN A": 2,
        "MAIN B": 2,
        "FILL A": 1,
        "BREAK": 1,
        "ENDING A": 2
      };

      this.channelPrograms = { 10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65 };
      this.channelBanks = {};
      this.channelEditConfig = {};
      this.channelRules = {};

      CHANNELS.forEach((ch) => {
        this.channelEditConfig[ch] = { volume: 0.95, pan: 0, octaveShift: 0 };
        this.channelRules[ch] = {
          ntr: "root",
          ntt: ch >= 15 ? "melody" : "chord",
          followSlashBass: ch === 11,
          keepOctaveWindow: true
        };
      });

      this.patterns = {};
      SECTIONS.forEach((sec) => {
        this.patterns[sec] = createEmptySectionPatterns(this.sectionBars[sec] || 2);
      });

      this.library = [];
    }

    _ensureChannelArray(sec, ch) {
      const targetSec = SECTIONS.includes(sec) ? sec : this.currentSection || "MAIN A";
      const channel = Number(ch);
      const totalSteps = this.getSectionBars(targetSec) * 16;
      this.patterns[targetSec] ??= createEmptySectionPatterns(this.getSectionBars(targetSec));
      if (!Array.isArray(this.patterns[targetSec][channel])) {
        this.patterns[targetSec][channel] = Array.from({ length: totalSteps }, () => []);
      }
      return { targetSec, channel, arr: this.patterns[targetSec][channel] };
    }

    createNewStyle(name = "New Style", bpm = 120, timeSig = "4/4") {
      this._initDefaults(
        String(name || "New Style").trim() || "New Style",
        Math.round(clampNum(bpm, 40, 280, 120)),
        timeSig || "4/4",
        null
      );
      this.saveDraftToStorage();
    }

    clearDraftStorage() {
      try {
        window.localStorage?.removeItem(DRAFT_STORAGE_KEY);
      } catch (_) {}
      this._initDefaults("New Style", 120, "4/4", null);
    }

    exportSnapshot() {
      return {
        styleName: this.styleName,
        tempo: this.tempo,
        timeSignature: this.timeSignature,
        currentSection: this.currentSection,
        currentChord: this.currentChord,
        activePresetId: this.activePresetId,
        otsState: {
          bankIndex: Math.max(0, Number(this.otsState?.bankIndex) || 0),
          slotIndex: Math.max(0, Number(this.otsState?.slotIndex) || 0)
        },
        sectionBars: { ...this.sectionBars },
        channelPrograms: { ...this.channelPrograms },
        channelBanks: { ...this.channelBanks },
        channelEditConfig: cloneData(this.channelEditConfig, {}),
        channelRules: cloneData(this.channelRules, {}),
        patterns: cloneData(this.patterns, {})
      };
    }

    applySnapshot(parsed) {
      if (!parsed || typeof parsed !== "object") return false;
      if (parsed.styleName) this.styleName = String(parsed.styleName);
      if (parsed.tempo != null) this.tempo = Math.round(clampNum(parsed.tempo, 40, 280, this.tempo));
      if (parsed.timeSignature) this.timeSignature = String(parsed.timeSignature);
      if (SECTIONS.includes(parsed.currentSection)) this.currentSection = parsed.currentSection;
      if (parsed.currentChord) this.currentChord = String(parsed.currentChord);
      this.activePresetId = parsed.activePresetId || null;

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
            this.channelEditConfig[ch] = { ...this.getChannelEditConfig(ch), ...parsed.channelEditConfig[ch] };
          }
        });
      }
      if (parsed.channelRules && typeof parsed.channelRules === "object") {
        this.channelRules = { ...this.channelRules, ...cloneData(parsed.channelRules, {}) };
      }
      if (parsed.patterns && typeof parsed.patterns === "object") {
        this.patterns = cloneData(parsed.patterns, {});
      }
      return true;
    }

    saveDraftToStorage() {
      try {
        window.localStorage?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.exportSnapshot()));
      } catch (_) {}
    }

    loadDraftFromStorage() {
      try {
        const raw = window.localStorage?.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return false;
        return this.applySnapshot(JSON.parse(raw));
      } catch (_) {
        return false;
      }
    }

    getSectionBars(sec) {
      return Number(this.sectionBars[sec] || 2);
    }

    setSectionBars(sec, bars) {
      const targetSec = SECTIONS.includes(sec) ? sec : this.currentSection || "MAIN A";
      const clamped = Math.round(clampNum(bars, 1, 8, 2));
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
          this.patterns[targetSec][ch] = [...cur, ...Array.from({ length: targetLen - cur.length }, () => [])];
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
      return (
        this.channelRules[Number(ch)] || {
          ntr: "root",
          ntt: "chord",
          followSlashBass: Number(ch) === 11,
          keepOctaveWindow: true
        }
      );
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
      const nextOct =
        patch.octaveShift !== undefined ? Math.round(clampNum(patch.octaveShift, -2, 2, 0)) : cur.octaveShift ?? 0;
      this.channelEditConfig[c] = { ...cur, ...patch, octaveShift: nextOct };
      this.saveDraftToStorage();
      return this.channelEditConfig[c];
    }

    stepChannelOctave(ch, delta = 1) {
      const c = Number(ch);
      const cur = this.getChannelEditConfig(c);
      return this.updateChannelEditConfig(c, { octaveShift: (Number(cur.octaveShift) || 0) + Number(delta) });
    }

    selectLibraryStyle(presetId) {
      this.activePresetId = presetId || null;
      SECTIONS.forEach((sec) => {
        this.patterns[sec] = createEmptySectionPatterns(this.getSectionBars(sec));
      });
      this.styleName = "New Style";
      this.saveDraftToStorage();
    }

    toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
      const { arr } = this._ensureChannelArray(sec, ch);
      if (stepIdx < 0 || stepIdx >= arr.length) return;

      const list = Array.isArray(arr[stepIdx]) ? arr[stepIdx].slice() : [];
      const targetNote = Number(note);
      const existingIdx = list.findIndex((item) => normalizeEvent(item).note === targetNote);

      if (existingIdx >= 0) {
        list.splice(existingIdx, 1);
      } else {
        list.push(normalizeEvent({ note: targetNote, vel: meta.vel ?? 100, gateSteps: meta.gateSteps ?? 1 }));
      }
      arr[stepIdx] = list;
      this.saveDraftToStorage();
    }

    updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
      const { arr } = this._ensureChannelArray(sec, ch);
      if (!Array.isArray(arr[stepIdx])) return;

      const targetNote = Number(note);
      arr[stepIdx] = arr[stepIdx].map((item) => {
        const cur = normalizeEvent(item);
        if (cur.note !== targetNote) return item;
        return {
          ...cur,
          vel: patch.vel !== undefined ? Math.round(clampNum(patch.vel, 1, 127, 100)) : cur.vel,
          gateSteps: patch.gateSteps !== undefined ? clampNum(patch.gateSteps, 0.25, 32, 1) : cur.gateSteps
        };
      });
      this.saveDraftToStorage();
    }

    duplicateBar1ToAll(sec, ch) {
      const { targetSec, channel, arr } = this._ensureChannelArray(sec, ch);
      const bars = this.getSectionBars(targetSec);
      if (bars <= 1) return;

      const bar1 = arr.slice(0, 16);
      for (let b = 1; b < bars; b++) {
        for (let i = 0; i < 16; i++) arr[b * 16 + i] = cloneData(bar1[i] || [], []);
      }
      this.patterns[targetSec][channel] = arr;
      this.saveDraftToStorage();
    }

    copyChannel(sec, ch) {
      const { arr } = this._ensureChannelArray(sec, ch);
      this._clipboardChannel = cloneData(arr, []);
    }

    pasteChannel(sec, ch) {
      if (!Array.isArray(this._clipboardChannel) || !this._clipboardChannel.length) return;
      const { targetSec, channel } = this._ensureChannelArray(sec, ch);
      const totalSteps = this.getSectionBars(targetSec) * 16;
      this.patterns[targetSec][channel] = Array.from({ length: totalSteps }, (_, i) =>
        cloneData(this._clipboardChannel[i % this._clipboardChannel.length] || [], [])
      );
      this.saveDraftToStorage();
    }

    clearChannel(sec, ch, barIndex = null) {
      const { arr } = this._ensureChannelArray(sec, ch);
      if (barIndex == null) {
        arr.fill([]);
      } else {
        const start = Math.max(0, Number(barIndex) * 16);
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
      const totalTranspose = (Number(transpose) || 0) + ((Number(cfg.octaveShift) || 0) + (Number(octaveOffset) || 0)) * 12;

      const rule = this.getChannelRule(channel);
      if (rule.ntr === "fixed" || rule.ntt === "bypass") {
        return Math.max(24, Math.min(84, noteNum + totalTranspose));
      }

      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const rawChordSemi = channel === 11 && rule.followSlashBass ? chord.bassSemi : chord.rootSemi;
      const normSemi = ((Number(rawChordSemi) % 12) + 12) % 12;
      const chordShift = normSemi >= 5 ? normSemi - 12 : normSemi;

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
      if (!Array.isArray(notes) || !notes.length) return null;
      const sorted = [...notes].sort((a, b) => a - b);
      const rootSemi = ((sorted[0] % 12) + 12) % 12;
      return { symbol: SEMI_TO_NOTE[rootSemi] || "C" };
    }

    syncToAudioEngine(audio) {
      audio?.setTempo?.(this.tempo);
    }

    async loadStyFile(file) {
      if (!file) return false;
      const parsed = JSON.parse(await file.text());
      const ok = this.applySnapshot(parsed);
      if (ok) this.saveDraftToStorage();
      return ok;
    }
  }

  window.StyEngine = StyEngine;
})();
