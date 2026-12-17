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

  function midiToNoteLabel(midi) {
    const m = Math.max(0, Math.min(127, Number(midi) || 60));
    const name = NOTE_NAMES[m % 12];
    const octave = Math.floor(m / 12) - 1;
    return `${name}${octave}`;
  }

  function arrayBufferToBase64(buffer) {
    if (!buffer || !(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) return "";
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
    if (!base64 || typeof base64 !== "string") return null;
    try {
      const binary = atob(base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes.buffer;
    } catch (_) {
      return null;
    }
  }

  const MELODIC_NOTES = Array.from({ length: 84 - 36 + 1 }, (_, idx) => {
    const note = 36 + idx;
    return { note, label: midiToNoteLabel(note) };
  });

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
  const SHARED_STYLES_STORAGE_KEY = "WorkstationSharedStyles_v1";
  const SHARED_BANKS_STORAGE_KEY = "WorkstationSharedBanks_v1";

  function parseEv(raw) {
    if (raw && typeof raw === "object") {
      return {
        note: Number(raw.note ?? 60),
        vel: Math.max(1, Math.min(127, Math.round(Number(raw.vel ?? raw.velocity ?? 100)))),
        gateSteps: Math.max(0.25, Math.min(32, Number(raw.gateSteps ?? raw.gate ?? 1) || 1))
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

  function openCreatorDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB no disponible"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_SAMPLES)) {
          db.createObjectStore(STORE_SAMPLES, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
          db.createObjectStore(STORE_BACKUPS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_BANKS)) {
          db.createObjectStore(STORE_BANKS, { keyPath: "id" });
        }
      };
      req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    });
  }

  async function idbPut(storeName, value) {
    const db = await openCreatorDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("Error guardando en IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("Transacción abortada"));
    });
  }

  async function idbGetAll(storeName) {
    const db = await openCreatorDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error("Error leyendo IndexedDB"));
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openCreatorDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("Error borrando en IndexedDB"));
    });
  }

  function readSharedList(storageKey) {
    try {
      if (!window.localStorage) return [];
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function writeSharedList(storageKey, list) {
    try {
      if (!window.localStorage) return false;
      const trimmed = (Array.isArray(list) ? list : []).slice(0, 25);
      window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
      return true;
    } catch (_) {
      return false;
    }
  }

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

      this.channelFx = {};
      CHANNELS.forEach((c) => {
        this.channelFx[c.ch] = {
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
      this.sampleAssignMode = "all";
      this.statusMessage = "Styles y Banks listos (WAV / SF2).";
      this._boundKeyDown = (e) => this._handleKeyDown(e);
      this._downloadTimers = new Set();
      this._initPersistence();
    }

    _getAudioEngine() {
      return this.audio || null;
    }

    _wakeAudio() {
      const eng = this._getAudioEngine();
      if (eng && typeof eng.ensureContext === "function") {
        eng.ensureContext(true);
      }
      return eng;
    }

    _syncAudioAudibilityAndFx(ch = null) {
      const eng = this._getAudioEngine();
      if (!eng) return;
      const targets = ch !== null ? [Number(ch)] : CHANNELS.map((c) => c.ch);
      targets.forEach((c) => {
        const fx = this.getChannelFx(c);
        const mute = !this.isChannelAudible(c);
        if (typeof eng.setChannelFx === "function") {
          eng.setChannelFx(c, { ...fx, mute });
        }
      });
    }

    isChannelMuted(ch) {
      return this.mutedChannels.has(Number(ch));
    }

    isChannelSolo(ch) {
      return this.soloChannels.has(Number(ch));
    }

    isChannelAudible(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) return false;
      if (this.soloChannels.size > 0) {
        return this.soloChannels.has(c);
      }
      return true;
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
      this._syncAudioAudibilityAndFx();
      this._saveFxState();
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    toggleChannelSolo(ch) {
      const c = Number(ch);
      if (this.soloChannels.has(c)) {
        this.soloChannels.delete(c);
        this.statusMessage = this.soloChannels.size > 0
          ? `Solo quitado de CH${c}.`
          : "Modo Solo desactivado.";
      } else {
        this.soloChannels.add(c);
        this.statusMessage = `Solo activo en CH${c}.`;
      }
      this._syncAudioAudibilityAndFx();
      this._saveFxState();
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    _getCurrentSectionBars(sec = null) {
      if (!this.sty) return 2;
      const targetSec = sec || this.sty.currentSection || "MAIN A";
      if (this.sty.sectionBars && Number.isFinite(Number(this.sty.sectionBars[targetSec])) && Number(this.sty.sectionBars[targetSec]) >= 1) {
        return Math.max(1, Math.min(8, Math.round(Number(this.sty.sectionBars[targetSec]))));
      }
      if (typeof this.sty.getSectionBars === "function") {
        const b = Number(this.sty.getSectionBars(targetSec));
        if (Number.isFinite(b) && b >= 1) return Math.max(1, Math.min(8, Math.round(b)));
      }
      return 2;
    }

    _setCurrentSectionBars(targetBars, sec = null) {
      if (!this.sty) return 2;
      const targetSec = sec || this.sty.currentSection || "MAIN A";
      const clampedBars = Math.max(1, Math.min(8, Math.round(Number(targetBars) || 2)));
      const expectedLen = clampedBars * 16;

      if (typeof this.sty.setSectionBars === "function") {
        this.sty.setSectionBars(targetSec, clampedBars);
      }
      if (!this.sty.sectionBars) this.sty.sectionBars = {};
      this.sty.sectionBars[targetSec] = clampedBars;

      if (!this.sty.patterns) this.sty.patterns = {};
      if (!this.sty.patterns[targetSec]) this.sty.patterns[targetSec] = {};

      CHANNELS.forEach((c) => {
        const existing = Array.isArray(this.sty.patterns[targetSec][c.ch])
          ? this.sty.patterns[targetSec][c.ch]
          : [];
        if (existing.length < expectedLen) {
          const extra = Array.from({ length: expectedLen - existing.length }, () => []);
          this.sty.patterns[targetSec][c.ch] = existing.concat(extra);
        } else if (existing.length > expectedLen) {
          this.sty.patterns[targetSec][c.ch] = existing.slice(0, expectedLen);
        }
      });

      if (this.selectedBar >= clampedBars) {
        this.selectedBar = clampedBars - 1;
      }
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
        if (!window.localStorage) return;
        const raw = window.localStorage.getItem(CREATOR_FX_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed.channelFx && typeof parsed.channelFx === "object") {
          CHANNELS.forEach((c) => {
            if (parsed.channelFx[c.ch]) {
              this.channelFx[c.ch] = { ...this.channelFx[c.ch], ...parsed.channelFx[c.ch] };
            }
          });
        }
        if (parsed.drumNoteVolumes && typeof parsed.drumNoteVolumes === "object") {
          this.drumNoteVolumes = { ...this.drumNoteVolumes, ...parsed.drumNoteVolumes };
        }
        if (Array.isArray(parsed.mutedChannels)) {
          this.mutedChannels = new Set(parsed.mutedChannels.map(Number));
        }
        if (Array.isArray(parsed.soloChannels)) {
          this.soloChannels = new Set(parsed.soloChannels.map(Number));
        }
      } catch (_) {}
    }

    _persistNow() {
      try {
        if (this.sty && typeof this.sty.saveDraftToStorage === "function") {
          this.sty.saveDraftToStorage();
        }
      } catch (_) {}
      this._saveFxState();
    }

    getChannelOctave(ch = this.selectedChannel) {
      if (this.sty && typeof this.sty.getChannelEditConfig === "function") {
        return Number(this.sty.getChannelEditConfig(ch).octaveShift) || 0;
      }
      return 0;
    }

    changeChannelOctave(ch = this.selectedChannel, delta = 1) {
      const c = Number(ch);
      let nextOct = 0;
      if (this.sty && typeof this.sty.stepChannelOctave === "function") {
        const cfg = this.sty.stepChannelOctave(c, delta);
        nextOct = Number(cfg.octaveShift) || 0;
      } else if (this.sty && typeof this.sty.updateChannelEditConfig === "function") {
        nextOct = Math.max(-2, Math.min(2, this.getChannelOctave(c) + Number(delta)));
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
        this.sty.createNewStyle("Nuevo Estilo", 120, "2/4");
      } else {
        this.sty.styleName = "Nuevo Estilo";
        this.sty.tempo = 120;
        this.sty.currentSection = "MAIN A";
        this.sty.currentChord = "C";
        const bars = this._getCurrentSectionBars("MAIN A");
        this.sty.patterns["MAIN A"] = {};
        CHANNELS.forEach((c) => {
          this.sty.patterns["MAIN A"][c.ch] = Array.from({ length: bars * 16 }, () => []);
        });
      }
      const eng = this._getAudioEngine();
      if (eng && typeof eng.setTempo === "function") {
        eng.setTempo(this.sty.tempo);
      }
      this.selectedBar = 0;
      this.selectedStepForInspect = null;
      this.previewChord = this.sty.currentChord || "C";
      this._persistNow();
      this.statusMessage = "Nuevo estilo creado en blanco. Empieza a marcar pasos o tocar en vivo.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    getChannelFx(ch = this.selectedChannel) {
      const c = Number(ch);
      if (!this.channelFx[c]) {
        this.channelFx[c] = {
          volume: 1.0,
          attack: 0.005,
          release: 0.14,
          cutTail: false,
          chorus: 0.0,
          comp: 0.45,
          eq: 0
        };
      }
      return this.channelFx[c];
    }

    setChannelFx(ch, patch = {}, rerender = false) {
      const c = Number(ch);
      const cur = this.getChannelFx(c);
      this.channelFx[c] = {
        ...cur,
        volume: patch.volume !== undefined ? Math.max(0, Math.min(1.5, Number(patch.volume))) : cur.volume,
        attack: patch.attack !== undefined ? Math.max(0, Math.min(0.5, Number(patch.attack))) : cur.attack,
        release: patch.release !== undefined ? Math.max(0.01, Math.min(1.5, Number(patch.release))) : cur.release,
        cutTail: patch.cutTail !== undefined ? Boolean(patch.cutTail) : cur.cutTail,
        chorus: patch.chorus !== undefined ? Math.max(0, Math.min(1, Number(patch.chorus))) : cur.chorus,
        comp: patch.comp !== undefined ? Math.max(0, Math.min(1, Number(patch.comp))) : cur.comp,
        eq: patch.eq !== undefined ? Math.max(-12, Math.min(12, Number(patch.eq))) : cur.eq
      };

      const eng = this._getAudioEngine();
      if (this.sty && typeof this.sty.updateChannelEditConfig === "function") {
        this.sty.updateChannelEditConfig(c, { volume: this.channelFx[c].volume }, eng);
      }
      if (eng && typeof eng.setChannelFx === "function") {
        eng.setChannelFx(c, { ...this.channelFx[c], mute: !this.isChannelAudible(c) });
      }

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
      this.drumNoteVolumes[n] = Math.max(0, Math.min(1.5, Number(vol)));
      const eng = this._getAudioEngine();
      if (eng && typeof eng.setDrumPadVolume === "function") {
        eng.setDrumPadVolume(n, this.drumNoteVolumes[n]);
      }
      this._persistNow();
      this.onChange();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    setDrumGroupVolume(groupId, vol, rerender = true) {
      const grp = DRUM_GROUPS.find((g) => g.id === groupId);
      if (!grp) return;
      const v = Math.max(0, Math.min(1.5, Number(vol)));
      const eng = this._getAudioEngine();
      grp.notes.forEach((n) => {
        this.drumNoteVolumes[n] = v;
        if (eng && typeof eng.setDrumPadVolume === "function") {
          eng.setDrumPadVolume(n, v);
        }
      });
      this._persistNow();
      this.statusMessage = `Volumen de ${grp.label} ajustado a ${Math.round(v * 100)}%.`;
      this.onChange();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    _isPlayingNow() {
      return this.isPlayingGetter ? Boolean(this.isPlayingGetter()) : false;
    }

    _handlePlayStopInsideCreator() {
      this._wakeAudio();
      if (this.onTogglePlay) {
        this.onTogglePlay();
      }
      this.statusMessage = this._isPlayingNow()
        ? "Reproduciendo estilo en vivo desde Style Creator..."
        : "Reproducción detenida.";
      if (this.isOpen) this._preserveScrollRender();
    }

    _isDrumChannel(ch = this.selectedChannel) {
      return Number(ch) === 10 || Number(ch) === 9;
    }

    _getChannelRuleSafe(ch) {
      if (this.sty && typeof this.sty.getChannelRule === "function") {
        return this.sty.getChannelRule(ch);
      }
      if (!this.sty._fallbackRules) this.sty._fallbackRules = {};
      if (!this.sty._fallbackRules[ch]) {
        this.sty._fallbackRules[ch] = {
          ntr: Number(ch) >= 15 ? "melody" : "root",
          ntt: Number(ch) >= 15 ? "melody" : "chord",
          followSlashBass: Number(ch) === 11,
          keepOctaveWindow: true
        };
      }
      return this.sty._fallbackRules[ch];
    }

    _setChannelRuleSafe(ch, patch) {
      if (this.sty && typeof this.sty.setChannelRule === "function") {
        const res = this.sty.setChannelRule(ch, patch);
        this._persistNow();
        return res;
      }
      const next = { ...this._getChannelRuleSafe(ch), ...patch };
      if (this.sty) {
        if (!this.sty._fallbackRules) this.sty._fallbackRules = {};
        this.sty._fallbackRules[ch] = next;
        this.sty.channelRules = this.sty._fallbackRules;
      }
      this._persistNow();
      return next;
    }

    _quantizeStepIndex(rawStep) {
      const sec = this.sty?.currentSection || "MAIN A";
      const totalSteps = this._getCurrentSectionBars(sec) * 16;
      const stepSize = getQuantizeStepSize(this.quantizeSteps);
      const clamped = Math.max(0, Math.min(totalSteps - 1, Number(rawStep) || 0));
      const qStep = Math.round(clamped / stepSize) * stepSize;
      return Math.max(0, Math.min(totalSteps - 1, Math.round(qStep)));
    }

    _extractChannelFromKey(key = "") {
      const m = String(key).match(/::CH(\d+)/i);
      return m ? Number(m[1]) : null;
    }

    _extractPadFromKey(key = "") {
      const m = String(key).match(/::PAD(\d+)/i);
      return m ? Number(m[1]) : null;
    }

    _extractSectionFromKey(key = "") {
      const str = String(key);
      if (str.startsWith("GLOBAL::")) return null;
      const idx = str.indexOf("::CH");
      return idx > 0 ? str.slice(0, idx) : null;
    }

    _mergeRecordsById(idbList, localList) {
      const map = new Map();
      (Array.isArray(localList) ? localList : []).forEach((item) => {
        if (item && item.id) map.set(item.id, { ...item });
      });
      (Array.isArray(idbList) ? idbList : []).forEach((item) => {
        if (!item || !item.id) return;
        const prev = map.get(item.id);
        if (!prev || (item.createdAt || 0) >= (prev.createdAt || 0)) {
          map.set(item.id, {
            ...prev,
            ...item,
            styleData: item.styleData || prev?.styleData,
            bankData: item.bankData || prev?.bankData
          });
        } else {
          map.set(item.id, {
            ...item,
            ...prev,
            styleData: prev.styleData || item.styleData,
            bankData: prev.bankData || item.bankData
          });
        }
      });
      return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }

    async _initPersistence() {
      try {
        const samples = await idbGetAll(STORE_SAMPLES);
        samples.forEach((item) => {
          if (item && item.key && item.arrayBuffer) {
            const ch = Number.isFinite(Number(item.channel)) ? Number(item.channel) : this._extractChannelFromKey(item.key);
            const padNote = item.padNote !== undefined && item.padNote !== null
              ? Number(item.padNote)
              : this._extractPadFromKey(item.key);
            const scope = item.scope || (String(item.key).startsWith("GLOBAL::") ? "global" : "section");
            const section = item.section || this._extractSectionFromKey(item.key);
            const program = Number.isFinite(Number(item.program))
              ? Number(item.program)
              : (ch !== null && this.sty?.channelPrograms?.[ch] !== undefined ? Number(this.sty.channelPrograms[ch]) : null);

            const record = {
              name: item.name || "sample.wav",
              arrayBuffer: item.arrayBuffer,
              channel: ch,
              padNote,
              scope,
              section,
              program,
              rootNote: Number.isFinite(item.rootNote) ? item.rootNote : 60,
              gain: Number.isFinite(item.gain) ? item.gain : 0.9,
              pitchShift: Number.isFinite(item.pitchShift) ? item.pitchShift : 0,
              loop: Boolean(item.loop),
              transposeEnable: item.transposeEnable !== undefined ? Boolean(item.transposeEnable) : true,
              startOffset: Number.isFinite(item.startOffset) ? item.startOffset : 0,
              endOffset: Number.isFinite(item.endOffset) ? item.endOffset : 1,
              fadeIn: Number.isFinite(item.fadeIn) ? item.fadeIn : 0,
              fadeOut: Number.isFinite(item.fadeOut) ? item.fadeOut : 0.02,
              keyMap: item.keyMap && typeof item.keyMap === "object" ? item.keyMap : {}
            };
            this.customSamples.set(item.key, record);
            this._decodedBufferCache.delete(item.key);
            if (this.sty) {
              if (!this.sty.channelSamples) this.sty.channelSamples = {};
              this.sty.channelSamples[item.key] = record;
            }
          }
        });
        await this.refreshSavedStyles();
        await this.refreshSavedBanks();
      } catch (_) {
        this.savedStyles = readSharedList(SHARED_STYLES_STORAGE_KEY);
        this.savedBanks = readSharedList(SHARED_BANKS_STORAGE_KEY);
      }
    }

    async refreshSavedStyles() {
      let idbStyles = [];
      try {
        idbStyles = await idbGetAll(STORE_BACKUPS);
      } catch (_) {
        idbStyles = [];
      }
      const sharedStyles = readSharedList(SHARED_STYLES_STORAGE_KEY);
      this.savedStyles = this._mergeRecordsById(idbStyles, sharedStyles);
      writeSharedList(SHARED_STYLES_STORAGE_KEY, this.savedStyles);
      return this.savedStyles;
    }

    async refreshSavedBanks() {
      let idbBanks = [];
      try {
        idbBanks = await idbGetAll(STORE_BANKS);
      } catch (_) {
        idbBanks = [];
      }
      const sharedBanks = readSharedList(SHARED_BANKS_STORAGE_KEY);
      this.savedBanks = this._mergeRecordsById(idbBanks, sharedBanks);
      writeSharedList(SHARED_BANKS_STORAGE_KEY, this.savedBanks);
      return this.savedBanks;
    }

    getSharedCatalog() {
      return {
        styles: this.savedStyles.slice(),
        banks: this.savedBanks.slice()
      };
    }

    async deleteSavedStyle(id) {
      if (!id) return;
      try { await idbDelete(STORE_BACKUPS, id); } catch (_) {}
      const remaining = readSharedList(SHARED_STYLES_STORAGE_KEY).filter((s) => s.id !== id);
      writeSharedList(SHARED_STYLES_STORAGE_KEY, remaining);
      await this.refreshSavedStyles();
      this.statusMessage = "Estilo borrado.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    async deleteSavedBank(id) {
      if (!id) return;
      try { await idbDelete(STORE_BANKS, id); } catch (_) {}
      const remaining = readSharedList(SHARED_BANKS_STORAGE_KEY).filter((b) => b.id !== id);
      writeSharedList(SHARED_BANKS_STORAGE_KEY, remaining);
      await this.refreshSavedBanks();
      this.statusMessage = "Bank borrado.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    _serializeCustomSamples() {
      const serialized = {};
      const entries = [];

      this.customSamples.forEach((val, key) => {
        if (val && val.arrayBuffer) entries.push([key, val]);
      });

      if (this.sty && this.sty.channelSamples && typeof this.sty.channelSamples === "object") {
        Object.keys(this.sty.channelSamples).forEach((key) => {
          const val = this.sty.channelSamples[key];
          if (val && val.arrayBuffer && !this.customSamples.has(key)) {
            entries.push([key, val]);
          }
        });
      }

      entries.forEach(([key, val]) => {
        const b64 = arrayBufferToBase64(val.arrayBuffer);
        if (!b64) return;
        const ch = Number.isFinite(Number(val.channel)) ? Number(val.channel) : this._extractChannelFromKey(key);
        const padNote = val.padNote !== undefined && val.padNote !== null
          ? Number(val.padNote)
          : this._extractPadFromKey(key);
        const scope = val.scope || (String(key).startsWith("GLOBAL::") ? "global" : "section");
        const section = val.section || this._extractSectionFromKey(key);
        const program = Number.isFinite(Number(val.program))
          ? Number(val.program)
          : (ch !== null && this.sty?.channelPrograms?.[ch] !== undefined ? Number(this.sty.channelPrograms[ch]) : null);

        serialized[key] = {
          name: val.name || "sample.wav",
          wavBase64: b64,
          channel: ch,
          padNote,
          scope,
          section,
          program,
          rootNote: Number.isFinite(val.rootNote) ? val.rootNote : 60,
          gain: Number.isFinite(val.gain) ? val.gain : 0.9,
          pitchShift: Number.isFinite(val.pitchShift) ? val.pitchShift : 0,
          loop: Boolean(val.loop),
          transposeEnable: val.transposeEnable !== undefined ? Boolean(val.transposeEnable) : true,
          startOffset: Number.isFinite(val.startOffset) ? val.startOffset : 0,
          endOffset: Number.isFinite(val.endOffset) ? val.endOffset : 1,
          fadeIn: Number.isFinite(val.fadeIn) ? val.fadeIn : 0,
          fadeOut: Number.isFinite(val.fadeOut) ? val.fadeOut : 0.02,
          keyMap: val.keyMap && typeof val.keyMap === "object" ? JSON.parse(JSON.stringify(val.keyMap)) : {}
        };
      });

      return serialized;
    }

    async _restoreCustomSamplesFromSnapshot(data) {
      const rawMap = (data && data.customSamples && typeof data.customSamples === "object")
        ? data.customSamples
        : ((data && data.channelSamples && typeof data.channelSamples === "object") ? data.channelSamples : null);

      if (!rawMap) return 0;

      let restoredCount = 0;
      if (!this.sty.channelSamples) this.sty.channelSamples = {};
      if (!this.sty.channelPrograms) this.sty.channelPrograms = {};

      for (const key of Object.keys(rawMap)) {
        const item = rawMap[key];
        if (!item) continue;
        const buf = item.arrayBuffer instanceof ArrayBuffer && item.arrayBuffer.byteLength > 0
          ? item.arrayBuffer.slice(0)
          : base64ToArrayBuffer(item.wavBase64);
        if (!buf) continue;

        const ch = Number.isFinite(Number(item.channel)) ? Number(item.channel) : this._extractChannelFromKey(key);
        const padNote = item.padNote !== undefined && item.padNote !== null
          ? Number(item.padNote)
          : this._extractPadFromKey(key);
        const scope = item.scope || (String(key).startsWith("GLOBAL::") ? "global" : "section");
        const section = item.section || this._extractSectionFromKey(key);
        const program = Number.isFinite(Number(item.program))
          ? Number(item.program)
          : (ch !== null && this.sty.channelPrograms[ch] !== undefined ? Number(this.sty.channelPrograms[ch]) : null);

        const record = {
          name: item.name || "sample.wav",
          arrayBuffer: buf,
          channel: ch,
          padNote,
          scope,
          section,
          program,
          rootNote: Number.isFinite(item.rootNote) ? item.rootNote : 60,
          gain: Number.isFinite(item.gain) ? item.gain : 0.9,
          pitchShift: Number.isFinite(item.pitchShift) ? item.pitchShift : 0,
          loop: Boolean(item.loop),
          transposeEnable: item.transposeEnable !== undefined ? Boolean(item.transposeEnable) : true,
          startOffset: Number.isFinite(item.startOffset) ? item.startOffset : 0,
          endOffset: Number.isFinite(item.endOffset) ? item.endOffset : 1,
          fadeIn: Number.isFinite(item.fadeIn) ? item.fadeIn : 0,
          fadeOut: Number.isFinite(item.fadeOut) ? item.fadeOut : 0.02,
          keyMap: item.keyMap && typeof item.keyMap === "object" ? JSON.parse(JSON.stringify(item.keyMap)) : {}
        };

        this.customSamples.set(key, record);
        this._decodedBufferCache.delete(key);
        this.sty.channelSamples[key] = record;
        if (ch !== null && program !== null) {
          this.sty.channelPrograms[ch] = program;
        }
        await this._pushSampleToAudioEngine(record);
        try { await this._persistSampleMeta(key, record); } catch (_) {}
        restoredCount++;
      }

      const activeMeta = this.getActiveSampleMeta(this.selectedChannel);
      this._syncSampleEditorFromMeta(activeMeta);
      return restoredCount;
    }

    async _pushSampleToAudioEngine(record) {
      const eng = this._getAudioEngine();
      if (!eng || !record || !record.arrayBuffer) return;
      if (typeof eng.loadAudioBuffer === "function") {
        const part = this._isDrumChannel(record.channel) ? `ch${record.channel}` : `ch${record.channel ?? "*"}`;
        await eng.loadAudioBuffer(record.arrayBuffer.slice(0), 0, part, record.name || "sample.wav", false, false);
      }
    }

    async _decodeRecordBuffer(key, record) {
      if (!record || !record.arrayBuffer) return null;
      const cacheKey = `${key}::${record.arrayBuffer.byteLength}`;
      if (this._decodedBufferCache.has(cacheKey)) {
        return this._decodedBufferCache.get(cacheKey);
      }
      const eng = this._wakeAudio();
      const ctx = eng?.ctx;
      if (!ctx || typeof ctx.decodeAudioData !== "function") return null;
      try {
        const decoded = await ctx.decodeAudioData(record.arrayBuffer.slice(0));
        if (decoded) {
          this._decodedBufferCache.set(cacheKey, decoded);
        }
        return decoded;
      } catch (_) {
        return null;
      }
    }

    async playCustomSample(ch, note, velocity = 100, durSec = null) {
      const channel = Number(ch);
      const isDrum = this._isDrumChannel(channel);
      const meta = this.getActiveSampleMeta(channel, isDrum ? Number(note) : null);
      if (!meta || !meta.arrayBuffer) return false;

      const eng = this._wakeAudio();
      const ctx = eng?.ctx;
      if (!ctx) return false;

      const audioBuf = await this._decodeRecordBuffer(meta.key, meta);
      if (!audioBuf) return false;

      const bufDur = Number(audioBuf.duration) || 0.25;
      const startRatio = Math.max(0, Math.min(0.95, Number(meta.startOffset) || 0));
      const endRatio = Math.max(startRatio + 0.02, Math.min(1, Number(meta.endOffset) ?? 1));
      const startSec = startRatio * bufDur;
      const endSec = endRatio * bufDur;
      const spanSec = Math.max(0.03, endSec - startSec);

      const rootNote = Number.isFinite(Number(meta.rootNote)) ? Number(meta.rootNote) : (isDrum ? Number(note) : 36);
      const pitchShift = Number(meta.pitchShift) || 0;
      const transposeSemis = (meta.transposeEnable !== false && !isDrum)
        ? (Number(note) - rootNote) + pitchShift
        : pitchShift;
      const rate = Math.max(0.25, Math.min(4.0, Math.pow(2, transposeSemis / 12)));

      const fx = this.getChannelFx(channel);
      const padMul = isDrum ? this.getDrumNoteVolume(note) : 1.0;
      const sampleGain = Number.isFinite(Number(meta.gain)) ? Number(meta.gain) : 0.9;
      const velNorm = Math.max(0.05, Math.min(1.5, ((Number(velocity) || 100) / 127) * sampleGain * padMul));

      const bpm = Number(this.sty?.tempo) || 128;
      const stepSec = 60 / bpm / 4;
      const requestedDur = durSec !== null ? Number(durSec) : (fx.cutTail ? stepSec * 0.45 : spanSec / rate);
      const effDur = fx.cutTail
        ? Math.min(0.14, Math.max(0.04, requestedDur))
        : (meta.loop ? Math.max(0.08, requestedDur) : Math.max(0.04, Math.min(spanSec / rate, requestedDur)));

      const now = ctx.currentTime;
      const fadeIn = Math.max(0.002, Math.min(effDur * 0.4, Number(meta.fadeIn) || Number(fx.attack) || 0.005));
      const fadeOut = Math.max(0.005, Math.min(effDur * 0.5, Number(meta.fadeOut) || Number(fx.release) || 0.02));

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
      gain.gain.linearRampToValueAtTime(Math.max(0.02, velNorm * 0.85), now + fadeIn);
      const releaseStart = Math.max(now + fadeIn + 0.01, now + effDur - fadeOut);
      gain.gain.setValueAtTime(Math.max(0.02, velNorm * 0.85), releaseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + effDur);

      const dest = eng._resolveBusDest
        ? eng._resolveBusDest(isDrum ? "drums" : (channel === 11 ? "accompaniment" : "lead"), ctx)
        : (eng.masterGain || ctx.destination);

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
        if (data.sectionBars && typeof data.sectionBars === "object") {
          this.sty.sectionBars = { ...data.sectionBars };
        }
        if (data.patterns) this.sty.patterns = JSON.parse(JSON.stringify(data.patterns));
        if (data.channelPrograms) this.sty.channelPrograms = { ...data.channelPrograms };
        if (data.channelBanks) this.sty.channelBanks = { ...data.channelBanks };
        if (data.channelRules) this.sty.channelRules = JSON.parse(JSON.stringify(data.channelRules));
      }

      if (data.channelFx && typeof data.channelFx === "object") {
        this.channelFx = JSON.parse(JSON.stringify(data.channelFx));
      }
      if (data.drumNoteVolumes && typeof data.drumNoteVolumes === "object") {
        this.drumNoteVolumes = { ...this.drumNoteVolumes, ...data.drumNoteVolumes };
      }
      if (Array.isArray(data.mutedChannels)) {
        this.mutedChannels = new Set(data.mutedChannels.map(Number));
      }
      if (Array.isArray(data.soloChannels)) {
        this.soloChannels = new Set(data.soloChannels.map(Number));
      }

      const restoredWavs = await this._restoreCustomSamplesFromSnapshot(data);
      const eng = this._getAudioEngine();

      if (eng) {
        if (typeof eng.setTempo === "function") eng.setTempo(this.sty.tempo);
        if (typeof eng.refreshStyle === "function") eng.refreshStyle(this.sty);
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
      if (!item || !item.styleData || !this.sty) return false;
      return this.applyImportedStyleSnapshot(item.styleData, item.label);
    }

    triggerLoadStyleFile() {
      const overlay = this._getOverlay();
      let input = overlay.querySelector("#scLoadStyleInput") || document.getElementById("scLoadStyleInput");

      if (!input) {
        input = document.createElement("input");
        input.type = "file";
        input.id = "scLoadStyleInput";
        input.accept = ".json,.sty,.bank,application/json";
        input.style.display = "none";
        document.body.appendChild(input);

        input.addEventListener("change", async (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) {
            await this.loadFromUploadedFile(file);
          }
          e.target.value = "";
        });
      }

      input.value = "";
      input.click();
    }

    async loadFromUploadedFile(file) {
      if (!file) return false;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object") {
          throw new Error("El archivo no contiene un JSON válido.");
        }

        if (parsed.kind === "psr-bank-v1" || Array.isArray(parsed.slots)) {
          return this.applyImportedBankSnapshot(parsed, parsed.bankName || file.name);
        }

        const stylePayload = parsed.styleData && typeof parsed.styleData === "object"
          ? parsed.styleData
          : parsed;

        return this.applyImportedStyleSnapshot(
          stylePayload,
          parsed.label || parsed.styleName || file.name
        );
      } catch (err) {
        this.statusMessage = `Error al cargar archivo: ${err?.message || err}`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
    }

    _buildStyleSnapshot() {
      let base;
      try {
        base = this.sty && typeof this.sty.exportSnapshot === "function"
          ? this.sty.exportSnapshot()
          : {
              styleName: this.sty?.styleName || "Estilo Sin Nombre",
              tempo: Number(this.sty?.tempo) || 128,
              timeSignature: this.sty?.timeSignature || "2/4",
              currentSection: this.sty?.currentSection || "MAIN A",
              currentChord: this.sty?.currentChord || "C",
              sectionBars: this.sty?.sectionBars ? { ...this.sty.sectionBars } : {},
              channelPrograms: this.sty?.channelPrograms ? { ...this.sty.channelPrograms } : {},
              channelBanks: this.sty?.channelBanks ? { ...this.sty.channelBanks } : {},
              channelEditConfig: this.sty?.channelEditConfig ? JSON.parse(JSON.stringify(this.sty.channelEditConfig)) : {},
              channelRules: this.sty?.channelRules ? JSON.parse(JSON.stringify(this.sty.channelRules)) : {},
              patterns: this.sty?.patterns ? JSON.parse(JSON.stringify(this.sty.patterns)) : {}
            };
      } catch (_) {
        base = {
          styleName: this.sty?.styleName || "Estilo Sin Nombre",
          tempo: Number(this.sty?.tempo) || 128,
          timeSignature: this.sty?.timeSignature || "2/4",
          currentSection: this.sty?.currentSection || "MAIN A",
          currentChord: this.sty?.currentChord || "C",
          sectionBars: {},
          channelPrograms: this.sty?.channelPrograms ? { ...this.sty.channelPrograms } : {},
          channelBanks: this.sty?.channelBanks ? { ...this.sty.channelBanks } : {},
          channelEditConfig: {},
          channelRules: {},
          patterns: {}
        };
      }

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
      const builtSlots = Array.isArray(slots) ? slots : [
        {
          slot: 1,
          label: currentStyle.styleName || "Slot 1",
          tempo: currentStyle.tempo || 128,
          section: currentStyle.currentSection || "MAIN A",
          chord: currentStyle.currentChord || "C",
          styleData: currentStyle
        }
      ];

      return {
        kind: "psr-bank-v1",
        bankName: bankName || `${currentStyle.styleName || "Estilo"} Bank`,
        tempo: currentStyle.tempo || 128,
        channelPrograms: currentStyle.channelPrograms ? { ...currentStyle.channelPrograms } : {},
        channelBanks: currentStyle.channelBanks ? { ...currentStyle.channelBanks } : {},
        channelFx: JSON.parse(JSON.stringify(this.channelFx)),
        drumNoteVolumes: { ...this.drumNoteVolumes },
        slots: builtSlots
      };
    }

    async saveBankBackup(bankName = null, slots = null) {
      this._persistNow();
      const bankData = this.exportBankSnapshot(bankName, slots);
      const nowMs = Date.now();
      const id = `bank_${nowMs}`;
      const record = {
        id,
        label: bankData.bankName,
        savedAt: new Date(nowMs).toLocaleString(),
        createdAt: nowMs,
        bankData
      };

      let savedIdb = false;
      let savedLocal = false;
      try {
        await idbPut(STORE_BANKS, record);
        savedIdb = true;
      } catch (_) {}

      try {
        const prevList = readSharedList(SHARED_BANKS_STORAGE_KEY).filter((b) => b.id !== id);
        savedLocal = Boolean(writeSharedList(SHARED_BANKS_STORAGE_KEY, [record, ...prevList].slice(0, 25)));
      } catch (_) {}

      await this.refreshSavedBanks();
      this.statusMessage = (savedIdb || savedLocal)
        ? `Bank "${record.label}" guardado.`
        : "Aviso al guardar Bank; usa ⬇ .BANK para descargar respaldo.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return record;
    }

    async loadSavedBankById(id) {
      await this.refreshSavedBanks();
      const found = this.savedBanks.find((b) => b.id === id);
      if (!found || !found.bankData) return false;
      return this.applyImportedBankSnapshot(found.bankData, found.label);
    }

    async applyImportedBankSnapshot(bankData, label = "") {
      if (!bankData) return false;

      if (bankData.channelFx && typeof bankData.channelFx === "object") {
        this.channelFx = JSON.parse(JSON.stringify(bankData.channelFx));
      }
      if (bankData.drumNoteVolumes && typeof bankData.drumNoteVolumes === "object") {
        this.drumNoteVolumes = { ...this.drumNoteVolumes, ...bankData.drumNoteVolumes };
      }
      if (this.sty) {
        if (bankData.channelPrograms) {
          this.sty.channelPrograms = { ...(this.sty.channelPrograms || {}), ...bankData.channelPrograms };
        }
        if (bankData.channelBanks) {
          this.sty.channelBanks = { ...(this.sty.channelBanks || {}), ...bankData.channelBanks };
        }
      }

      const firstSlot = Array.isArray(bankData.slots) ? bankData.slots.find((s) => s && s.styleData) : null;
      if (firstSlot && firstSlot.styleData && this.sty) {
        await this.applyImportedStyleSnapshot(firstSlot.styleData, label || bankData.bankName);
      } else {
        const eng = this._getAudioEngine();
        if (eng && typeof eng.applyBankSnapshot === "function") {
          eng.applyBankSnapshot(bankData);
        }
        this._syncAudioAudibilityAndFx();
        this._persistNow();
      }

      this.statusMessage = `Bank "${label || bankData.bankName || "Bank"}" aplicado.`;
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    _scheduleDownloadCleanup(url, a) {
      const timer = setTimeout(() => {
        this._downloadTimers.delete(timer);
        try { document.body.removeChild(a); } catch (_) {}
        URL.revokeObjectURL(url);
      }, 1500);
      this._downloadTimers.add(timer);
    }

    exportBankFile(bankName = null, slots = null) {
      this._persistNow();
      const data = this.exportBankSnapshot(bankName, slots);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = String(data.bankName || "banco").toLowerCase().replace(/[^a-z0-9-_]+/gi, "_");
      a.href = url;
      a.download = `${safeName}.bank.json`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      this._scheduleDownloadCleanup(url, a);
      this.statusMessage = `Bank descargado (${safeName}.bank.json).`;
      if (this.isOpen) this._preserveScrollRender();
    }

    _getSampleKey(ch = this.selectedChannel, section = null, padNote = null) {
      const sec = section || this.sty?.currentSection || "MAIN A";
      if (this._isDrumChannel(ch) && padNote !== null && padNote !== undefined) {
        return `${sec}::CH${ch}::PAD${Number(padNote)}`;
      }
      return `${sec}::CH${ch}`;
    }

    _getGlobalSampleKey(ch = this.selectedChannel, padNote = null) {
      if (this._isDrumChannel(ch) && padNote !== null && padNote !== undefined) {
        return `GLOBAL::CH${ch}::PAD${Number(padNote)}`;
      }
      return `GLOBAL::CH${ch}`;
    }

    getActiveSampleMeta(ch = this.selectedChannel, padNote = null) {
      const sec = this.sty?.currentSection || "MAIN A";
      const targetPad = this._isDrumChannel(ch)
        ? (padNote !== null && padNote !== undefined ? Number(padNote) : this.selectedDrumPadNote)
        : null;

      if (targetPad !== null) {
        const padSecKey = this._getSampleKey(ch, sec, targetPad);
        if (this.customSamples.has(padSecKey)) {
          return { key: padSecKey, scope: "section", isPadSpecific: true, padNote: targetPad, ...this.customSamples.get(padSecKey) };
        }
        const padGlobalKey = this._getGlobalSampleKey(ch, targetPad);
        if (this.customSamples.has(padGlobalKey)) {
          return { key: padGlobalKey, scope: "global", isPadSpecific: true, padNote: targetPad, ...this.customSamples.get(padGlobalKey) };
        }
      }

      const secKey = this._getSampleKey(ch, sec, null);
      if (this.customSamples.has(secKey)) {
        return { key: secKey, scope: "section", isPadSpecific: false, padNote: null, ...this.customSamples.get(secKey) };
      }
      const chKey = this._getGlobalSampleKey(ch, null);
      if (this.customSamples.has(chKey)) {
        return { key: chKey, scope: "global", isPadSpecific: false, padNote: null, ...this.customSamples.get(chKey) };
      }
      return null;
    }

    _syncSampleEditorFromMeta(meta) {
      if (!meta) {
        this.sampleRootNote = this._isDrumChannel() ? this.selectedDrumPadNote : 36;
        this.sampleGain = 0.9;
        this.samplePitchShift = 0;
        this.sampleLoop = false;
        this.sampleTransposeEnable = !this._isDrumChannel();
        this.sampleStartOffset = 0;
        this.sampleEndOffset = 1;
        this.sampleFadeIn = 0;
        this.sampleFadeOut = 0.02;
        this.sampleKeyMap = {};
        return;
      }
      this.sampleRootNote = Number.isFinite(meta.rootNote) ? meta.rootNote : (this._isDrumChannel() ? this.selectedDrumPadNote : 36);
      this.sampleGain = Number.isFinite(meta.gain) ? meta.gain : 0.9;
      this.samplePitchShift = Number.isFinite(meta.pitchShift) ? meta.pitchShift : 0;
      this.sampleLoop = Boolean(meta.loop);
      this.sampleTransposeEnable = meta.transposeEnable !== undefined ? Boolean(meta.transposeEnable) : !this._isDrumChannel();
      this.sampleStartOffset = Number.isFinite(meta.startOffset) ? meta.startOffset : 0;
      this.sampleEndOffset = Number.isFinite(meta.endOffset) ? meta.endOffset : 1;
      this.sampleFadeIn = Number.isFinite(meta.fadeIn) ? meta.fadeIn : 0;
      this.sampleFadeOut = Number.isFinite(meta.fadeOut) ? meta.fadeOut : 0.02;
      this.sampleKeyMap = meta.keyMap && typeof meta.keyMap === "object" ? { ...meta.keyMap } : {};
    }

    async _persistSampleMeta(key, meta) {
      try {
        const ch = Number.isFinite(Number(meta.channel)) ? Number(meta.channel) : this._extractChannelFromKey(key);
        const padNote = meta.padNote !== undefined && meta.padNote !== null
          ? Number(meta.padNote)
          : this._extractPadFromKey(key);
        const scope = meta.scope || (String(key).startsWith("GLOBAL::") ? "global" : "section");
        const section = meta.section || this._extractSectionFromKey(key);
        const program = Number.isFinite(Number(meta.program))
          ? Number(meta.program)
          : (ch !== null && this.sty?.channelPrograms?.[ch] !== undefined ? Number(this.sty.channelPrograms[ch]) : null);

        await idbPut(STORE_SAMPLES, {
          key,
          name: meta.name,
          arrayBuffer: meta.arrayBuffer,
          channel: ch,
          padNote,
          scope,
          section,
          program,
          rootNote: meta.rootNote,
          gain: meta.gain,
          pitchShift: meta.pitchShift,
          loop: Boolean(meta.loop),
          transposeEnable: meta.transposeEnable,
          startOffset: meta.startOffset,
          endOffset: meta.endOffset,
          fadeIn: meta.fadeIn,
          fadeOut: meta.fadeOut,
          keyMap: meta.keyMap || {},
          updatedAt: Date.now()
        });
      } catch (_) {}
    }

    async updateActiveSampleConfig(patch = {}, rerender = false) {
      const meta = this.getActiveSampleMeta(this.selectedChannel);
      if (!meta) return;
      const nextStart = patch.startOffset !== undefined
        ? Math.max(0, Math.min(0.95, Number(patch.startOffset) || 0))
        : (meta.startOffset ?? 0);
      const nextEnd = patch.endOffset !== undefined
        ? Math.max(nextStart + 0.02, Math.min(1, Number(patch.endOffset) ?? 1))
        : Math.max(nextStart + 0.02, meta.endOffset ?? 1);

      const ch = Number.isFinite(Number(meta.channel)) ? Number(meta.channel) : Number(this.selectedChannel);
      const program = this.sty?.channelPrograms?.[ch] !== undefined ? Number(this.sty.channelPrograms[ch]) : meta.program;

      const updated = {
        ...meta,
        channel: ch,
        program,
        rootNote: patch.rootNote !== undefined ? Math.max(0, Math.min(127, Number(patch.rootNote) || 36)) : (meta.rootNote ?? 36),
        gain: patch.gain !== undefined ? Math.max(0, Math.min(2, Number(patch.gain) || 0.9)) : (meta.gain ?? 0.9),
        pitchShift: patch.pitchShift !== undefined ? Math.max(-24, Math.min(24, Number(patch.pitchShift) || 0)) : (meta.pitchShift ?? 0),
        loop: patch.loop !== undefined ? Boolean(patch.loop) : Boolean(meta.loop),
        transposeEnable: patch.transposeEnable !== undefined ? Boolean(patch.transposeEnable) : (meta.transposeEnable !== undefined ? Boolean(meta.transposeEnable) : true),
        startOffset: nextStart,
        endOffset: nextEnd,
        fadeIn: patch.fadeIn !== undefined ? Math.max(0, Math.min(1, Number(patch.fadeIn) || 0)) : (meta.fadeIn ?? 0),
        fadeOut: patch.fadeOut !== undefined ? Math.max(0.005, Math.min(1, Number(patch.fadeOut) || 0.02)) : (meta.fadeOut ?? 0.02),
        keyMap: patch.keyMap !== undefined ? { ...patch.keyMap } : { ...(meta.keyMap || {}) }
      };
      this.customSamples.set(meta.key, updated);
      if (this.sty) {
        if (!this.sty.channelSamples) this.sty.channelSamples = {};
        this.sty.channelSamples[meta.key] = updated;
      }
      this._syncSampleEditorFromMeta(updated);
      await this._persistSampleMeta(meta.key, updated);
      this._persistNow();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    async _trimActiveSampleBuffer() {
      const meta = this.getActiveSampleMeta(this.selectedChannel);
      if (!meta || !meta.arrayBuffer) {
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
      this.statusMessage = `Corte guardado (${Math.round((meta.startOffset ?? 0) * 100)}% → ${Math.round((meta.endOffset ?? 1) * 100)}%).`;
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
      const id = `style_${nowMs}`;
      const styleSnapshot = this._buildStyleSnapshot();
      const wavCount = Object.keys(styleSnapshot.customSamples || {}).length;
      const loopCount = Object.values(styleSnapshot.customSamples || {}).filter((s) => Boolean(s.loop)).length;
      const record = {
        id,
        label: label || `${styleSnapshot.styleName} (${styleSnapshot.tempo} BPM)`,
        savedAt: new Date(nowMs).toLocaleString(),
        createdAt: nowMs,
        styleData: styleSnapshot
      };

      let savedIdb = false;
      let savedLocal = false;
      try {
        await idbPut(STORE_BACKUPS, record);
        savedIdb = true;
      } catch (_) {}

      try {
        const prevList = readSharedList(SHARED_STYLES_STORAGE_KEY).filter((s) => s.id !== id);
        savedLocal = Boolean(writeSharedList(SHARED_STYLES_STORAGE_KEY, [record, ...prevList].slice(0, 25)));
      } catch (_) {}

      await this.refreshSavedStyles();
      this.statusMessage = (savedIdb || savedLocal)
        ? `Guardado • ${wavCount} WAV, ${loopCount} loops: ${record.label}`
        : "Aviso al guardar en navegador; usa ⬇ .STY para descargar respaldo.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    open() {
      this.isOpen = true;
      this._wakeAudio();
      this._syncAudioAudibilityAndFx();
      if (this.sty && typeof this.sty.setCreatorFullScreen === "function") {
        this.sty.setCreatorFullScreen(true);
      }
      const overlay = this._getOverlay();
      if (overlay) {
        overlay.hidden = false;
        overlay.classList.add("open");
        overlay.style.touchAction = "manipulation";
        document.documentElement.classList.add("sc-modal-open");
        document.body.classList.add("sc-modal-open");
      }
      window.addEventListener("keydown", this._boundKeyDown);
      Promise.all([this.refreshSavedStyles(), this.refreshSavedBanks()]).then(() => {
        if (this.isOpen) this._preserveScrollRender();
      });
      this.render();
    }

    close() {
      this._persistNow();
      this.isOpen = false;
      this.isRecordingLive = false;
      window.removeEventListener("keydown", this._boundKeyDown);
      if (this.sty && typeof this.sty.setCreatorFullScreen === "function") {
        this.sty.setCreatorFullScreen(false);
      }
      const overlay = this._getOverlay();
      if (overlay) {
        overlay.classList.remove("open");
        overlay.hidden = true;
        overlay.innerHTML = "";
      }
      document.documentElement.classList.remove("sc-modal-open");
      document.body.classList.remove("sc-modal-open");
      this.onChange();
    }

    _handleKeyDown(e) {
      if (!this.isOpen) return;
      if (e.key === "Escape") {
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
      const overlay = this._getOverlay();
      overlay.querySelectorAll("[data-step-idx]").forEach((el) => {
        const idx = Number(el.getAttribute("data-step-idx"));
        el.classList.toggle("is-playhead", idx === this.activeStep);
      });
    }

    recordLiveMidiNote(midiNote, velocity = 100) {
      if (!this.isRecordingLive || !this.sty) return;
      const sec = this.sty.currentSection || "MAIN A";
      const rawStep = this.activeStep >= 0 ? this.activeStep : 0;
      const qStep = this._quantizeStepIndex(rawStep);
      const vel = Math.max(1, Math.min(127, Math.round(Number(velocity) || this.stepEditVel || 100)));
      const gateSteps = Number(this.stepEditGateSteps) || 1.45;

      if (typeof this.sty.recordLiveNote === "function") {
        this.sty.recordLiveNote(sec, this.selectedChannel, qStep, midiNote, vel, gateSteps);
      } else {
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
      const bars = this._getCurrentSectionBars(sec);
      const expectedLen = bars * 16;
      if (!this.sty.patterns[sec]) this.sty.patterns[sec] = {};
      if (!Array.isArray(this.sty.patterns[sec][ch])) {
        this.sty.patterns[sec][ch] = Array.from({ length: expectedLen }, () => []);
      } else if (this.sty.patterns[sec][ch].length < expectedLen) {
        const extra = Array.from({ length: expectedLen - this.sty.patterns[sec][ch].length }, () => []);
        this.sty.patterns[sec][ch] = this.sty.patterns[sec][ch].concat(extra);
      }
      return this.sty.patterns[sec][ch];
    }

    _playChannelPreviewNote(ch, rawNote, velocity = 100, gateSteps = 1) {
      const channel = Number(ch);
      if (!this.isChannelAudible(channel)) return;
      const eng = this._wakeAudio();

      const info = this._getChannelInfo(channel);
      const note = info.role === "drum"
        ? Number(rawNote)
        : Math.max(0, Math.min(127, Number(rawNote) + (this.getChannelOctave(channel) * 12)));

      const fx = this.getChannelFx(channel);
      const padMul = info.role === "drum" ? this.getDrumNoteVolume(note) : 1.0;
      const effVel = Math.max(1, Math.min(127, Math.round((Number(velocity) || 100) * (Number(fx.volume) || 1.0) * padMul)));
      const bpm = Number(this.sty?.tempo) || 128;
      const stepSec = 60 / bpm / 4;
      const durSec = fx.cutTail
        ? Math.max(0.05, stepSec * 0.45)
        : Math.max(0.12, (Number(gateSteps) || 1) * stepSec + (Number(fx.release) || 0) * 0.35);

      this.playCustomSample(channel, note, effVel, durSec).then((playedWav) => {
        if (playedWav || !eng || typeof eng.triggerChannelNote !== "function") return;
        const prog = this.sty?.channelPrograms?.[channel] ?? info.defaultProg;
        const bank = this.sty?.channelBanks?.[channel] ?? 0;
        const bus = info.role === "drum" ? "drums" : (channel === 11 ? "accompaniment" : "lead");
        const part = info.role === "drum" ? `ch${channel}` : `ch${channel}`;
        eng.triggerChannelNote({
          channel,
          note,
          velocity: effVel,
          durSec,
          prog,
          bank,
          part,
          bus,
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
      const program = this.sty?.channelPrograms?.[ch] !== undefined ? Number(this.sty.channelPrograms[ch]) : null;
      const key = scope === "global"
        ? this._getGlobalSampleKey(ch, padNote)
        : this._getSampleKey(ch, section, padNote);

      const arrayBuffer = await file.arrayBuffer();
      const eng = this._wakeAudio();
      const part = `ch${ch}`;
      if (eng && typeof eng.loadAudioBuffer === "function") {
        await eng.loadAudioBuffer(arrayBuffer.slice(0), 0, part, file.name, false, true);
      }

      const record = {
        name: file.name,
        arrayBuffer,
        channel: ch,
        padNote,
        scope,
        section,
        program,
        rootNote: isDrum ? padNote : (this.sampleRootNote ?? 36),
        gain: this.sampleGain ?? 0.9,
        pitchShift: this.samplePitchShift ?? 0,
        loop: Boolean(this.sampleLoop),
        transposeEnable: this.sampleTransposeEnable !== undefined ? Boolean(this.sampleTransposeEnable) : !isDrum,
        startOffset: this.sampleStartOffset ?? 0,
        endOffset: this.sampleEndOffset ?? 1,
        fadeIn: this.sampleFadeIn ?? 0,
        fadeOut: this.sampleFadeOut ?? 0.02,
        keyMap: { ...(this.sampleKeyMap || {}) }
      };

      this.customSamples.set(key, record);
      this._decodedBufferCache.delete(key);
      this._syncSampleEditorFromMeta(record);
      await this._persistSampleMeta(key, record);
      if (this.sty) {
        if (!this.sty.channelSamples) this.sty.channelSamples = {};
        this.sty.channelSamples[key] = record;
      }
      this._persistNow();
      this.statusMessage = `Audio cargado en CH${ch}: ${file.name}.`;
      this.onChange();
      this._preserveScrollRender();
    }

    async _removeSampleForCurrentChannel() {
      const meta = this.getActiveSampleMeta(this.selectedChannel);
      if (!meta) return;
      this.customSamples.delete(meta.key);
      this._decodedBufferCache.delete(meta.key);
      if (this.sty && this.sty.channelSamples) {
        delete this.sty.channelSamples[meta.key];
      }
      await idbDelete(STORE_SAMPLES, meta.key);
      this._syncSampleEditorFromMeta(null);
      this._persistNow();
      this.statusMessage = `Muestra eliminada (${meta.key}).`;
      this._preserveScrollRender();
    }

    _getInspectedData(stepsArr) {
      if (!this.selectedStepForInspect) return null;
      const list = Array.isArray(stepsArr[this.selectedStepForInspect.stepIdx])
        ? stepsArr[this.selectedStepForInspect.stepIdx]
        : [];
      const found = list.find((item) => parseEv(item).note === this.selectedStepForInspect.note);
      return found ? { stepIdx: this.selectedStepForInspect.stepIdx, ...parseEv(found) } : null;
    }

    _renderInspectorHtml(inspected) {
      if (!inspected) {
        return `<div class="sc-sample-status">Toca una nota activa para editar su vel/gate.</div>`;
      }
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
      const list = Array.isArray(stepsArr[stepIdx]) ? stepsArr[stepIdx] : [];
      const matched = list.find((item) => parseEv(item).note === note);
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
          const cStep = Number(c.getAttribute("data-step-idx"));
          const cNote = Number(c.getAttribute("data-note"));
          if (cStep !== inspected.stepIdx || cNote !== inspected.note) {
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
      if (statusEl) {
        statusEl.textContent = this.statusMessage;
      }

      const chBtn = overlay.querySelector(`.sc-channel-item[data-ch="${this.selectedChannel}"] .sc-ch-meta`);
      if (chBtn) {
        const hasSample = Boolean(this.getActiveSampleMeta(this.selectedChannel));
        const cnt = this._countChannelEvents(this.selectedChannel, sec);
        chBtn.textContent = `${hasSample ? "WAV " : ""}${cnt}n`;
      }
    }

    render() {
      if (!this.isOpen) return;
      const overlay = this._getOverlay();
      if (!this.sty) {
        overlay.innerHTML = `<div class="sc-window"><div class="sc-header"><h2>Style Creator</h2><button type="button" class="sc-btn" data-sc-action="close">✕ Cerrar</button></div><p class="sc-muted">Motor de estilos no inicializado.</p></div>`;
        return;
      }

      const winScrollX = window.scrollX || window.pageXOffset || 0;
      const winScrollY = window.scrollY || window.pageYOffset || 0;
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

      const startRatio = sampleMeta ? (Number.isFinite(sampleMeta.startOffset) ? sampleMeta.startOffset : 0) : this.sampleStartOffset;
      const endRatio = sampleMeta ? (Number.isFinite(sampleMeta.endOffset) ? sampleMeta.endOffset : 1) : this.sampleEndOffset;
      const startPct = Math.round(startRatio * 100);
      const endPct = Math.round(endRatio * 100);
      const fadeInVal = sampleMeta ? (Number.isFinite(sampleMeta.fadeIn) ? sampleMeta.fadeIn : 0) : this.sampleFadeIn;
      const fadeOutVal = sampleMeta ? (Number.isFinite(sampleMeta.fadeOut) ? sampleMeta.fadeOut : 0.02) : this.sampleFadeOut;

      const activePadObj = DRUM_PADS.find((p) => p.note === this.selectedDrumPadNote) || DRUM_PADS[0];
      const activePadVol = this.getDrumNoteVolume(activePadObj.note);
      const activePadVolPct = Math.round(activePadVol * 100);
      const barStart = this.selectedBar * 16;
      const barEnd = Math.min(totalSteps, barStart + 16);

      const noteRows = isDrum
        ? DRUM_PADS.map((p) => ({
            note: p.note,
            label: p.label,
            isBlack: false,
            isOctaveStart: false,
            toneSlug: "pad"
          }))
        : MELODIC_NOTES.slice().reverse().map((m) => {
            const semi = ((m.note % 12) + 12) % 12;
            const isBlack = BLACK_SEMIS.has(semi);
            const isOctaveStart = semi === 0;
            const toneSlug = NOTE_CLASS_SLUGS[semi] || "c";
            const baseName = midiToNoteLabel(m.note);
            return {
              note: m.note,
              isBlack,
              isOctaveStart,
              toneSlug,
              label: `${baseName} (${m.note})`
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
              <input type="text" id="scStyleNameInput" class="sc-input sc-style-name" value="${this._esc(this.sty.styleName || "Nuevo Estilo")}" />
              <label class="sc-inline-label">BPM
                <input type="number" id="scTempoInput" class="sc-input sc-tempo" min="40" max="280" value="${Number(this.sty.tempo) || 128}" />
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
                ${SECTIONS.map((s) => `
                  <button type="button" class="sc-chip ${s === sec ? "is-active" : ""}" data-sc-action="set-section" data-section="${s}">${s}</button>
                `).join("")}
              </div>

              <div class="sc-group">
                <span class="sc-label">COMPASES (${bars}C):</span>
                ${[1, 2, 3, 4, 8].map((b) => `
                  <button type="button" class="sc-chip ${b === bars ? "is-active" : ""}" data-sc-action="set-bars" data-bars="${b}">${b}C</button>
                `).join("")}
                <button type="button" class="sc-chip" data-sc-action="remove-bar-step" ${bars <= 1 ? "disabled" : ""}>−1C</button>
                <button type="button" class="sc-chip is-primary" data-sc-action="add-bar-step" ${bars >= 8 ? "disabled" : ""}>+1C</button>
                <span class="sc-label">ACTUAL:</span>
                ${Array.from({ length: bars }, (_, idx) => `
                  <button type="button" class="sc-chip ${idx === this.selectedBar ? "is-active" : ""}" data-sc-action="select-bar" data-bar="${idx}">C${idx + 1}</button>
                `).join("")}
              </div>

              <div class="sc-group">
                <span class="sc-label">ACORDE PRUEBA:</span>
                <select id="scPreviewChordSelect" class="sc-select">
                  ${LIVE_PREVIEW_CHORDS.map((c) => `
                    <option value="${c}" ${c === this.previewChord ? "selected" : ""}>${c}</option>
                  `).join("")}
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
                ${SECTIONS.map((s) => `
                  <button type="button" class="sc-chip ${s === sec ? "is-active" : ""}" data-sc-action="set-section" data-section="${s}">${s}</button>
                `).join("")}
                ${Array.from({ length: bars }, (_, idx) => `
                  <button type="button" class="sc-chip ${idx === this.selectedBar ? "is-active" : ""}" data-sc-action="select-bar" data-bar="${idx}">C${idx + 1}</button>
                `).join("")}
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
                    <label class="sc-v-fader">
                      <span data-fader-readout="scFxVol">Vol ${Math.round(fx.volume * 100)}%</span>
                      <input type="range" id="scFxVol" class="sc-v-slider" min="0" max="1.5" step="0.02" value="${fx.volume}" />
                    </label>
                    <label class="sc-v-fader">
                      <span data-fader-readout="scFxAttack">Atk ${Math.round(fx.attack * 1000)}ms</span>
                      <input type="range" id="scFxAttack" class="sc-v-slider" min="0" max="0.4" step="0.005" value="${fx.attack}" />
                    </label>
                    <label class="sc-v-fader">
                      <span data-fader-readout="scFxRelease">Rel ${Math.round(fx.release * 1000)}ms</span>
                      <input type="range" id="scFxRelease" class="sc-v-slider" min="0.01" max="1.2" step="0.01" value="${fx.release}" />
                    </label>
                    <label class="sc-v-fader">
                      <span data-fader-readout="scFxChorus">Cho ${Math.round(fx.chorus * 100)}%</span>
                      <input type="range" id="scFxChorus" class="sc-v-slider" min="0" max="1" step="0.02" value="${fx.chorus}" />
                    </label>
                    <label class="sc-v-fader">
                      <span data-fader-readout="scFxComp">Cmp ${Math.round(fx.comp * 100)}%</span>
                      <input type="range" id="scFxComp" class="sc-v-slider" min="0" max="1" step="0.02" value="${fx.comp}" />
                    </label>
                    <label class="sc-v-fader">
                      <span data-fader-readout="scFxEq">EQ ${fx.eq >= 0 ? `+${fx.eq}` : fx.eq}</span>
                      <input type="range" id="scFxEq" class="sc-v-slider" min="-12" max="12" step="1" value="${fx.eq}" />
                    </label>
                  </div>
                  <div class="sc-row-gap">
                    <button type="button" class="sc-btn sc-small" data-sc-action="reset-fx">Reset Faders</button>
                  </div>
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
                        return `
                          <label class="sc-v-fader">
                            <span data-drum-readout="${g.id}">${g.label.split("/")[0]} ${Math.round(avgVol * 100)}%</span>
                            <input type="range" class="sc-v-slider" min="0" max="1.5" step="0.02" value="${avgVol.toFixed(2)}" data-drum-group="${g.id}" />
                          </label>
                        `;
                      }).join("")}
                      <label class="sc-v-fader">
                        <span data-fader-readout="scDrumSingleVol">Pad ${activePadVolPct}%</span>
                        <input type="range" id="scDrumSingleVol" class="sc-v-slider" min="0" max="1.5" step="0.02" value="${activePadVol}" />
                      </label>
                    </div>
                  </div>
                ` : ""}
              ` : ""}

              <div class="sc-panel-title">SF2 / VOZ & ACCIONES (${chInfo.name})</div>
              <div class="sc-voice-box">
                <select id="scVoiceSelect" class="sc-select sc-full">
                  ${GM_VOICES.map((v) => `
                    <option value="${v.prog}" ${Number(currentProg) === v.prog ? "selected" : ""}>${v.name}</option>
                  `).join("")}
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
                  <label class="sc-inline-label">
                    <input type="checkbox" id="scRuleSlashBass" ${rule.followSlashBass ? "checked" : ""} /> Bajo Slash (C/E, G/B)
                  </label>
                  <label class="sc-inline-label">
                    <input type="checkbox" id="scRuleOctWindow" ${rule.keepOctaveWindow !== false ? "checked" : ""} /> Mantener Octava
                  </label>
                </div>
              </div>

              <div class="sc-panel-title">STEP EDIT • VELOCITY • GATE • CUANTIZAR</div>
              <div class="sc-voice-box">
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Vel (1-127)
                    <input type="number" id="scStepVel" class="sc-input sc-mini" min="1" max="127" value="${this.stepEditVel}" />
                  </label>
                  <label class="sc-inline-label">Gate (pasos)
                    <input type="number" id="scStepGate" class="sc-input sc-mini" min="0.25" max="16" step="0.25" value="${this.stepEditGateSteps}" />
                  </label>
                  <label class="sc-inline-label">Quantize
                    <select id="scQuantizeSelect" class="sc-select">
                      ${QUANTIZE_OPTIONS.map((q) => `
                        <option value="${q.value}" ${String(this.quantizeSteps) === q.value ? "selected" : ""}>${q.label}</option>
                      `).join("")}
                    </select>
                  </label>
                </div>
                <div id="scInspectorBox">
                  ${this._renderInspectorHtml(inspected)}
                </div>
              </div>

              <div class="sc-panel-title">${isDrum ? `MUESTRA WAV & VOLUMEN PAD (${activePadObj.label})` : "MUESTRA WAV POR CANAL"}</div>
              <div class="sc-sample-box">
                ${isDrum ? `
                  <label class="sc-inline-label">Instrumento / Pad:
                    <select id="scDrumPadSelect" class="sc-select sc-full">
                      ${DRUM_PADS.map((p) => {
                        const padSample = this.getActiveSampleMeta(this.selectedChannel, p.note);
                        const mark = padSample && padSample.isPadSpecific ? " [WAV]" : "";
                        const volMark = ` (${Math.round(this.getDrumNoteVolume(p.note) * 100)}%)`;
                        return `<option value="${p.note}" ${p.note === this.selectedDrumPadNote ? "selected" : ""}>${this._esc(p.label)}${mark}${volMark}</option>`;
                      }).join("")}
                    </select>
                  </label>
                  <div class="sc-sample-status" id="scPadVolSummary">
                    <strong>Volumen ${this._esc(activePadObj.label)}:</strong>
                    <strong id="scPadVolReadout">${activePadVolPct}%</strong>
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
                  ${sampleMeta ? `<button type="button" class="sc-btn sc-small" data-sc-action="preview-sample">▶ Probar</button>` : ""}
                  ${sampleMeta ? `<button type="button" class="sc-btn sc-small is-danger" data-sc-action="remove-sample">🗑 Quitar</button>` : ""}
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Alcance
                    <select id="scSampleScope" class="sc-select">
                      <option value="section" ${this.sampleAssignMode !== "global" ? "selected" : ""}>Solo ${sec}</option>
                      <option value="global" ${this.sampleAssignMode === "global" ? "selected" : ""}>Todo el estilo</option>
                    </select>
                  </label>
                  <label class="sc-inline-label">Raíz
                    <input type="number" id="scSampleRoot" class="sc-input sc-mini" min="0" max="127" value="${sampleMeta ? sampleMeta.rootNote : this.sampleRootNote}" />
                  </label>
                  <label class="sc-inline-label">Pitch
                    <input type="number" id="scSamplePitch" class="sc-input sc-mini" min="-24" max="24" value="${sampleMeta ? sampleMeta.pitchShift : this.samplePitchShift}" />
                  </label>
                  <label class="sc-inline-label">Gain
                    <input type="number" id="scSampleGain" class="sc-input sc-mini" min="0" max="2" step="0.05" value="${sampleMeta ? sampleMeta.gain : this.sampleGain}" />
                  </label>
                </div>
                <div class="sc-sample-status" id="scTrimSummary">
                  <strong>Corte WAV (${sampleMeta ? this._esc(sampleMeta.name) : "sin WAV"}):</strong>
                  Inicio <strong id="scTrimStartReadout">${startPct}%</strong> •
                  Fin <strong id="scTrimEndReadout">${endPct}%</strong>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Inicio %
                    <input type="range" id="scSampleStartRange" min="0" max="95" step="1" value="${startPct}" />
                    <input type="number" id="scSampleStart" class="sc-input sc-mini" min="0" max="95" step="1" value="${startPct}" />
                  </label>
                  <label class="sc-inline-label">Fin %
                    <input type="range" id="scSampleEndRange" min="5" max="100" step="1" value="${endPct}" />
                    <input type="number" id="scSampleEnd" class="sc-input sc-mini" min="5" max="100" step="1" value="${endPct}" />
                  </label>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">FadeIn(s)
                    <input type="number" id="scSampleFadeIn" class="sc-input sc-mini" min="0" max="1" step="0.01" value="${fadeInVal}" />
                  </label>
                  <label class="sc-inline-label">FadeOut(s)
                    <input type="number" id="scSampleFadeOut" class="sc-input sc-mini" min="0.005" max="1" step="0.01" value="${fadeOutVal}" />
                  </label>
                  <button type="button" class="sc-btn sc-small is-primary" data-sc-action="trim-wav-buffer">✂ Aplicar Corte</button>
                </div>
                <div class="sc-row-gap">
                  <label class="sc-inline-label">
                    <input type="checkbox" id="scSampleLoop" ${sampleMeta ? (sampleMeta.loop ? "checked" : "") : (this.sampleLoop ? "checked" : "")} /> Loop
                  </label>
                  <label class="sc-inline-label">
                    <input type="checkbox" id="scSampleTranspose" ${sampleMeta ? (sampleMeta.transposeEnable !== false ? "checked" : "") : (this.sampleTransposeEnable ? "checked" : "")} /> Transponer
                  </label>
                </div>
              </div>

              <div class="sc-panel-title">STYLES & BANKS GUARDADOS (${this.savedStyles.length}S / ${this.savedBanks.length}B)</div>
              <div class="sc-sample-box">
                <div class="sc-row-gap">
                  <button type="button" class="sc-btn sc-small is-primary" data-sc-action="save-backup">💾 Guardar Style</button>
                  <button type="button" class="sc-btn sc-small" data-sc-action="save-bank">🗂 Guardar Bank</button>
                  <button type="button" class="sc-btn sc-small" data-sc-action="load-file">📂 Cargar Archivo</button>
                </div>
                ${this.savedStyles.slice(0, 5).map((s) => `
                  <div class="sc-row-gap">
                    <button type="button" class="sc-btn sc-small" data-sc-action="load-shared-style" data-id="${this._esc(s.id)}">🎵 ${this._esc(s.label)}</button>
                  </div>
                `).join("")}
                ${this.savedBanks.slice(0, 5).map((b) => `
                  <div class="sc-row-gap">
                    <button type="button" class="sc-btn sc-small" data-sc-action="load-shared-bank" data-id="${this._esc(b.id)}">🗂 ${this._esc(b.label)}</button>
                  </div>
                `).join("")}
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
                  const beatNum = Math.floor(i / 4) + 1;
                  const subNum = (i % 4) + 1;
                  return `<div class="sc-ruler-cell ${stepIdx === this.activeStep ? "is-playhead" : ""}" data-step-idx="${stepIdx}">${beatNum}.${subNum}</div>`;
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
                      const list = Array.isArray(stepsArr[stepIdx]) ? stepsArr[stepIdx] : [];
                      const matched = list.find((item) => parseEv(item).note === row.note);
                      const ev = matched ? parseEv(matched) : null;
                      const active = Boolean(ev);
                      const isBeat = i % 4 === 0;
                      const isInspected = inspected && inspected.stepIdx === stepIdx && inspected.note === row.note;
                      return `
                        <button
                          type="button"
                          class="sc-step-cell ${active ? "is-active" : ""} ${isBeat ? "is-beat" : ""} ${stepIdx === this.activeStep ? "is-playhead" : ""} ${isInspected ? "is-inspected" : ""}"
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
      if (matrixScrollEl) {
        matrixScrollEl.style.touchAction = "pan-x pan-y";
      }
      overlay.querySelectorAll("button, .sc-chip, .sc-channel-item, .sc-ms-btn, .sc-btn").forEach((ctrl) => {
        ctrl.style.touchAction = "manipulation";
      });
      overlay.querySelectorAll(".sc-step-cell, .sc-note-label").forEach((cell) => {
        cell.style.touchAction = "none";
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
      if (nextMatrix) {
        nextMatrix.scrollTop = prevMatrixTop;
        nextMatrix.scrollLeft = prevMatrixLeft;
      }
      if (nextSidebar) {
        nextSidebar.scrollTop = prevSidebarTop;
      }
      if (nextWindow) {
        nextWindow.scrollTop = prevWindowTop;
      }
      if (winScrollX !== 0 || winScrollY !== 0) {
        try {
          window.scrollTo({ left: winScrollX, top: winScrollY, behavior: "instant" });
        } catch (_) {
          window.scrollTo(winScrollX, winScrollY);
        }
      }

      this._bindEvents(overlay, inspected);
    }

    _countChannelEvents(ch, sec) {
      const arr = this._getStepsArray(ch, sec);
      let count = 0;
      for (let i = 0; i < arr.length; i++) {
        if (Array.isArray(arr[i])) count += arr[i].length;
      }
      return count;
    }

    _bindInspectorInputs(overlay, inspected) {
      if (!inspected) return;
      const insVel = overlay.querySelector("#scInspectedVel");
      const insGate = overlay.querySelector("#scInspectedGate");
      const sec = this.sty?.currentSection || "MAIN A";

      if (insVel) {
        insVel.addEventListener("change", () => {
          const v = Math.max(1, Math.min(127, Math.round(Number(insVel.value) || 100)));
          if (typeof this.sty.updateStepEvent === "function") {
            this.sty.updateStepEvent(sec, this.selectedChannel, inspected.stepIdx, inspected.note, { vel: v });
          }
          this._persistNow();
          this.onChange();
          this._refreshSingleCellAndInspector(inspected.stepIdx, inspected.note);
        });
      }
      if (insGate) {
        insGate.addEventListener("change", () => {
          const g = Math.max(0.25, Math.min(16, Number(insGate.value) || 1.45));
          if (typeof this.sty.updateStepEvent === "function") {
            this.sty.updateStepEvent(sec, this.selectedChannel, inspected.stepIdx, inspected.note, { gateSteps: g });
          }
          this._persistNow();
          this.onChange();
          this._refreshSingleCellAndInspector(inspected.stepIdx, inspected.note);
        });
      }
    }

    _bindEvents(overlay, inspected) {
      const wavInput = overlay.querySelector("#scWavInput");

      overlay.querySelectorAll(".sc-step-cell, .sc-note-label").forEach((el) => {
        let startX = 0;
        let startY = 0;
        let moved = false;
        let pointerActive = false;
        let lastPointerTriggerAt = 0;

        const runTapAction = () => {
          this._wakeAudio();
          const action = el.getAttribute("data-sc-action");
          if (action === "toggle-step") {
            const rawStepIdx = Number(el.getAttribute("data-step-idx"));
            const stepIdx = this._quantizeStepIndex(rawStepIdx);
            const note = Number(el.getAttribute("data-note"));
            if (this._isDrumChannel(this.selectedChannel)) {
              this.selectedDrumPadNote = note;
            }
            const sec = this.sty.currentSection || "MAIN A";
            const beforeList = Array.isArray(this._getStepsArray(this.selectedChannel, sec)[stepIdx])
              ? this._getStepsArray(this.selectedChannel, sec)[stepIdx]
              : [];
            const wasActive = beforeList.some((item) => parseEv(item).note === note);

            if (wasActive && this.selectedStepForInspect && this.selectedStepForInspect.stepIdx === stepIdx && this.selectedStepForInspect.note === note) {
              this.sty.toggleStepNote(sec, this.selectedChannel, stepIdx, note);
              this.selectedStepForInspect = null;
              this.statusMessage = `${midiToNoteLabel(note)} (${note}) eliminada en paso ${stepIdx + 1}.`;
            } else if (wasActive) {
              this.selectedStepForInspect = { stepIdx, note };
              const curEv = parseEv(beforeList.find((item) => parseEv(item).note === note));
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
                const meta = this.getActiveSampleMeta(this.selectedChannel, note);
                this._syncSampleEditorFromMeta(meta);
              });
              this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
            } else {
              this.statusMessage = `Probando ${midiToNoteLabel(note)} (MIDI ${note}) en ${this._getChannelInfo(this.selectedChannel).name}.`;
              const statusEl = overlay.querySelector(".sc-status-text");
              if (statusEl) statusEl.textContent = this.statusMessage;
              this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
            }
          }
        };

        el.addEventListener("pointerdown", (e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          this._wakeAudio();
          pointerActive = true;
          startX = e.clientX;
          startY = e.clientY;
          moved = false;
          try {
            el.setPointerCapture(e.pointerId);
          } catch (_) {}
        });

        el.addEventListener("pointermove", (e) => {
          if (!pointerActive || moved) return;
          if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) {
            moved = true;
          }
        });

        const finishPointer = (e) => {
          if (!pointerActive) return;
          pointerActive = false;
          try {
            if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) {
              el.releasePointerCapture(e.pointerId);
            }
          } catch (_) {}
          if (moved) {
            moved = false;
            return;
          }
          lastPointerTriggerAt = performance.now();
          runTapAction();
        };

        el.addEventListener("pointerup", finishPointer);
        el.addEventListener("pointercancel", () => {
          pointerActive = false;
          moved = false;
        });

        el.addEventListener("click", (e) => {
          if (performance.now() - lastPointerTriggerAt < 300) {
            e.preventDefault();
            return;
          }
          if (moved) {
            moved = false;
            return;
          }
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
          if (action === "close") {
            this.close();
          } else if (action === "toggle-play") {
            this._handlePlayStopInsideCreator();
          } else if (action === "toggle-sections") {
            this._preserveScrollRender(() => { this.sectionsOpen = !this.sectionsOpen; });
          } else if (action === "toggle-faders") {
            this._preserveScrollRender(() => { this.fadersOpen = !this.fadersOpen; });
          } else if (action === "toggle-drum-mix") {
            this._preserveScrollRender(() => { this.drumMixOpen = !this.drumMixOpen; });
          } else if (action === "new-style") {
            this.createNewBlankStyle();
          } else if (action === "oct-down") {
            this.changeChannelOctave(this.selectedChannel, -1);
          } else if (action === "oct-up") {
            this.changeChannelOctave(this.selectedChannel, 1);
          } else if (action === "toggle-cut-tail") {
            const cur = this.getChannelFx(this.selectedChannel);
            this._preserveScrollRender(() => {
              this.setChannelFx(this.selectedChannel, { cutTail: !cur.cutTail }, false);
            });
          } else if (action === "reset-fx") {
            this._preserveScrollRender(() => {
              this.setChannelFx(this.selectedChannel, {
                volume: 1.0,
                attack: 0.005,
                release: 0.14,
                cutTail: false,
                chorus: 0.0,
                comp: 0.45,
                eq: 0
              }, false);
            });
          } else if (action === "pick-wav") {
            if (wavInput) {
              wavInput.value = "";
              wavInput.click();
            }
          } else if (action === "toggle-rec") {
            this.isRecordingLive = !this.isRecordingLive;
            this.statusMessage = this.isRecordingLive
              ? `REC LIVE activo (Quantize ${this.quantizeSteps}).`
              : "REC LIVE desactivado.";
            this._preserveScrollRender();
          } else if (action === "save-backup") {
            await this.saveStyleBackup();
          } else if (action === "save-bank") {
            await this.saveBankBackup();
          } else if (action === "load-file") {
            this.triggerLoadStyleFile();
          } else if (action === "export-sty") {
            this._exportSty();
          } else if (action === "export-bank") {
            this.exportBankFile();
          } else if (action === "load-shared-style") {
            const id = btn.getAttribute("data-id");
            if (id) await this.loadSavedStyleById(id);
          } else if (action === "load-shared-bank") {
            const id = btn.getAttribute("data-id");
            if (id) await this.loadSavedBankById(id);
          } else if (action === "set-section") {
            const targetSec = btn.getAttribute("data-section");
            const eng = this._getAudioEngine();
            if (targetSec && this.sty) {
              this.sty.setSection(targetSec, eng);
              this.selectedBar = 0;
              this.selectedStepForInspect = null;
              this._persistNow();
              this.statusMessage = `Sección cambiada a ${targetSec}.`;
              this.onChange();
              this._preserveScrollRender();
            }
          } else if (action === "set-bars") {
            const b = Number(btn.getAttribute("data-bars")) || 2;
            const applied = this._setCurrentSectionBars(b, this.sty.currentSection);
            this.selectedBar = 0;
            this._persistNow();
            this.statusMessage = `Longitud de ${this.sty.currentSection}: ${applied} compás(es).`;
            this.onChange();
            this._preserveScrollRender();
          } else if (action === "add-bar-step") {
            const curBars = this._getCurrentSectionBars(this.sty.currentSection);
            const nextBars = this._setCurrentSectionBars(curBars + 1, this.sty.currentSection);
            this.selectedBar = nextBars - 1;
            this._persistNow();
            this.statusMessage = `Compás agregado en ${this.sty.currentSection}: ${nextBars}C.`;
            this.onChange();
            this._preserveScrollRender();
          } else if (action === "remove-bar-step") {
            const curBars = this._getCurrentSectionBars(this.sty.currentSection);
            const nextBars = this._setCurrentSectionBars(curBars - 1, this.sty.currentSection);
            this._persistNow();
            this.statusMessage = `Longitud de ${this.sty.currentSection}: ${nextBars}C.`;
            this.onChange();
            this._preserveScrollRender();
          } else if (action === "select-bar") {
            this.selectedBar = Number(btn.getAttribute("data-bar")) || 0;
            this._preserveScrollRender();
          } else if (action === "select-channel") {
            this.selectedChannel = Number(btn.getAttribute("data-ch")) || 10;
            this.selectedStepForInspect = null;
            const meta = this.getActiveSampleMeta(this.selectedChannel);
            this._syncSampleEditorFromMeta(meta);
            this._preserveScrollRender();
          } else if (action === "toggle-mute") {
            this.toggleChannelMute(Number(btn.getAttribute("data-ch")));
          } else if (action === "toggle-solo") {
            this.toggleChannelSolo(Number(btn.getAttribute("data-ch")));
          } else if (action === "dup-bar1") {
            const sec = this.sty.currentSection || "MAIN A";
            if (typeof this.sty.duplicateBar1ToAll === "function") {
              this.sty.duplicateBar1ToAll(sec, this.selectedChannel);
              this._persistNow();
              this.statusMessage = `Compás 1 duplicado en ${sec}.`;
              this.onChange();
              this._preserveScrollRender();
            }
          } else if (action === "copy-ch") {
            if (typeof this.sty.copyChannel === "function") {
              this.sty.copyChannel(this.sty.currentSection, this.selectedChannel);
              this.statusMessage = `Canal CH${this.selectedChannel} copiado.`;
              this._preserveScrollRender();
            }
          } else if (action === "paste-ch") {
            if (typeof this.sty.pasteChannel === "function") {
              this.sty.pasteChannel(this.sty.currentSection, this.selectedChannel);
              this._persistNow();
              this.statusMessage = `Portapapeles pegado en CH${this.selectedChannel}.`;
              this.onChange();
              this._preserveScrollRender();
            }
          } else if (action === "clear-bar") {
            if (typeof this.sty.clearChannel === "function") {
              this.sty.clearChannel(this.sty.currentSection, this.selectedChannel, this.selectedBar);
              this.selectedStepForInspect = null;
              this._persistNow();
              this.statusMessage = `Compás ${this.selectedBar + 1} limpiado en CH${this.selectedChannel}.`;
              this.onChange();
              this._preserveScrollRender();
            }
          } else if (action === "preview-sample") {
            const meta = this.getActiveSampleMeta(this.selectedChannel);
            const previewNote = this._isDrumChannel(this.selectedChannel)
              ? this.selectedDrumPadNote
              : (meta?.rootNote ?? this.sampleRootNote);
            this._playChannelPreviewNote(this.selectedChannel, previewNote, this.stepEditVel, this.stepEditGateSteps);
          } else if (action === "remove-sample") {
            await this._removeSampleForCurrentChannel();
          } else if (action === "trim-wav-buffer") {
            await this._trimActiveSampleBuffer();
          }
        });
      });

      const bindRangeLive = (rangeEl, onLive, onCommit) => {
        if (!rangeEl) return;
        let dragging = false;
        rangeEl.addEventListener("pointerdown", (e) => {
          e.stopPropagation();
          dragging = true;
        });
        rangeEl.addEventListener("input", () => {
          if (typeof onLive === "function") onLive(rangeEl.value);
        });
        const commit = async () => {
          if (!dragging && document.activeElement !== rangeEl) return;
          dragging = false;
          if (typeof onCommit === "function") await onCommit(rangeEl.value);
        };
        rangeEl.addEventListener("change", commit);
        rangeEl.addEventListener("pointerup", commit);
        rangeEl.addEventListener("pointercancel", commit);
      };

      const formatFxReadout = (prop, numVal) => {
        if (prop === "volume") return `Vol ${Math.round(numVal * 100)}%`;
        if (prop === "attack") return `Atk ${Math.round(numVal * 1000)}ms`;
        if (prop === "release") return `Rel ${Math.round(numVal * 1000)}ms`;
        if (prop === "chorus") return `Cho ${Math.round(numVal * 100)}%`;
        if (prop === "comp") return `Cmp ${Math.round(numVal * 100)}%`;
        if (prop === "eq") return `EQ ${numVal >= 0 ? `+${Math.round(numVal)}` : Math.round(numVal)}`;
        return String(numVal);
      };

      const bindFxSlider = (selector, prop) => {
        const el = overlay.querySelector(selector);
        if (!el) return;
        const readoutEl = overlay.querySelector(`[data-fader-readout="${el.id}"]`);
        bindRangeLive(
          el,
          (rawVal) => {
            const numVal = Number(rawVal);
            if (readoutEl) readoutEl.textContent = formatFxReadout(prop, numVal);
            this.setChannelFx(this.selectedChannel, { [prop]: numVal }, false);
          },
          (rawVal) => {
            this.setChannelFx(this.selectedChannel, { [prop]: Number(rawVal) }, true);
          }
        );
      };

      bindFxSlider("#scFxVol", "volume");
      bindFxSlider("#scFxAttack", "attack");
      bindFxSlider("#scFxRelease", "release");
      bindFxSlider("#scFxChorus", "chorus");
      bindFxSlider("#scFxComp", "comp");
      bindFxSlider("#scFxEq", "eq");

      overlay.querySelectorAll("[data-drum-group]").forEach((slider) => {
        const grpId = slider.getAttribute("data-drum-group");
        const grp = DRUM_GROUPS.find((g) => g.id === grpId);
        const readoutEl = overlay.querySelector(`[data-drum-readout="${grpId}"]`);
        bindRangeLive(
          slider,
          (rawVal) => {
            const v = Number(rawVal);
            if (readoutEl && grp) readoutEl.textContent = `${grp.label.split("/")[0]} ${Math.round(v * 100)}%`;
            this.setDrumGroupVolume(grpId, v, false);
          },
          (rawVal) => {
            this.setDrumGroupVolume(grpId, Number(rawVal), true);
          }
        );
      });

      const drumSingleVol = overlay.querySelector("#scDrumSingleVol");
      if (drumSingleVol) {
        const readoutEl = overlay.querySelector(`[data-fader-readout="scDrumSingleVol"]`);
        bindRangeLive(
          drumSingleVol,
          (rawVal) => {
            const v = Number(rawVal);
            if (readoutEl) readoutEl.textContent = `Pad ${Math.round(v * 100)}%`;
            this.setDrumNoteVolume(this.selectedDrumPadNote, v, false);
          },
          (rawVal) => {
            this.setDrumNoteVolume(this.selectedDrumPadNote, Number(rawVal), true);
          }
        );
      }

      const padVolRange = overlay.querySelector("#scPadVolRange");
      const padVolNum = overlay.querySelector("#scPadVolNum");
      const padVolReadout = overlay.querySelector("#scPadVolReadout");
      if (padVolRange || padVolNum) {
        const clampPadPct = (val) => {
          const num = Number(val);
          if (!Number.isFinite(num)) return 100;
          return Math.max(0, Math.min(150, Math.round(num)));
        };
        const syncPadVol = (pct, syncInput = false) => {
          if (padVolReadout) padVolReadout.textContent = `${pct}%`;
          if (padVolRange && String(padVolRange.value) !== String(pct)) padVolRange.value = String(pct);
          if (padVolNum && syncInput && document.activeElement !== padVolNum) padVolNum.value = String(pct);
          this.setDrumNoteVolume(this.selectedDrumPadNote, pct / 100, false);
        };
        if (padVolRange) {
          padVolRange.addEventListener("input", () => syncPadVol(clampPadPct(padVolRange.value), true));
          padVolRange.addEventListener("change", () => syncPadVol(clampPadPct(padVolRange.value), true));
        }
        if (padVolNum) {
          padVolNum.addEventListener("input", () => {
            if (padVolNum.value !== "") syncPadVol(clampPadPct(padVolNum.value), false);
          });
          const commitPadNum = () => {
            const pct = clampPadPct(padVolNum.value);
            padVolNum.value = String(pct);
            syncPadVol(pct, false);
          };
          padVolNum.addEventListener("change", commitPadNum);
          padVolNum.addEventListener("blur", commitPadNum);
        }
      }

      const drumPadSel = overlay.querySelector("#scDrumPadSelect");
      if (drumPadSel) {
        drumPadSel.addEventListener("change", () => {
          this.selectedDrumPadNote = Number(drumPadSel.value) || 36;
          const meta = this.getActiveSampleMeta(this.selectedChannel, this.selectedDrumPadNote);
          this._syncSampleEditorFromMeta(meta);
          this._playChannelPreviewNote(this.selectedChannel, this.selectedDrumPadNote, this.stepEditVel, 1);
          this._preserveScrollRender();
        });
      }

      const nameInput = overlay.querySelector("#scStyleNameInput");
      if (nameInput) {
        nameInput.addEventListener("change", () => {
          this.sty.styleName = nameInput.value.trim() || "Estilo Sin Nombre";
          this._persistNow();
          this.onChange();
        });
      }

      const tempoInput = overlay.querySelector("#scTempoInput");
      if (tempoInput) {
        tempoInput.addEventListener("change", () => {
          const bpm = Math.max(40, Math.min(280, Number(tempoInput.value) || 128));
          this.sty.tempo = bpm;
          const eng = this._getAudioEngine();
          if (eng && typeof eng.setTempo === "function") eng.setTempo(bpm);
          this._persistNow();
          this.onChange();
          this._preserveScrollRender();
        });
      }

      const chordSelect = overlay.querySelector("#scPreviewChordSelect");
      if (chordSelect) {
        chordSelect.addEventListener("change", () => {
          this.previewChord = chordSelect.value || "C";
          if (this.sty && typeof this.sty.setChord === "function") {
            this.sty.setChord(this.previewChord);
          }
          this._persistNow();
          this.onChange();
          this._preserveScrollRender();
        });
      }

      const voiceSelect = overlay.querySelector("#scVoiceSelect");
      if (voiceSelect) {
        voiceSelect.addEventListener("change", () => {
          const prog = Number(voiceSelect.value) || 0;
          if (!this.sty.channelPrograms) this.sty.channelPrograms = {};
          this.sty.channelPrograms[this.selectedChannel] = prog;
          const eng = this._getAudioEngine();
          if (eng && typeof eng.setChannelProgram === "function") {
            eng.setChannelProgram(this.selectedChannel, prog, this.sty?.channelBanks?.[this.selectedChannel] ?? 0);
          }
          this._persistNow();
          this._playChannelPreviewNote(this.selectedChannel, 48, this.stepEditVel, this.stepEditGateSteps);
          this.onChange();
        });
      }

      const ntrSel = overlay.querySelector("#scRuleNtr");
      if (ntrSel) {
        ntrSel.addEventListener("change", () => {
          this._setChannelRuleSafe(this.selectedChannel, { ntr: ntrSel.value });
          this.statusMessage = `NTR de CH${this.selectedChannel} cambiado a ${ntrSel.value}.`;
          this.onChange();
          this._preserveScrollRender();
        });
      }

      const nttSel = overlay.querySelector("#scRuleNtt");
      if (nttSel) {
        nttSel.addEventListener("change", () => {
          this._setChannelRuleSafe(this.selectedChannel, { ntt: nttSel.value });
          this.statusMessage = `NTT de CH${this.selectedChannel} cambiado a ${nttSel.value}.`;
          this.onChange();
          this._preserveScrollRender();
        });
      }

      const slashCb = overlay.querySelector("#scRuleSlashBass");
      if (slashCb) {
        slashCb.addEventListener("change", () => {
          this._setChannelRuleSafe(this.selectedChannel, { followSlashBass: Boolean(slashCb.checked) });
          this.onChange();
        });
      }

      const octCb = overlay.querySelector("#scRuleOctWindow");
      if (octCb) {
        octCb.addEventListener("change", () => {
          this._setChannelRuleSafe(this.selectedChannel, { keepOctaveWindow: Boolean(octCb.checked) });
          this.onChange();
        });
      }

      const stepVelInp = overlay.querySelector("#scStepVel");
      if (stepVelInp) {
        stepVelInp.addEventListener("change", () => {
          this.stepEditVel = Math.max(1, Math.min(127, Math.round(Number(stepVelInp.value) || 100)));
        });
      }

      const stepGateInp = overlay.querySelector("#scStepGate");
      if (stepGateInp) {
        stepGateInp.addEventListener("change", () => {
          this.stepEditGateSteps = Math.max(0.25, Math.min(16, Number(stepGateInp.value) || 1.45));
        });
      }

      const quantizeSel = overlay.querySelector("#scQuantizeSelect");
      if (quantizeSel) {
        quantizeSel.addEventListener("change", () => {
          this.quantizeSteps = quantizeSel.value;
          const stepSize = getQuantizeStepSize(this.quantizeSteps);
          this.stepEditGateSteps = Math.max(1.25, Number((stepSize * 1.15).toFixed(2)));
          const gateEl = overlay.querySelector("#scStepGate");
          if (gateEl) gateEl.value = String(this.stepEditGateSteps);
          this.statusMessage = `Quantize ${this.quantizeSteps} • Gate ${this.stepEditGateSteps}.`;
          this._preserveScrollRender();
        });
      }

      this._bindInspectorInputs(overlay, inspected);

      if (wavInput) {
        wavInput.addEventListener("change", async (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) await this._handleSampleFileUpload(file);
        });
      }

      const scopeSelect = overlay.querySelector("#scSampleScope");
      if (scopeSelect) {
        scopeSelect.addEventListener("change", async () => {
          this.sampleAssignMode = scopeSelect.value === "global" ? "global" : "section";
          const activeMeta = this.getActiveSampleMeta(this.selectedChannel);
          if (activeMeta) {
            await this.updateActiveSampleConfig({
              scope: this.sampleAssignMode,
              section: this.sampleAssignMode === "global" ? null : (this.sty?.currentSection || "MAIN A")
            }, false);
          }
        });
      }

      const bindSampleNum = (selector, patchField, localField) => {
        const el = overlay.querySelector(selector);
        if (!el) return;
        el.addEventListener("change", async () => {
          const val = Number(el.value);
          this[localField] = val;
          await this.updateActiveSampleConfig({ [patchField]: val }, false);
        });
      };

      bindSampleNum("#scSampleRoot", "rootNote", "sampleRootNote");
      bindSampleNum("#scSamplePitch", "pitchShift", "samplePitchShift");
      bindSampleNum("#scSampleGain", "gain", "sampleGain");

      const bindPair = (rangeSel, numSel, patchField, localField) => {
        const rEl = overlay.querySelector(rangeSel);
        const nEl = overlay.querySelector(numSel);
        const readoutEl = overlay.querySelector(
          patchField === "startOffset" ? "#scTrimStartReadout" : "#scTrimEndReadout"
        );
        const clampPct = (val) => {
          const num = Number(val);
          if (!Number.isFinite(num)) return patchField === "startOffset" ? 0 : 100;
          return Math.max(0, Math.min(100, Math.round(num)));
        };
        const syncAll = (pct, syncInputValue = false) => {
          if (readoutEl) readoutEl.textContent = `${pct}%`;
          this[localField] = pct / 100;
          if (rEl && String(rEl.value) !== String(pct)) rEl.value = String(pct);
          if (nEl && syncInputValue && document.activeElement !== nEl) nEl.value = String(pct);
        };
        if (rEl) {
          rEl.addEventListener("input", () => syncAll(clampPct(rEl.value), true));
          rEl.addEventListener("change", async () => {
            const pct = clampPct(rEl.value);
            syncAll(pct, true);
            await this.updateActiveSampleConfig({ [patchField]: pct / 100 }, false);
          });
        }
        if (nEl) {
          nEl.addEventListener("change", async () => {
            const pct = clampPct(nEl.value);
            nEl.value = String(pct);
            syncAll(pct, false);
            await this.updateActiveSampleConfig({ [patchField]: pct / 100 }, false);
          });
        }
      };

      bindPair("#scSampleStartRange", "#scSampleStart", "startOffset", "sampleStartOffset");
      bindPair("#scSampleEndRange", "#scSampleEnd", "endOffset", "sampleEndOffset");
      bindSampleNum("#scSampleFadeIn", "fadeIn", "sampleFadeIn");
      bindSampleNum("#scSampleFadeOut", "fadeOut", "sampleFadeOut");

      const loopCb = overlay.querySelector("#scSampleLoop");
      if (loopCb) {
        loopCb.addEventListener("change", async () => {
          this.sampleLoop = Boolean(loopCb.checked);
          const activeMeta = this.getActiveSampleMeta(this.selectedChannel);
          if (activeMeta) {
            await this.updateActiveSampleConfig({ loop: this.sampleLoop }, true);
          }
        });
      }

      const transCb = overlay.querySelector("#scSampleTranspose");
      if (transCb) {
        transCb.addEventListener("change", async () => {
          this.sampleTransposeEnable = Boolean(transCb.checked);
          await this.updateActiveSampleConfig({ transposeEnable: this.sampleTransposeEnable }, false);
        });
      }
    }

    _exportSty(customSnapshot = null, customTitle = null) {
      this._persistNow();
      const data = customSnapshot || this._buildStyleSnapshot();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const rawTitle = customTitle || data.styleName || "estilo";
      const safeName = String(rawTitle).toLowerCase().replace(/[^a-z0-9-_]+/gi, "_");
      a.href = url;
      a.download = `${safeName}.sty.json`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      this._scheduleDownloadCleanup(url, a);
      this.statusMessage = `Respaldo descargado (${safeName}.sty.json).`;
      if (this.isOpen) this._preserveScrollRender();
    }

    _esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }
  }

  window.StyleCreatorApp = StyleCreatorApp;
})();
