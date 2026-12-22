(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const DRAFT_STORAGE_KEY = "MX1ActiveStyleDraft_v1";

  const NOTE_TO_SEMI = {
    C: 0, "C#": 1, Db: 1,
    D: 2, "D#": 3, Eb: 3,
    E: 4, Fb: 4,
    F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8,
    A: 9, "A#": 10, Bb: 10,
    B: 11, Cb: 11
  };

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function parseChordSymbol(symbol) {
    const raw = String(symbol || "C").trim();
    let mainPart = raw;
    let slashBassNote = null;

    const slashIdx = raw.indexOf("/");
    if (slashIdx > 0) {
      mainPart = raw.slice(0, slashIdx).trim();
      const mBass = raw.slice(slashIdx + 1).trim().match(/^([A-G][#b]?)/);
      if (mBass && NOTE_TO_SEMI[mBass[1]] !== undefined) {
        slashBassNote = NOTE_TO_SEMI[mBass[1]];
      }
    }

    const mRoot = mainPart.match(/^([A-G][#b]?)(.*)$/);
    const rootName = mRoot ? mRoot[1] : "C";
    const qualityRaw = mRoot ? mRoot[2].toLowerCase() : "";
    const rootSemi = NOTE_TO_SEMI[rootName] ?? 0;

    let intervals = [0, 4, 7];
    if (qualityRaw.includes("dim")) intervals = [0, 3, 6];
    else if (qualityRaw.includes("aug")) intervals = [0, 4, 8];
    else if (qualityRaw.includes("sus4")) intervals = [0, 5, 7];
    else if (qualityRaw.includes("sus2")) intervals = [0, 2, 7];
    else if (qualityRaw.startsWith("m") && !qualityRaw.startsWith("maj")) {
      intervals = qualityRaw.includes("7") ? [0, 3, 7, 10] : [0, 3, 7];
    } else if (qualityRaw.includes("maj7")) intervals = [0, 4, 7, 11];
    else if (qualityRaw.includes("7")) intervals = [0, 4, 7, 10];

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
      this._initDefaults("New MX1 Style", 120, "4/4", null);
      this.loadDraftFromStorage();
    }

    _initDefaults(styleName, tempo, timeSignature, presetId) {
      this.styleName = styleName;
      this.tempo = tempo;
      this.timeSignature = timeSignature;
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.activePresetId = presetId;
      this.activePackId = null;
      this.loopInfo = null;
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
        10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65
      };

      this.channelBanks = {};
      this.channelEditConfig = {};
      this.channelRules = {};
      this.channelFx = {};

      CHANNELS.forEach((ch) => {
        this.channelEditConfig[ch] = { volume: 0.95, pan: 0, octaveShift: 0 };
        this.channelRules[ch] = {
          ntr: ch === 11 || ch < 15 ? "root" : "melody",
          ntt: ch >= 15 ? "melody" : "chord",
          followSlashBass: ch === 11,
          keepOctaveWindow: true
        };
        this.channelFx[ch] = {
          volume: 1.0,
          attack: 0.005,
          release: 0.14,
          cutTail: false,
          chorus: 0.0,
          comp: 0.45,
          eq: 0
        };
      });

      this.drumNoteVolumes = {};
      this.mutedChannels = [];
      this.soloChannels = [];

      this.patterns = {};
      SECTIONS.forEach((sec) => {
        this.patterns[sec] = createEmptySectionPatterns(this.sectionBars[sec] || 2);
      });
    }

    createNewStyle(name = "New MX1 Style", bpm = 120, timeSig = "4/4") {
      this._initDefaults(
        String(name || "New MX1 Style").trim() || "New MX1 Style",
        clamp(bpm, 40, 280, 120),
        timeSig || "4/4",
        null
      );
      this.saveDraftToStorage();
    }

    clearDraftStorage() {
      try { window.localStorage?.removeItem(DRAFT_STORAGE_KEY); } catch (_) {}
      this._initDefaults("New MX1 Style", 120, "4/4", null);
    }

    exportStylePackage() {
      return {
        format: "mx1-style-v1",
        exportedAt: new Date().toISOString(),
        meta: {
          styleName: this.styleName,
          tempo: this.tempo,
          timeSignature: this.timeSignature,
          currentSection: this.currentSection,
          currentChord: this.currentChord,
          activePresetId: this.activePresetId || null,
          activePackId: this.activePackId || null
        },
        arrangement: {
          sectionBars: { ...this.sectionBars }
        },
        mixer: {
          channelPrograms: { ...this.channelPrograms },
          channelBanks: { ...this.channelBanks },
          channelEditConfig: JSON.parse(JSON.stringify(this.channelEditConfig)),
          channelRules: JSON.parse(JSON.stringify(this.channelRules)),
          channelFx: JSON.parse(JSON.stringify(this.channelFx)),
          drumNoteVolumes: { ...this.drumNoteVolumes },
          mutedChannels: [...this.mutedChannels],
          soloChannels: [...this.soloChannels]
        },
        patterns: JSON.parse(JSON.stringify(this.patterns))
      };
    }

    exportSnapshot() {
      return this.exportStylePackage();
    }

    applySnapshot(parsed) {
      if (!parsed || typeof parsed !== "object") return false;

      let normalized = parsed;
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(parsed);
        if (!res.ok || !res.style) return false;
        normalized = res.style;
      }

      const meta = normalized.meta || normalized;
      const arr = normalized.arrangement || normalized;
      const mixer = normalized.mixer || normalized;

      if (meta.styleName) this.styleName = String(meta.styleName);
      if (meta.tempo) this.tempo = clamp(meta.tempo, 40, 280, this.tempo);
      if (meta.timeSignature) this.timeSignature = String(meta.timeSignature);
      if (meta.currentSection && SECTIONS.includes(meta.currentSection)) {
        this.currentSection = meta.currentSection;
      }
      if (meta.currentChord) this.currentChord = String(meta.currentChord);
      this.activePresetId = meta.activePresetId || null;
      this.activePackId = meta.activePackId || null;

      if (arr.sectionBars && typeof arr.sectionBars === "object") {
        this.sectionBars = { ...this.sectionBars, ...arr.sectionBars };
      }
      if (mixer.channelPrograms && typeof mixer.channelPrograms === "object") {
        this.channelPrograms = { ...this.channelPrograms, ...mixer.channelPrograms };
      }
      if (mixer.channelBanks && typeof mixer.channelBanks === "object") {
        this.channelBanks = { ...this.channelBanks, ...mixer.channelBanks };
      }

      // Evita arrastrar octaveShift negativo del bajo al cambiar de estilo
      this.channelEditConfig[11] = {
        ...this.getChannelEditConfig(11),
        octaveShift: 0
      };
      if (mixer.channelEditConfig && typeof mixer.channelEditConfig === "object") {
        CHANNELS.forEach((ch) => {
          const incoming = mixer.channelEditConfig[ch];
          if (!incoming) return;
          const merged = { ...this.getChannelEditConfig(ch), ...incoming };
          if (ch === 11) {
            merged.octaveShift = clamp(Math.round(Number(merged.octaveShift) || 0), -1, 1, 0);
          }
          this.channelEditConfig[ch] = merged;
        });
      }

      if (mixer.channelRules && typeof mixer.channelRules === "object") {
        this.channelRules = { ...this.channelRules, ...JSON.parse(JSON.stringify(mixer.channelRules)) };
      }
      if (mixer.channelFx && typeof mixer.channelFx === "object") {
        this.channelFx = { ...this.channelFx, ...JSON.parse(JSON.stringify(mixer.channelFx)) };
      }
      this.drumNoteVolumes = {};
      if (mixer.drumNoteVolumes && typeof mixer.drumNoteVolumes === "object") {
        this.drumNoteVolumes = { ...mixer.drumNoteVolumes };
      }
      this.mutedChannels = Array.isArray(mixer.mutedChannels) ? mixer.mutedChannels.map(Number) : [];
      this.soloChannels = Array.isArray(mixer.soloChannels) ? mixer.soloChannels.map(Number) : [];

      if (normalized.patterns && typeof normalized.patterns === "object") {
        this.patterns = JSON.parse(JSON.stringify(normalized.patterns));
      } else {
        this.patterns = {};
        SECTIONS.forEach((sec) => {
          this.patterns[sec] = createEmptySectionPatterns(this.sectionBars[sec] || 2);
        });
      }
      return true;
    }

    saveDraftToStorage() {
      try {
        window.localStorage?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.exportStylePackage()));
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

    setCreatorFullScreen(flag) {
      this._creatorFullScreen = Boolean(flag);
      this.saveDraftToStorage();
    }

    getSectionBars(sec) {
      return Number(this.sectionBars[sec] || 2);
    }

    setSectionBars(sec, bars) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const clamped = clamp(bars, 1, 8, 2);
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
          this.patterns[targetSec][ch] = cur.concat(Array.from({ length: targetLen - cur.length }, () => []));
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
      const minOct = c === 11 ? -1 : -2;
      const maxOct = c === 11 ? 1 : 2;
      const nextOct = patch.octaveShift !== undefined
        ? clamp(Math.round(Number(patch.octaveShift) || 0), minOct, maxOct, 0)
        : (cur.octaveShift ?? 0);
      this.channelEditConfig[c] = { ...cur, ...patch, octaveShift: nextOct };
      this.saveDraftToStorage();
      return this.channelEditConfig[c];
    }

    stepChannelOctave(ch, delta = 1) {
      const c = Number(ch);
      const cur = this.getChannelEditConfig(c);
      return this.updateChannelEditConfig(c, { octaveShift: (Number(cur.octaveShift) || 0) + Number(delta) });
    }

    toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const totalSteps = this.getSectionBars(targetSec) * 16;
      if (!this.patterns[targetSec]) this.patterns[targetSec] = createEmptySectionPatterns(this.getSectionBars(targetSec));
      if (!Array.isArray(this.patterns[targetSec][channel])) {
        this.patterns[targetSec][channel] = Array.from({ length: totalSteps }, () => []);
      }
      const arr = this.patterns[targetSec][channel];
      if (stepIdx < 0 || stepIdx >= arr.length) return;

      const list = Array.isArray(arr[stepIdx]) ? arr[stepIdx] : [];
      const idx = list.findIndex((item) => (typeof item === "object" ? Number(item.note) : Number(item)) === Number(note));
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push({
          note: Number(note),
          vel: clamp(Math.round(Number(meta.vel ?? 100)), 1, 127, 100),
          gateSteps: clamp(Number(meta.gateSteps ?? 1) || 1, 0.25, 32, 1)
        });
      }
      arr[stepIdx] = list;
      this.saveDraftToStorage();
    }

    updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
      const arr = this.patterns?.[sec || this.currentSection]?.[Number(ch)];
      if (!Array.isArray(arr) || !Array.isArray(arr[stepIdx])) return;
      arr[stepIdx] = arr[stepIdx].map((item) => {
        const cur = (item && typeof item === "object")
          ? { note: Number(item.note), vel: Number(item.vel ?? 100), gateSteps: Number(item.gateSteps ?? 1) }
          : { note: Number(item), vel: 100, gateSteps: 1 };
        if (cur.note !== Number(note)) return item;
        return {
          ...cur,
          vel: patch.vel !== undefined ? clamp(Math.round(Number(patch.vel) || 100), 1, 127, cur.vel) : cur.vel,
          gateSteps: patch.gateSteps !== undefined ? clamp(Number(patch.gateSteps) || 1, 0.25, 32, cur.gateSteps) : cur.gateSteps
        };
      });
      this.saveDraftToStorage();
    }

    duplicateBar1ToAll(sec, ch) {
      const targetSec = sec || this.currentSection || "MAIN A";
      const bars = this.getSectionBars(targetSec);
      const arr = this.patterns?.[targetSec]?.[Number(ch)];
      if (!Array.isArray(arr) || bars <= 1) return;
      const bar1 = arr.slice(0, 16);
      for (let b = 1; b < bars; b++) {
        for (let i = 0; i < 16; i++) arr[b * 16 + i] = JSON.parse(JSON.stringify(bar1[i] || []));
      }
      this.saveDraftToStorage();
    }

    copyChannel(sec, ch) {
      const arr = this.patterns?.[sec || this.currentSection]?.[Number(ch)];
      if (Array.isArray(arr)) this._clipboardChannel = JSON.parse(JSON.stringify(arr));
    }

    pasteChannel(sec, ch) {
      if (!Array.isArray(this._clipboardChannel)) return;
      const targetSec = sec || this.currentSection || "MAIN A";
      const channel = Number(ch);
      const totalSteps = this.getSectionBars(targetSec) * 16;
      if (!this.patterns[targetSec]) this.patterns[targetSec] = createEmptySectionPatterns(this.getSectionBars(targetSec));
      this.patterns[targetSec][channel] = Array.from({ length: totalSteps }, (_, i) =>
        JSON.parse(JSON.stringify(this._clipboardChannel[i % this._clipboardChannel.length] || []))
      );
      this.saveDraftToStorage();
    }

    clearChannel(sec, ch, barIndex = null) {
      const arr = this.patterns?.[sec || this.currentSection]?.[Number(ch)];
      if (!Array.isArray(arr)) return;
      const start = barIndex == null ? 0 : Number(barIndex) * 16;
      const end = barIndex == null ? arr.length : Math.min(arr.length, start + 16);
      for (let i = start; i < end; i++) arr[i] = [];
      this.saveDraftToStorage();
    }

    resolvePatternNote(rawNote, ch, chordSymbol, transpose = 0, octaveOffset = 0) {
      const noteNum = Number(rawNote);
      if (!Number.isFinite(noteNum)) return 60;
      const channel = Number(ch);
      const cfg = this.getChannelEditConfig(channel);
      const bassOct = channel === 11
        ? clamp(Math.round(Number(cfg.octaveShift) || 0), -1, 1, 0)
        : (Number(cfg.octaveShift) || 0);
      const totalTranspose = (Number(transpose) || 0) + (bassOct + (Number(octaveOffset) || 0)) * 12;
      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const rule = this.getChannelRule(channel);

      if (rule.ntr === "fixed" || rule.ntt === "bypass") {
        if (channel === 11) return clamp(noteNum + totalTranspose, 28, 60, 36);
        return clamp(noteNum + totalTranspose, 24, 84, 60);
      }

      const rawChordSemi = (channel === 11 && rule.followSlashBass) ? chord.bassSemi : chord.rootSemi;
      const normSemi = ((Number(rawChordSemi) % 12) + 12) % 12;
      const chordShift = normSemi >= 5 ? (normSemi - 12) : normSemi;
      let midi = noteNum + chordShift + totalTranspose;

      if (channel === 11) {
        while (midi < 28) midi += 12;
        while (midi > 60) midi -= 12;
      } else if (rule.keepOctaveWindow !== false) {
        while (midi < 24) midi += 12;
        while (midi > 84) midi -= 12;
      } else {
        midi = clamp(midi, 0, 127, 60);
      }
      return midi;
    }

    getChordVoicing(chordSymbol, topNote = 72, octaveOffset = 0) {
      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const baseMidi = clamp(topNote, 48, 84, 72) + (Number(octaveOffset) || 0) * 12;
      return chord.intervals.map((iv) => baseMidi + iv);
    }

    syncToAudioEngine(audio) {
      if (!audio) return;
      audio.setTempo?.(this.tempo);
      audio.wavRack?.setScope?.(this.activePackId || "global");
      Object.entries(this.channelPrograms).forEach(([ch, prog]) => {
        audio.setChannelProgram?.(ch, prog, this.channelBanks?.[ch] ?? 0);
      });
      Object.entries(this.channelFx).forEach(([ch, fx]) => {
        const c = Number(ch);
        audio.setChannelFx?.(c, { ...fx, mute: this.mutedChannels.includes(c) });
      });
      Object.entries(this.drumNoteVolumes).forEach(([note, vol]) => {
        audio.setDrumPadVolume?.(Number(note), vol);
      });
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
