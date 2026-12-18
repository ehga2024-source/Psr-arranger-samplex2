(function () {
  "use strict";

  const CHANNELS = [
    { ch: 10, name: "CH10 • Drums", role: "drum", defaultProg: 0 },
    { ch: 9,  name: "CH9 • Perc 2", role: "drum", defaultProg: 0 },
    { ch: 11, name: "CH11 • Bass", role: "bass", defaultProg: 33 },
    { ch: 12, name: "CH12 • Guitar", role: "chord", defaultProg: 25 },
    { ch: 13, name: "CH13 • Chord 2", role: "chord", defaultProg: 0 },
    { ch: 14, name: "CH14 • Pad", role: "pad", defaultProg: 48 },
    { ch: 15, name: "CH15 • Phrase 1", role: "phrase", defaultProg: 56 },
    { ch: 16, name: "CH16 • Phrase 2", role: "phrase", defaultProg: 21 }
  ];

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const LIVE_PREVIEW_CHORDS = [
    "C", "Cm", "C7", "Cmaj7", "Cm7", "Csus4", "Cdim", "Caug", "C/E",
    "D", "Dm", "E", "Em", "F", "Fm", "Fmaj7",
    "G", "G7", "Gsus4", "G/B",
    "A", "Am", "Am7", "B", "Bm", "Bm7b5"
  ];

  const GM_VOICES = [
    { prog: 0, name: "000 • Grand Piano" },
    { prog: 4, name: "004 • Electric Piano 1" },
    { prog: 5, name: "005 • Electric Piano 2" },
    { prog: 16, name: "016 • Drawbar Organ" },
    { prog: 19, name: "019 • Church Organ" },
    { prog: 21, name: "021 • Accordion" },
    { prog: 24, name: "024 • Acoustic Guitar (Nylon)" },
    { prog: 25, name: "025 • Acoustic Guitar (Steel)" },
    { prog: 26, name: "026 • Electric Guitar (Jazz)" },
    { prog: 27, name: "027 • Electric Guitar (Clean)" },
    { prog: 33, name: "033 • Finger Bass" },
    { prog: 34, name: "034 • Pick Bass" },
    { prog: 35, name: "035 • Fretless Bass" },
    { prog: 38, name: "038 • Synth Bass 1" },
    { prog: 40, name: "040 • Violin" },
    { prog: 48, name: "048 • String Ensemble 1" },
    { prog: 52, name: "052 • Choir Aahs" },
    { prog: 56, name: "056 • Trumpet" },
    { prog: 61, name: "061 • Brass Section" },
    { prog: 65, name: "065 • Alto Sax" },
    { prog: 66, name: "066 • Tenor Sax" },
    { prog: 73, name: "073 • Flute" },
    { prog: 80, name: "080 • Lead 1 (Square)" },
    { prog: 81, name: "081 • Lead 2 (Sawtooth)" },
    { prog: 88, name: "088 • Pad 1 (New Age)" },
    { prog: 89, name: "089 • Pad 2 (Warm)" }
  ];

  const DRUM_PADS = [
    { note: 36, label: "Kick 1 (36)", group: "bombo" },
    { note: 35, label: "Kick 2 (35)", group: "bombo" },
    { note: 38, label: "Snare (38)", group: "caja" },
    { note: 40, label: "Snare Rim (40)", group: "caja" },
    { note: 37, label: "Side Stick (37)", group: "caja" },
    { note: 42, label: "Closed HH (42)", group: "hh" },
    { note: 44, label: "Pedal HH (44)", group: "hh" },
    { note: 46, label: "Open HH (46)", group: "hh" },
    { note: 45, label: "Low Tom (45)", group: "toms" },
    { note: 47, label: "Mid Tom (47)", group: "toms" },
    { note: 50, label: "High Tom (50)", group: "toms" },
    { note: 49, label: "Crash 1 (49)", group: "perc" },
    { note: 57, label: "Crash 2 (57)", group: "perc" },
    { note: 51, label: "Ride 1 (51)", group: "perc" },
    { note: 39, label: "Clap (39)", group: "perc" },
    { note: 56, label: "Cowbell (56)", group: "perc" }
  ];

  const DRUM_GROUPS = [
    { id: "bombo", label: "Bombo", notes: [36, 35] },
    { id: "caja",  label: "Caja",  notes: [38, 40, 37] },
    { id: "hh",    label: "Hi-Hat", notes: [42, 44, 46] },
    { id: "toms",  label: "Toms",  notes: [45, 47, 50] },
    { id: "perc",  label: "Platos/Perc", notes: [49, 57, 51, 39, 56] }
  ];

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const BLACK_SEMIS = new Set([1, 3, 6, 8, 10]);
  const NOTE_CLASS_SLUGS = {
    0: "c", 1: "cs", 2: "d", 3: "ds", 4: "e", 5: "f",
    6: "fs", 7: "g", 8: "gs", 9: "a", 10: "as", 11: "b"
  };

  const QUANTIZE_OPTIONS = [
    { value: "0.5", label: "1/32 (0.5)", stepSize: 0.5 },
    { value: "1", label: "1/16 (1)", stepSize: 1 },
    { value: "2", label: "1/8 (2)", stepSize: 2 },
    { value: "4", label: "1/4 (4)", stepSize: 4 }
  ];

  const DB_NAME = "WorkstationStyleCreatorDB";
  const DB_VERSION = 2;
  const STORE_SAMPLES = "channelSamples";
  const STORE_BACKUPS = "styleBackups";
  const STORE_BANKS = "bankBackups";
  const CREATOR_FX_STORAGE_KEY = "WorkstationCreatorFx_v1";

  const DEFAULT_FX = Object.freeze({
    volume: 1.0,
    attack: 0.005,
    release: 0.14,
    cutTail: false,
    chorus: 0.0,
    comp: 0.45,
    eq: 0
  });

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function midiToNoteLabel(midi) {
    const m = clampNum(midi, 0, 127, 60);
    return `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
  }

  function arrayBufferToBase64(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) return "";
    try {
      const bytes = new Uint8Array(buffer);
      const chunkSize = 0x8000;
      let binary = "";
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
        binary += String.fromCharCode.apply(null, sub);
      }
      return btoa(binary);
    } catch (_) {
      return "";
    }
  }

  function base64ToArrayBuffer(base64) {
    if (typeof base64 !== "string" || !base64) return null;
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes.buffer;
    } catch (_) {
      return null;
    }
  }

  function bufferFingerprint(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) return "0";
    const view = new Uint8Array(buffer);
    let hash = 2166136261;
    const step = Math.max(1, Math.floor(view.length / 64));
    for (let i = 0; i < view.length; i += step) {
      hash ^= view[i];
      hash = Math.imul(hash, 16777619);
    }
    return `${view.length}:${(hash >>> 0).toString(16)}`;
  }

  const MELODIC_NOTES = Array.from({ length: 84 - 36 + 1 }, (_, idx) => {
    const note = 36 + idx;
    return { note, label: midiToNoteLabel(note) };
  });

  function parseEv(raw) {
    if (raw && typeof raw === "object") {
      return {
        note: Number(raw.note ?? 60),
        vel: Math.max(1, Math.min(127, Math.round(clampNum(raw.vel ?? raw.velocity, 1, 127, 100)))),
        gateSteps: clampNum(raw.gateSteps ?? raw.gate, 0.25, 32, 1)
      };
    }
    return { note: Number(raw), vel: 100, gateSteps: 1 };
  }

  function getQuantizeStepSize(quantizeKey) {
    const found = QUANTIZE_OPTIONS.find((q) => q.value === String(quantizeKey));
    if (found) return found.stepSize;
    const num = Number(quantizeKey);
    return Number.isFinite(num) && num > 0 ? num : 1;
  }

  function parseSampleKey(key = "") {
    const str = String(key);
    const chMatch = str.match(/::CH(\d+)/i);
    const padMatch = str.match(/::PAD(\d+)/i);
    const isGlobal = str.startsWith("GLOBAL::");
    const chIdx = str.indexOf("::CH");
    return {
      channel: chMatch ? Number(chMatch[1]) : null,
      padNote: padMatch ? Number(padMatch[1]) : null,
      scope: isGlobal ? "global" : "section",
      section: !isGlobal && chIdx > 0 ? str.slice(0, chIdx) : null
    };
  }

  function openCreatorDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        [STORE_SAMPLES, STORE_BACKUPS, STORE_BANKS].forEach((store) => {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: store === STORE_SAMPLES ? "key" : "id" });
          }
        });
      };
      req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    });
  }

  function idbOp(storeName, mode, fn) {
    return openCreatorDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let req;
      try {
        req = fn(store);
      } catch (err) {
        reject(err);
        return;
      }
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => reject(tx.error || new Error("Error en IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("Transacción abortada"));
    }));
  }

  const idbPut = (store, val) => idbOp(store, "readwrite", (s) => s.put(val));
  const idbGetAll = (store) => idbOp(store, "readonly", (s) => s.getAll());
  const idbDelete = (store, key) => idbOp(store, "readwrite", (s) => s.delete(key));

  class StyleCreatorApp {
    constructor(opts = {}) {
      this.sty = opts.sty || null;
      this.audio = opts.audio || null;
      this.samples = opts.samples || null;
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.onTogglePlay = typeof opts.onTogglePlay === "function" ? opts.onTogglePlay : null;
      this.isPlayingGetter = typeof opts.isPlayingGetter === "function" ? opts.isPlayingGetter : null;

      this.selectedChannel = 11;
      this.selectedBar = 0;
      this.previewChord = this.sty?.currentChord || "C";
      this.activeStep = -1;
      this.isOpen = false;
      this.isRecordingLive = false;

      this.sectionsOpen = false;
      this.fadersOpen = false;
      this.drumMixOpen = false;

      this.stepEditVel = 100;
      this.stepEditGateSteps = 1.45;
      this.quantizeSteps = "1";
      this.selectedStepForInspect = null;

      this.mutedChannels = new Set();
      this.soloChannels = new Set();
      this._fallbackRules = {};

      this.channelFx = {};
      CHANNELS.forEach((c) => {
        this.channelFx[c.ch] = { ...DEFAULT_FX };
      });

      this.drumNoteVolumes = {};
      DRUM_PADS.forEach((p) => {
        this.drumNoteVolumes[p.note] = 1.0;
      });

      this._loadFxState();

      this.customSamples = new Map();
      this._decodedBufferCache = new Map();
      this.savedStyles = [];
      this.savedBanks = [];
      this.sampleRootNote = 60;
      this.sampleGain = 0.9;
      this.samplePitchShift = 0;
      this.sampleLoop = false;
      this.sampleTransposeEnable = true;
      this.sampleStartOffset = 0;
      this.sampleEndOffset = 1;
      this.sampleFadeIn = 0;
      this.sampleFadeOut = 0.02;
      this.sampleKeyMap = {};
      this.selectedDrumPadNote = 36;
      this.sampleAssignMode = "section";
      this.statusMessage = "Styles y Banks listos (WAV / SF2).";
      this._boundKeyDown = (e) => this._handleKeyDown(e);
      this._downloadTimers = new Set();
      this._initPersistence();
    }

    _wakeAudio() {
      const eng = this.audio || null;
      if (eng && typeof eng.ensureContext === "function") eng.ensureContext(true);
      return eng;
    }

    _normalizeSampleRecord(raw, key, fallbackArrayBuffer = null) {
      const parsed = parseSampleKey(key);
      const ch = Number.isFinite(Number(raw?.channel)) ? Number(raw.channel) : parsed.channel;
      const padNote = raw?.padNote !== undefined && raw?.padNote !== null
        ? Number(raw.padNote)
        : parsed.padNote;
      const scope = raw?.scope || parsed.scope;
      const section = raw?.section || parsed.section;
      const program = Number.isFinite(Number(raw?.program))
        ? Number(raw.program)
        : (ch !== null && this.sty?.channelPrograms?.[ch] !== undefined
          ? Number(this.sty.channelPrograms[ch])
          : null);

      const buf = raw?.arrayBuffer instanceof ArrayBuffer && raw.arrayBuffer.byteLength > 0
        ? raw.arrayBuffer
        : (fallbackArrayBuffer instanceof ArrayBuffer && fallbackArrayBuffer.byteLength > 0
          ? fallbackArrayBuffer
          : base64ToArrayBuffer(raw?.wavBase64));

      const startOffset = clampNum(raw?.startOffset, 0, 0.95, 0);
      const endOffset = clampNum(raw?.endOffset, Math.min(1, startOffset + 0.02), 1, 1);

      return {
        name: raw?.name || "sample.wav",
        arrayBuffer: buf,
        channel: ch,
        padNote,
        scope,
        section,
        program,
        rootNote: clampNum(raw?.rootNote, 0, 127, this._isDrumChannel(ch) && padNote !== null ? padNote : 60),
        gain: clampNum(raw?.gain, 0, 2, 0.9),
        pitchShift: clampNum(raw?.pitchShift, -24, 24, 0),
        loop: Boolean(raw?.loop),
        transposeEnable: raw?.transposeEnable !== undefined ? Boolean(raw.transposeEnable) : !this._isDrumChannel(ch),
        startOffset,
        endOffset,
        fadeIn: clampNum(raw?.fadeIn, 0, 1, 0),
        fadeOut: clampNum(raw?.fadeOut, 0.005, 1, 0.02),
        keyMap: raw?.keyMap && typeof raw.keyMap === "object"
          ? JSON.parse(JSON.stringify(raw.keyMap))
          : {}
      };
    }

    _syncAudioAudibilityAndFx(ch = null) {
      const eng = this.audio;
      if (!eng || typeof eng.setChannelFx !== "function") return;
      const targets = ch !== null ? [Number(ch)] : CHANNELS.map((c) => c.ch);
      targets.forEach((c) => {
        eng.setChannelFx(c, { ...this.getChannelFx(c), mute: !this.isChannelAudible(c) });
      });
    }

    isChannelMuted(ch) { return this.mutedChannels.has(Number(ch)); }
    isChannelSolo(ch) { return this.soloChannels.has(Number(ch)); }
    isChannelAudible(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) return false;
      return this.soloChannels.size > 0 ? this.soloChannels.has(c) : true;
    }

    toggleChannelMute(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) {
        this.mutedChannels.delete(c);
        this.statusMessage = `Mute desactivado en CH${c}.`;
      } else {
        this.mutedChannels.add(c);
        this.statusMessage = `CH${c} silenciado (Mute).`;
      }
      this._afterChannelStateChange();
    }

    toggleChannelSolo(ch) {
      const c = Number(ch);
      if (this.soloChannels.has(c)) {
        this.soloChannels.delete(c);
        this.statusMessage = this.soloChannels.size > 0 ? `Solo quitado de CH${c}.` : "Modo Solo desactivado.";
      } else {
        this.soloChannels.add(c);
        this.statusMessage = `Solo activo en CH${c}.`;
      }
      this._afterChannelStateChange();
    }

    _afterChannelStateChange() {
      this._syncAudioAudibilityAndFx();
      this._persistNow();
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    _getCurrentSectionBars(sec = null) {
      if (!this.sty) return 2;
      const targetSec = sec || this.sty.currentSection || "MAIN A";
      const raw = this.sty.sectionBars?.[targetSec]
        ?? (typeof this.sty.getSectionBars === "function" ? this.sty.getSectionBars(targetSec) : 2);
      return clampNum(raw, 1, 8, 2);
    }

    _setCurrentSectionBars(targetBars, sec = null) {
      if (!this.sty) return 2;
      const targetSec = sec || this.sty.currentSection || "MAIN A";
      const clampedBars = clampNum(targetBars, 1, 8, 2);
      const expectedLen = clampedBars * 16;

      if (typeof this.sty.setSectionBars === "function") this.sty.setSectionBars(targetSec, clampedBars);
      this.sty.sectionBars = { ...(this.sty.sectionBars || {}), [targetSec]: clampedBars };
      this.sty.patterns = this.sty.patterns || {};
      this.sty.patterns[targetSec] = this.sty.patterns[targetSec] || {};

      CHANNELS.forEach((c) => {
        const existing = Array.isArray(this.sty.patterns[targetSec][c.ch]) ? this.sty.patterns[targetSec][c.ch] : [];
        if (existing.length < expectedLen) {
          this.sty.patterns[targetSec][c.ch] = existing.concat(Array.from({ length: expectedLen - existing.length }, () => []));
        } else if (existing.length > expectedLen) {
          this.sty.patterns[targetSec][c.ch] = existing.slice(0, expectedLen);
        }
      });

      if (this.selectedBar >= clampedBars) this.selectedBar = clampedBars - 1;
      return clampedBars;
    }

    _preserveScrollRender(fn) {
      const overlay = this._getOverlay();
      const sb = overlay.querySelector(".sc-sidebar");
      const ms = overlay.querySelector(".sc-matrix-scroll");
      const sbTop = sb ? sb.scrollTop : 0;
      const msTop = ms ? ms.scrollTop : 0;
      const msLeft = ms ? ms.scrollLeft : 0;

      if (typeof fn === "function") fn();
      this.render();

      requestAnimationFrame(() => {
        const nOverlay = this._getOverlay();
        const nSb = nOverlay.querySelector(".sc-sidebar");
        const nMs = nOverlay.querySelector(".sc-matrix-scroll");
        if (nSb) nSb.scrollTop = sbTop;
        if (nMs) {
          nMs.scrollTop = msTop;
          nMs.scrollLeft = msLeft;
        }
      });
    }

    _saveFxState() {
      try {
        if (!window.localStorage) return;
        window.localStorage.setItem(CREATOR_FX_STORAGE_KEY, JSON.stringify({
          channelFx: this.channelFx,
          drumNoteVolumes: this.drumNoteVolumes,
          mutedChannels: Array.from(this.mutedChannels),
          soloChannels: Array.from(this.soloChannels)
        }));
      } catch (_) {}
    }

    _loadFxState() {
      try {
        const raw = window.localStorage?.getItem(CREATOR_FX_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed.channelFx && typeof parsed.channelFx === "object") {
          CHANNELS.forEach((c) => {
            if (parsed.channelFx[c.ch]) this.channelFx[c.ch] = { ...DEFAULT_FX, ...parsed.channelFx[c.ch] };
          });
        }
        if (parsed.drumNoteVolumes && typeof parsed.drumNoteVolumes === "object") {
          this.drumNoteVolumes = { ...this.drumNoteVolumes, ...parsed.drumNoteVolumes };
        }
        if (Array.isArray(parsed.mutedChannels)) this.mutedChannels = new Set(parsed.mutedChannels.map(Number));
        if (Array.isArray(parsed.soloChannels)) this.soloChannels = new Set(parsed.soloChannels.map(Number));
      } catch (_) {}
    }

    _persistNow() {
      try {
        if (this.sty && typeof this.sty.saveDraftToStorage === "function") this.sty.saveDraftToStorage();
      } catch (_) {}
      this._saveFxState();
    }

    getChannelOctave(ch = this.selectedChannel) {
      return Number(this.sty?.getChannelEditConfig?.(ch)?.octaveShift) || 0;
    }

    changeChannelOctave(ch = this.selectedChannel, delta = 1) {
      const c = Number(ch);
      let nextOct = 0;
      if (typeof this.sty?.stepChannelOctave === "function") {
        nextOct = Number(this.sty.stepChannelOctave(c, delta).octaveShift) || 0;
      } else if (typeof this.sty?.updateChannelEditConfig === "function") {
        nextOct = clampNum(this.getChannelOctave(c) + Number(delta), -2, 2, 0);
        this.sty.updateChannelEditConfig(c, { octaveShift: nextOct });
      }
      this._persistNow();
      this.statusMessage = `Octava de CH${c}: ${nextOct >= 0 ? `+${nextOct}` : nextOct}`;
      this._playChannelPreviewNote(c, 48, this.stepEditVel, this.stepEditGateSteps);
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    createNewBlankStyle() {
      if (!this.sty) return;
      if (typeof this.sty.createNewStyle === "function") {
        this.sty.createNewStyle("New Style", 120, "4/4");
      } else {
        this.sty.styleName = "New Style";
        this.sty.tempo = 120;
        this.sty.currentSection = "MAIN A";
        this.sty.currentChord = "C";
        const bars = this._getCurrentSectionBars("MAIN A");
        this.sty.patterns = {
          "MAIN A": Object.fromEntries(CHANNELS.map((c) => [c.ch, Array.from({ length: bars * 16 }, () => [])]))
        };
      }
      if (typeof this.audio?.setTempo === "function") this.audio.setTempo(this.sty.tempo);
      this.selectedBar = 0;
      this.selectedStepForInspect = null;
      this.previewChord = this.sty.currentChord || "C";
      this._persistNow();
      this.statusMessage = "Nuevo estilo vacío creado. Empieza a marcar pasos o tocar en vivo.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    getChannelFx(ch = this.selectedChannel) {
      const c = Number(ch);
      if (!this.channelFx[c]) this.channelFx[c] = { ...DEFAULT_FX };
      return this.channelFx[c];
    }

    setChannelFx(ch, patch = {}, rerender = false) {
      const c = Number(ch);
      const cur = this.getChannelFx(c);
      const next = {
        volume: patch.volume !== undefined ? clampNum(patch.volume, 0, 1.5, cur.volume) : cur.volume,
        attack: patch.attack !== undefined ? clampNum(patch.attack, 0, 0.5, cur.attack) : cur.attack,
        release: patch.release !== undefined ? clampNum(patch.release, 0.01, 1.5, cur.release) : cur.release,
        cutTail: patch.cutTail !== undefined ? Boolean(patch.cutTail) : cur.cutTail,
        chorus: patch.chorus !== undefined ? clampNum(patch.chorus, 0, 1, cur.chorus) : cur.chorus,
        comp: patch.comp !== undefined ? clampNum(patch.comp, 0, 1, cur.comp) : cur.comp,
        eq: patch.eq !== undefined ? clampNum(patch.eq, -12, 12, cur.eq) : cur.eq
      };
      this.channelFx[c] = next;

      if (typeof this.sty?.updateChannelEditConfig === "function") {
        this.sty.updateChannelEditConfig(c, { volume: next.volume }, this.audio);
      }
      this._syncAudioAudibilityAndFx(c);
      this._persistNow();
      this.onChange();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    getDrumNoteVolume(note) {
      const v = this.drumNoteVolumes[Number(note)];
      return Number.isFinite(v) ? v : 1.0;
    }

    setDrumNoteVolume(note, vol, rerender = false) {
      const n = Number(note);
      const v = clampNum(vol, 0, 1.5, 1.0);
      this.drumNoteVolumes[n] = v;
      if (typeof this.audio?.setDrumPadVolume === "function") this.audio.setDrumPadVolume(n, v);
      this._persistNow();
      this.onChange();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    setDrumGroupVolume(groupId, vol, rerender = true) {
      const grp = DRUM_GROUPS.find((g) => g.id === groupId);
      if (!grp) return;
      const v = clampNum(vol, 0, 1.5, 1.0);
      grp.notes.forEach((n) => {
        this.drumNoteVolumes[n] = v;
        if (typeof this.audio?.setDrumPadVolume === "function") this.audio.setDrumPadVolume(n, v);
      });
      this._persistNow();
      this.statusMessage = `Volumen de ${grp.label} ajustado a ${Math.round(v * 100)}%.`;
      this.onChange();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    _isPlayingNow() { return this.isPlayingGetter ? Boolean(this.isPlayingGetter()) : false; }

    _handlePlayStopInsideCreator() {
      this._wakeAudio();
      if (this.onTogglePlay) this.onTogglePlay();
      this.statusMessage = this._isPlayingNow()
        ? "Reproduciendo estilo en vivo desde Style Creator..."
        : "Reproducción detenida.";
      if (this.isOpen) this._preserveScrollRender();
    }

    _isDrumChannel(ch = this.selectedChannel) { return Number(ch) === 10 || Number(ch) === 9; }

    _getChannelRuleSafe(ch) {
      if (typeof this.sty?.getChannelRule === "function") return this.sty.getChannelRule(ch);
      if (!this._fallbackRules[ch]) {
        this._fallbackRules[ch] = {
          ntr: Number(ch) >= 15 ? "melody" : "root",
          ntt: Number(ch) >= 15 ? "melody" : "chord",
          followSlashBass: Number(ch) === 11,
          keepOctaveWindow: true
        };
      }
      return this._fallbackRules[ch];
    }

    _setChannelRuleSafe(ch, patch) {
      if (typeof this.sty?.setChannelRule === "function") {
        const res = this.sty.setChannelRule(ch, patch);
        this._persistNow();
        return res;
      }
      const next = { ...this._getChannelRuleSafe(ch), ...patch };
      this._fallbackRules[ch] = next;
      if (this.sty) this.sty.channelRules = { ...(this.sty.channelRules || {}), ...this._fallbackRules };
      this._persistNow();
      return next;
    }

    _quantizeStepIndex(rawStep) {
      const sec = this.sty?.currentSection || "MAIN A";
      const totalSteps = this._getCurrentSectionBars(sec) * 16;
      const stepSize = getQuantizeStepSize(this.quantizeSteps);
      const clamped = clampNum(rawStep, 0, totalSteps - 1, 0);
      return clampNum(Math.round(clamped / stepSize) * stepSize, 0, totalSteps - 1, 0);
    }

    _mergeRecordsById(primaryList, secondaryList) {
      const map = new Map();
      (Array.isArray(secondaryList) ? secondaryList : []).forEach((item) => {
        if (item?.id) map.set(item.id, { ...item });
      });
      (Array.isArray(primaryList) ? primaryList : []).forEach((item) => {
        if (!item?.id) return;
        const prev = map.get(item.id);
        const newer = !prev || (item.createdAt || 0) >= (prev.createdAt || 0);
        map.set(item.id, {
          ...(newer ? prev : item),
          ...(newer ? item : prev),
          styleData: (newer ? item.styleData : prev?.styleData) || prev?.styleData || item.styleData,
          bankData: (newer ? item.bankData : prev?.bankData) || prev?.bankData || item.bankData
        });
      });
      return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }

    async _initPersistence() {
      try {
        const samples = await idbGetAll(STORE_SAMPLES);
        samples.forEach((item) => {
          if (!item?.key || !(item.arrayBuffer instanceof ArrayBuffer)) return;
          const record = this._normalizeSampleRecord(item, item.key, item.arrayBuffer);
          this.customSamples.set(item.key, record);
          if (this.sty) {
            this.sty.channelSamples = { ...(this.sty.channelSamples || {}), [item.key]: record };
          }
        });
        await Promise.all([this.refreshSavedStyles(), this.refreshSavedBanks()]);
      } catch (_) {
        this.savedStyles = [];
        this.savedBanks = [];
      }
    }

    async refreshSavedStyles() {
      const list = await idbGetAll(STORE_BACKUPS).catch(() => []);
      this.savedStyles = this._mergeRecordsById(list, this.savedStyles);
      return this.savedStyles;
    }

    async refreshSavedBanks() {
      const list = await idbGetAll(STORE_BANKS).catch(() => []);
      this.savedBanks = this._mergeRecordsById(list, this.savedBanks);
      return this.savedBanks;
    }

    getSharedCatalog() {
      return { styles: this.savedStyles.slice(), banks: this.savedBanks.slice() };
    }

    async _deleteSavedRecord(storeName, listProp, id, label) {
      if (!id) return;
      await idbDelete(storeName, id).catch(() => {});
      this[listProp] = this[listProp].filter((item) => item.id !== id);
      this.statusMessage = `${label} borrado.`;
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    deleteSavedStyle(id) { return this._deleteSavedRecord(STORE_BACKUPS, "savedStyles", id, "Estilo"); }
    deleteSavedBank(id) { return this._deleteSavedRecord(STORE_BANKS, "savedBanks", id, "Bank"); }

    _serializeCustomSamples() {
      const serialized = {};
      const entries = new Map(this.customSamples);
      if (this.sty?.channelSamples && typeof this.sty.channelSamples === "object") {
        Object.entries(this.sty.channelSamples).forEach(([key, val]) => {
          if (val?.arrayBuffer && !entries.has(key)) entries.set(key, val);
        });
      }
      entries.forEach((val, key) => {
        const b64 = arrayBufferToBase64(val.arrayBuffer);
        if (!b64) return;
        const norm = this._normalizeSampleRecord(val, key, val.arrayBuffer);
        serialized[key] = {
          name: norm.name,
          wavBase64: b64,
          channel: norm.channel,
          padNote: norm.padNote,
          scope: norm.scope,
          section: norm.section,
          program: norm.program,
          rootNote: norm.rootNote,
          gain: norm.gain,
          pitchShift: norm.pitchShift,
          loop: norm.loop,
          transposeEnable: norm.transposeEnable,
          startOffset: norm.startOffset,
          endOffset: norm.endOffset,
          fadeIn: norm.fadeIn,
          fadeOut: norm.fadeOut,
          keyMap: norm.keyMap
        };
      });
      return serialized;
    }

    async _restoreCustomSamplesFromSnapshot(data) {
      const rawMap = data?.customSamples || data?.channelSamples;
      if (!rawMap || typeof rawMap !== "object" || !this.sty) return 0;

      let restoredCount = 0;
      this.sty.channelSamples = this.sty.channelSamples || {};
      this.sty.channelPrograms = this.sty.channelPrograms || {};

      for (const [key, item] of Object.entries(rawMap)) {
        if (!item) continue;
        const buf = item.arrayBuffer instanceof ArrayBuffer && item.arrayBuffer.byteLength > 0
          ? item.arrayBuffer.slice(0)
          : base64ToArrayBuffer(item.wavBase64);
        if (!buf) continue;

        const record = this._normalizeSampleRecord(item, key, buf);
        this.customSamples.set(key, record);
        this.sty.channelSamples[key] = record;
        if (record.channel !== null && record.program !== null) {
          this.sty.channelPrograms[record.channel] = record.program;
        }
        await this._pushSampleToAudioEngine(record);
        await this._persistSampleMeta(key, record).catch(() => {});
        restoredCount++;
      }

      this._syncSampleEditorFromMeta(this.getActiveSampleMeta(this.selectedChannel));
      return restoredCount;
    }

    async _pushSampleToAudioEngine(record) {
      if (typeof this.audio?.loadAudioBuffer === "function" && record?.arrayBuffer) {
        await this.audio.loadAudioBuffer(
          record.arrayBuffer.slice(0),
          0,
          `ch${record.channel ?? "*"}`,
          record.name || "sample.wav",
          false,
          false
        );
      }
    }

    async _decodeRecordBuffer(key, record) {
      if (!record?.arrayBuffer) return null;
      const cacheKey = `${key}::${bufferFingerprint(record.arrayBuffer)}`;
      if (this._decodedBufferCache.has(cacheKey)) return this._decodedBufferCache.get(cacheKey);
      const ctx = this._wakeAudio()?.ctx;
      if (!ctx || typeof ctx.decodeAudioData !== "function") return null;
      try {
        const decoded = await ctx.decodeAudioData(record.arrayBuffer.slice(0));
        if (decoded) this._decodedBufferCache.set(cacheKey, decoded);
        return decoded;
      } catch (_) {
        return null;
      }
    }

    async playCustomSample(ch, note, velocity = 100, durSec = null) {
      const channel = Number(ch);
      const isDrum = this._isDrumChannel(channel);
      const meta = this.getActiveSampleMeta(channel, isDrum ? Number(note) : null);
      if (!meta?.arrayBuffer) return false;

      const ctx = this._wakeAudio()?.ctx;
      if (!ctx) return false;
      const audioBuf = await this._decodeRecordBuffer(meta.key, meta);
      if (!audioBuf) return false;

      const bufDur = Number(audioBuf.duration) || 0.25;
      const startSec = clampNum(meta.startOffset, 0, 0.95, 0) * bufDur;
      const endSec = clampNum(meta.endOffset, 0.02, 1, 1) * bufDur;
      const spanSec = Math.max(0.03, endSec - startSec);

      const rootNote = Number.isFinite(Number(meta.rootNote)) ? Number(meta.rootNote) : (isDrum ? Number(note) : 36);
      const pitchShift = Number(meta.pitchShift) || 0;
      const transposeSemis = (meta.transposeEnable !== false && !isDrum)
        ? (Number(note) - rootNote) + pitchShift
        : pitchShift;
      const rate = clampNum(Math.pow(2, transposeSemis / 12), 0.25, 4.0, 1);

      const fx = this.getChannelFx(channel);
      const padMul = isDrum ? this.getDrumNoteVolume(note) : 1.0;
      const velNorm = clampNum(((Number(velocity) || 100) / 127) * (meta.gain ?? 0.9) * padMul, 0.05, 1.5, 0.7);

      const stepSec = 60 / (Number(this.sty?.tempo) || 128) / 4;
      const requestedDur = durSec !== null ? Number(durSec) : (fx.cutTail ? stepSec * 0.45 : spanSec / rate);
      const effDur = fx.cutTail
        ? clampNum(requestedDur, 0.04, 0.14, 0.1)
        : (meta.loop ? Math.max(0.08, requestedDur) : clampNum(requestedDur, 0.04, spanSec / rate, spanSec / rate));

      const now = ctx.currentTime;
      const fadeIn = Math.min(effDur * 0.35, clampNum(meta.fadeIn ?? fx.attack, 0.002, 1, 0.005));
      const fadeOut = Math.min(Math.max(0.005, effDur - fadeIn - 0.01), clampNum(meta.fadeOut ?? fx.release, 0.005, 1, 0.02));
      const peakGain = Math.max(0.02, velNorm * 0.85);

      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = audioBuf;
      src.playbackRate.setValueAtTime(rate, now);

      if (meta.loop) {
        src.loop = true;
        src.loopStart = startSec;
        src.loopEnd = Math.max(startSec + 0.01, endSec);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + fadeIn);
      const releaseStart = Math.max(now + fadeIn + 0.01, now + effDur - Math.max(0.005, fadeOut));
      gain.gain.setValueAtTime(peakGain, releaseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + effDur);

      const dest = this.audio?._resolveBusDest
        ? this.audio._resolveBusDest(isDrum ? "drums" : (channel === 11 ? "accompaniment" : "lead"), ctx)
        : (this.audio?.masterGain || ctx.destination);

      src.connect(gain);
      gain.connect(dest);

      if (meta.loop) {
        src.start(now, startSec);
        src.stop(now + effDur + 0.02);
      } else {
        src.start(now, startSec, spanSec);
      }
      return true;
    }

    async applyImportedStyleSnapshot(data, label = "") {
      if (!data || !this.sty) return false;

      if (typeof this.sty.applySnapshot === "function") {
        this.sty.applySnapshot(data);
      } else {
        if (data.styleName) this.sty.styleName = data.styleName;
        if (data.tempo) this.sty.tempo = Number(data.tempo) || this.sty.tempo;
        if (data.currentSection) this.sty.currentSection = data.currentSection;
        if (data.currentChord) this.sty.currentChord = data.currentChord;
        if (data.sectionBars) this.sty.sectionBars = { ...data.sectionBars };
        if (data.patterns) this.sty.patterns = JSON.parse(JSON.stringify(data.patterns));
        if (data.channelPrograms) this.sty.channelPrograms = { ...data.channelPrograms };
        if (data.channelBanks) this.sty.channelBanks = { ...data.channelBanks };
        if (data.channelRules) this.sty.channelRules = JSON.parse(JSON.stringify(data.channelRules));
      }

      if (data.channelFx) this.channelFx = JSON.parse(JSON.stringify(data.channelFx));
      if (data.drumNoteVolumes) this.drumNoteVolumes = { ...this.drumNoteVolumes, ...data.drumNoteVolumes };
      if (Array.isArray(data.mutedChannels)) this.mutedChannels = new Set(data.mutedChannels.map(Number));
      if (Array.isArray(data.soloChannels)) this.soloChannels = new Set(data.soloChannels.map(Number));

      const restoredWavs = await this._restoreCustomSamplesFromSnapshot(data);
      if (this.audio) {
        if (typeof this.audio.setTempo === "function") this.audio.setTempo(this.sty.tempo);
        if (typeof this.audio.refreshStyle === "function") this.audio.refreshStyle(this.sty);
        this._syncAudioAudibilityAndFx();
      }

      this._persistNow();
      this.statusMessage = `Estilo cargado${label ? `: ${label}` : ""} (${restoredWavs} WAV restaurados).`;
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    async loadSavedStyleById(id) {
      await this.refreshSavedStyles();
      const item = this.savedStyles.find((s) => s.id === id);
      return item?.styleData ? this.applyImportedStyleSnapshot(item.styleData, item.label) : false;
    }

    triggerLoadStyleFile() {
      let input = document.getElementById("scLoadStyleInput");
      if (!input) {
        input = document.createElement("input");
        input.type = "file";
        input.id = "scLoadStyleInput";
        input.accept = ".json,.sty,.bank,application/json";
        input.style.display = "none";
        document.body.appendChild(input);
        input.addEventListener("change", async (e) => {
          const file = e.target.files?.[0];
          if (file) await this.loadFromUploadedFile(file);
          e.target.value = "";
        });
      }
      input.value = "";
      input.click();
    }

    async loadFromUploadedFile(file) {
      if (!file) return false;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== "object") throw new Error("El archivo no contiene un JSON válido.");
        if (parsed.kind === "psr-bank-v1" || Array.isArray(parsed.slots)) {
          return this.applyImportedBankSnapshot(parsed, parsed.bankName || file.name);
        }
        const stylePayload = parsed.styleData && typeof parsed.styleData === "object" ? parsed.styleData : parsed;
        return this.applyImportedStyleSnapshot(stylePayload, parsed.label || parsed.styleName || file.name);
      } catch (err) {
        this.statusMessage = `Error al cargar archivo: ${err?.message || err}`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
    }

    _buildStyleSnapshot() {
      const base = typeof this.sty?.exportSnapshot === "function"
        ? this.sty.exportSnapshot()
        : {
            styleName: this.sty?.styleName || "New Style",
            tempo: Number(this.sty?.tempo) || 120,
            timeSignature: this.sty?.timeSignature || "4/4",
            currentSection: this.sty?.currentSection || "MAIN A",
            currentChord: this.sty?.currentChord || "C",
            sectionBars: { ...(this.sty?.sectionBars || {}) },
            channelPrograms: { ...(this.sty?.channelPrograms || {}) },
            channelBanks: { ...(this.sty?.channelBanks || {}) },
            channelEditConfig: {},
            channelRules: {},
            patterns: JSON.parse(JSON.stringify(this.sty?.patterns || {}))
          };

      const serializedSamples = this._serializeCustomSamples();
      return {
        ...base,
        channelFx: JSON.parse(JSON.stringify(this.channelFx)),
        drumNoteVolumes: { ...this.drumNoteVolumes },
        mutedChannels: Array.from(this.mutedChannels),
        soloChannels: Array.from(this.soloChannels),
        customSamples: serializedSamples,
        channelSamples: serializedSamples
      };
    }

    exportBankSnapshot(bankName = null, slots = null) {
      const currentStyle = this._buildStyleSnapshot();
      return {
        kind: "psr-bank-v1",
        bankName: bankName || `${currentStyle.styleName || "Style"} Bank`,
        tempo: currentStyle.tempo || 120,
        channelPrograms: { ...(currentStyle.channelPrograms || {}) },
        channelBanks: { ...(currentStyle.channelBanks || {}) },
        channelFx: JSON.parse(JSON.stringify(this.channelFx)),
        drumNoteVolumes: { ...this.drumNoteVolumes },
        slots: Array.isArray(slots) ? slots : [{
          slot: 1,
          label: currentStyle.styleName || "Slot 1",
          tempo: currentStyle.tempo || 120,
          section: currentStyle.currentSection || "MAIN A",
          chord: currentStyle.currentChord || "C",
          styleData: currentStyle
        }]
      };
    }

    async saveBankBackup(bankName = null, slots = null) {
      this._persistNow();
      const bankData = this.exportBankSnapshot(bankName, slots);
      const nowMs = Date.now();
      const record = {
        id: `bank_${nowMs}`,
        label: bankData.bankName,
        savedAt: new Date(nowMs).toLocaleString(),
        createdAt: nowMs,
        bankData
      };
      const savedIdb = await idbPut(STORE_BANKS, record).then(() => true).catch(() => false);
      await this.refreshSavedBanks();
      this.statusMessage = savedIdb
        ? `Bank "${record.label}" guardado.`
        : "Aviso al guardar Bank; usa ⬇ .BANK para descargar respaldo.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return record;
    }

    async loadSavedBankById(id) {
      await this.refreshSavedBanks();
      const found = this.savedBanks.find((b) => b.id === id);
      return found?.bankData ? this.applyImportedBankSnapshot(found.bankData, found.label) : false;
    }

    async applyImportedBankSnapshot(bankData, label = "") {
      if (!bankData) return false;
      if (bankData.channelFx) this.channelFx = JSON.parse(JSON.stringify(bankData.channelFx));
      if (bankData.drumNoteVolumes) this.drumNoteVolumes = { ...this.drumNoteVolumes, ...bankData.drumNoteVolumes };
      if (this.sty) {
        if (bankData.channelPrograms) this.sty.channelPrograms = { ...(this.sty.channelPrograms || {}), ...bankData.channelPrograms };
        if (bankData.channelBanks) this.sty.channelBanks = { ...(this.sty.channelBanks || {}), ...bankData.channelBanks };
      }
      const firstSlot = Array.isArray(bankData.slots) ? bankData.slots.find((s) => s?.styleData) : null;
      if (firstSlot?.styleData && this.sty) {
        await this.applyImportedStyleSnapshot(firstSlot.styleData, label || bankData.bankName);
      } else {
        if (typeof this.audio?.applyBankSnapshot === "function") this.audio.applyBankSnapshot(bankData);
        this._syncAudioAudibilityAndFx();
        this._persistNow();
      }
      this.statusMessage = `Bank "${label || bankData.bankName || "Bank"}" aplicado.`;
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    _downloadJson(rawTitle, ext, payload, statusPrefix) {
      this._persistNow();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = String(rawTitle || "archivo").toLowerCase().replace(/[^a-z0-9-_]+/gi, "_");
      a.href = url;
      a.download = `${safeName}.${ext}`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      const timer = setTimeout(() => {
        this._downloadTimers.delete(timer);
        a.remove();
        URL.revokeObjectURL(url);
      }, 1500);
      this._downloadTimers.add(timer);
      this.statusMessage = `${statusPrefix} (${safeName}.${ext}).`;
      if (this.isOpen) this._preserveScrollRender();
    }

    exportBankFile(bankName = null, slots = null) {
      const data = this.exportBankSnapshot(bankName, slots);
      this._downloadJson(data.bankName, "bank.json", data, "Bank descargado");
    }

    _buildSampleKey(ch, scope, section, padNote) {
      const padPart = this._isDrumChannel(ch) && padNote !== null && padNote !== undefined
        ? `::PAD${Number(padNote)}`
        : "";
      return scope === "global"
        ? `GLOBAL::CH${ch}${padPart}`
        : `${section || this.sty?.currentSection || "MAIN A"}::CH${ch}${padPart}`;
    }

    getActiveSampleMeta(ch = this.selectedChannel, padNote = null) {
      const sec = this.sty?.currentSection || "MAIN A";
      const targetPad = this._isDrumChannel(ch)
        ? (padNote !== null && padNote !== undefined ? Number(padNote) : this.selectedDrumPadNote)
        : null;

      const candidates = targetPad !== null
        ? [
            [this._buildSampleKey(ch, "section", sec, targetPad), "section", true, targetPad],
            [this._buildSampleKey(ch, "global", null, targetPad), "global", true, targetPad],
            [this._buildSampleKey(ch, "section", sec, null), "section", false, null],
            [this._buildSampleKey(ch, "global", null, null), "global", false, null]
          ]
        : [
            [this._buildSampleKey(ch, "section", sec, null), "section", false, null],
            [this._buildSampleKey(ch, "global", null, null), "global", false, null]
          ];

      for (const [key, scope, isPadSpecific, pad] of candidates) {
        if (this.customSamples.has(key)) {
          return { key, scope, isPadSpecific, padNote: pad, ...this.customSamples.get(key) };
        }
      }
      return null;
    }

    _syncSampleEditorFromMeta(meta) {
      const isDrum = this._isDrumChannel();
      this.sampleRootNote = meta?.rootNote ?? (isDrum ? this.selectedDrumPadNote : 36);
      this.sampleGain = meta?.gain ?? 0.9;
      this.samplePitchShift = meta?.pitchShift ?? 0;
      this.sampleLoop = Boolean(meta?.loop);
      this.sampleTransposeEnable = meta?.transposeEnable !== undefined ? Boolean(meta.transposeEnable) : !isDrum;
      this.sampleStartOffset = meta?.startOffset ?? 0;
      this.sampleEndOffset = meta?.endOffset ?? 1;
      this.sampleFadeIn = meta?.fadeIn ?? 0;
      this.sampleFadeOut = meta?.fadeOut ?? 0.02;
      this.sampleKeyMap = meta?.keyMap ? { ...meta.keyMap } : {};
    }

    async _persistSampleMeta(key, meta) {
      const norm = this._normalizeSampleRecord(meta, key, meta.arrayBuffer);
      await idbPut(STORE_SAMPLES, {
        key,
        ...norm,
        updatedAt: Date.now()
      });
    }

    async updateActiveSampleConfig(patch = {}, rerender = false) {
      const meta = this.getActiveSampleMeta(this.selectedChannel);
      if (!meta) return;

      const nextScope = patch.scope === "global" || patch.scope === "section" ? patch.scope : meta.scope;
      const nextSection = nextScope === "global" ? null : (patch.section || this.sty?.currentSection || "MAIN A");
      const nextKey = this._buildSampleKey(meta.channel ?? this.selectedChannel, nextScope, nextSection, meta.padNote);

      const updated = this._normalizeSampleRecord({
        ...meta,
        ...patch,
        scope: nextScope,
        section: nextSection,
        channel: meta.channel ?? Number(this.selectedChannel),
        program: this.sty?.channelPrograms?.[this.selectedChannel] ?? meta.program
      }, nextKey, meta.arrayBuffer);

      if (nextKey !== meta.key) {
        this.customSamples.delete(meta.key);
        if (this.sty?.channelSamples) delete this.sty.channelSamples[meta.key];
        await idbDelete(STORE_SAMPLES, meta.key).catch(() => {});
      }

      this.customSamples.set(nextKey, updated);
      if (this.sty) {
        this.sty.channelSamples = { ...(this.sty.channelSamples || {}), [nextKey]: updated };
      }
      this._syncSampleEditorFromMeta(updated);
      await this._persistSampleMeta(nextKey, updated).catch(() => {});
      this._persistNow();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    async _trimActiveSampleBuffer() {
      const meta = this.getActiveSampleMeta(this.selectedChannel);
      if (!meta?.arrayBuffer) {
        this.statusMessage = "Primero carga un archivo de audio en el canal.";
        this._preserveScrollRender();
        return;
      }
      await this.updateActiveSampleConfig({
        startOffset: this.sampleStartOffset,
        endOffset: this.sampleEndOffset,
        fadeIn: this.sampleFadeIn,
        fadeOut: this.sampleFadeOut
      }, true);
      this.statusMessage = `Corte guardado (${Math.round(this.sampleStartOffset * 100)}% → ${Math.round(this.sampleEndOffset * 100)}%).`;
      this._preserveScrollRender();
    }

    async saveStyleBackup(label = "") {
      if (!this.sty) {
        this.statusMessage = "Error: no hay un estilo activo para guardar.";
        if (this.isOpen) this._preserveScrollRender();
        return;
      }
      this._persistNow();
      const nowMs = Date.now();
      const styleSnapshot = this._buildStyleSnapshot();
      const samplesObj = styleSnapshot.customSamples || {};
      const wavCount = Object.keys(samplesObj).length;
      const loopCount = Object.values(samplesObj).filter((s) => Boolean(s.loop)).length;
      const record = {
        id: `style_${nowMs}`,
        label: label || `${styleSnapshot.styleName} (${styleSnapshot.tempo} BPM)`,
        savedAt: new Date(nowMs).toLocaleString(),
        createdAt: nowMs,
        styleData: styleSnapshot
      };
      const savedIdb = await idbPut(STORE_BACKUPS, record).then(() => true).catch(() => false);
      await this.refreshSavedStyles();
      this.statusMessage = savedIdb
        ? `Guardado • ${wavCount} WAV, ${loopCount} loops: ${record.label}`
        : "Aviso al guardar en navegador; usa ⬇ .STY para descargar respaldo.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    open() {
      this.isOpen = true;
      this._wakeAudio();
      this._syncAudioAudibilityAndFx();
      if (typeof this.sty?.setCreatorFullScreen === "function") this.sty.setCreatorFullScreen(true);
      const overlay = this._getOverlay();
      overlay.hidden = false;
      overlay.classList.add("open");
      overlay.style.touchAction = "manipulation";
      document.documentElement.classList.add("sc-modal-open");
      document.body.classList.add("sc-modal-open");
      window.addEventListener("keydown", this._boundKeyDown);
      Promise.all([this.refreshSavedStyles(), this.refreshSavedBanks()])
        .then(() => { if (this.isOpen) this._preserveScrollRender(); })
        .catch(() => {});
      this.render();
    }

    close() {
      this._persistNow();
      this.isOpen = false;
      this.isRecordingLive = false;
      window.removeEventListener("keydown", this._boundKeyDown);
      if (typeof this.sty?.setCreatorFullScreen === "function") this.sty.setCreatorFullScreen(false);
      const overlay = this._getOverlay();
      overlay.classList.remove("open");
      overlay.hidden = true;
      overlay.innerHTML = "";
      document.documentElement.classList.remove("sc-modal-open");
      document.body.classList.remove("sc-modal-open");
      this.onChange();
    }

    _handleKeyDown(e) {
      if (this.isOpen && e.key === "Escape") {
        e.preventDefault();
        this.close();
      }
    }

    _getOverlay() {
      let overlay = document.getElementById("styleCreatorOverlay");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "styleCreatorOverlay";
        overlay.className = "sc-fullscreen-overlay";
        document.body.appendChild(overlay);
      }
      return overlay;
    }

    setActiveStep(stepIdx) {
      this.activeStep = typeof stepIdx === "number" ? stepIdx : -1;
      if (!this.isOpen) return;
      this._getOverlay().querySelectorAll("[data-step-idx]").forEach((el) => {
        el.classList.toggle("is-playhead", Number(el.getAttribute("data-step-idx")) === this.activeStep);
      });
    }

    recordLiveMidiNote(midiNote, velocity = 100) {
      if (!this.isRecordingLive || !this.sty) return;
      const sec = this.sty.currentSection || "MAIN A";
      const qStep = this._quantizeStepIndex(this.activeStep >= 0 ? this.activeStep : 0);
      const vel = clampNum(velocity, 1, 127, this.stepEditVel || 100);
      const gateSteps = Number(this.stepEditGateSteps) || 1.45;

      if (typeof this.sty.recordLiveNote === "function") {
        this.sty.recordLiveNote(sec, this.selectedChannel, qStep, midiNote, vel, gateSteps);
      } else if (typeof this.sty.toggleStepNote === "function") {
        this.sty.toggleStepNote(sec, this.selectedChannel, qStep, midiNote, { vel, gateSteps });
      }
      this._persistNow();
      this.statusMessage = `REC (Q ${this.quantizeSteps}): ${midiToNoteLabel(midiNote)} (${midiNote}) en paso ${qStep + 1}`;
      this._playChannelPreviewNote(this.selectedChannel, midiNote, vel, gateSteps);
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    _getChannelInfo(ch = this.selectedChannel) {
      return CHANNELS.find((c) => c.ch === Number(ch)) || CHANNELS[0];
    }

    _getStepsArray(ch = this.selectedChannel, section = null) {
      if (!this.sty) return [];
      const sec = section || this.sty.currentSection || "MAIN A";
      const expectedLen = this._getCurrentSectionBars(sec) * 16;
      this.sty.patterns = this.sty.patterns || {};
      this.sty.patterns[sec] = this.sty.patterns[sec] || {};
      const existing = Array.isArray(this.sty.patterns[sec][ch]) ? this.sty.patterns[sec][ch] : [];
      if (existing.length < expectedLen) {
        this.sty.patterns[sec][ch] = existing.concat(Array.from({ length: expectedLen - existing.length }, () => []));
      }
      return this.sty.patterns[sec][ch];
    }

    _findStepEvent(stepsArr, stepIdx, note) {
      const list = Array.isArray(stepsArr[stepIdx]) ? stepsArr[stepIdx] : [];
      return list.find((item) => parseEv(item).note === note) || null;
    }

    _playChannelPreviewNote(ch, rawNote, velocity = 100, gateSteps = 1) {
      const channel = Number(ch);
      if (!this.isChannelAudible(channel)) return;
      const eng = this._wakeAudio();
      const info = this._getChannelInfo(channel);
      const note = info.role === "drum"
        ? Number(rawNote)
        : clampNum(Number(rawNote) + this.getChannelOctave(channel) * 12, 0, 127, 60);

      const fx = this.getChannelFx(channel);
      const padMul = info.role === "drum" ? this.getDrumNoteVolume(note) : 1.0;
      const effVel = clampNum((Number(velocity) || 100) * fx.volume * padMul, 1, 127, 100);
      const stepSec = 60 / (Number(this.sty?.tempo) || 128) / 4;
      const durSec = fx.cutTail
        ? Math.max(0.05, stepSec * 0.45)
        : Math.max(0.12, (Number(gateSteps) || 1) * stepSec + fx.release * 0.35);

      this.playCustomSample(channel, note, effVel, durSec).then((playedWav) => {
        if (playedWav || typeof eng?.triggerChannelNote !== "function") return;
        eng.triggerChannelNote({
          channel,
          note,
          velocity: effVel,
          durSec,
          prog: this.sty?.channelPrograms?.[channel] ?? info.defaultProg,
          bank: this.sty?.channelBanks?.[channel] ?? 0,
          part: `ch${channel}`,
          bus: info.role === "drum" ? "drums" : (channel === 11 ? "accompaniment" : "lead"),
          preScaledVel: true
        });
      });
    }

    async _handleSampleFileUpload(file) {
      if (!file) return;
      const ch = Number(this.selectedChannel);
      const isDrum = this._isDrumChannel(ch);
      const padNote = isDrum ? this.selectedDrumPadNote : null;
      const scope = this.sampleAssignMode === "global" ? "global" : "section";
      const section = scope === "global" ? null : (this.sty?.currentSection || "MAIN A");
      const key = this._buildSampleKey(ch, scope, section, padNote);

      const arrayBuffer = await file.arrayBuffer();
      this._wakeAudio();
      if (typeof this.audio?.loadAudioBuffer === "function") {
        await this.audio.loadAudioBuffer(arrayBuffer.slice(0), 0, `ch${ch}`, file.name, false, true);
      }

      const record = this._normalizeSampleRecord({
        name: file.name,
        arrayBuffer,
        channel: ch,
        padNote,
        scope,
        section,
        program: this.sty?.channelPrograms?.[ch] ?? null,
        rootNote: isDrum ? padNote : this.sampleRootNote,
        gain: this.sampleGain,
        pitchShift: this.samplePitchShift,
        loop: this.sampleLoop,
        transposeEnable: this.sampleTransposeEnable,
        startOffset: this.sampleStartOffset,
        endOffset: this.sampleEndOffset,
        fadeIn: this.sampleFadeIn,
        fadeOut: this.sampleFadeOut,
        keyMap: this.sampleKeyMap
      }, key, arrayBuffer);

      this.customSamples.set(key, record);
      this._syncSampleEditorFromMeta(record);
      await this._persistSampleMeta(key, record).catch(() => {});
      if (this.sty) this.sty.channelSamples = { ...(this.sty.channelSamples || {}), [key]: record };
      this._persistNow();
      this.statusMessage = `Audio cargado en CH${ch}: ${file.name}.`;
      this.onChange();
      this._preserveScrollRender();
    }

    async _removeSampleForCurrentChannel() {
      const meta = this.getActiveSampleMeta(this.selectedChannel);
      if (!meta) return;
      this.customSamples.delete(meta.key);
      if (this.sty?.channelSamples) delete this.sty.channelSamples[meta.key];
      await idbDelete(STORE_SAMPLES, meta.key).catch(() => {});
      this._syncSampleEditorFromMeta(null);
      this._persistNow();
      this.statusMessage = `Muestra eliminada (${meta.key}).`;
      this._preserveScrollRender();
    }

    _getInspectedData(stepsArr) {
      if (!this.selectedStepForInspect) return null;
      const matched = this._findStepEvent(stepsArr, this.selectedStepForInspect.stepIdx, this.selectedStepForInspect.note);
      return matched ? { stepIdx: this.selectedStepForInspect.stepIdx, ...parseEv(matched) } : null;
    }

    _renderInspectorHtml(inspected) {
      if (!inspected) return `<div class="sc-sample-status">Toca una nota activa para editar su vel/gate.</div>`;
      return `
        <div class="sc-sample-status">
          Nota activa en paso <strong>${inspected.stepIdx + 1}</strong> (${midiToNoteLabel(inspected.note)} • MIDI ${inspected.note}):
        </div>
        <div class="sc-row-gap">
          <label class="sc-inline-label">Vel nota
            <input type="number" id="scInspectedVel" class="sc-input sc-mini" min="1" max="127" value="${inspected.vel}" />
          </label>
          <label class="sc-inline-label">Gate nota
            <input type="number" id="scInspectedGate" class="sc-input sc-mini" min="0.25" max="16" step="0.25" value="${inspected.gateSteps}" />
          </label>
        </div>
      `;
    }

    _refreshSingleCellAndInspector(stepIdx, note) {
      const overlay = this._getOverlay();
      const sec = this.sty?.currentSection || "MAIN A";
      const stepsArr = this._getStepsArray(this.selectedChannel, sec);
      const matched = this._findStepEvent(stepsArr, stepIdx, note);
      const ev = matched ? parseEv(matched) : null;
      const active = Boolean(ev);
      const inspected = this._getInspectedData(stepsArr);

      overlay.querySelectorAll(`.sc-step-cell[data-step-idx="${stepIdx}"][data-note="${note}"]`).forEach((cell) => {
        cell.classList.toggle("is-active", active);
        cell.classList.toggle("is-inspected", Boolean(inspected && inspected.stepIdx === stepIdx && inspected.note === note));
        cell.textContent = active ? (ev.gateSteps > 1 ? `●${ev.gateSteps}` : "●") : "";
        cell.title = active
          ? `Paso ${stepIdx + 1} • ${midiToNoteLabel(note)} (${note}) • Vel ${ev.vel} • Gate ${ev.gateSteps}`
          : `Paso ${stepIdx + 1} • ${midiToNoteLabel(note)} (${note})`;
      });

      if (inspected) {
        overlay.querySelectorAll(".sc-step-cell.is-inspected").forEach((c) => {
          if (Number(c.getAttribute("data-step-idx")) !== inspected.stepIdx || Number(c.getAttribute("data-note")) !== inspected.note) {
            c.classList.remove("is-inspected");
          }
        });
      }

      const inspBox = overlay.querySelector("#scInspectorBox");
      if (inspBox) {
        inspBox.innerHTML = this._renderInspectorHtml(inspected);
        this._bindInspectorInputs(overlay, inspected);
      }
      const statusEl = overlay.querySelector(".sc-status-text");
      if (statusEl) statusEl.textContent = this.statusMessage;

      const chMeta = overlay.querySelector(`.sc-channel-item[data-ch="${this.selectedChannel}"] .sc-ch-meta`);
      if (chMeta) {
        const hasSample = Boolean(this.getActiveSampleMeta(this.selectedChannel));
        chMeta.textContent = `${hasSample ? "WAV " : ""}${this._countChannelEvents(this.selectedChannel, sec)}n`;
      }
    }

    render() {
      if (!this.isOpen) return;
      const overlay = this._getOverlay();
      if (!this.sty) {
        overlay.innerHTML = `<div class="sc-window"><div class="sc-header"><h2>Style Creator</h2><button type="button" class="sc-btn" data-sc-action="close">✕ Cerrar</button></div><p class="sc-muted">Motor de estilos no inicializado.</p></div>`;
        return;
      }

      const winScrollX = window.scrollX || 0;
      const winScrollY = window.scrollY || 0;
      const prevMatrix = overlay.querySelector(".sc-matrix-scroll");
      const prevSidebar = overlay.querySelector(".sc-sidebar");
      const prevWindow = overlay.querySelector(".sc-window");
      const prevMatrixTop = prevMatrix ? prevMatrix.scrollTop : 0;
      const prevMatrixLeft = prevMatrix ? prevMatrix.scrollLeft : 0;
      const prevSidebarTop = prevSidebar ? prevSidebar.scrollTop : 0;
      const prevWindowTop = prevWindow ? prevWindow.scrollTop : 0;

      const sec = this.sty.currentSection || "MAIN A";
      const bars = this._getCurrentSectionBars(sec);
      const totalSteps = bars * 16;
      if (this.selectedBar >= bars) this.selectedBar = 0;

      const isPlayingNow = this._isPlayingNow();
      const chInfo = this._getChannelInfo(this.selectedChannel);
      const isDrum = chInfo.role === "drum";
      const stepsArr = this._getStepsArray(this.selectedChannel, sec);
      const currentProg = this.sty.channelPrograms?.[this.selectedChannel] ?? chInfo.defaultProg;
      const currentOct = this.getChannelOctave(this.selectedChannel);
      const rule = this._getChannelRuleSafe(this.selectedChannel);
      const fx = this.getChannelFx(this.selectedChannel);
      const sampleMeta = this.getActiveSampleMeta(this.selectedChannel);

      const startPct = Math.round((sampleMeta?.startOffset ?? this.sampleStartOffset) * 100);
      const endPct = Math.round((sampleMeta?.endOffset ?? this.sampleEndOffset) * 100);
      const fadeInVal = sampleMeta?.fadeIn ?? this.sampleFadeIn;
      const fadeOutVal = sampleMeta?.fadeOut ?? this.sampleFadeOut;

      const activePadObj = DRUM_PADS.find((p) => p.note === this.selectedDrumPadNote) || DRUM_PADS[0];
      const activePadVol = this.getDrumNoteVolume(activePadObj.note);
      const activePadVolPct = Math.round(activePadVol * 100);
      const barStart = this.selectedBar * 16;
      const barEnd = Math.min(totalSteps, barStart + 16);

      const noteRows = isDrum
        ? DRUM_PADS.map((p) => ({ note: p.note, label: p.label, isBlack: false, isOctaveStart: false, toneSlug: "pad" }))
        : MELODIC_NOTES.slice().reverse().map((m) => {
            const semi = ((m.note % 12) + 12) % 12;
            return {
              note: m.note,
              isBlack: BLACK_SEMIS.has(semi),
              isOctaveStart: semi === 0,
              toneSlug: NOTE_CLASS_SLUGS[semi] || "c",
              label: `${midiToNoteLabel(m.note)} (${m.note})`
            };
          });

      const inspected = this._getInspectedData(stepsArr);

      overlay.innerHTML = `
        <div class="sc-window" role="dialog" aria-modal="true" aria-label="Style Creator">
          <header class="sc-header">
            <div class="sc-title-group">
              <span class="sc-badge">STYLE CREATOR • WAV / SF2</span>
              <button type="button" class="sc-btn ${isPlayingNow ? "is-active" : "is-primary"}" data-sc-action="toggle-play">
                ${isPlayingNow ? "■ STOP" : "▶ START"}
              </button>
              <button type="button" class="sc-btn" data-sc-action="new-style">✚ New Style</button>
              <input type="text" id="scStyleNameInput" class="sc-input sc-style-name" value="${this._esc(this.sty.styleName || "New Style")}" />
              <label class="sc-inline-label">BPM
                <input type="number" id="scTempoInput" class="sc-input sc-tempo" min="40" max="280" value="${Number(this.sty.tempo) || 120}" />
              </label>
            </div>
            <div class="sc-header-actions">
              <button type="button" class="sc-btn ${this.sectionsOpen ? "is-active" : ""}" data-sc-action="toggle-sections">
                ${this.sectionsOpen ? "▴ Secciones (MAIN A/B)" : "▾ Secciones (MAIN A/B)"}
              </button>
              <button type="button" class="sc-btn ${this.isRecordingLive ? "is-danger is-active" : ""}" data-sc-action="toggle-rec">
                ${this.isRecordingLive ? "● REC ACTIVO" : "○ REC LIVE"}
              </button>
              <button type="button" class="sc-btn" data-sc-action="save-backup">💾 Guardar Style</button>
              <button type="button" class="sc-btn" data-sc-action="save-bank">🗂 Guardar Bank</button>
              <button type="button" class="sc-btn" data-sc-action="load-file">📂 Cargar .STY/.BANK</button>
              <button type="button" class="sc-btn" data-sc-action="export-sty">⬇ .STY</button>
              <button type="button" class="sc-btn" data-sc-action="export-bank">⬇ .BANK</button>
              <button type="button" class="sc-btn is-primary" data-sc-action="close">✕ Cerrar (ESC)</button>
            </div>
          </header>

          ${this.sectionsOpen ? `
            <div class="sc-toolbar">
              <div class="sc-group">
                <span class="sc-label">SECCIÓN:</span>
                ${SECTIONS.map((s) => `<button type="button" class="sc-chip ${s === sec ? "is-active" : ""}" data-sc-action="set-section" data-section="${s}">${s}</button>`).join("")}
              </div>
              <div class="sc-group">
                <span class="sc-label">COMPASES (${bars}C):</span>
                ${[1, 2, 3, 4, 8].map((b) => `<button type="button" class="sc-chip ${b === bars ? "is-active" : ""}" data-sc-action="set-bars" data-bars="${b}">${b}C</button>`).join("")}
                <button type="button" class="sc-chip" data-sc-action="remove-bar-step" ${bars <= 1 ? "disabled" : ""}>−1C</button>
                <button type="button" class="sc-chip is-primary" data-sc-action="add-bar-step" ${bars >= 8 ? "disabled" : ""}>+1C</button>
                <span class="sc-label">ACTUAL:</span>
                ${Array.from({ length: bars }, (_, idx) => `<button type="button" class="sc-chip ${idx === this.selectedBar ? "is-active" : ""}" data-sc-action="select-bar" data-bar="${idx}">C${idx + 1}</button>`).join("")}
              </div>
              <div class="sc-group">
                <span class="sc-label">ACORDE PRUEBA:</span>
                <select id="scPreviewChordSelect" class="sc-select">
                  ${LIVE_PREVIEW_CHORDS.map((c) => `<option value="${c}" ${c === this.previewChord ? "selected" : ""}>${c}</option>`).join("")}
                </select>
                <span class="sc-label">OCTAVA CH${this.selectedChannel}:</span>
                <button type="button" class="sc-chip" data-sc-action="oct-down">Oct -</button>
                <span class="sc-label"><strong>${currentOct >= 0 ? `+${currentOct}` : currentOct}</strong></span>
                <button type="button" class="sc-chip" data-sc-action="oct-up">Oct +</button>
              </div>
            </div>
          ` : `
            <div class="sc-toolbar sc-toolbar-compact">
              <div class="sc-group">
                <button type="button" class="sc-chip is-active" data-sc-action="toggle-sections">▾ ${sec}</button>
                ${SECTIONS.map((s) => `<button type="button" class="sc-chip ${s === sec ? "is-active" : ""}" data-sc-action="set-section" data-section="${s}">${s}</button>`).join("")}
                ${Array.from({ length: bars }, (_, idx) => `<button type="button" class="sc-chip ${idx === this.selectedBar ? "is-active" : ""}" data-sc-action="select-bar" data-bar="${idx}">C${idx + 1}</button>`).join("")}
                <button type="button" class="sc-chip" data-sc-action="remove-bar-step" ${bars <= 1 ? "disabled" : ""}>−1C</button>
                <button type="button" class="sc-chip is-primary" data-sc-action="add-bar-step" ${bars >= 8 ? "disabled" : ""}>+1C</button>
              </div>
            </div>
          `}

          <div class="sc-body">
            <aside class="sc-sidebar">
              <div class="sc-panel-title">CANALES DEL ESTILO (MUTE / SOLO)</div>
              <div class="sc-channel-list">
                ${CHANNELS.map((c) => {
                  const cnt = this._countChannelEvents(c.ch, sec);
                  const hasSample = Boolean(this.getActiveSampleMeta(c.ch));
                  const octCh = this.getChannelOctave(c.ch);
                  const octTag = octCh !== 0 ? ` ${octCh > 0 ? `+${octCh}` : octCh}` : "";
                  const shortLabel = c.name.replace("CH", "").replace(" • ", " ");
                  const isMuted = this.isChannelMuted(c.ch);
                  const isSolo = this.isChannelSolo(c.ch);
                  const isAudible = this.isChannelAudible(c.ch);
                  return `
                    <div class="sc-channel-row ${c.ch === this.selectedChannel ? "is-selected" : ""} ${!isAudible ? "is-muted-state" : ""}">
                      <button type="button" class="sc-channel-item ${c.ch === this.selectedChannel ? "is-active" : ""}" data-sc-action="select-channel" data-ch="${c.ch}" title="${c.name}${octTag}">
                        <span class="sc-ch-name">${shortLabel}${octTag}</span>
                        <span class="sc-ch-meta">${hasSample ? "WAV " : ""}${cnt}n</span>
                      </button>
                      <button type="button" class="sc-ms-btn sc-mute-btn ${isMuted ? "is-active is-danger" : ""}" data-sc-action="toggle-mute" data-ch="${c.ch}">M</button>
                      <button type="button" class="sc-ms-btn sc-solo-btn ${isSolo ? "is-active is-primary" : ""}" data-sc-action="toggle-solo" data-ch="${c.ch}">S</button>
                    </div>
                  `;
                }).join("")}
              </div>

              <div class="sc-panel-header-row">
                <span class="sc-panel-title">OCTAVA & FADERS (${chInfo.name})</span>
                <button type="button" class="sc-chip ${this.fadersOpen ? "is-active" : ""}" data-sc-action="toggle-faders">
                  ${this.fadersOpen ? "▴ Ocultar" : "▾ Abrir"}
                </button>
              </div>
              <div class="sc-voice-box">
                <div class="sc-row-gap">
                  <button type="button" class="sc-btn sc-small" data-sc-action="oct-down">− Oct</button>
                  <span class="sc-inline-label">Oct: <strong>${currentOct >= 0 ? `+${currentOct}` : currentOct}</strong></span>
                  <button type="button" class="sc-btn sc-small" data-sc-action="oct-up">+ Oct</button>
                  <button type="button" class="sc-btn sc-small ${fx.cutTail ? "is-danger is-active" : ""}" data-sc-action="toggle-cut-tail">
                    ${fx.cutTail ? "✂ Cola ON" : "✂ Cortar"}
                  </button>
                </div>
                ${this.fadersOpen ? `
                  <div class="sc-vertical-faders-row">
                    <label class="sc-v-fader"><span data-fader-readout="scFxVol">Vol ${Math.round(fx.volume * 100)}%</span><input type="range" id="scFxVol" class="sc-v-slider" min="0" max="1.5" step="0.02" value="${fx.volume}" /></label>
                    <label class="sc-v-fader"><span data-fader-readout="scFxAttack">Atk ${Math.round(fx.attack * 1000)}ms</span><input type="range" id="scFxAttack" class="sc-v-slider" min="0" max="0.4" step="0.005" value="${fx.attack}" /></label>
                    <label class="sc-v-fader"><span data-fader-readout="scFxRelease">Rel ${Math.round(fx.release * 1000)}ms</span><input type="range" id="scFxRelease" class="sc-v-slider" min="0.01" max="1.2" step="0.01" value="${fx.release}" /></label>
                    <label class="sc-v-fader"><span data-fader-readout="scFxChorus">Cho ${Math.round(fx.chorus * 100)}%</span><input type="range" id="scFxChorus" class="sc-v-slider" min="0" max="1" step="0.02" value="${fx.chorus}" /></label>
                    <label class="sc-v-fader"><span data-fader-readout="scFxComp">Cmp ${Math.round(fx.comp * 100)}%</span><input type="range" id="scFxComp" class="sc-v-slider" min="0" max="1" step="0.02" value="${fx.comp}" /></label>
                    <label class="sc-v-fader"><span data-fader-readout="scFxEq">EQ ${fx.eq >= 0 ? `+${fx.eq}` : fx.eq}</span><input type="range" id="scFxEq" class="sc-v-slider" min="-12" max="12" step="1" value="${fx.eq}" /></label>
                  </div>
                  <div class="sc-row-gap"><button type="button" class="sc-btn sc-small" data-sc-action="reset-fx">Reset Faders</button></div>
                ` : ""}
              </div>

              ${isDrum ? `
                <div class="sc-panel-header-row">
                  <span class="sc-panel-title">MEZCLA BATERÍA</span>
                  <button type="button" class="sc-chip ${this.drumMixOpen ? "is-active" : ""}" data-sc-action="toggle-drum-mix">
                    ${this.drumMixOpen ? "▴ Ocultar" : "▾ Abrir"}
                  </button>
                </div>
                ${this.drumMixOpen ? `
                  <div class="sc-voice-box">
                    <div class="sc-vertical-faders-row">
                      ${DRUM_GROUPS.map((g) => {
                        const avgVol = g.notes.reduce((acc, n) => acc + this.getDrumNoteVolume(n), 0) / g.notes.length;
                        return `<label class="sc-v-fader"><span data-drum-readout="${g.id}">${g.label.split("/")[0]} ${Math.round(avgVol * 100)}%</span><input type="range" class="sc-v-slider" min="0" max="1.5" step="0.02" value="${avgVol.toFixed(2)}" data-drum-group="${g.id}" /></label>`;
                      }).join("")}
                      <label class="sc-v-fader"><span data-fader-readout="scDrumSingleVol">Pad ${activePadVolPct}%</span><input type="range" id="scDrumSingleVol" class="sc-v-slider" min="0" max="1.5" step="0.02" value="${activePadVol}" /></label>
                    </div>
                  </div>
                ` : ""}
              ` : ""}

              <div class="sc-panel-title">SF2 / VOZ & ACCIONES (${chInfo.name})</div>
              <div class="sc-voice-box">
                <select id="scVoiceSelect" class="sc-select sc-full">
                  ${GM_VOICES.map((v) => `<option value="${v.prog}" ${Number(currentProg) === v.prog ? "selected" : ""}>${v.name}</option>`).join("")}
                </select>
                <div class="sc-row-gap">
                  <button type="button" class="sc-btn sc-small" data-sc-action="dup-bar1">Duplicar C1→Todos</button>
                  <button type="button" class="sc-btn sc-small" data-sc-action="copy-ch">Copiar</button>
                  <button type="button" class="sc-btn sc-small" data-sc-action="paste-ch">Pegar</button>
                  <button type="button" class="sc-btn sc-small is-danger" data-sc-action="clear-bar">Limpiar C${this.selectedBar + 1}</button>
                </div>
              </div>

              <div class="sc-panel-title">REGLAS NTR / NTT (CASM)</div>
              <div class="sc-voice-box">
                <div class="sc-row-gap">
                  <label class="sc-inline-label">NTR
                    <select id="scRuleNtr" class="sc-select">
                      <option value="root" ${rule.ntr === "root" ? "selected" : ""}>Root (Acorde)</option>
                      <option value="melody" ${rule.ntr === "melody" ? "selected" : ""}>Melody (Suave)</option>
                      <option value="fixed" ${rule.ntr === "fixed" ? "selected" : ""}>Fixed (Fijo)</option>
                    </select>
                  </label>
                  <label class="sc-inline-label">NTT
                    <select id="scRuleNtt" class="sc-select">
                      <option value="chord" ${rule.ntt === "chord" ? "selected" : ""}>Chord (Armonía)</option>
                      <option value="melody" ${rule.ntt === "melody" ? "selected" : ""}>Melody (Escala)</option>
                      <option value="bypass" ${rule.ntt === "bypass" ? "selected" : ""}>Bypass (Directo)</option>
                    </select>
                  </label>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label"><input type="checkbox" id="scRuleSlashBass" ${rule.followSlashBass ? "checked" : ""} /> Bajo Slash (C/E, G/B)</label>
                  <label class="sc-inline-label"><input type="checkbox" id="scRuleOctWindow" ${rule.keepOctaveWindow !== false ? "checked" : ""} /> Mantener Octava</label>
                </div>
              </div>

              <div class="sc-panel-title">STEP EDIT • VELOCITY • GATE • CUANTIZAR</div>
              <div class="sc-voice-box">
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Vel (1-127)<input type="number" id="scStepVel" class="sc-input sc-mini" min="1" max="127" value="${this.stepEditVel}" /></label>
                  <label class="sc-inline-label">Gate (pasos)<input type="number" id="scStepGate" class="sc-input sc-mini" min="0.25" max="16" step="0.25" value="${this.stepEditGateSteps}" /></label>
                  <label class="sc-inline-label">Quantize
                    <select id="scQuantizeSelect" class="sc-select">
                      ${QUANTIZE_OPTIONS.map((q) => `<option value="${q.value}" ${String(this.quantizeSteps) === q.value ? "selected" : ""}>${q.label}</option>`).join("")}
                    </select>
                  </label>
                </div>
                <div id="scInspectorBox">${this._renderInspectorHtml(inspected)}</div>
              </div>

              <div class="sc-panel-title">${isDrum ? `MUESTRA WAV & VOLUMEN PAD (${activePadObj.label})` : "MUESTRA WAV POR CANAL"}</div>
              <div class="sc-sample-box">
                ${isDrum ? `
                  <label class="sc-inline-label">Instrumento / Pad:
                    <select id="scDrumPadSelect" class="sc-select sc-full">
                      ${DRUM_PADS.map((p) => {
                        const padSample = this.getActiveSampleMeta(this.selectedChannel, p.note);
                        return `<option value="${p.note}" ${p.note === this.selectedDrumPadNote ? "selected" : ""}>${this._esc(p.label)}${padSample?.isPadSpecific ? " [WAV]" : ""} (${Math.round(this.getDrumNoteVolume(p.note) * 100)}%)</option>`;
                      }).join("")}
                    </select>
                  </label>
                  <div class="sc-sample-status" id="scPadVolSummary">
                    <strong>Volumen ${this._esc(activePadObj.label)}:</strong> <strong id="scPadVolReadout">${activePadVolPct}%</strong>
                    <span class="sc-muted">• Máster canal: ${Math.round(fx.volume * 100)}%</span>
                  </div>
                  <div class="sc-row-gap">
                    <label class="sc-inline-label">Vol. Pad %
                      <input type="range" id="scPadVolRange" min="0" max="150" step="1" value="${activePadVolPct}" />
                      <input type="number" id="scPadVolNum" class="sc-input sc-mini" min="0" max="150" step="1" value="${activePadVolPct}" />
                    </label>
                  </div>
                ` : ""}
                <div class="sc-sample-status">
                  ${sampleMeta
                    ? `<strong>${this._esc(sampleMeta.name)}</strong> (${sampleMeta.isPadSpecific ? `Pad ${sampleMeta.padNote}` : "Canal"}, ${sampleMeta.scope === "global" ? "Global" : sec}) • Loop: <strong>${sampleMeta.loop ? "ON" : "OFF"}</strong>`
                    : "Sin muestra WAV (usa SF2 cargado en AudioEngine)"}
                </div>
                <div class="sc-row-gap">
                  <button type="button" class="sc-btn sc-small is-primary" data-sc-action="pick-wav">📁 Cargar WAV</button>
                  <input type="file" id="scWavInput" accept=".wav,audio/wav,audio/wave,audio/x-wav,audio/*" class="sc-file-input-offscreen" />
                  ${sampleMeta ? `<button type="button" class="sc-btn sc-small" data-sc-action="preview-sample">▶ Probar</button><button type="button" class="sc-btn sc-small is-danger" data-sc-action="remove-sample">🗑 Quitar</button>` : ""}
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Alcance
                    <select id="scSampleScope" class="sc-select">
                      <option value="section" ${this.sampleAssignMode !== "global" ? "selected" : ""}>Solo ${sec}</option>
                      <option value="global" ${this.sampleAssignMode === "global" ? "selected" : ""}>Todo el estilo</option>
                    </select>
                  </label>
                  <label class="sc-inline-label">Raíz<input type="number" id="scSampleRoot" class="sc-input sc-mini" min="0" max="127" value="${sampleMeta ? sampleMeta.rootNote : this.sampleRootNote}" /></label>
                  <label class="sc-inline-label">Pitch<input type="number" id="scSamplePitch" class="sc-input sc-mini" min="-24" max="24" value="${sampleMeta ? sampleMeta.pitchShift : this.samplePitchShift}" /></label>
                  <label class="sc-inline-label">Gain<input type="number" id="scSampleGain" class="sc-input sc-mini" min="0" max="2" step="0.05" value="${sampleMeta ? sampleMeta.gain : this.sampleGain}" /></label>
                </div>
                <div class="sc-sample-status" id="scTrimSummary">
                  <strong>Corte WAV (${sampleMeta ? this._esc(sampleMeta.name) : "sin WAV"}):</strong>
                  Inicio <strong id="scTrimStartReadout">${startPct}%</strong> • Fin <strong id="scTrimEndReadout">${endPct}%</strong>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Inicio %<input type="range" id="scSampleStartRange" min="0" max="95" step="1" value="${startPct}" /><input type="number" id="scSampleStart" class="sc-input sc-mini" min="0" max="95" step="1" value="${startPct}" /></label>
                  <label class="sc-inline-label">Fin %<input type="range" id="scSampleEndRange" min="5" max="100" step="1" value="${endPct}" /><input type="number" id="scSampleEnd" class="sc-input sc-mini" min="5" max="100" step="1" value="${endPct}" /></label>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">FadeIn(s)<input type="number" id="scSampleFadeIn" class="sc-input sc-mini" min="0" max="1" step="0.01" value="${fadeInVal}" /></label>
                  <label class="sc-inline-label">FadeOut(s)<input type="number" id="scSampleFadeOut" class="sc-input sc-mini" min="0.005" max="1" step="0.01" value="${fadeOutVal}" /></label>
                  <button type="button" class="sc-btn sc-small is-primary" data-sc-action="trim-wav-buffer">✂ Aplicar Corte</button>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label"><input type="checkbox" id="scSampleLoop" ${sampleMeta ? (sampleMeta.loop ? "checked" : "") : (this.sampleLoop ? "checked" : "")} /> Loop</label>
                  <label class="sc-inline-label"><input type="checkbox" id="scSampleTranspose" ${sampleMeta ? (sampleMeta.transposeEnable !== false ? "checked" : "") : (this.sampleTransposeEnable ? "checked" : "")} /> Transponer</label>
                </div>
              </div>

              <div class="sc-panel-title">STYLES & BANKS GUARDADOS (${this.savedStyles.length}S / ${this.savedBanks.length}B)</div>
              <div class="sc-sample-box">
                <div class="sc-row-gap">
                  <button type="button" class="sc-btn sc-small is-primary" data-sc-action="save-backup">💾 Guardar Style</button>
                  <button type="button" class="sc-btn sc-small" data-sc-action="save-bank">🗂 Guardar Bank</button>
                  <button type="button" class="sc-btn sc-small" data-sc-action="load-file">📂 Cargar Archivo</button>
                </div>
                ${this.savedStyles.slice(0, 5).map((s) => `<div class="sc-row-gap"><button type="button" class="sc-btn sc-small" data-sc-action="load-shared-style" data-id="${this._esc(s.id)}">🎵 ${this._esc(s.label)}</button></div>`).join("")}
                ${this.savedBanks.slice(0, 5).map((b) => `<div class="sc-row-gap"><button type="button" class="sc-btn sc-small" data-sc-action="load-shared-bank" data-id="${this._esc(b.id)}">🗂 ${this._esc(b.label)}</button></div>`).join("")}
              </div>
            </aside>

            <section class="sc-grid-panel">
              <div class="sc-grid-header">
                <div class="sc-grid-heading"><strong>${chInfo.name}</strong> — <span>${sec} (Compás ${this.selectedBar + 1}/${bars}, pasos ${barStart + 1}..${barEnd}) • Oct:${currentOct >= 0 ? `+${currentOct}` : currentOct} • Q:${this.quantizeSteps} • Vol:${Math.round(fx.volume * 100)}% • NTR:${rule.ntr} NTT:${rule.ntt}</span></div>
                <div class="sc-status-text">${this._esc(this.statusMessage)}</div>
              </div>

              <div class="sc-step-ruler">
                <div class="sc-note-col-head">Tecla / Pad</div>
                ${Array.from({ length: 16 }, (_, i) => {
                  const stepIdx = barStart + i;
                  return `<div class="sc-ruler-cell ${stepIdx === this.activeStep ? "is-playhead" : ""}" data-step-idx="${stepIdx}">${Math.floor(i / 4) + 1}.${(i % 4) + 1}</div>`;
                }).join("")}
              </div>

              <div class="sc-matrix-scroll">
                ${noteRows.map((row) => `
                  <div class="sc-matrix-row ${!isDrum ? `${row.isBlack ? "is-black-row" : "is-white-row"} ${row.isOctaveStart ? "is-octave-c" : ""}` : ""}">
                    <button
                      type="button"
                      class="sc-note-label ${!isDrum ? `${row.isBlack ? "is-black-key" : "is-white-key"} is-tone-${row.toneSlug}` : ""} ${isDrum && row.note === this.selectedDrumPadNote ? "is-selected-pad" : ""}"
                      data-sc-action="preview-note"
                      data-note="${row.note}"
                    >${this._esc(row.label)}</button>
                    ${Array.from({ length: 16 }, (_, i) => {
                      const stepIdx = barStart + i;
                      const matched = this._findStepEvent(stepsArr, stepIdx, row.note);
                      const ev = matched ? parseEv(matched) : null;
                      const active = Boolean(ev);
                      const isInspected = inspected && inspected.stepIdx === stepIdx && inspected.note === row.note;
                      return `
                        <button
                          type="button"
                          class="sc-step-cell ${active ? "is-active" : ""} ${i % 4 === 0 ? "is-beat" : ""} ${stepIdx === this.activeStep ? "is-playhead" : ""} ${isInspected ? "is-inspected" : ""}"
                          data-sc-action="toggle-step"
                          data-step-idx="${stepIdx}"
                          data-note="${row.note}"
                          title="${active ? `Paso ${stepIdx + 1} • ${midiToNoteLabel(row.note)} (${row.note}) • Vel ${ev.vel} • Gate ${ev.gateSteps}` : `Paso ${stepIdx + 1} • ${midiToNoteLabel(row.note)} (${row.note})`}"
                        >${active ? (ev.gateSteps > 1 ? `●${ev.gateSteps}` : "●") : ""}</button>
                      `;
                    }).join("")}
                  </div>
                `).join("")}
              </div>
            </section>
          </div>
        </div>
      `;

      overlay.style.touchAction = "manipulation";
      const matrixScrollEl = overlay.querySelector(".sc-matrix-scroll");
      if (matrixScrollEl) matrixScrollEl.style.touchAction = "pan-x pan-y";
      overlay.querySelectorAll("button, .sc-chip, .sc-channel-item, .sc-ms-btn, .sc-btn").forEach((ctrl) => {
        ctrl.style.touchAction = "manipulation";
      });
      overlay.querySelectorAll(".sc-step-cell, .sc-note-label").forEach((cell) => {
        cell.style.touchAction = "pan-x pan-y";
        cell.style.userSelect = "none";
        cell.style.webkitUserSelect = "none";
      });
      overlay.querySelectorAll("input, select, textarea").forEach((inp) => {
        inp.style.touchAction = inp.type === "range" ? "none" : "auto";
        ["pointerdown", "pointermove", "mousedown", "touchstart", "touchmove"].forEach((evtName) => {
          inp.addEventListener(evtName, (e) => e.stopPropagation(), { passive: evtName.startsWith("touch") });
        });
      });

      const nextMatrix = overlay.querySelector(".sc-matrix-scroll");
      const nextSidebar = overlay.querySelector(".sc-sidebar");
      const nextWindow = overlay.querySelector(".sc-window");
      if (nextMatrix) { nextMatrix.scrollTop = prevMatrixTop; nextMatrix.scrollLeft = prevMatrixLeft; }
      if (nextSidebar) nextSidebar.scrollTop = prevSidebarTop;
      if (nextWindow) nextWindow.scrollTop = prevWindowTop;
      if (winScrollX || winScrollY) window.scrollTo(winScrollX, winScrollY);

      this._bindEvents(overlay, inspected);
    }

    _countChannelEvents(ch, sec) {
      return this._getStepsArray(ch, sec).reduce((sum, step) => sum + (Array.isArray(step) ? step.length : 0), 0);
    }

    _bindInspectorInputs(overlay, inspected) {
      if (!inspected || typeof this.sty?.updateStepEvent !== "function") return;
      const sec = this.sty?.currentSection || "MAIN A";
      const bindField = (selector, patchFn) => {
        const el = overlay.querySelector(selector);
        if (!el) return;
        el.addEventListener("change", () => {
          this.sty.updateStepEvent(sec, this.selectedChannel, inspected.stepIdx, inspected.note, patchFn(el.value));
          this._persistNow();
          this.onChange();
          this._refreshSingleCellAndInspector(inspected.stepIdx, inspected.note);
        });
      };
      bindField("#scInspectedVel", (v) => ({ vel: clampNum(Math.round(Number(v)), 1, 127, 100) }));
      bindField("#scInspectedGate", (g) => ({ gateSteps: clampNum(g, 0.25, 16, 1.45) }));
    }

    _bindEvents(overlay, inspected) {
      const wavInput = overlay.querySelector("#scWavInput");

      overlay.querySelectorAll(".sc-step-cell, .sc-note-label").forEach((el) => {
        let startX = 0, startY = 0, moved = false, pointerActive = false, lastPointerTriggerAt = 0;

        const runTapAction = () => {
          this._wakeAudio();
          const action = el.getAttribute("data-sc-action");
          if (action === "toggle-step") {
            if (typeof this.sty?.toggleStepNote !== "function") return;
            const stepIdx = this._quantizeStepIndex(Number(el.getAttribute("data-step-idx")));
            const note = Number(el.getAttribute("data-note"));
            if (this._isDrumChannel(this.selectedChannel)) this.selectedDrumPadNote = note;
            const sec = this.sty.currentSection || "MAIN A";
            const matched = this._findStepEvent(this._getStepsArray(this.selectedChannel, sec), stepIdx, note);
            const wasActive = Boolean(matched);

            if (wasActive && this.selectedStepForInspect?.stepIdx === stepIdx && this.selectedStepForInspect?.note === note) {
              this.sty.toggleStepNote(sec, this.selectedChannel, stepIdx, note);
              this.selectedStepForInspect = null;
              this.statusMessage = `${midiToNoteLabel(note)} (${note}) eliminada en paso ${stepIdx + 1}.`;
            } else if (wasActive) {
              this.selectedStepForInspect = { stepIdx, note };
              const curEv = parseEv(matched);
              this.statusMessage = `Editando paso ${stepIdx + 1} • ${midiToNoteLabel(note)} (${note}) (Vel ${curEv.vel}, Gate ${curEv.gateSteps}).`;
              this._playChannelPreviewNote(this.selectedChannel, note, curEv.vel, curEv.gateSteps);
            } else {
              this.sty.toggleStepNote(sec, this.selectedChannel, stepIdx, note, {
                vel: this.stepEditVel,
                gateSteps: this.stepEditGateSteps
              });
              this.selectedStepForInspect = { stepIdx, note };
              this.statusMessage = `Añadida ${midiToNoteLabel(note)} (${note}) en paso ${stepIdx + 1}.`;
              this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
            }
            this._persistNow();
            this.onChange();
            this._refreshSingleCellAndInspector(stepIdx, note);
          } else if (action === "preview-note") {
            const note = Number(el.getAttribute("data-note"));
            if (this._isDrumChannel(this.selectedChannel)) {
              this._preserveScrollRender(() => {
                this.selectedDrumPadNote = note;
                this._syncSampleEditorFromMeta(this.getActiveSampleMeta(this.selectedChannel, note));
              });
            } else {
              this.statusMessage = `Probando ${midiToNoteLabel(note)} (MIDI ${note}) en ${this._getChannelInfo(this.selectedChannel).name}.`;
              const statusEl = overlay.querySelector(".sc-status-text");
              if (statusEl) statusEl.textContent = this.statusMessage;
            }
            this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
          }
        };

        el.addEventListener("pointerdown", (e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          this._wakeAudio();
          pointerActive = true;
          startX = e.clientX;
          startY = e.clientY;
          moved = false;
        });
        el.addEventListener("pointermove", (e) => {
          if (pointerActive && (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10)) moved = true;
        });
        const finishPointer = () => {
          if (!pointerActive) return;
          pointerActive = false;
          if (moved) { moved = false; return; }
          lastPointerTriggerAt = performance.now();
          runTapAction();
        };
        el.addEventListener("pointerup", finishPointer);
        el.addEventListener("pointercancel", () => { pointerActive = false; moved = false; });
        el.addEventListener("click", (e) => {
          if (performance.now() - lastPointerTriggerAt < 300 || moved) { moved = false; e.preventDefault(); return; }
          e.preventDefault();
          runTapAction();
        });
      });

      overlay.querySelectorAll("[data-sc-action]:not(.sc-step-cell):not(.sc-note-label)").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          this._wakeAudio();
          const action = btn.getAttribute("data-sc-action");
          const sec = this.sty.currentSection || "MAIN A";

          switch (action) {
            case "close": return this.close();
            case "toggle-play": return this._handlePlayStopInsideCreator();
            case "toggle-sections": return this._preserveScrollRender(() => { this.sectionsOpen = !this.sectionsOpen; });
            case "toggle-faders": return this._preserveScrollRender(() => { this.fadersOpen = !this.fadersOpen; });
            case "toggle-drum-mix": return this._preserveScrollRender(() => { this.drumMixOpen = !this.drumMixOpen; });
            case "new-style": return this.createNewBlankStyle();
            case "oct-down": return this.changeChannelOctave(this.selectedChannel, -1);
            case "oct-up": return this.changeChannelOctave(this.selectedChannel, 1);
            case "toggle-cut-tail": {
              const cur = this.getChannelFx(this.selectedChannel);
              return this._preserveScrollRender(() => this.setChannelFx(this.selectedChannel, { cutTail: !cur.cutTail }, false));
            }
            case "reset-fx":
              return this._preserveScrollRender(() => this.setChannelFx(this.selectedChannel, { ...DEFAULT_FX }, false));
            case "pick-wav":
              if (wavInput) { wavInput.value = ""; wavInput.click(); }
              return;
            case "toggle-rec":
              this.isRecordingLive = !this.isRecordingLive;
              this.statusMessage = this.isRecordingLive ? `REC LIVE activo (Quantize ${this.quantizeSteps}).` : "REC LIVE desactivado.";
              return this._preserveScrollRender();
            case "save-backup": return this.saveStyleBackup();
            case "save-bank": return this.saveBankBackup();
            case "load-file": return this.triggerLoadStyleFile();
            case "export-sty": {
              const snap = this._buildStyleSnapshot();
              return this._downloadJson(snap.styleName, "sty.json", snap, "Respaldo descargado");
            }
            case "export-bank": return this.exportBankFile();
            case "load-shared-style": {
              const id = btn.getAttribute("data-id");
              if (id) await this.loadSavedStyleById(id);
              return;
            }
            case "load-shared-bank": {
              const id = btn.getAttribute("data-id");
              if (id) await this.loadSavedBankById(id);
              return;
            }
            case "set-section": {
              const targetSec = btn.getAttribute("data-section");
              if (targetSec) {
                this.sty.setSection(targetSec, this.audio);
                this.selectedBar = 0;
                this.selectedStepForInspect = null;
                this._persistNow();
                this.statusMessage = `Sección cambiada a ${targetSec}.`;
                this.onChange();
                this._preserveScrollRender();
              }
              return;
            }
            case "set-bars": {
              const applied = this._setCurrentSectionBars(Number(btn.getAttribute("data-bars")) || 2, sec);
              this.selectedBar = 0;
              this._persistNow();
              this.statusMessage = `Longitud de ${sec}: ${applied} compás(es).`;
              this.onChange();
              return this._preserveScrollRender();
            }
            case "add-bar-step":
            case "remove-bar-step": {
              const delta = action === "add-bar-step" ? 1 : -1;
              const nextBars = this._setCurrentSectionBars(this._getCurrentSectionBars(sec) + delta, sec);
              if (delta > 0) this.selectedBar = nextBars - 1;
              this._persistNow();
              this.statusMessage = `Longitud de ${sec}: ${nextBars}C.`;
              this.onChange();
              return this._preserveScrollRender();
            }
            case "select-bar":
              this.selectedBar = Number(btn.getAttribute("data-bar")) || 0;
              return this._preserveScrollRender();
            case "select-channel":
              this.selectedChannel = Number(btn.getAttribute("data-ch")) || 10;
              this.selectedStepForInspect = null;
              this._syncSampleEditorFromMeta(this.getActiveSampleMeta(this.selectedChannel));
              return this._preserveScrollRender();
            case "toggle-mute": return this.toggleChannelMute(Number(btn.getAttribute("data-ch")));
            case "toggle-solo": return this.toggleChannelSolo(Number(btn.getAttribute("data-ch")));
            case "dup-bar1":
              if (typeof this.sty.duplicateBar1ToAll === "function") {
                this.sty.duplicateBar1ToAll(sec, this.selectedChannel);
                this._persistNow();
                this.statusMessage = `Compás 1 duplicado en ${sec}.`;
                this.onChange();
                this._preserveScrollRender();
              }
              return;
            case "copy-ch":
              if (typeof this.sty.copyChannel === "function") {
                this.sty.copyChannel(sec, this.selectedChannel);
                this.statusMessage = `Canal CH${this.selectedChannel} copiado.`;
                this._preserveScrollRender();
              }
              return;
            case "paste-ch":
              if (typeof this.sty.pasteChannel === "function") {
                this.sty.pasteChannel(sec, this.selectedChannel);
                this._persistNow();
                this.statusMessage = `Portapapeles pegado en CH${this.selectedChannel}.`;
                this.onChange();
                this._preserveScrollRender();
              }
              return;
            case "clear-bar":
              if (typeof this.sty.clearChannel === "function") {
                this.sty.clearChannel(sec, this.selectedChannel, this.selectedBar);
                this.selectedStepForInspect = null;
                this._persistNow();
                this.statusMessage = `Compás ${this.selectedBar + 1} limpiado en CH${this.selectedChannel}.`;
                this.onChange();
                this._preserveScrollRender();
              }
              return;
            case "preview-sample": {
              const meta = this.getActiveSampleMeta(this.selectedChannel);
              const note = this._isDrumChannel(this.selectedChannel) ? this.selectedDrumPadNote : (meta?.rootNote ?? this.sampleRootNote);
              this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
              return;
            }
            case "remove-sample": return this._removeSampleForCurrentChannel();
            case "trim-wav-buffer": return this._trimActiveSampleBuffer();
          }
        });
      });

      const bindRangeLive = (rangeEl, onLive, onCommit) => {
        if (!rangeEl) return;
        let dragging = false;
        rangeEl.addEventListener("pointerdown", (e) => { e.stopPropagation(); dragging = true; });
        rangeEl.addEventListener("input", () => onLive?.(rangeEl.value));
        const commit = async () => {
          if (!dragging && document.activeElement !== rangeEl) return;
          dragging = false;
          await onCommit?.(rangeEl.value);
        };
        ["change", "pointerup", "pointercancel"].forEach((evt) => rangeEl.addEventListener(evt, commit));
      };

      const fxFormats = {
        volume: (v) => `Vol ${Math.round(v * 100)}%`,
        attack: (v) => `Atk ${Math.round(v * 1000)}ms`,
        release: (v) => `Rel ${Math.round(v * 1000)}ms`,
        chorus: (v) => `Cho ${Math.round(v * 100)}%`,
        comp: (v) => `Cmp ${Math.round(v * 100)}%`,
        eq: (v) => `EQ ${v >= 0 ? `+${Math.round(v)}` : Math.round(v)}`
      };

      [
        ["#scFxVol", "volume"],
        ["#scFxAttack", "attack"],
        ["#scFxRelease", "release"],
        ["#scFxChorus", "chorus"],
        ["#scFxComp", "comp"],
        ["#scFxEq", "eq"]
      ].forEach(([selector, prop]) => {
        const el = overlay.querySelector(selector);
        if (!el) return;
        const readoutEl = overlay.querySelector(`[data-fader-readout="${el.id}"]`);
        bindRangeLive(
          el,
          (raw) => {
            const num = Number(raw);
            if (readoutEl) readoutEl.textContent = fxFormats[prop](num);
            this.setChannelFx(this.selectedChannel, { [prop]: num }, false);
          },
          (raw) => this.setChannelFx(this.selectedChannel, { [prop]: Number(raw) }, true)
        );
      });

      overlay.querySelectorAll("[data-drum-group]").forEach((slider) => {
        const grpId = slider.getAttribute("data-drum-group");
        const grp = DRUM_GROUPS.find((g) => g.id === grpId);
        const readoutEl = overlay.querySelector(`[data-drum-readout="${grpId}"]`);
        bindRangeLive(
          slider,
          (raw) => {
            const v = Number(raw);
            if (readoutEl && grp) readoutEl.textContent = `${grp.label.split("/")[0]} ${Math.round(v * 100)}%`;
            this.setDrumGroupVolume(grpId, v, false);
          },
          (raw) => this.setDrumGroupVolume(grpId, Number(raw), true)
        );
      });

      const drumSingleVol = overlay.querySelector("#scDrumSingleVol");
      if (drumSingleVol) {
        const readoutEl = overlay.querySelector('[data-fader-readout="scDrumSingleVol"]');
        bindRangeLive(
          drumSingleVol,
          (raw) => {
            const v = Number(raw);
            if (readoutEl) readoutEl.textContent = `Pad ${Math.round(v * 100)}%`;
            this.setDrumNoteVolume(this.selectedDrumPadNote, v, false);
          },
          (raw) => this.setDrumNoteVolume(this.selectedDrumPadNote, Number(raw), true)
        );
      }

      const padVolRange = overlay.querySelector("#scPadVolRange");
      const padVolNum = overlay.querySelector("#scPadVolNum");
      const padVolReadout = overlay.querySelector("#scPadVolReadout");
      if (padVolRange || padVolNum) {
        const syncPadVol = (val, syncInput = false) => {
          const pct = clampNum(Math.round(Number(val)), 0, 150, 100);
          if (padVolReadout) padVolReadout.textContent = `${pct}%`;
          if (padVolRange && String(padVolRange.value) !== String(pct)) padVolRange.value = String(pct);
          if (padVolNum && syncInput && document.activeElement !== padVolNum) padVolNum.value = String(pct);
          this.setDrumNoteVolume(this.selectedDrumPadNote, pct / 100, false);
        };
        padVolRange?.addEventListener("input", () => syncPadVol(padVolRange.value, true));
        padVolRange?.addEventListener("change", () => syncPadVol(padVolRange.value, true));
        padVolNum?.addEventListener("input", () => { if (padVolNum.value !== "") syncPadVol(padVolNum.value, false); });
        const commitPadNum = () => { if (padVolNum) { const pct = clampNum(Math.round(Number(padVolNum.value)), 0, 150, 100); padVolNum.value = String(pct); syncPadVol(pct, false); } };
        padVolNum?.addEventListener("change", commitPadNum);
        padVolNum?.addEventListener("blur", commitPadNum);
      }

      overlay.querySelector("#scDrumPadSelect")?.addEventListener("change", (e) => {
        this.selectedDrumPadNote = Number(e.target.value) || 36;
        this._syncSampleEditorFromMeta(this.getActiveSampleMeta(this.selectedChannel, this.selectedDrumPadNote));
        this._playChannelPreviewNote(this.selectedChannel, this.selectedDrumPadNote, this.stepEditVel, 1);
        this._preserveScrollRender();
      });

      overlay.querySelector("#scStyleNameInput")?.addEventListener("change", (e) => {
        this.sty.styleName = e.target.value.trim() || "New Style";
        this._persistNow();
        this.onChange();
      });

      overlay.querySelector("#scTempoInput")?.addEventListener("change", (e) => {
        const bpm = clampNum(e.target.value, 40, 280, 120);
        this.sty.tempo = bpm;
        if (typeof this.audio?.setTempo === "function") this.audio.setTempo(bpm);
        this._persistNow();
        this.onChange();
        this._preserveScrollRender();
      });

      overlay.querySelector("#scPreviewChordSelect")?.addEventListener("change", (e) => {
        this.previewChord = e.target.value || "C";
        if (typeof this.sty?.setChord === "function") this.sty.setChord(this.previewChord);
        this._persistNow();
        this.onChange();
        this._preserveScrollRender();
      });

      overlay.querySelector("#scVoiceSelect")?.addEventListener("change", (e) => {
        const prog = Number(e.target.value) || 0;
        this.sty.channelPrograms = { ...(this.sty.channelPrograms || {}), [this.selectedChannel]: prog };
        if (typeof this.audio?.setChannelProgram === "function") {
          this.audio.setChannelProgram(this.selectedChannel, prog, this.sty?.channelBanks?.[this.selectedChannel] ?? 0);
        }
        this._persistNow();
        this._playChannelPreviewNote(this.selectedChannel, 48, this.stepEditVel, this.stepEditGateSteps);
        this.onChange();
      });

      overlay.querySelector("#scRuleNtr")?.addEventListener("change", (e) => {
        this._setChannelRuleSafe(this.selectedChannel, { ntr: e.target.value });
        this.statusMessage = `NTR de CH${this.selectedChannel} cambiado a ${e.target.value}.`;
        this.onChange();
        this._preserveScrollRender();
      });

      overlay.querySelector("#scRuleNtt")?.addEventListener("change", (e) => {
        this._setChannelRuleSafe(this.selectedChannel, { ntt: e.target.value });
        this.statusMessage = `NTT de CH${this.selectedChannel} cambiado a ${e.target.value}.`;
        this.onChange();
        this._preserveScrollRender();
      });

      overlay.querySelector("#scRuleSlashBass")?.addEventListener("change", (e) => {
        this._setChannelRuleSafe(this.selectedChannel, { followSlashBass: Boolean(e.target.checked) });
        this.onChange();
      });

      overlay.querySelector("#scRuleOctWindow")?.addEventListener("change", (e) => {
        this._setChannelRuleSafe(this.selectedChannel, { keepOctaveWindow: Boolean(e.target.checked) });
        this.onChange();
      });

      overlay.querySelector("#scStepVel")?.addEventListener("change", (e) => {
        this.stepEditVel = clampNum(Math.round(Number(e.target.value)), 1, 127, 100);
      });

      overlay.querySelector("#scStepGate")?.addEventListener("change", (e) => {
        this.stepEditGateSteps = clampNum(e.target.value, 0.25, 16, 1.45);
      });

      overlay.querySelector("#scQuantizeSelect")?.addEventListener("change", (e) => {
        this.quantizeSteps = e.target.value;
        this.stepEditGateSteps = Math.max(1.25, Number((getQuantizeStepSize(this.quantizeSteps) * 1.15).toFixed(2)));
        this.statusMessage = `Quantize ${this.quantizeSteps} • Gate ${this.stepEditGateSteps}.`;
        this._preserveScrollRender();
      });

      this._bindInspectorInputs(overlay, inspected);

      wavInput?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (file) await this._handleSampleFileUpload(file);
      });

      overlay.querySelector("#scSampleScope")?.addEventListener("change", async (e) => {
        this.sampleAssignMode = e.target.value === "global" ? "global" : "section";
        if (this.getActiveSampleMeta(this.selectedChannel)) {
          await this.updateActiveSampleConfig({
            scope: this.sampleAssignMode,
            section: this.sampleAssignMode === "global" ? null : (this.sty?.currentSection || "MAIN A")
          }, true);
        }
      });

      [
        ["#scSampleRoot", "rootNote", "sampleRootNote"],
        ["#scSamplePitch", "pitchShift", "samplePitchShift"],
        ["#scSampleGain", "gain", "sampleGain"],
        ["#scSampleFadeIn", "fadeIn", "sampleFadeIn"],
        ["#scSampleFadeOut", "fadeOut", "sampleFadeOut"]
      ].forEach(([selector, patchField, localField]) => {
        const el = overlay.querySelector(selector);
        el?.addEventListener("change", async () => {
          const val = Number(el.value);
          this[localField] = val;
          await this.updateActiveSampleConfig({ [patchField]: val }, false);
        });
      });

      const bindPair = (rangeSel, numSel, patchField, localField, readoutSel) => {
        const rEl = overlay.querySelector(rangeSel);
        const nEl = overlay.querySelector(numSel);
        const readoutEl = overlay.querySelector(readoutSel);
        const syncAll = (val, syncInputValue = false) => {
          const pct = clampNum(Math.round(Number(val)), 0, 100, patchField === "startOffset" ? 0 : 100);
          if (readoutEl) readoutEl.textContent = `${pct}%`;
          this[localField] = pct / 100;
          if (rEl && String(rEl.value) !== String(pct)) rEl.value = String(pct);
          if (nEl && syncInputValue && document.activeElement !== nEl) nEl.value = String(pct);
          return pct;
        };
        rEl?.addEventListener("input", () => syncAll(rEl.value, true));
        rEl?.addEventListener("change", async () => {
          const pct = syncAll(rEl.value, true);
          await this.updateActiveSampleConfig({ [patchField]: pct / 100 }, false);
        });
        nEl?.addEventListener("change", async () => {
          const pct = syncAll(nEl.value, false);
          if (nEl) nEl.value = String(pct);
          await this.updateActiveSampleConfig({ [patchField]: pct / 100 }, false);
        });
      };

      bindPair("#scSampleStartRange", "#scSampleStart", "startOffset", "sampleStartOffset", "#scTrimStartReadout");
      bindPair("#scSampleEndRange", "#scSampleEnd", "endOffset", "sampleEndOffset", "#scTrimEndReadout");

      overlay.querySelector("#scSampleLoop")?.addEventListener("change", async (e) => {
        this.sampleLoop = Boolean(e.target.checked);
        if (this.getActiveSampleMeta(this.selectedChannel)) {
          await this.updateActiveSampleConfig({ loop: this.sampleLoop }, true);
        }
      });

      overlay.querySelector("#scSampleTranspose")?.addEventListener("change", async (e) => {
        this.sampleTransposeEnable = Boolean(e.target.checked);
        await this.updateActiveSampleConfig({ transposeEnable: this.sampleTransposeEnable }, false);
      });
    }

    _esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }
  }

  window.StyleCreatorApp = StyleCreatorApp;
})();
