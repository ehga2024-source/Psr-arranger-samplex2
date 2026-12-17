(function () {
  "use strict";

  const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const BLACK_PC = new Set([1, 3, 6, 8, 10]);

  const STYLE_TRACK_DEFS = [
    { ch: 10, label: "Drums",    role: "drum",   defaultProg: 0,  part: "drums", bus: "drums" },
    { ch: 9,  label: "Perc 2",   role: "drum",   defaultProg: 0,  part: "drums", bus: "drums" },
    { ch: 11, label: "Bass",     role: "bass",   defaultProg: 33, part: "ch11",  bus: "accompaniment" },
    { ch: 12, label: "Guitar",   role: "chord",  defaultProg: 25, part: "ch12",  bus: "accompaniment" },
    { ch: 13, label: "Chord 2",  role: "chord",  defaultProg: 0,  part: "ch13",  bus: "accompaniment" },
    { ch: 14, label: "Pad",      role: "pad",    defaultProg: 48, part: "ch14",  bus: "accompaniment" },
    { ch: 15, label: "Phrase 1", role: "phrase", defaultProg: 56, part: "ch15",  bus: "lead" },
    { ch: 16, label: "Phrase 2", role: "phrase", defaultProg: 21, part: "ch16",  bus: "lead" }
  ];

  const MEDIA_DB_NAME = "PSRWorkstationMediaDB";
  const MEDIA_DB_VERSION = 1;
  const MEDIA_STORE_FILES = "files";
  const MEDIA_STORE_BANKS = "banks";
  const SHARED_STYLES_KEY = "WorkstationSharedStyles_v1";
  const SHARED_BANKS_KEY = "WorkstationSharedBanks_v1";

  const RIGHT_VOICES = [
    { id: "grand_piano", prog: 0,  bank: 0, name: "Grand Piano (000)" },
    { id: "ep1",         prog: 4,  bank: 0, name: "Electric Piano 1 (004)" },
    { id: "accordion",   prog: 21, bank: 0, name: "Accordion (021)" },
    { id: "strings",     prog: 48, bank: 0, name: "Strings (048)" },
    { id: "trumpet",     prog: 56, bank: 0, name: "Trumpet (056)" },
    { id: "brass",       prog: 61, bank: 0, name: "Brass Section (061)" },
    { id: "sax_alto",    prog: 65, bank: 0, name: "Alto Sax (065)" },
    { id: "flute",       prog: 73, bank: 0, name: "Flute (073)" },
    { id: "lead_saw",    prog: 81, bank: 0, name: "Saw Lead (081)" },
    { id: "warm_pad",    prog: 89, bank: 0, name: "Warm Pad (089)" }
  ];

  const LEFT_VOICES = [
    { id: "finger_bass", prog: 33, bank: 0, name: "Finger Bass (033)" },
    { id: "pick_bass",   prog: 34, bank: 0, name: "Pick Bass (034)" },
    { id: "fretless",    prog: 35, bank: 0, name: "Fretless Bass (035)" },
    { id: "synth_bass",  prog: 38, bank: 0, name: "Synth Bass (038)" },
    { id: "pad_choir",   prog: 52, bank: 0, name: "Choir Aahs (052)" },
    { id: "acoustic_gt", prog: 25, bank: 0, name: "Steel Guitar (025)" }
  ];

  const STYLE_PRESETS = [
    {
      id: "polka_paraguaya",
      name: "Polka Paraguaya",
      tempo: 128,
      timeSignature: "6/8",
      chords: ["C", "G7", "C", "F", "G7", "C"]
    },
    {
      id: "guarania",
      name: "Guarania",
      tempo: 78,
      timeSignature: "6/8",
      chords: ["Am", "Dm", "E7", "Am", "F", "E7"]
    },
    {
      id: "cumbia",
      name: "Cumbia",
      tempo: 98,
      timeSignature: "4/4",
      chords: ["Dm", "G", "C", "Am"]
    },
    {
      id: "chamame",
      name: "Chamamé",
      tempo: 118,
      timeSignature: "6/8",
      chords: ["G", "D7", "G", "C", "D7", "G"]
    }
  ];

  function midiToName(midi) {
    const m = Math.max(0, Math.min(127, Number(midi) || 60));
    return `${NOTES[m % 12]}${Math.floor(m / 12) - 1}`;
  }

  function parseStepEvent(raw) {
    if (raw && typeof raw === "object") {
      return {
        note: Number(raw.note ?? 60),
        vel: Math.max(1, Math.min(127, Math.round(Number(raw.vel ?? raw.velocity ?? 100)))),
        gateSteps: Math.max(0.25, Math.min(32, Number(raw.gateSteps ?? raw.gate ?? 1) || 1))
      };
    }
    return { note: Number(raw), vel: 100, gateSteps: 1 };
  }

  function openMediaDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB no disponible"));
        return;
      }
      const req = indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(MEDIA_STORE_FILES)) {
          db.createObjectStore(MEDIA_STORE_FILES, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(MEDIA_STORE_BANKS)) {
          db.createObjectStore(MEDIA_STORE_BANKS, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo PSRWorkstationMediaDB"));
    });
  }

  async function mediaDbPut(storeName, value) {
    const db = await openMediaDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("Error guardando en PSRWorkstationMediaDB"));
    });
  }

  async function mediaDbGetAll(storeName) {
    const db = await openMediaDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error("Error leyendo PSRWorkstationMediaDB"));
    });
  }

  function readStorageList(key) {
    try {
      if (!window.localStorage) return [];
      const raw = window.localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function writeStorageList(key, list) {
    try {
      if (!window.localStorage) return false;
      window.localStorage.setItem(key, JSON.stringify((Array.isArray(list) ? list : []).slice(0, 25)));
      return true;
    } catch (_) {
      return false;
    }
  }

  class PSRWorkstationApp {
    constructor(opts = {}) {
      this.audio = opts.audio || (typeof window.AudioEngine === "function" ? new window.AudioEngine() : null);
      this.sty = opts.sty || null;

      this.isPlaying = false;
      this.isRecording = false;
      this.splitOn = true;
      this.acmpOn = true;
      this.syncStartOn = true;
      this.splitPoint = 54;

      this.rightVoice = RIGHT_VOICES[0];
      this.leftVoice = LEFT_VOICES[0];
      this.transpose = 0;
      this.octaveShift = 0;

      this.eqLow = 0;
      this.eqMid = 0;
      this.eqHigh = 0;

      this.activeNotes = new Set();
      this.heldKeys = new Set();
      this.keyEls = new Map();

      this.currentStep = 0;
      this.chordIndex = 0;
      this.progression = STYLE_PRESETS[0].chords.slice();
      this._stepTimer = null;
      this._fillTimer = null;

      this.bankName = "Polka Paraguaya Bank";
      this.bankSlots = Array.from({ length: 8 }, (_, i) => ({
        slot: i + 1,
        label: `Bank ${i + 1}`,
        tempo: 128,
        section: "MAIN A",
        chord: "C",
        styleData: null
      }));
      this.activeBankSlot = 0;
      this.savedBanks = [];

      this.styleCreator = null;
      this._initStyleCreator();
      this._initStyleDefaults();
      this._hydrateStoredMediaAndBanks();
    }

    _clearFillTimer() {
      if (this._fillTimer) {
        clearTimeout(this._fillTimer);
        this._fillTimer = null;
      }
    }

    _initStyleDefaults() {
      if (!this.sty) return;
      if (!this.sty.styleName) this.sty.styleName = STYLE_PRESETS[0].name;
      if (!this.sty.tempo) this.sty.tempo = STYLE_PRESETS[0].tempo;
      if (!this.sty.currentSection) this.sty.currentSection = "MAIN A";
      if (!this.sty.currentChord) this.sty.currentChord = this.progression[0] || "C";
      if (!this.sty.channelPrograms) this.sty.channelPrograms = {};
      STYLE_TRACK_DEFS.forEach((d) => {
        if (this.sty.channelPrograms[d.ch] === undefined) {
          this.sty.channelPrograms[d.ch] = d.defaultProg;
        }
        if (this.audio && typeof this.audio.setChannelProgram === "function") {
          this.audio.setChannelProgram(d.ch, this.sty.channelPrograms[d.ch], this.sty.channelBanks?.[d.ch] ?? 0);
        }
      });
      if (this.audio && typeof this.audio.setTempo === "function") {
        this.audio.setTempo(this.sty.tempo);
      }
    }

    _initStyleCreator() {
      if (typeof window.StyleCreatorApp !== "function") return;
      this.styleCreator = new window.StyleCreatorApp({
        sty: this.sty,
        audio: this.audio,
        isPlayingGetter: () => this.isPlaying,
        onTogglePlay: () => this.toggleStartStop(),
        onChange: () => {
          this._syncStyleFromCreator();
          this.updateDisplay();
        }
      });
    }

    _syncStyleFromCreator() {
      if (!this.sty || !this.audio) return;
      if (typeof this.audio.refreshStyle === "function") {
        this.audio.refreshStyle(this.sty);
      }
      if (this.styleCreator) {
        STYLE_TRACK_DEFS.forEach((d) => {
          const fx = this.styleCreator.getChannelFx(d.ch);
          const mute = !this.styleCreator.isChannelAudible(d.ch);
          if (typeof this.audio.setChannelFx === "function") {
            this.audio.setChannelFx(d.ch, { ...fx, mute });
          }
          if (d.role === "drum") {
            [36, 35, 38, 40, 37, 42, 44, 46, 45, 47, 50, 49, 57, 51, 39, 56].forEach((n) => {
              if (typeof this.audio.setDrumPadVolume === "function") {
                this.audio.setDrumPadVolume(n, this.styleCreator.getDrumNoteVolume(n));
              }
            });
          }
        });
      }
    }

    async _hydrateStoredMediaAndBanks() {
      try {
        const storedFiles = await mediaDbGetAll(MEDIA_STORE_FILES);
        for (const item of storedFiles) {
          if (!item || !item.arrayBuffer) continue;
          const lower = String(item.name || "").toLowerCase();
          if (lower.endsWith(".sf2") && this.audio && typeof this.audio.loadSf2File === "function") {
            const file = new File([item.arrayBuffer], item.name || "soundfont.sf2");
            await this.audio.loadSf2File(file, item.bank ?? 0, item.part ?? "*");
          } else if (this.audio && typeof this.audio.loadAudioFile === "function") {
            const file = new File([item.arrayBuffer], item.name || "sample.wav");
            await this.audio.loadAudioFile(file, item.bank ?? 0, item.part ?? "*", false);
          }
        }
      } catch (_) {}

      try {
        const dbBanks = await mediaDbGetAll(MEDIA_STORE_BANKS);
        const lsBanks = readStorageList(SHARED_BANKS_KEY);
        const map = new Map();
        [...lsBanks, ...dbBanks].forEach((b) => {
          if (b && b.id) map.set(b.id, b);
        });
        this.savedBanks = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      } catch (_) {
        this.savedBanks = readStorageList(SHARED_BANKS_KEY);
      }
    }

    init() {
      this._buildKeyboard();
      this._bindControls();
      this._bindGlobalEvents();
      this.updateDisplay();
    }

    _buildKeyboard() {
      const kbEl = document.getElementById("keyboard");
      if (!kbEl) return;
      kbEl.innerHTML = "";
      this.keyEls.clear();

      const startNote = 36;
      const endNote = 84;
      const whiteNotes = [];
      for (let m = startNote; m <= endNote; m++) {
        if (!BLACK_PC.has(m % 12)) whiteNotes.push(m);
      }

      const whiteWidth = 100 / whiteNotes.length;
      whiteNotes.forEach((m, idx) => {
        const key = document.createElement("button");
        key.type = "button";
        key.className = "key white-key";
        key.style.left = `${idx * whiteWidth}%`;
        key.style.width = `${whiteWidth}%`;
        key.dataset.note = String(m);
        key.title = `${midiToName(m)} (${m})`;
        if (m === this.splitPoint) key.classList.add("split-point");
        this._attachKeyPointerListeners(key, m);
        kbEl.appendChild(key);
        this.keyEls.set(m, key);
      });

      for (let m = startNote; m <= endNote; m++) {
        if (!BLACK_PC.has(m % 12)) continue;
        const prevWhiteIdx = whiteNotes.filter((w) => w < m).length - 1;
        if (prevWhiteIdx < 0) continue;
        const key = document.createElement("button");
        key.type = "button";
        key.className = "key black-key";
        key.style.left = `${(prevWhiteIdx + 0.68) * whiteWidth}%`;
        key.style.width = `${whiteWidth * 0.62}%`;
        key.dataset.note = String(m);
        key.title = `${midiToName(m)} (${m})`;
        if (m === this.splitPoint) key.classList.add("split-point");
        this._attachKeyPointerListeners(key, m);
        kbEl.appendChild(key);
        this.keyEls.set(m, key);
      }
    }

    _attachKeyPointerListeners(el, note) {
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (this.audio && typeof this.audio.ensureContext === "function") {
          this.audio.ensureContext();
        }
        el.setPointerCapture?.(e.pointerId);
        this.onKeyDown(note, 105);
      });
      const release = (e) => {
        e.preventDefault();
        this.onKeyUp(note);
      };
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
    }

    onKeyDown(rawNote, velocity = 105) {
      const shifted = Math.max(0, Math.min(127, Number(rawNote) + this.transpose + (this.octaveShift * 12)));
      if (this.activeNotes.has(shifted)) return;
      this.activeNotes.add(shifted);

      const keyEl = this.keyEls.get(Number(rawNote));
      if (keyEl) keyEl.classList.add("active");

      if (this.syncStartOn && !this.isPlaying) {
        this.toggleStartStop();
      }

      if (this.styleCreator && this.styleCreator.isOpen && this.styleCreator.isRecordingLive) {
        this.styleCreator.recordLiveMidiNote(shifted, velocity);
      }

      if (this.splitOn && shifted < this.splitPoint) {
        this._triggerLiveNote(shifted, velocity, this.leftVoice, "accompaniment", 2);
        if (this.acmpOn && this.sty && typeof this.sty.detectChordFromNotes === "function") {
          const detected = this.sty.detectChordFromNotes(Array.from(this.activeNotes));
          if (detected) {
            this.sty.setChord(detected, this.audio);
            this.updateDisplay();
          }
        }
      } else {
        this._triggerLiveNote(shifted, velocity, this.rightVoice, "lead", 1);
      }
    }

    onKeyUp(rawNote) {
      const shifted = Math.max(0, Math.min(127, Number(rawNote) + this.transpose + (this.octaveShift * 12)));
      this.activeNotes.delete(shifted);
      const keyEl = this.keyEls.get(Number(rawNote));
      if (keyEl) keyEl.classList.remove("active");
    }

    _triggerLiveNote(note, velocity, voiceCfg, bus, channel) {
      if (!this.audio || typeof this.audio.triggerChannelNote !== "function") return;
      this.audio.triggerChannelNote({
        channel,
        note,
        velocity,
        durSec: 0.42,
        prog: voiceCfg?.prog ?? 0,
        bank: voiceCfg?.bank ?? 0,
        part: bus === "accompaniment" ? "left" : "right",
        bus
      });
    }

    toggleStartStop() {
      if (this.isPlaying) {
        this._stopTransport();
      } else {
        this._startTransport();
      }
      this.updateDisplay();
    }

    _startTransport() {
      if (this.audio && typeof this.audio.ensureContext === "function") {
        this.audio.ensureContext();
      }
      this._clearFillTimer();
      if (this._stepTimer) {
        clearInterval(this._stepTimer);
        this._stepTimer = null;
      }

      this.isPlaying = true;
      this.currentStep = 0;
      const bpm = Number(this.sty?.tempo) || 128;
      const stepMs = Math.max(45, Math.round((60 / bpm / 4) * 1000));

      this._playStep(0);
      this._stepTimer = setInterval(() => {
        if (!this.isPlaying) return;
        this.currentStep = (this.currentStep + 1) % 32;
        if (this.currentStep % 16 === 0 && this.progression.length > 0 && this.acmpOn) {
          this.chordIndex = (this.chordIndex + 1) % this.progression.length;
          if (this.sty && typeof this.sty.setChord === "function") {
            this.sty.setChord(this.progression[this.chordIndex], this.audio);
          }
        }
        this._playStep(this.currentStep);
      }, stepMs);
    }

    _stopTransport() {
      this.isPlaying = false;
      this._clearFillTimer();
      if (this._stepTimer) {
        clearInterval(this._stepTimer);
        this._stepTimer = null;
      }
      this.currentStep = 0;
      if (this.styleCreator && typeof this.styleCreator.setActiveStep === "function") {
        this.styleCreator.setActiveStep(-1);
      }
    }

    _playStep(stepIdx) {
      if (this.styleCreator && typeof this.styleCreator.setActiveStep === "function") {
        this.styleCreator.setActiveStep(stepIdx);
      }
      if (!this.sty || !this.sty.patterns) return;
      const sec = this.sty.currentSection || "MAIN A";
      const secPatterns = this.sty.patterns[sec];
      if (!secPatterns) return;

      const bpm = Number(this.sty.tempo) || 128;
      const stepSec = 60 / bpm / 4;

      STYLE_TRACK_DEFS.forEach((track) => {
        if (!this.acmpOn && track.role !== "drum") return;
        if (this.styleCreator && typeof this.styleCreator.isChannelAudible === "function") {
          if (!this.styleCreator.isChannelAudible(track.ch)) return;
        }
        const arr = secPatterns[track.ch];
        if (!Array.isArray(arr) || !arr.length) return;
        const stepEvents = arr[stepIdx % arr.length];
        if (!Array.isArray(stepEvents) || !stepEvents.length) return;

        stepEvents.forEach((rawEv) => {
          const ev = parseStepEvent(rawEv);
          this._triggerStyleChannelNote(track, ev, stepSec);
        });
      });
    }

    _triggerStyleChannelNote(track, ev, stepSec) {
      if (!this.audio || typeof this.audio.triggerChannelNote !== "function") return;
      const ch = Number(track.ch);
      const oct = this.styleCreator && typeof this.styleCreator.getChannelOctave === "function"
        ? Number(this.styleCreator.getChannelOctave(ch)) || 0
        : 0;
      const note = track.role === "drum"
        ? ev.note
        : Math.max(0, Math.min(127, ev.note + (oct * 12)));

      const prog = this.sty?.channelPrograms?.[ch] ?? track.defaultProg;
      const bank = this.sty?.channelBanks?.[ch] ?? 0;
      const durSec = Math.max(0.06, ev.gateSteps * stepSec);

      this.audio.triggerChannelNote({
        channel: ch,
        note,
        velocity: ev.vel,
        durSec,
        prog,
        bank,
        part: track.part,
        bus: track.bus
      });
    }

    triggerSection(sectionName) {
      if (!sectionName || !this.sty) return;
      this._clearFillTimer();

      if (sectionName === "FILL A" && this.sty.currentSection !== "FILL A") {
        const returnSec = this.sty.currentSection || "MAIN A";
        this.sty.setSection("FILL A", this.audio);
        this.updateDisplay();
        const bpm = Number(this.sty.tempo) || 128;
        const barMs = Math.max(400, Math.round((60 / bpm) * 4 * 1000));
        this._fillTimer = setTimeout(() => {
          this._fillTimer = null;
          if (this.sty && this.sty.currentSection === "FILL A") {
            this.sty.setSection(returnSec, this.audio);
            this.updateDisplay();
          }
        }, barMs);
        return;
      }

      this.sty.setSection(sectionName, this.audio);
      this.updateDisplay();
    }

    _applyEqToEngine() {
      if (!this.audio) return;
      if (typeof this.audio.setEq === "function") {
        this.audio.setEq(11, this.eqLow);
        this.audio.setEq(12, this.eqMid);
        this.audio.setEq(15, this.eqHigh);
      }
    }

    async _handleMediaUpload(fileList) {
      if (!fileList || !fileList.length) return;
      for (const file of Array.from(fileList)) {
        const buf = await file.arrayBuffer();
        const lower = String(file.name || "").toLowerCase();
        if (lower.endsWith(".sf2") && this.audio && typeof this.audio.loadSf2File === "function") {
          await this.audio.loadSf2File(file, 0, "*");
        } else if (this.audio && typeof this.audio.loadAudioFile === "function") {
          await this.audio.loadAudioFile(file, 0, "*", false);
        }
        try {
          await mediaDbPut(MEDIA_STORE_FILES, {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            arrayBuffer: buf,
            savedAt: Date.now()
          });
        } catch (_) {}
      }
      this.updateDisplay();
    }

    async saveBankSnapshot(customName = null) {
      const name = (customName || this.bankName || "Workstation Bank").trim();
      this.bankName = name;
      const snapshot = {
        kind: "psr-bank-v1",
        bankName: name,
        tempo: Number(this.sty?.tempo) || 128,
        channelPrograms: this.sty?.channelPrograms ? { ...this.sty.channelPrograms } : {},
        channelBanks: this.sty?.channelBanks ? { ...this.sty.channelBanks } : {},
        channelFx: this.styleCreator ? JSON.parse(JSON.stringify(this.styleCreator.channelFx)) : {},
        drumNoteVolumes: this.styleCreator ? { ...this.styleCreator.drumNoteVolumes } : {},
        slots: this.bankSlots.map((s) => ({ ...s }))
      };

      const nowMs = Date.now();
      const record = {
        id: `bank_${nowMs}`,
        label: name,
        createdAt: nowMs,
        bankData: snapshot
      };

      try { await mediaDbPut(MEDIA_STORE_BANKS, record); } catch (_) {}
      const prev = readStorageList(SHARED_BANKS_KEY).filter((b) => b.id !== record.id);
      writeStorageList(SHARED_BANKS_KEY, [record, ...prev]);
      this.savedBanks = [record, ...this.savedBanks];
      this.updateDisplay();
    }

    async applyBankSnapshot(bankData) {
      if (!bankData || typeof bankData !== "object") return;
      if (bankData.bankName) this.bankName = String(bankData.bankName);
      if (bankData.tempo && this.sty) this.sty.tempo = Number(bankData.tempo) || this.sty.tempo;
      if (bankData.channelPrograms && this.sty) {
        this.sty.channelPrograms = { ...(this.sty.channelPrograms || {}), ...bankData.channelPrograms };
      }
      if (bankData.channelBanks && this.sty) {
        this.sty.channelBanks = { ...(this.sty.channelBanks || {}), ...bankData.channelBanks };
      }
      if (Array.isArray(bankData.slots)) {
        bankData.slots.forEach((s, idx) => {
          if (idx < this.bankSlots.length && s) {
            this.bankSlots[idx] = { ...this.bankSlots[idx], ...s };
          }
        });
      }
      if (this.audio && typeof this.audio.applyBankSnapshot === "function") {
        this.audio.applyBankSnapshot(bankData);
      }
      this._syncStyleFromCreator();
      this.updateDisplay();
    }

    _bindControls() {
      const bindBtn = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("click", fn);
      };

      bindBtn("startStopBtn", () => this.toggleStartStop());
      bindBtn("syncStartBtn", () => {
        this.syncStartOn = !this.syncStartOn;
        this.updateDisplay();
      });
      bindBtn("acmpBtn", () => {
        this.acmpOn = !this.acmpOn;
        this.updateDisplay();
      });
      bindBtn("splitBtn", () => {
        this.splitOn = !this.splitOn;
        this.updateDisplay();
      });
      bindBtn("openStyleCreatorBtn", () => {
        if (this.styleCreator && typeof this.styleCreator.open === "function") {
          this.styleCreator.open();
        }
      });
      bindBtn("saveBankBtn", () => {
        this.saveBankSnapshot();
      });

      const masterVolEl = document.getElementById("masterVol");
      if (masterVolEl) {
        masterVolEl.addEventListener("input", () => {
          if (this.audio && typeof this.audio.setMasterVolume === "function") {
            this.audio.setMasterVolume(Number(masterVolEl.value));
          }
        });
      }

      const tempoEl = document.getElementById("tempoInput");
      if (tempoEl) {
        tempoEl.addEventListener("change", () => {
          const bpm = Math.max(40, Math.min(280, Number(tempoEl.value) || 128));
          if (this.sty) this.sty.tempo = bpm;
          if (this.audio && typeof this.audio.setTempo === "function") this.audio.setTempo(bpm);
          if (this.isPlaying) this._startTransport();
          this.updateDisplay();
        });
      }

      const rightVoiceEl = document.getElementById("rightVoiceSelect");
      if (rightVoiceEl) {
        rightVoiceEl.addEventListener("change", () => {
          const found = RIGHT_VOICES.find((v) => v.id === rightVoiceEl.value);
          if (found) this.rightVoice = found;
          this.updateDisplay();
        });
      }

      const leftVoiceEl = document.getElementById("leftVoiceSelect");
      if (leftVoiceEl) {
        leftVoiceEl.addEventListener("change", () => {
          const found = LEFT_VOICES.find((v) => v.id === leftVoiceEl.value);
          if (found) this.leftVoice = found;
          this.updateDisplay();
        });
      }

      const stylePresetEl = document.getElementById("stylePresetSelect");
      if (stylePresetEl) {
        stylePresetEl.addEventListener("change", () => {
          const preset = STYLE_PRESETS.find((p) => p.id === stylePresetEl.value);
          if (!preset || !this.sty) return;
          this.sty.styleName = preset.name;
          this.sty.tempo = preset.tempo;
          this.progression = preset.chords.slice();
          this.chordIndex = 0;
          if (typeof this.sty.setChord === "function") {
            this.sty.setChord(this.progression[0], this.audio);
          }
          if (this.audio && typeof this.audio.setTempo === "function") {
            this.audio.setTempo(preset.tempo);
          }
          if (this.isPlaying) this._startTransport();
          this.updateDisplay();
        });
      }

      document.querySelectorAll("[data-section]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.triggerSection(btn.getAttribute("data-section"));
        });
      });

      const eqLowEl = document.getElementById("eqLow");
      const eqMidEl = document.getElementById("eqMid");
      const eqHighEl = document.getElementById("eqHigh");
      if (eqLowEl) {
        eqLowEl.addEventListener("input", () => {
          this.eqLow = Number(eqLowEl.value) || 0;
          this._applyEqToEngine();
        });
      }
      if (eqMidEl) {
        eqMidEl.addEventListener("input", () => {
          this.eqMid = Number(eqMidEl.value) || 0;
          this._applyEqToEngine();
        });
      }
      if (eqHighEl) {
        eqHighEl.addEventListener("input", () => {
          this.eqHigh = Number(eqHighEl.value) || 0;
          this._applyEqToEngine();
        });
      }

      const mediaInput = document.getElementById("mediaFileInput");
      if (mediaInput) {
        mediaInput.addEventListener("change", async (e) => {
          if (e.target.files && e.target.files.length) {
            await this._handleMediaUpload(e.target.files);
            e.target.value = "";
          }
        });
      }
    }

    _bindGlobalEvents() {
      const keyMap = {
        a: 60, w: 61, s: 62, e: 63, d: 64, f: 65,
        t: 66, g: 67, y: 68, h: 69, u: 70, j: 71, k: 72
      };

      window.addEventListener("keydown", (e) => {
        if (this.styleCreator && this.styleCreator.isOpen) return;
        const tag = (e.target?.tagName || "").toLowerCase();
        if (tag === "input" || tag === "select" || tag === "textarea") return;
        const k = String(e.key || "").toLowerCase();
        if (k in keyMap && !this.heldKeys.has(k)) {
          this.heldKeys.add(k);
          this.onKeyDown(keyMap[k], 105);
        }
      });

      window.addEventListener("keyup", (e) => {
        const k = String(e.key || "").toLowerCase();
        if (k in keyMap && this.heldKeys.has(k)) {
          this.heldKeys.delete(k);
          this.onKeyUp(keyMap[k]);
        }
      });
    }

    updateDisplay() {
      const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
      };
      setText("styleNameDisplay", this.sty?.styleName || "Polka Paraguaya");
      setText("sectionDisplay", this.sty?.currentSection || "MAIN A");
      setText("chordDisplay", this.sty?.currentChord || "C");
      setText("tempoDisplay", String(Number(this.sty?.tempo) || 128));
      setText("rightVoiceDisplay", this.rightVoice?.name || "Grand Piano");
      setText("leftVoiceDisplay", this.leftVoice?.name || "Finger Bass");

      const startBtn = document.getElementById("startStopBtn");
      if (startBtn) {
        startBtn.textContent = this.isPlaying ? "■ STOP" : "▶ START";
        startBtn.classList.toggle("is-active", this.isPlaying);
      }

      document.querySelectorAll("[data-section]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.getAttribute("data-section") === (this.sty?.currentSection || "MAIN A"));
      });
    }
  }

  window.PSRWorkstationApp = PSRWorkstationApp;
})();
