(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const ENHARMONIC_MAP = {
    C: 0, "B#": 0,
    "C#": 1, DB: 1, "D♭": 1,
    D: 2,
    "D#": 3, EB: 3, "E♭": 3,
    E: 4, "FB": 4,
    F: 5, "E#": 5,
    "F#": 6, GB: 6, "G♭": 6,
    G: 7,
    "G#": 8, AB: 8, "A♭": 8,
    A: 9,
    "A#": 10, BB: 10, "B♭": 10,
    B: 11, "CB": 11
  };

  const CHORD_INTERVALS = {
    "": [0, 4, 7],
    maj: [0, 4, 7],
    m: [0, 3, 7],
    min: [0, 3, 7],
    "7": [0, 4, 7, 10],
    maj7: [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    sus2: [0, 2, 7],
    sus4: [0, 5, 7],
    dim: [0, 3, 6],
    m7b5: [0, 3, 6, 10],
    aug: [0, 4, 8],
    "6": [0, 4, 7, 9],
    m6: [0, 3, 7, 9]
  };

  const DEFAULT_CHANNEL_RULES = {
    11: { ntr: "root",   ntt: "chord",  followSlashBass: true,  keepOctaveWindow: true },
    12: { ntr: "root",   ntt: "chord",  followSlashBass: false, keepOctaveWindow: true },
    13: { ntr: "root",   ntt: "chord",  followSlashBass: false, keepOctaveWindow: true },
    14: { ntr: "root",   ntt: "chord",  followSlashBass: false, keepOctaveWindow: true },
    15: { ntr: "melody", ntt: "melody", followSlashBass: false, keepOctaveWindow: true },
    16: { ntr: "fixed",  ntt: "bypass", followSlashBass: false, keepOctaveWindow: false }
  };

  function parseChordSymbol(symbol = "C") {
    const clean = String(symbol || "C").trim();
    const parts = clean.split("/");
    const mainPart = parts[0] || "C";
    const slashPart = parts[1] ? parts[1].trim() : null;

    const m = mainPart.match(/^([A-Ga-g])([#b♭♯]?)(.*)$/);
    const rootLetter = m ? m[1].toUpperCase() : "C";
    const rootAcc = m ? m[2].replace("♭", "b").replace("♯", "#") : "";
    const quality = m ? (m[3] || "").trim() : "";

    const rootSemi = ENHARMONIC_MAP[`${rootLetter}${rootAcc}`] ?? 0;
    let bassSemi = rootSemi;

    if (slashPart) {
      const sm = slashPart.match(/^([A-Ga-g])([#b♭♯]?)$/);
      if (sm) {
        const sKey = `${sm[1].toUpperCase()}${sm[2].replace("♭", "b").replace("♯", "#")}`;
        if (ENHARMONIC_MAP[sKey] !== undefined) {
          bassSemi = ENHARMONIC_MAP[sKey];
        }
      }
    }

    const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS[quality.toLowerCase()] || [0, 4, 7];
    return {
      symbol: clean,
      rootSemi,
      bassSemi,
      hasSlashBass: Boolean(slashPart),
      intervals
    };
  }

  function clampToReferenceOctave(note, refNote) {
    if (!Number.isFinite(note) || !Number.isFinite(refNote)) return note;
    let out = note;
    while (out - refNote > 6) out -= 12;
    while (refNote - out > 6) out += 12;
    return Math.max(0, Math.min(127, out));
  }

  function normalizeStepEvent(item) {
    if (item && typeof item === "object") {
      const note = Math.max(0, Math.min(127, Math.round(Number(item.note ?? 60))));
      const vel = Math.max(1, Math.min(127, Math.round(Number(item.vel ?? item.velocity ?? 100))));
      const gateSteps = Math.max(0.25, Math.min(32, Number(item.gateSteps ?? item.gate ?? 1) || 1));
      return { note, vel, gateSteps };
    }
    const note = Math.max(0, Math.min(127, Math.round(Number(item ?? 60))));
    return { note, vel: 100, gateSteps: 1 };
  }

  class StyEngine {
    constructor() {
      this.styleName = "Estilo Base C";
      this.tempo = 100;
      this.timeSignature = "4/4";
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.activePresetId = "pop_ballad";

      this.sectionBars = {
        "INTRO A": 2,
        "MAIN A": 2,
        "MAIN B": 2,
        "FILL A": 1,
        "BREAK": 1,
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
      this.channelEditConfig = {};
      this.channelRules = JSON.parse(JSON.stringify(DEFAULT_CHANNEL_RULES));
      this._clipboardChannel = null;

      this.library = [
        { id: "pop_ballad", name: "Pop Ballad" },
        { id: "latin_cumbia", name: "Latin Cumbia" }
      ];

      this.patterns = {};
      SECTIONS.forEach((sec) => {
        this.patterns[sec] = {};
        [9, 10, 11, 12, 13, 14, 15, 16].forEach((ch) => {
          this.patterns[sec][ch] = Array.from({ length: this.getSectionBars(sec) * 16 }, () => []);
        });
      });

      this._seedDefaultMainA();
    }

    _seedDefaultMainA() {
      const mainA = this.patterns["MAIN A"];
      if (!mainA) return;
      [0, 4, 8, 12].forEach((s) => {
        mainA[10][s] = [{ note: 36, vel: 108, gateSteps: 1 }];
      });
      [4, 12].forEach((s) => {
        mainA[10][s].push({ note: 38, vel: 102, gateSteps: 1 });
      });
      for (let s = 0; s < 16; s += 2) {
        mainA[10][s].push({ note: 42, vel: 82, gateSteps: 1 });
      }
      mainA[11][0] = [{ note: 36, vel: 105, gateSteps: 3 }];
      mainA[11][6] = [{ note: 43, vel: 92, gateSteps: 2 }];
      mainA[11][8] = [{ note: 41, vel: 100, gateSteps: 3 }];
      mainA[11][14] = [{ note: 43, vel: 90, gateSteps: 2 }];
    }

    syncToAudioEngine(audio) {
      if (!audio) return;
      if (typeof audio.setTempo === "function") audio.setTempo(this.tempo);
    }

    getSectionBars(sec) {
      return Number(this.sectionBars[sec]) || 2;
    }

    setSectionBars(sec, bars) {
      const clamped = Math.max(1, Math.min(8, Number(bars) || 2));
      this.sectionBars[sec] = clamped;
      const targetLen = clamped * 16;
      [9, 10, 11, 12, 13, 14, 15, 16].forEach((ch) => {
        if (!this.patterns[sec]) this.patterns[sec] = {};
        const prev = Array.isArray(this.patterns[sec][ch]) ? this.patterns[sec][ch] : [];
        this.patterns[sec][ch] = Array.from({ length: targetLen }, (_, i) => (Array.isArray(prev[i]) ? prev[i] : []));
      });
    }

    setSection(sec, audio = null) {
      if (SECTIONS.includes(sec)) {
        this.currentSection = sec;
        if (audio && typeof audio.setSection === "function") audio.setSection(sec);
      }
    }

    setChord(sym) {
      this.currentChord = sym || "C";
    }

    getChannelRule(ch) {
      const c = Number(ch);
      if (!this.channelRules[c]) {
        this.channelRules[c] = {
          ...(DEFAULT_CHANNEL_RULES[c] || { ntr: "root", ntt: "chord", followSlashBass: false, keepOctaveWindow: true })
        };
      }
      return this.channelRules[c];
    }

    setChannelRule(ch, patch = {}) {
      const current = this.getChannelRule(ch);
      this.channelRules[Number(ch)] = { ...current, ...patch };
      return this.channelRules[Number(ch)];
    }

    getChannelEditConfig(ch) {
      const c = Number(ch);
      if (!this.channelEditConfig[c]) {
        this.channelEditConfig[c] = { volume: 0.9, pan: 0, octaveShift: 0 };
      }
      return this.channelEditConfig[c];
    }

    updateChannelEditConfig(ch, patch = {}) {
      this.channelEditConfig[Number(ch)] = { ...this.getChannelEditConfig(ch), ...patch };
    }

    _ensureChannelArray(sec, ch) {
      const s = sec || this.currentSection || "MAIN A";
      const c = Number(ch);
      const len = this.getSectionBars(s) * 16;
      if (!this.patterns[s]) this.patterns[s] = {};
      if (!Array.isArray(this.patterns[s][c])) {
        this.patterns[s][c] = Array.from({ length: len }, () => []);
      }
      return this.patterns[s][c];
    }

    toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
      const arr = this._ensureChannelArray(sec, ch);
      if (!Array.isArray(arr[stepIdx])) arr[stepIdx] = [];
      const targetNote = Number(note);
      const idx = arr[stepIdx].findIndex((ev) => normalizeStepEvent(ev).note === targetNote);
      if (idx >= 0) {
        arr[stepIdx].splice(idx, 1);
      } else {
        arr[stepIdx].push({
          note: targetNote,
          vel: Math.max(1, Math.min(127, Math.round(Number(meta.vel ?? 100)))),
          gateSteps: Math.max(0.25, Math.min(32, Number(meta.gateSteps ?? 1) || 1))
        });
      }
    }

    updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
      const arr = this._ensureChannelArray(sec, ch);
      if (!Array.isArray(arr[stepIdx])) arr[stepIdx] = [];
      const targetNote = Number(note);
      const idx = arr[stepIdx].findIndex((ev) => normalizeStepEvent(ev).note === targetNote);
      if (idx < 0) return;
      const base = normalizeStepEvent(arr[stepIdx][idx]);
      arr[stepIdx][idx] = {
        note: patch.note !== undefined ? Math.max(0, Math.min(127, Math.round(Number(patch.note)))) : base.note,
        vel: patch.vel !== undefined ? Math.max(1, Math.min(127, Math.round(Number(patch.vel)))) : base.vel,
        gateSteps: patch.gateSteps !== undefined ? Math.max(0.25, Math.min(32, Number(patch.gateSteps) || 1)) : base.gateSteps
      };
    }

    getStepEvent(sec, ch, stepIdx, note) {
      const arr = this._ensureChannelArray(sec, ch);
      const list = Array.isArray(arr[stepIdx]) ? arr[stepIdx] : [];
      const found = list.find((ev) => normalizeStepEvent(ev).note === Number(note));
      return found ? normalizeStepEvent(found) : null;
    }

    recordLiveNote(sec, ch, stepIdx, note, vel = 100, gateSteps = 1) {
      const arr = this._ensureChannelArray(sec, ch);
      const total = arr.length;
      const sIdx = Math.max(0, Math.min(total - 1, Number(stepIdx) || 0));
      if (!Array.isArray(arr[sIdx])) arr[sIdx] = [];
      const targetNote = Number(note);
      const existingIdx = arr[sIdx].findIndex((ev) => normalizeStepEvent(ev).note === targetNote);
      const ev = {
        note: targetNote,
        vel: Math.max(1, Math.min(127, Math.round(Number(vel) || 100))),
        gateSteps: Math.max(0.25, Math.min(32, Number(gateSteps) || 1))
      };
      if (existingIdx >= 0) {
        arr[sIdx][existingIdx] = ev;
      } else {
        arr[sIdx].push(ev);
      }
    }

    duplicateBar1ToAll(sec, ch) {
      const arr = this._ensureChannelArray(sec, ch);
      const bar1 = arr.slice(0, 16);
      for (let i = 16; i < arr.length; i++) {
        arr[i] = JSON.parse(JSON.stringify(bar1[i % 16] || []));
      }
    }

    copyChannel(sec, ch) {
      this._clipboardChannel = JSON.parse(JSON.stringify(this._ensureChannelArray(sec, ch)));
    }

    pasteChannel(sec, ch) {
      if (!Array.isArray(this._clipboardChannel)) return;
      const arr = this._ensureChannelArray(sec, ch);
      for (let i = 0; i < arr.length; i++) {
        arr[i] = JSON.parse(JSON.stringify(this._clipboardChannel[i % this._clipboardChannel.length] || []));
      }
    }

    clearChannel(sec, ch, barIdx = null) {
      const arr = this._ensureChannelArray(sec, ch);
      if (barIdx === null || barIdx === undefined) {
        for (let i = 0; i < arr.length; i++) arr[i] = [];
      } else {
        const start = Number(barIdx) * 16;
        const end = Math.min(arr.length, start + 16);
        for (let i = start; i < end; i++) arr[i] = [];
      }
    }

    resolvePatternNote(rawNote, ch, chordSymbol = null, transpose = 0, _octaveShift = 0) {
      const ev = normalizeStepEvent(rawNote);
      const baseNote = ev.note;
      const channel = Number(ch);
      if (channel === 10 || channel === 9) {
        return Math.max(0, Math.min(127, baseNote + Number(transpose || 0)));
      }

      const rule = this.getChannelRule(channel);
      const editCfg = this.getChannelEditConfig(channel);
      const octShift = (Number(editCfg.octaveShift) || 0) * 12 + Number(_octaveShift || 0) * 12;
      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");

      if (rule.ntr === "fixed") {
        return Math.max(0, Math.min(127, baseNote + octShift));
      }

      let resolved = baseNote;
      const deltaFromC = ((chord.rootSemi - 0 + 12) % 12);
      const signedDelta = deltaFromC > 6 ? deltaFromC - 12 : deltaFromC;

      if (rule.ntr === "melody") {
        resolved = baseNote + signedDelta + Number(transpose || 0);
      } else {
        resolved = baseNote + deltaFromC + Number(transpose || 0);
      }

      if (Number(ch) === 11 && rule.followSlashBass && chord.hasSlashBass) {
        const currentSemi = ((resolved % 12) + 12) % 12;
        let diff = chord.bassSemi - currentSemi;
        if (diff > 6) diff -= 12;
        if (diff < -6) diff += 12;
        resolved += diff;
      } else if (rule.ntt === "chord") {
        const chordSemis = chord.intervals.map((iv) => (chord.rootSemi + iv) % 12);
        const curSemi = ((resolved % 12) + 12) % 12;
        if (!chordSemis.includes(curSemi)) {
          let bestOffset = 0;
          let bestDist = 99;
          for (let off = -3; off <= 3; off++) {
            const candidate = resolved + off;
            const cSemi = ((candidate % 12) + 12) % 12;
            if (chordSemis.includes(cSemi) && Math.abs(off) < bestDist) {
              bestDist = Math.abs(off);
              bestOffset = off;
            }
          }
          resolved += bestOffset;
        }
      } else if (rule.ntt === "melody") {
        const majorScaleSemis = [0, 2, 4, 5, 7, 9, 11].map((s) => (chord.rootSemi + s) % 12);
        const curSemi = ((resolved % 12) + 12) % 12;
        if (!majorScaleSemis.includes(curSemi)) {
          resolved += 1;
        }
      }

      resolved += octShift;

      if (rule.keepOctaveWindow !== false) {
        resolved = clampToReferenceOctave(resolved, baseNote + octShift);
      }

      return Math.max(0, Math.min(127, Math.round(resolved)));
    }

    getChordVoicing(chordSymbol = "C", topNote = 72, _inversion = 0) {
      const chord = parseChordSymbol(chordSymbol);
      const rootMidi = 60 + chord.rootSemi;
      return chord.intervals.map((iv, idx) => {
        const n = rootMidi + iv + (idx === 0 && chord.hasSlashBass ? (chord.bassSemi - chord.rootSemi) : 0);
        return clampToReferenceOctave(n, topNote - 12);
      });
    }

    selectLibraryStyle(id) {
      this.activePresetId = id;
      const found = this.library.find((x) => x.id === id);
      if (found) this.styleName = found.name;
    }

    exportStyBlob(bpm = null) {
      const payload = {
        format: "PSR-WORKSTATION-STY-V2",
        styleName: this.styleName,
        tempo: Number(bpm || this.tempo || 100),
        timeSignature: this.timeSignature,
        sectionBars: this.sectionBars,
        channelPrograms: this.channelPrograms,
        channelRules: this.channelRules,
        channelEditConfig: this.channelEditConfig,
        patterns: this.patterns
      };
      return new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    }

    applyParsedStyleData(data) {
      if (!data || typeof data !== "object") return;
      if (data.styleName) this.styleName = String(data.styleName);
      if (data.tempo) this.tempo = Number(data.tempo) || 100;
      if (data.timeSignature) this.timeSignature = String(data.timeSignature);
      if (data.sectionBars && typeof data.sectionBars === "object") {
        this.sectionBars = { ...this.sectionBars, ...data.sectionBars };
      }
      if (data.channelPrograms && typeof data.channelPrograms === "object") {
        this.channelPrograms = { ...this.channelPrograms, ...data.channelPrograms };
      }
      if (data.channelRules && typeof data.channelRules === "object") {
        this.channelRules = { ...JSON.parse(JSON.stringify(DEFAULT_CHANNEL_RULES)), ...data.channelRules };
      }
      if (data.channelEditConfig && typeof data.channelEditConfig === "object") {
        this.channelEditConfig = { ...this.channelEditConfig, ...data.channelEditConfig };
      }
      if (data.patterns && typeof data.patterns === "object") {
        this.patterns = data.patterns;
      }
    }

    async loadStyFile(file) {
      if (!file) return;
      const text = await file.text();
      const parsed = JSON.parse(text);
      this.applyParsedStyleData(parsed);
    }
  }

  window.StyEngine = StyEngine;
  window.normalizeStepEvent = normalizeStepEvent;
})();
