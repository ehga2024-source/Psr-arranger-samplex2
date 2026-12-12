(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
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
      this.styleName = "Polka & Groove C";
      this.tempo = 104;
      this.timeSignature = "4/4";
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.activePresetId = "polka_groove";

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
        { id: "polka_groove", name: "Polka & Groove" },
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

      this._seedFullBandPatterns();
    }

    _seedFullBandPatterns() {
      // Construye 1 compás (16 pasos) fluido para Batería (CH10), Bajo (CH11) y Guitarra (CH12)
      const buildBar = () => {
        const ch10 = Array.from({ length: 16 }, () => []);
        const ch11 = Array.from({ length: 16 }, () => []);
        const ch12 = Array.from({ length: 16 }, () => []);

        // Batería (CH10): bombo, caja, hi-hat cerrado/abierto y acento continuo sin huecos
        [0, 3, 6, 8, 11, 14].forEach((s) => {
          ch10[s].push({ note: 36, vel: 112, gateSteps: 2 });
        });
        [4, 12].forEach((s) => {
          ch10[s].push({ note: 38, vel: 105, gateSteps: 2 });
        });
        for (let s = 0; s < 16; s += 2) {
          ch10[s].push({ note: s === 6 || s === 14 ? 46 : 42, vel: s === 0 || s === 8 ? 94 : 80, gateSteps: 2 });
        }
        ch10[15].push({ note: 56, vel: 78, gateSteps: 1 });

        // Bajo (CH11): C (48), E (52), G (55) encadenados con gateSteps de 2..3 para evitar pausas al cambiar de compás
        const bassSeq = [
          { step: 0,  note: 48, vel: 108, gateSteps: 3 }, // C3
          { step: 3,  note: 52, vel: 96,  gateSteps: 3 }, // E3
          { step: 6,  note: 55, vel: 102, gateSteps: 2 }, // G3
          { step: 8,  note: 48, vel: 106, gateSteps: 3 }, // C3
          { step: 11, note: 52, vel: 95,  gateSteps: 3 }, // E3
          { step: 14, note: 55, vel: 104, gateSteps: 2 }  // G3 enlazando hacia el inicio del siguiente compás
        ];
        bassSeq.forEach((b) => {
          ch11[b.step].push({ note: b.note, vel: b.vel, gateSteps: b.gateSteps });
        });

        // Guitarra (CH12): rasgueo/acorde rítmico C (60), E (64), G (67) con enlace hasta el final del compás
        const guitarHits = [
          { step: 0,  notes: [60, 64, 67], vel: 94, gateSteps: 2 },
          { step: 3,  notes: [64, 67],     vel: 82, gateSteps: 2 },
          { step: 6,  notes: [60, 64, 67], vel: 92, gateSteps: 2 },
          { step: 8,  notes: [60, 64, 67], vel: 95, gateSteps: 2 },
          { step: 11, notes: [64, 67],     vel: 84, gateSteps: 2 },
          { step: 14, notes: [60, 64, 67], vel: 90, gateSteps: 2 }
        ];
        guitarHits.forEach((g) => {
          g.notes.forEach((n) => {
            ch12[g.step].push({ note: n, vel: g.vel, gateSteps: g.gateSteps });
          });
        });

        return { ch10, ch11, ch12 };
      };

      const base = buildBar();

      SECTIONS.forEach((sec) => {
        const bars = this.getSectionBars(sec);
        for (let b = 0; b < bars; b++) {
          const offset = b * 16;
          for (let i = 0; i < 16; i++) {
            this.patterns[sec][10][offset + i] = JSON.parse(JSON.stringify(base.ch10[i]));
            this.patterns[sec][11][offset + i] = JSON.parse(JSON.stringify(base.ch11[i]));
            this.patterns[sec][12][offset + i] = JSON.parse(JSON.stringify(base.ch12[i]));
          }
        }
      });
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
        tempo: Number(bpm || this.tempo || 104),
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
      if (data.tempo) this.tempo = Number(data.tempo) || 104;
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
