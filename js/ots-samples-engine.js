/* Ruta: js/ots-samples-engine.js */
(function () {
  "use strict";

  const OTS_PARTS = ["r1", "r2", "left"];
  const SUPPORTED_EXTS = [".sf2", ".wav", ".mp3", ".ogg"];

  const clampNum = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  const getExt = (name = "") => {
    const s = String(name).toLowerCase();
    const i = s.lastIndexOf(".");
    return i >= 0 ? s.slice(i) : "";
  };

  function createDefaultEdit(rootNote = 60, duration = 1, gainScale = 0.85) {
    const dur = Math.max(0.05, Number(duration) || 1);
    return {
      rootNote: Math.round(clampNum(rootNote, 21, 108, 60)),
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

  /**
   * Extractor ligero de muestras PCM del chunk `smpl` + `shdr` de un SF2 (RIFF sfbk).
   * Evita dejar `entry.samples` vacío cuando se carga un .sf2 para OTS.
   */
  function parseSf2Samples(arrayBuffer, fallbackSr = 44100) {
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 12) return [];
    const view = new DataView(arrayBuffer);
    const readStr = (off, len) => {
      let out = "";
      for (let i = 0; i < len; i++) out += String.fromCharCode(view.getUint8(off + i) || 0);
      return out;
    };
    if (readStr(0, 4) !== "RIFF" || readStr(8, 4) !== "sfbk") return [];

    let off = 12;
    let smplStart = -1;
    let smplSize = 0;
    const headers = [];

    while (off + 8 <= view.byteLength) {
      const id = readStr(off, 4);
      const size = view.getUint32(off + 4, true);
      const start = off + 8;
      const end = Math.min(view.byteLength, start + size);

      if (id === "LIST" && start + 4 <= end) {
        const listType = readStr(start, 4);
        let p = start + 4;
        while (p + 8 <= end) {
          const cid = readStr(p, 4);
          const csize = view.getUint32(p + 4, true);
          const cstart = p + 8;
          const cend = Math.min(end, cstart + csize);

          if (listType === "sdta" && cid === "smpl") {
            smplStart = cstart;
            smplSize = cend - cstart;
          } else if (listType === "pdta" && cid === "shdr") {
            for (let s = cstart; s + 46 <= cend; s += 46) {
              const name = readStr(s, 20).replace(/\0+$/, "");
              const sStart = view.getUint32(s + 20, true);
              const sEnd = view.getUint32(s + 24, true);
              const loopStart = view.getUint32(s + 28, true);
              const loopEnd = view.getUint32(s + 32, true);
              const sampleRate = view.getUint32(s + 36, true) || fallbackSr;
              const rootNote = view.getUint8(s + 40);
              if (name && name !== "EOS" && sEnd > sStart) {
                headers.push({ name, sStart, sEnd, loopStart, loopEnd, sampleRate, rootNote });
              }
            }
          }
          p = cstart + csize + (csize % 2);
        }
      }
      off = start + size + (size % 2);
    }

    if (smplStart < 0 || smplSize <= 0) return [];
    const total = Math.floor(smplSize / 2);
    const pcm = new Float32Array(total);
    for (let i = 0; i < total; i++) pcm[i] = view.getInt16(smplStart + i * 2, true) / 32768;

    const list = headers.length
      ? headers.slice(0, 64)
      : [{ name: "SF2_RAW", sStart: 0, sEnd: total, loopStart: 0, loopEnd: total, sampleRate: fallbackSr, rootNote: 60 }];

    return list
      .map((h) => {
        const a = Math.max(0, Math.min(total - 1, h.sStart));
        const b = Math.max(a + 1, Math.min(total, h.sEnd));
        if (b - a < 16) return null;
        return {
          name: h.name,
          sampleRate: h.sampleRate || fallbackSr,
          rootNote: h.rootNote <= 127 ? h.rootNote : 60,
          loopStartSec: h.loopStart > a && h.loopEnd > h.loopStart ? (h.loopStart - a) / (h.sampleRate || fallbackSr) : 0,
          loopEndSec: h.loopEnd > h.loopStart ? (h.loopEnd - a) / (h.sampleRate || fallbackSr) : 0,
          pcm: new Float32Array(pcm.subarray(a, b)),
          buffer: null,
          audioBuffer: null,
          edit: null
        };
      })
      .filter(Boolean);
  }

  class OtsSamplesEngine {
    constructor(opts = {}) {
      this.app = opts.app || null;
      this.audio = opts.audio || this.app?.audio || null;
      this.support = opts.support || (window.SampleSupport ? new window.SampleSupport(this.audio) : null);
      this.slots = new Map(); // `${bank}:${slot}:${part}` -> { fileName, format, buffers, sf2Samples, edit }
      this.activeVoices = new Set();
      this.maxVoices = clampNum(opts.maxVoices, 1, 64, 24);
    }

    _slotKey(bank = 0, slot = 0, part = "r1") {
      const b = Math.max(0, Number(bank) || 0);
      const s = Math.max(0, Number(slot) || 0);
      const p = OTS_PARTS.includes(String(part).toLowerCase()) ? String(part).toLowerCase() : "r1";
      return `${b}:${s}:${p}`;
    }

    _ensureCtx() {
      const audio = this.audio || this.app?.audio;
      if (audio?.ensureContext) return audio.ensureContext(true);
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this._ctx = this._ctx || new AudioCtx();
      if (this._ctx.state === "suspended") this._ctx.resume().catch(() => {});
      return this._ctx;
    }

    _resolveOtsBus(ctx) {
      const audio = this.audio || this.app?.audio;
      // Bus propio para OTS sin tocar acmpGain ni drumsGain del style
      if (!this._otsBus || this._otsBus.ctx !== ctx) {
        const g = ctx.createGain();
        g.gain.value = 1.0;
        g.connect(audio?.masterGain || ctx.destination);
        this._otsBus = { ctx, gain: g };
      }
      return this._otsBus.gain;
    }

    async loadFileForOts(file, { bank = 0, slot = 0, part = "r1", program = null } = {}) {
      if (!file) return { ok: false, error: "Archivo ausente" };
      const ext = getExt(file.name);
      if (!SUPPORTED_EXTS.includes(ext)) {
        return { ok: false, error: `Formato no soportado (${ext})` };
      }

      const ctx = this._ensureCtx();
      const arrBuf = await file.arrayBuffer();
      const key = this._slotKey(bank, slot, part);

      const entry = {
        fileName: file.name,
        format: ext.slice(1),
        bank: Math.max(0, Number(bank) || 0),
        slot: Math.max(0, Number(slot) || 0),
        part: OTS_PARTS.includes(String(part).toLowerCase()) ? String(part).toLowerCase() : "r1",
        program,
        audioBuffer: null,
        sf2Samples: [],
        edit: createDefaultEdit(60, 1, 0.85)
      };

      if (ext === ".sf2") {
        const parsed = parseSf2Samples(arrBuf, ctx?.sampleRate || 44100);
        if (ctx) {
          parsed.forEach((s) => {
            const buf = ctx.createBuffer(1, s.pcm.length, s.sampleRate);
            buf.getChannelData(0).set(s.pcm);
            s.buffer = buf;
            s.audioBuffer = buf;
            s.edit = createDefaultEdit(s.rootNote, buf.duration, 0.85);
            if (s.loopEndSec > s.loopStartSec) {
              s.edit.loop = true;
              s.edit.loopStartSec = s.loopStartSec;
              s.edit.loopEndSec = s.loopEndSec;
            }
          });
        }
        entry.sf2Samples = parsed;
        entry.audioBuffer = parsed[0]?.audioBuffer || null;
        if (parsed[0]) entry.edit = { ...parsed[0].edit };

        // Sincroniza con audio.sf2Banks para que KorgSampleEditor también lo vea
        const audio = this.audio || this.app?.audio;
        if (audio) {
          const sfRecord = {
            fileName: file.name,
            bank: entry.bank,
            part: entry.part,
            defaultRootNote: parsed[0]?.rootNote || 60,
            samples: parsed
          };
          audio.sf2Banks?.set?.(`${entry.bank}:${entry.part}`, sfRecord);
          audio.defaultSf2 = sfRecord;
          audio.sf2Loaded = parsed.length > 0;
        }
      } else if (ctx) {
        const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
        entry.audioBuffer = decoded;
        entry.edit = createDefaultEdit(60, decoded.duration, 0.85);
      }

      this.slots.set(key, entry);

      // Sincroniza con SampleSupport si está disponible
      if (this.support) {
        this.support.otsConfig[entry.part] = {
          fileName: entry.fileName,
          format: entry.format,
          bank: entry.bank,
          program: entry.program,
          meta: { byteLength: arrBuf.byteLength, duration: entry.audioBuffer?.duration || 0 },
          edit: { ...entry.edit }
        };
        if (entry.audioBuffer) {
          this.support.customBuffers.set(`ots_${entry.part}`, entry.audioBuffer);
          this.support.customBuffers.set(entry.fileName, entry.audioBuffer);
          this.support.sampleEdits.set(`ots_${entry.part}`, { ...entry.edit });
        }
      }

      // Sincroniza asignación en app para KorgSampleEditor y LCD
      if (this.app) {
        this.app.customOtsAssignments = this.app.customOtsAssignments || {};
        this.app.customOtsAssignments[`${entry.bank}:${entry.slot}:${entry.part}`] = {
          fileName: entry.fileName,
          format: entry.format,
          bank: entry.bank,
          slot: entry.slot,
          part: entry.part
        };
        this.app._persistBankConfigs?.();
      }

      return { ok: true, entry, sampleCount: entry.sf2Samples.length || (entry.audioBuffer ? 1 : 0) };
    }

    _pickSample(entry, midiNote) {
      if (entry.sf2Samples?.length) {
        let best = entry.sf2Samples[0];
        let bestDist = Math.abs((best.rootNote ?? 60) - midiNote);
        for (const s of entry.sf2Samples) {
          const d = Math.abs((s.rootNote ?? 60) - midiNote);
          if (d < bestDist) {
            best = s;
            bestDist = d;
          }
        }
        return { buffer: best.audioBuffer || best.buffer, edit: best.edit || entry.edit };
      }
      return entry.audioBuffer ? { buffer: entry.audioBuffer, edit: entry.edit } : null;
    }

    playNote({ bank = 0, slot = 0, part = "r1", note = 60, velocity = 100, durSec = 0.45 } = {}) {
      const key = this._slotKey(bank, slot, part);
      const entry = this.slots.get(key);
      if (!entry) return false;

      const picked = this._pickSample(entry, Number(note));
      if (!picked?.buffer) return false;

      const ctx = this._ensureCtx();
      if (!ctx) return false;

      const edit = picked.edit || createDefaultEdit(60, picked.buffer.duration, 0.85);
      const now = ctx.currentTime;
      const semitones = Number(note) - Number(edit.rootNote || 60) + (Number(edit.fineTuneCents) || 0) / 100;
      const rate = clampNum(Math.pow(2, semitones / 12), 0.25, 4.0, 1);

      const src = ctx.createBufferSource();
      src.buffer = picked.buffer;
      src.playbackRate.setValueAtTime(rate, now);

      if (edit.loop) {
        src.loop = true;
        src.loopStart = clampNum(edit.loopStartSec, 0, Math.max(0, picked.buffer.duration - 0.01), 0);
        src.loopEnd = clampNum(edit.loopEndSec, Math.min(picked.buffer.duration, src.loopStart + 0.01), picked.buffer.duration, picked.buffer.duration);
      }

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(clampNum(edit.cutoffHz, 120, 18000, 6500), now);
      filter.Q.setValueAtTime(clampNum(edit.resonanceQ, 0.2, 18, 1.0), now);

      const vel = clampNum((Number(velocity) || 100) / 127, 0.04, 1.2, 0.8);
      const peak = Math.max(0.02, (edit.gainScale || 0.85) * vel);
      const sustain = Math.max(0.0001, peak * (edit.sustainLevel ?? 0.8));
      const span = Math.max(0.06, Math.min(3.0, Number(durSec) || 0.45));

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + Math.min(edit.attackSec || 0.008, span * 0.4));
      gain.gain.linearRampToValueAtTime(sustain, now + Math.min(span * 0.7, (edit.attackSec || 0.008) + (edit.decaySec || 0.12)));
      gain.gain.setValueAtTime(sustain, now + Math.max(0.02, span - (edit.releaseSec || 0.14)));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + span + 0.04);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._resolveOtsBus(ctx));

      if (this.activeVoices.size >= this.maxVoices) {
        const first = this.activeVoices.values().next().value;
        try { first.stop(); } catch (_) {}
        this.activeVoices.delete(first);
      }
      this.activeVoices.add(src);
      src.onended = () => this.activeVoices.delete(src);

      const offset = clampNum(edit.startSec, 0, Math.max(0, picked.buffer.duration - 0.01), 0);
      src.start(now, offset);
      src.stop(now + span + 0.06);
      return true;
    }
  }

  window.OtsSamplesEngine = OtsSamplesEngine;
  window.parseSf2Samples = parseSf2Samples;
})();
