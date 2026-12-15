(function () {
  "use strict";

  const SAMPLE_LIBRARY = [
    {
      id: "kick_punch",
      name: "Kick Punch",
      channel: 10,
      midiNote: 36,
      category: "Drums",
      gain: 0.95
    },
    {
      id: "snare_tight",
      name: "Snare Tight",
      channel: 10,
      midiNote: 38,
      category: "Drums",
      gain: 0.85
    },
    {
      id: "hat_closed",
      name: "Closed Hi-Hat",
      channel: 10,
      midiNote: 42,
      category: "Drums",
      gain: 0.65
    },
    {
      id: "bass_finger_c2",
      name: "Finger Bass C2",
      channel: 11,
      midiNote: 36,
      category: "Bass",
      gain: 0.9
    },
    {
      id: "chord_acmp_c4",
      name: "Acmp Chord C4",
      channel: 12,
      midiNote: 60,
      category: "Acmp",
      gain: 0.8
    }
  ];

  const SUPPORTED_EXTS = [".sf2", ".wav", ".mp3", ".ogg"];

  function getFileExtension(fileName = "") {
    const idx = String(fileName).toLowerCase().lastIndexOf(".");
    return idx >= 0 ? String(fileName).toLowerCase().slice(idx) : "";
  }

  function createDefaultKorgEdit(rootNote = 60, duration = 1, gainScale = 0.85) {
    const dur = Math.max(0.05, Number(duration) || 1);
    return {
      rootNote: Number.isFinite(Number(rootNote)) ? Number(rootNote) : 60,
      fineTuneCents: 0,
      startSec: 0,
      endSec: dur,
      loop: false,
      loopStartSec: 0,
      loopEndSec: dur,
      attackSec: 0.008,
      decaySec: 0.12,
      sustainLevel: 0.8,
      releaseSec: 0.14,
      cutoffHz: 6500,
      resonanceQ: 1.0,
      gainScale: Math.max(0.05, Math.min(1.5, Number(gainScale) || 0.85))
    };
  }

  class SampleSupport {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.samples = SAMPLE_LIBRARY.slice();
      this.customBuffers = new Map();
      this.sampleEdits = new Map();
      this.assetRegistry = new Map();
      this.otsConfig = {
        r1: { fileName: null, format: null, bank: 0, program: null, meta: null, edit: null },
        r2: { fileName: null, format: null, bank: 0, program: null, meta: null, edit: null },
        left: { fileName: null, format: null, bank: 0, program: null, meta: null, edit: null }
      };
    }

    isSupportedFormat(fileName) {
      return SUPPORTED_EXTS.includes(getFileExtension(fileName));
    }

    listSamples(channel = null) {
      if (channel === null || channel === undefined) {
        return this.samples.slice();
      }
      const ch = Number(channel);
      return this.samples.filter((s) => Number(s.channel) === ch);
    }

    _upsertSampleEntry(entry) {
      if (!entry || !entry.id) return;
      const idx = this.samples.findIndex((s) => s.id === entry.id || s.name === entry.name);
      if (idx >= 0) {
        this.samples[idx] = { ...this.samples[idx], ...entry };
      } else {
        this.samples.push(entry);
      }
    }

    getSampleEdit(key, fallbackRoot = 60, duration = 1) {
      const k = String(key || "");
      const buf = this.customBuffers.get(k);
      const effDur = buf ? Number(buf.duration) || duration : duration;
      if (!this.sampleEdits.has(k)) {
        this.sampleEdits.set(k, createDefaultKorgEdit(fallbackRoot, effDur, 0.85));
      }
      const cur = this.sampleEdits.get(k);
      if (cur.endSec === null || cur.endSec === undefined) cur.endSec = effDur;
      if (cur.loopEndSec === null || cur.loopEndSec === undefined) cur.loopEndSec = effDur;
      return cur;
    }

    setSampleEdit(key, patch = {}) {
      const k = String(key || "");
      const current = this.getSampleEdit(k);
      const next = { ...current, ...patch };
      this.sampleEdits.set(k, next);

      ["r1", "r2", "left"].forEach((part) => {
        const cfg = this.otsConfig[part];
        if (!cfg) return;
        if (k === `ots_${part}` || (cfg.fileName && cfg.fileName === k)) {
          cfg.edit = { ...next };
          if (cfg.fileName && this.assetRegistry.has(cfg.fileName)) {
            const reg = this.assetRegistry.get(cfg.fileName);
            this.assetRegistry.set(cfg.fileName, { ...reg, edit: { ...next } });
          }
        }
      });

      return next;
    }

    async registerAudioFile(id, file) {
      if (!id || !file) return false;
      const ext = getFileExtension(file.name);
      if (!SUPPORTED_EXTS.includes(ext)) return false;

      if (ext === ".sf2") {
        const res = await this.registerAssetForOtsPart("r1", file, 0);
        return Boolean(res && res.ok);
      }

      const ctx = this.audio && typeof this.audio.ensureContext === "function"
        ? this.audio.ensureContext()
        : null;
      if (!ctx || typeof ctx.decodeAudioData !== "function") return false;

      try {
        const arrBuf = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrBuf);
        const key = String(id);
        this.customBuffers.set(key, decoded);
        this.customBuffers.set(file.name, decoded);
        const edit = this.getSampleEdit(key, 60, decoded.duration);
        this._upsertSampleEntry({
          id: key,
          name: file.name || key,
          channel: 1,
          midiNote: edit.rootNote || 60,
          category: "User Sample",
          gain: edit.gainScale || 0.85,
          isCustom: true
        });
        return true;
      } catch (_) {
        return false;
      }
    }

    async registerAssetForOtsPart(partKey, file, bank = 0, program = null) {
      const part = String(partKey || "r1").toLowerCase();
      if (!file || !["r1", "r2", "left"].includes(part)) {
        return { ok: false, error: "Parte inválida o archivo ausente." };
      }

      const ext = getFileExtension(file.name);
      if (!SUPPORTED_EXTS.includes(ext)) {
        return {
          ok: false,
          error: `Formato no soportado (${ext || "desconocido"}). Usa .sf2, .wav, .mp3 o .ogg.`
        };
      }

      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanProg =
        program !== null && program !== undefined && program !== "" ? Number(program) : null;

      const meta = { byteLength: Number(file.size) || 0 };
      const edit = createDefaultKorgEdit(60, 1, 0.85);

      const entry = {
        fileName: file.name,
        format: ext.replace(".", ""),
        bank: cleanBank,
        program: cleanProg,
        meta,
        edit
      };

      // Registrar siempre primero para garantizar visibilidad en FILES, SOUNDS, OTS y editor
      this.assetRegistry.set(file.name, { ...entry });
      this.otsConfig[part] = { ...entry };
      this._upsertSampleEntry({
        id: file.name,
        name: file.name,
        channel: part === "left" ? 3 : 1,
        midiNote: edit.rootNote || 60,
        category: ext === ".sf2" ? "SF2" : "User Sample",
        gain: edit.gainScale || 0.85,
        isCustom: true,
        part,
        bank: cleanBank
      });

      let warning = "";

      try {
        const arrBuf = await file.arrayBuffer();
        meta.byteLength = arrBuf.byteLength;

        if (ext === ".sf2") {
          let sf2LoadedOk = false;
          if (this.audio && typeof this.audio.loadSf2Buffer === "function") {
            const sf2Entry = await this.audio.loadSf2Buffer(arrBuf, cleanBank, part, file.name);
            sf2LoadedOk = Boolean(sf2Entry);
            if (sf2Entry?.defaultRootNote) {
              edit.rootNote = sf2Entry.defaultRootNote;
            }
          } else if (this.audio && typeof this.audio.loadSf2File === "function") {
            const resSf2 = await this.audio.loadSf2File(file, cleanBank, part);
            sf2LoadedOk = resSf2 !== false;
          } else {
            warning = "SF2 registrado (sin método loadSf2 en AudioEngine)";
          }

          if (!sf2LoadedOk && !warning) {
            warning = "SF2 registrado, pero el motor de audio no devolvió presets";
          }
        } else {
          if (this.audio && typeof this.audio.ensureContext === "function") {
            const ctx = this.audio.ensureContext();
            if (ctx && typeof ctx.decodeAudioData === "function") {
              try {
                const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
                this.customBuffers.set(`ots_${part}`, decoded);
                this.customBuffers.set(file.name, decoded);
                meta.duration = decoded.duration;
                meta.sampleRate = decoded.sampleRate;
                const durEdit = createDefaultKorgEdit(60, decoded.duration, 0.85);
                Object.assign(edit, durEdit);
                this.sampleEdits.set(`ots_${part}`, { ...edit });
                this.sampleEdits.set(file.name, { ...edit });
              } catch (decErr) {
                warning = `Archivo registrado (audio no decodificado: ${decErr?.message || "error"})`;
              }
            }
          }
          if (this.audio && typeof this.audio.loadAudioBuffer === "function") {
            await this.audio.loadAudioBuffer(arrBuf, cleanBank, part, file.name, false);
          }
        }

        const updated = { ...entry, meta, edit };
        this.assetRegistry.set(file.name, updated);
        this.otsConfig[part] = { ...updated };
        this._upsertSampleEntry({
          id: file.name,
          name: file.name,
          channel: part === "left" ? 3 : 1,
          midiNote: edit.rootNote || 60,
          category: ext === ".sf2" ? "SF2" : "User Sample",
          gain: edit.gainScale || 0.85,
          isCustom: true,
          part,
          bank: cleanBank
        });
      } catch (err) {
        warning = `Registrado con aviso: ${err?.message || "error al leer el archivo"}`;
      }

      return { ok: true, config: this.otsConfig[part], warning };
    }

    setOtsPartBank(partKey, bank, program = null) {
      const part = String(partKey || "r1").toLowerCase();
      if (!["r1", "r2", "left"].includes(part)) return null;
      const cur = this.otsConfig[part] || {
        fileName: null,
        format: null,
        bank: 0,
        program: null,
        meta: null,
        edit: null
      };
      this.otsConfig[part] = {
        ...cur,
        bank: Math.max(0, Number(bank) || 0),
        program: program !== null && program !== undefined && program !== ""
          ? Number(program)
          : cur.program
      };
      if (cur.fileName && this.assetRegistry.has(cur.fileName)) {
        this.assetRegistry.set(cur.fileName, { ...this.otsConfig[part] });
      }
      return this.otsConfig[part];
    }

    getOtsPartConfig(partKey) {
      const part = String(partKey || "r1").toLowerCase();
      return this.otsConfig[part] || { fileName: null, format: null, bank: 0, program: null, meta: null, edit: null };
    }

    openEditor(partKey = "r1", appInstance = null) {
      const part = String(partKey || "r1").toLowerCase();
      const app = appInstance || window.psrApp || null;
      if (app) {
        app.activePart = part;
        if (!app.sampleEditor && window.KorgSampleEditor) {
          app.sampleEditor = new window.KorgSampleEditor(app);
        }
        if (app.sampleEditor) {
          app.sampleEditor.open();
          return true;
        }
      }
      if (window.KorgSampleEditor) {
        const editor = new window.KorgSampleEditor({ audio: this.audio, activePart: part });
        editor.open();
        return true;
      }
      return false;
    }

    exportStyleAssetsState() {
      const editsObj = {};
      this.sampleEdits.forEach((val, key) => {
        editsObj[key] = { ...val };
      });
      return {
        otsConfig: JSON.parse(JSON.stringify(this.otsConfig)),
        assetRegistry: Array.from(this.assetRegistry.values()),
        sampleEdits: editsObj
      };
    }

    importStyleAssetsState(state) {
      if (!state || typeof state !== "object") return false;
      if (state.otsConfig && typeof state.otsConfig === "object") {
        ["r1", "r2", "left"].forEach((k) => {
          if (state.otsConfig[k]) {
            this.otsConfig[k] = {
              fileName: state.otsConfig[k].fileName ?? null,
              format: state.otsConfig[k].format ?? null,
              bank: Math.max(0, Number(state.otsConfig[k].bank) || 0),
              program: state.otsConfig[k].program !== undefined ? state.otsConfig[k].program : null,
              meta: state.otsConfig[k].meta ?? null,
              edit: state.otsConfig[k].edit ? { ...state.otsConfig[k].edit } : null
            };
          }
        });
      }
      if (Array.isArray(state.assetRegistry)) {
        this.assetRegistry.clear();
        state.assetRegistry.forEach((item) => {
          if (item && item.fileName) {
            const fname = String(item.fileName);
            const fmt = item.format || getFileExtension(fname).replace(".", "");
            this.assetRegistry.set(fname, {
              fileName: fname,
              format: fmt,
              bank: Math.max(0, Number(item.bank) || 0),
              program: item.program !== undefined ? item.program : null,
              meta: item.meta ?? null,
              edit: item.edit ? { ...item.edit } : null
            });
            this._upsertSampleEntry({
              id: fname,
              name: fname,
              channel: 1,
              midiNote: item.edit?.rootNote || 60,
              category: fmt === "sf2" ? "SF2" : "User Sample",
              gain: item.edit?.gainScale || 0.85,
              isCustom: true,
              bank: Math.max(0, Number(item.bank) || 0)
            });
          }
        });
      }
      if (state.sampleEdits && typeof state.sampleEdits === "object") {
        this.sampleEdits.clear();
        Object.entries(state.sampleEdits).forEach(([k, v]) => {
          if (v && typeof v === "object") {
            this.sampleEdits.set(k, { ...v });
          }
        });
      }
      return true;
    }

    _resolveBufferAndEdit(idOrNote) {
      const keyStr = String(idOrNote);
      let buf = this.customBuffers.get(keyStr);
      let editKey = keyStr;

      if (!buf) {
        for (const [part, cfg] of Object.entries(this.otsConfig || {})) {
          if (cfg && cfg.fileName === keyStr && this.customBuffers.has(`ots_${part}`)) {
            buf = this.customBuffers.get(`ots_${part}`);
            editKey = `ots_${part}`;
            break;
          }
        }
      }

      if (!buf) return null;
      const edit =
        this.sampleEdits.get(editKey) ||
        this.sampleEdits.get(keyStr) ||
        createDefaultKorgEdit(60, buf.duration, 0.9);
      return { buf, edit };
    }

    playSample(idOrNote, velocity = 100, channel = 10) {
      if (!this.audio) return false;
      const ctx = typeof this.audio.ensureContext === "function" ? this.audio.ensureContext() : null;
      const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));

      const resolved = this._resolveBufferAndEdit(idOrNote);
      if (resolved && ctx) {
        try {
          const { buf: customBuf, edit } = resolved;
          const now = ctx.currentTime;
          const semitoneDiff = Number(edit.fineTuneCents || 0) / 100;
          const rate = Math.max(0.25, Math.min(4.0, Math.pow(2, semitoneDiff / 12)));

          const src = ctx.createBufferSource();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();

          src.buffer = customBuf;
          src.playbackRate.setValueAtTime(rate, now);

          if (edit.loop) {
            src.loop = true;
            src.loopStart = Math.max(0, Math.min(customBuf.duration - 0.01, Number(edit.loopStartSec) || 0));
            src.loopEnd = Math.max(src.loopStart + 0.01, Math.min(customBuf.duration, Number(edit.loopEndSec) || customBuf.duration));
          }

          filter.type = "lowpass";
          filter.frequency.setValueAtTime(Number(edit.cutoffHz) || 6500, now);
          filter.Q.setValueAtTime(Number(edit.resonanceQ) || 1.0, now);

          const startOffset = Math.max(0, Math.min(customBuf.duration - 0.01, Number(edit.startSec) || 0));
          const endSec = Math.max(startOffset + 0.02, Math.min(customBuf.duration, Number(edit.endSec) || customBuf.duration));
          const spanSec = edit.loop
            ? Math.max(0.1, Number(edit.endSec) ? Math.min(2.0, endSec - startOffset) : 0.6)
            : Math.max(0.03, (endSec - startOffset) / rate);

          const peak = Math.max(0.02, (Number(edit.gainScale) || 0.9) * velScale);
          const sustain = Math.max(0.01, peak * (Number(edit.sustainLevel) ?? 0.8));
          const atk = Math.max(0.001, Number(edit.attackSec) || 0.008);
          const dec = Math.max(0.005, Number(edit.decaySec) || 0.12);
          const rel = Math.max(0.01, Number(edit.releaseSec) || 0.14);

          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(peak, now + Math.min(atk, spanSec * 0.4));
          gain.gain.linearRampToValueAtTime(sustain, now + Math.min(spanSec * 0.7, atk + dec));
          gain.gain.setValueAtTime(sustain, now + Math.max(0.015, spanSec - rel));
          gain.gain.exponentialRampToValueAtTime(0.0001, now + spanSec);

          const dest = this.audio.acmpGain || this.audio.masterGain || ctx.destination;
          src.connect(filter);
          filter.connect(gain);
          gain.connect(dest);

          if (edit.loop) {
            src.start(now, startOffset);
            src.stop(now + spanSec + 0.02);
          } else {
            src.start(now, startOffset, Math.max(0.02, endSec - startOffset));
          }
          return true;
        } catch (_) {
          return false;
        }
      }

      if (Number(channel) === 10 || Number(channel) === 9) {
        const note = typeof idOrNote === "number"
          ? idOrNote
          : (this.samples.find((s) => s.id === idOrNote)?.midiNote ?? 36);
        if (typeof this.audio.playDrum === "function") {
          this.audio.playDrum(note, velocity);
          return true;
        }
      }

      return false;
    }
  }

  window.SampleSupport = SampleSupport;
})();
