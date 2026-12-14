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

  const SUPPORTED_EXTS = [".sf2", ".ncn", ".wav"];

  function getFileExtension(fileName = "") {
    const idx = String(fileName).toLowerCase().lastIndexOf(".");
    return idx >= 0 ? String(fileName).toLowerCase().slice(idx) : "";
  }

  class SampleSupport {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.samples = SAMPLE_LIBRARY.slice();
      this.customBuffers = new Map();
      this.assetRegistry = new Map();
      this.otsConfig = {
        r1: { fileName: null, format: null, bank: 0, program: null, meta: null },
        r2: { fileName: null, format: null, bank: 0, program: null, meta: null },
        left: { fileName: null, format: null, bank: 0, program: null, meta: null }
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

    async registerAudioFile(id, file) {
      if (!id || !file || !this.audio || typeof this.audio.ensureContext !== "function") {
        return false;
      }
      const ext = getFileExtension(file.name);
      if (ext && ext !== ".wav") {
        return this.registerAssetForOtsPart("r1", file);
      }

      const ctx = this.audio.ensureContext();
      if (!ctx || typeof ctx.decodeAudioData !== "function") return false;

      try {
        const arrBuf = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrBuf);
        this.customBuffers.set(String(id), decoded);
        return true;
      } catch (_) {
        return false;
      }
    }

    /**
     * Registra un archivo .sf2, .ncn o .wav para una parte OTS ('r1' | 'r2' | 'left')
     * junto con su número de bank y programa opcional.
     */
    async registerAssetForOtsPart(partKey, file, bank = 0, program = null) {
      const part = String(partKey || "r1").toLowerCase();
      if (!file || !["r1", "r2", "left"].includes(part)) return false;

      const ext = getFileExtension(file.name);
      if (!SUPPORTED_EXTS.includes(ext)) {
        return { ok: false, error: `Formato no soportado (${ext || "desconocido"}). Usa .sf2, .ncn o .wav.` };
      }

      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanProg = program !== null && program !== undefined && program !== ""
        ? Number(program)
        : null;

      try {
        const arrBuf = await file.arrayBuffer();
        let meta = { byteLength: arrBuf.byteLength };

        if (ext === ".wav") {
          if (this.audio && typeof this.audio.ensureContext === "function") {
            const ctx = this.audio.ensureContext();
            if (ctx && typeof ctx.decodeAudioData === "function") {
              const copyBuf = arrBuf.slice(0);
              const decoded = await ctx.decodeAudioData(copyBuf);
              this.customBuffers.set(`ots_${part}`, decoded);
              this.customBuffers.set(file.name, decoded);
              meta.duration = decoded.duration;
              meta.sampleRate = decoded.sampleRate;
            }
          }
        } else if (ext === ".sf2") {
          if (this.audio && typeof this.audio.loadSf2Buffer === "function") {
            await this.audio.loadSf2Buffer(arrBuf, cleanBank, part);
          } else if (this.audio && typeof this.audio.loadSf2File === "function") {
            await this.audio.loadSf2File(file, cleanBank, part);
          }
        } else if (ext === ".ncn") {
          // Intenta leer metadatos si es JSON o texto; si es binario, guarda tamaño y banco
          try {
            const text = new TextDecoder("utf-8", { fatal: false }).decode(arrBuf.slice(0, 4096));
            const trimmed = text.trim();
            if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
              const parsed = JSON.parse(trimmed);
              meta.parsed = parsed;
              if (parsed && typeof parsed === "object" && parsed.bank !== undefined) {
                meta.suggestedBank = Number(parsed.bank) || cleanBank;
              }
            }
          } catch (_) {}

          if (this.audio && typeof this.audio.loadNcnBuffer === "function") {
            await this.audio.loadNcnBuffer(arrBuf, cleanBank, part);
          } else if (this.audio && typeof this.audio.loadNcnFile === "function") {
            await this.audio.loadNcnFile(file, cleanBank, part);
          }
        }

        const entry = {
          fileName: file.name,
          format: ext.replace(".", ""),
          bank: cleanBank,
          program: cleanProg,
          meta
        };

        this.assetRegistry.set(file.name, entry);
        this.otsConfig[part] = { ...entry };

        return { ok: true, config: this.otsConfig[part] };
      } catch (err) {
        return { ok: false, error: err?.message || "Error al procesar el archivo." };
      }
    }

    setOtsPartBank(partKey, bank, program = null) {
      const part = String(partKey || "r1").toLowerCase();
      if (!["r1", "r2", "left"].includes(part)) return null;
      const cur = this.otsConfig[part] || {
        fileName: null,
        format: null,
        bank: 0,
        program: null,
        meta: null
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
      return this.otsConfig[part] || { fileName: null, format: null, bank: 0, program: null, meta: null };
    }

    exportStyleAssetsState() {
      return {
        otsConfig: JSON.parse(JSON.stringify(this.otsConfig)),
        assetRegistry: Array.from(this.assetRegistry.values())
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
              meta: state.otsConfig[k].meta ?? null
            };
          }
        });
      }
      if (Array.isArray(state.assetRegistry)) {
        this.assetRegistry.clear();
        state.assetRegistry.forEach((item) => {
          if (item && item.fileName) {
            this.assetRegistry.set(String(item.fileName), {
              fileName: String(item.fileName),
              format: item.format || getFileExtension(item.fileName).replace(".", ""),
              bank: Math.max(0, Number(item.bank) || 0),
              program: item.program !== undefined ? item.program : null,
              meta: item.meta ?? null
            });
          }
        });
      }
      return true;
    }

    playOtsPartWav(partKey, velocity = 100) {
      const part = String(partKey || "r1").toLowerCase();
      const cfg = this.otsConfig[part];
      if (!cfg || cfg.format !== "wav" || !this.audio) return false;

      const ctx = typeof this.audio.ensureContext === "function" ? this.audio.ensureContext() : null;
      const buf = this.customBuffers.get(`ots_${part}`) || (cfg.fileName ? this.customBuffers.get(cfg.fileName) : null);
      if (!ctx || !buf) return false;

      try {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buf;
        const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));
        gain.gain.value = 0.9 * velScale;
        const dest = (part === "left" ? this.audio.acmpGain : this.audio.leadGain) || this.audio.masterGain || ctx.destination;
        src.connect(gain);
        gain.connect(dest);
        src.start(ctx.currentTime);
        return true;
      } catch (_) {
        return false;
      }
    }

    playSample(idOrNote, velocity = 100, channel = 10) {
      if (!this.audio) return false;
      const ctx = typeof this.audio.ensureContext === "function" ? this.audio.ensureContext() : null;
      const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));

      const customBuf = this.customBuffers.get(String(idOrNote));
      if (customBuf && ctx) {
        try {
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = customBuf;
          gain.gain.value = 0.9 * velScale;
          const dest = this.audio.acmpGain || this.audio.masterGain || ctx.destination;
          src.connect(gain);
          gain.connect(dest);
          src.start(ctx.currentTime);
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
