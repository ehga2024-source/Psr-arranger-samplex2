/* Ruta: js/sample-support.js */
(function () {
  "use strict";

  const SAMPLE_LIBRARY = [
    { id: "kick_punch", name: "Kick Punch", channel: 10, midiNote: 36, category: "Drums", gain: 0.95 },
    { id: "snare_tight", name: "Snare Tight", channel: 10, midiNote: 38, category: "Drums", gain: 0.85 },
    { id: "hat_closed", name: "Closed Hi-Hat", channel: 10, midiNote: 42, category: "Drums", gain: 0.65 },
    { id: "bass_finger_c2", name: "Finger Bass C2", channel: 11, midiNote: 36, category: "Bass", gain: 0.9 },
    { id: "chord_acmp_c4", name: "Acmp Chord C4", channel: 12, midiNote: 60, category: "Acmp", gain: 0.8 }
  ];

  const SUPPORTED_EXTS = [".sf2", ".wav", ".mp3", ".ogg"];
  const OTS_PARTS = ["r1", "r2", "left"];

  const clampNum = (val, min, max, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  function getFileExtension(fileName = "") {
    const lower = String(fileName).toLowerCase();
    const idx = lower.lastIndexOf(".");
    return idx >= 0 ? lower.slice(idx) : "";
  }

  function normalizePart(partKey) {
    const p = String(partKey || "r1").toLowerCase();
    return OTS_PARTS.includes(p) ? p : null;
  }

  function emptyOtsPartConfig() {
    return { fileName: null, format: null, bank: 0, slot: 0, program: null, meta: null, edit: null };
  }

  function createDefaultKorgEdit(rootNote = 60, duration = 1, gainScale = 0.85) {
    const dur = Math.max(0.05, Number(duration) || 1);
    return {
      rootNote: clampNum(rootNote, 0, 127, 60),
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
      gainScale: clampNum(gainScale, 0.05, 1.5, 0.85)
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
        r1: emptyOtsPartConfig(),
        r2: emptyOtsPartConfig(),
        left: emptyOtsPartConfig()
      };
    }

    isSupportedFormat(fileName) {
      return SUPPORTED_EXTS.includes(getFileExtension(fileName));
    }

    listSamples(channel = null) {
      if (channel === null || channel === undefined) return this.samples.slice();
      const ch = Number(channel);
      return this.samples.filter((s) => Number(s.channel) === ch);
    }

    _upsertSampleEntry(entry) {
      if (!entry?.id) return;
      const idx = this.samples.findIndex((s) => s.id === entry.id || s.name === entry.name);
      if (idx >= 0) this.samples[idx] = { ...this.samples[idx], ...entry };
      else this.samples.push(entry);
    }

    _syncSampleCatalogEntry(fileName, ext, edit, bank, part = null, slot = 0) {
      this._upsertSampleEntry({
        id: fileName,
        name: fileName,
        channel: part === "left" ? 3 : 1,
        midiNote: edit?.rootNote || 60,
        category: ext === ".sf2" ? "SF2" : "User Sample",
        gain: edit?.gainScale || 0.85,
        isCustom: true,
        ...(part ? { part } : {}),
        bank: Math.max(0, Number(bank) || 0),
        slot: Math.max(0, Number(slot) || 0)
      });
    }

    _syncToOtsEngine(app, entry, audioBuffer, sf2Samples = null) {
      const engine = app?.otsSamples || window.otsSamplesEngine || window.otsSamples || null;
      if (!(engine?.slots instanceof Map)) return;
      const key = `${entry.bank}:${entry.slot}:${entry.part}`;
      const prev = engine.slots.get(key) || {};
      const nextEntry = {
        ...prev,
        fileName: entry.fileName,
        format: entry.format,
        bank: entry.bank,
        slot: entry.slot,
        part: entry.part,
        program: entry.program,
        audioBuffer: audioBuffer || prev.audioBuffer || null,
        sf2Samples: Array.isArray(sf2Samples) && sf2Samples.length ? sf2Samples : prev.sf2Samples || [],
        edit: { ...(entry.edit || createDefaultKorgEdit(60, audioBuffer?.duration || 1, 0.85)) }
      };
      engine.slots.set(key, nextEntry);
      engine.syncSlots?.();
    }

    getSampleEdit(key, fallbackRoot = 60, duration = 1) {
      const k = String(key || "");
      const buf = this.customBuffers.get(k);
      const effDur = buf ? Number(buf.duration) || duration : duration;
      if (!this.sampleEdits.has(k)) {
        this.sampleEdits.set(k, createDefaultKorgEdit(fallbackRoot, effDur, 0.85));
      }
      const cur = this.sampleEdits.get(k);
      if (cur.endSec == null) cur.endSec = effDur;
      if (cur.loopEndSec == null) cur.loopEndSec = effDur;
      return cur;
    }

    setSampleEdit(key, patch = {}) {
      const k = String(key || "");
      const next = { ...this.getSampleEdit(k), ...patch };
      this.sampleEdits.set(k, next);

      OTS_PARTS.forEach((part) => {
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

    async registerAudioFile(id, file, opts = {}) {
      if (!id || !file) return false;
      const ext = getFileExtension(file.name);
      if (!SUPPORTED_EXTS.includes(ext)) return false;

      const bank = Math.max(0, Number(opts.bank ?? 0) || 0);
      const slot = Math.max(0, Number(opts.slot ?? 0) || 0);
      const part = normalizePart(opts.part || "r1") || "r1";

      if (ext === ".sf2") {
        const res = await this.registerAssetForOtsPart(part, file, bank, opts.program ?? null, slot, opts.app || null);
        return Boolean(res?.ok);
      }

      const ctx = this.audio?.ensureContext?.();
      if (typeof ctx?.decodeAudioData !== "function") return false;

      try {
        const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
        const key = String(id);
        this.customBuffers.set(key, decoded);
        this.customBuffers.set(file.name, decoded);
        const edit = this.getSampleEdit(key, 60, decoded.duration);
        this._syncSampleCatalogEntry(file.name || key, ext, edit, bank, part, slot);
        return true;
      } catch (_) {
        return false;
      }
    }

    async registerAssetForOtsPart(partKey, file, bank = 0, program = null, slot = 0, appInstance = null) {
      const part = normalizePart(partKey);
      if (!file || !part) return { ok: false, error: "Parte inválida o archivo ausente." };

      const ext = getFileExtension(file.name);
      if (!SUPPORTED_EXTS.includes(ext)) {
        return { ok: false, error: `Formato no soportado (${ext || "desconocido"}). Usa .sf2, .wav, .mp3 o .ogg.` };
      }

      const app = appInstance || window.psrApp || null;
      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanSlot = Math.max(0, Math.min(3, Number(slot) || 0));
      const cleanProg = program !== null && program !== undefined && program !== "" ? Number(program) : null;
      const meta = { byteLength: Number(file.size) || 0 };
      const edit = createDefaultKorgEdit(60, 1, 0.85);

      const entry = {
        fileName: file.name,
        format: ext.slice(1),
        bank: cleanBank,
        slot: cleanSlot,
        program: cleanProg,
        meta,
        edit
      };

      this.assetRegistry.set(file.name, { ...entry });
      this.otsConfig[part] = { ...entry };
      this._syncSampleCatalogEntry(file.name, ext, edit, cleanBank, part, cleanSlot);

      let warning = "";
      let decodedBuffer = null;
      let parsedSf2 = null;

      try {
        const arrBuf = await file.arrayBuffer();
        meta.byteLength = arrBuf.byteLength;

        if (ext === ".sf2") {
          let sf2LoadedOk = false;
          if (typeof this.audio?.loadSf2Buffer === "function") {
            const sf2Entry = await this.audio.loadSf2Buffer(arrBuf, cleanBank, part, file.name);
            sf2LoadedOk = Boolean(sf2Entry);
            if (sf2Entry?.defaultRootNote) edit.rootNote = sf2Entry.defaultRootNote;
            if (Array.isArray(sf2Entry?.samples)) parsedSf2 = sf2Entry.samples;
          } else if (typeof this.audio?.loadSf2File === "function") {
            sf2LoadedOk = (await this.audio.loadSf2File(file, cleanBank, part)) !== false;
          } else {
            warning = "SF2 registrado (sin método loadSf2 en AudioEngine)";
          }

          if (!parsedSf2 && typeof window.parseSf2Samples === "function") {
            const ctx = this.audio?.ensureContext?.();
            const rawList = window.parseSf2Samples(arrBuf, ctx?.sampleRate || 44100);
            if (ctx && rawList.length) {
              rawList.forEach((s) => {
                const buf = ctx.createBuffer(1, s.pcm.length, s.sampleRate);
                buf.getChannelData(0).set(s.pcm);
                s.buffer = buf;
                s.audioBuffer = buf;
                s.edit = createDefaultKorgEdit(s.rootNote, buf.duration, 0.85);
              });
              parsedSf2 = rawList;
              decodedBuffer = rawList[0]?.audioBuffer || null;
              if (rawList[0]?.rootNote) edit.rootNote = rawList[0].rootNote;
              sf2LoadedOk = true;
              warning = "";
            }
          }

          if (!sf2LoadedOk && !warning) warning = "SF2 registrado, pero el motor de audio no devolvió presets";
        } else {
          const ctx = this.audio?.ensureContext?.();
          if (typeof ctx?.decodeAudioData === "function") {
            try {
              const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
              decodedBuffer = decoded;
              this.customBuffers.set(`ots_${part}`, decoded);
              this.customBuffers.set(file.name, decoded);
              meta.duration = decoded.duration;
              meta.sampleRate = decoded.sampleRate;
              Object.assign(edit, createDefaultKorgEdit(60, decoded.duration, 0.85));
              this.sampleEdits.set(`ots_${part}`, { ...edit });
              this.sampleEdits.set(file.name, { ...edit });
            } catch (decErr) {
              warning = `Archivo registrado (audio no decodificado: ${decErr?.message || "error"})`;
            }
          }
          await this.audio?.loadAudioBuffer?.(arrBuf, cleanBank, part, file.name, false);
        }

        const updated = { ...entry, meta, edit };
        this.assetRegistry.set(file.name, updated);
        this.otsConfig[part] = { ...updated };
        this._syncSampleCatalogEntry(file.name, ext, edit, cleanBank, part, cleanSlot);
        this._syncToOtsEngine(app, updated, decodedBuffer, parsedSf2);

        if (app) {
          if (Array.isArray(app.loadedSf2AndSamples) && !app.loadedSf2AndSamples.includes(file.name)) {
            app.loadedSf2AndSamples.push(file.name);
          }
          const slotKey = `${cleanBank}:${cleanSlot}:${part}`;
          app.customOtsAssignments ??= {};
          app.customOtsAssignments[slotKey] = file.name;
          app.otsSlotAssets ??= {};
          app.otsSlotAssets[slotKey] = {
            type: ext === ".sf2" ? "sf2" : "sample",
            fileName: file.name,
            name: file.name
          };
        }
      } catch (err) {
        warning = `Registrado con aviso: ${err?.message || "error al leer el archivo"}`;
      }

      return { ok: true, config: this.otsConfig[part], warning };
    }

    setOtsPartBank(partKey, bank, program = null, slot = null) {
      const part = normalizePart(partKey);
      if (!part) return null;
      const cur = this.otsConfig[part] || emptyOtsPartConfig();
      const next = {
        ...cur,
        bank: Math.max(0, Number(bank) || 0),
        slot: slot !== null && slot !== undefined ? Math.max(0, Math.min(3, Number(slot) || 0)) : cur.slot || 0,
        program: program !== null && program !== undefined && program !== "" ? Number(program) : cur.program
      };
      this.otsConfig[part] = next;
      if (next.fileName && this.assetRegistry.has(next.fileName)) {
        this.assetRegistry.set(next.fileName, { ...next });
      }
      return next;
    }

    getOtsPartConfig(partKey) {
      const part = normalizePart(partKey) || "r1";
      return this.otsConfig[part] || emptyOtsPartConfig();
    }

    openEditor(partKey = "r1", appInstance = null) {
      const part = normalizePart(partKey) || "r1";
      const app = appInstance || window.psrApp || null;
      if (app) {
        app.activePart = part;
        if (!app.sampleEditor && window.KorgSampleEditor) app.sampleEditor = new window.KorgSampleEditor(app);
        if (app.sampleEditor) {
          app.sampleEditor.open(part);
          return true;
        }
      }
      if (window.KorgSampleEditor) {
        const editor = new window.KorgSampleEditor({ audio: this.audio, activePart: part });
        editor.open(part);
        return true;
      }
      return false;
    }

    exportStyleAssetsState() {
      const editsObj = {};
      this.sampleEdits.forEach((val, key) => {
        editsObj[key] = { ...val };
      });
      const otsCopy = {};
      OTS_PARTS.forEach((p) => {
        const cfg = this.otsConfig[p];
        otsCopy[p] = cfg ? { ...cfg, meta: cfg.meta ? { ...cfg.meta } : null, edit: cfg.edit ? { ...cfg.edit } : null } : emptyOtsPartConfig();
      });
      return {
        otsConfig: otsCopy,
        assetRegistry: Array.from(this.assetRegistry.values()).map((it) => ({
          ...it,
          meta: it.meta ? { ...it.meta } : null,
          edit: it.edit ? { ...it.edit } : null
        })),
        sampleEdits: editsObj
      };
    }

    importStyleAssetsState(state) {
      if (!state || typeof state !== "object") return false;
      if (state.otsConfig && typeof state.otsConfig === "object") {
        OTS_PARTS.forEach((k) => {
          const src = state.otsConfig[k];
          if (!src) return;
          this.otsConfig[k] = {
            fileName: src.fileName ?? null,
            format: src.format ?? null,
            bank: Math.max(0, Number(src.bank) || 0),
            slot: Math.max(0, Math.min(3, Number(src.slot) || 0)),
            program: src.program !== undefined ? src.program : null,
            meta: src.meta ?? null,
            edit: src.edit ? { ...src.edit } : null
          };
        });
      }
      if (Array.isArray(state.assetRegistry)) {
        this.assetRegistry.clear();
        state.assetRegistry.forEach((item) => {
          if (!item?.fileName) return;
          const fname = String(item.fileName);
          const ext = item.format ? `.${String(item.format).replace(/^\./, "")}` : getFileExtension(fname);
          const fmt = ext.replace(".", "");
          const bank = Math.max(0, Number(item.bank) || 0);
          const slot = Math.max(0, Math.min(3, Number(item.slot) || 0));
          const entry = {
            fileName: fname,
            format: fmt,
            bank,
            slot,
            program: item.program !== undefined ? item.program : null,
            meta: item.meta ?? null,
            edit: item.edit ? { ...item.edit } : null
          };
          this.assetRegistry.set(fname, entry);
          this._syncSampleCatalogEntry(fname, ext, entry.edit, bank, null, slot);
        });
      }
      if (state.sampleEdits && typeof state.sampleEdits === "object") {
        this.sampleEdits.clear();
        Object.entries(state.sampleEdits).forEach(([k, v]) => {
          if (v && typeof v === "object") this.sampleEdits.set(k, { ...v });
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
          if (cfg?.fileName === keyStr && this.customBuffers.has(`ots_${part}`)) {
            buf = this.customBuffers.get(`ots_${part}`);
            editKey = `ots_${part}`;
            break;
          }
        }
      }

      if (!buf) return null;
      const edit = this.sampleEdits.get(editKey) || this.sampleEdits.get(keyStr) || createDefaultKorgEdit(60, buf.duration, 0.9);
      return { buf, edit };
    }

    playSample(idOrNote, velocity = 100, channel = 10) {
      if (!this.audio) return false;
      const ctx = this.audio.ensureContext?.();
      const velScale = clampNum((Number(velocity) || 100) / 100, 0.05, 1.5, 1);

      const resolved = this._resolveBufferAndEdit(idOrNote);
      if (resolved && ctx) {
        try {
          const { buf: customBuf, edit } = resolved;
          const now = ctx.currentTime;
          const rate = clampNum(Math.pow(2, (Number(edit.fineTuneCents) || 0) / 1200), 0.25, 4.0, 1);

          const src = ctx.createBufferSource();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();

          src.buffer = customBuf;
          src.playbackRate.setValueAtTime(rate, now);

          if (edit.loop) {
            src.loop = true;
            src.loopStart = clampNum(edit.loopStartSec, 0, Math.max(0, customBuf.duration - 0.01), 0);
            src.loopEnd = clampNum(edit.loopEndSec, Math.min(customBuf.duration, src.loopStart + 0.01), customBuf.duration, customBuf.duration);
          }

          filter.type = "lowpass";
          filter.frequency.setValueAtTime(Number(edit.cutoffHz) || 6500, now);
          filter.Q.setValueAtTime(Number(edit.resonanceQ) || 1.0, now);

          const startOffset = clampNum(edit.startSec, 0, Math.max(0, customBuf.duration - 0.01), 0);
          const endSec = clampNum(edit.endSec, Math.min(customBuf.duration, startOffset + 0.02), customBuf.duration, customBuf.duration);
          const rawSpan = Math.max(0.02, endSec - startOffset);
          const spanSec = edit.loop ? Math.min(2.0, Math.max(0.1, rawSpan)) : Math.max(0.03, rawSpan / rate);

          const peak = Math.max(0.02, (Number(edit.gainScale) || 0.9) * velScale);
          const sustain = Math.max(0.01, peak * (edit.sustainLevel ?? 0.8));
          const atk = Math.max(0.001, Number(edit.attackSec) || 0.008);
          const dec = Math.max(0.005, Number(edit.decaySec) || 0.12);
          const rel = Math.max(0.01, Number(edit.releaseSec) || 0.14);

          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(peak, now + Math.min(atk, spanSec * 0.4));
          gain.gain.linearRampToValueAtTime(sustain, now + Math.min(spanSec * 0.7, atk + dec));
          gain.gain.setValueAtTime(sustain, now + Math.max(0.015, spanSec - rel));
          gain.gain.exponentialRampToValueAtTime(0.0001, now + spanSec);

          const ch = Number(channel);
          const isDrum = ch === 10 || ch === 9;
          const otsBus = !isDrum ? window.psrApp?.otsSamples?._otsBus?.gain : null;
          const dest = otsBus || this.audio.acmpGain || this.audio.masterGain || ctx.destination;

          src.connect(filter);
          filter.connect(gain);
          gain.connect(dest);

          if (edit.loop) {
            src.start(now, startOffset);
            src.stop(now + spanSec + 0.02);
          } else {
            src.start(now, startOffset, rawSpan);
          }
          return true;
        } catch (_) {
          return false;
        }
      }

      const ch = Number(channel);
      if ((ch === 10 || ch === 9) && typeof this.audio.playDrum === "function") {
        const note = typeof idOrNote === "number" ? idOrNote : (this.samples.find((s) => s.id === idOrNote)?.midiNote ?? 36);
        this.audio.playDrum(note, velocity);
        return true;
      }

      return false;
    }
  }

  window.SampleSupport = SampleSupport;
})();
