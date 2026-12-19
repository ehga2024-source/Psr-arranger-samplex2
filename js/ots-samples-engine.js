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

  function resolveEffectiveEdit(entry, item, bufferDuration) {
    const dur = Math.max(0.05, Number(bufferDuration) || 1);
    const slotEdit = entry?.edit && typeof entry.edit === "object" ? entry.edit : {};
    const itemEdit = item?.edit && typeof item.edit === "object" ? item.edit : {};
    const raw = { ...slotEdit, ...itemEdit };

    const rootNote = Math.round(
      clampNum(raw.rootNote ?? item?.rootNote ?? entry?.rootNote, 21, 108, 60)
    );
    const fineTuneCents = Math.round(
      clampNum(raw.fineTuneCents ?? item?.fineTuneCents, -100, 100, 0)
    );

    const startSec = clampNum(
      raw.startSec ?? item?.startSec ?? entry?.startSec,
      0,
      Math.max(0, dur - 0.02),
      0
    );
    let endSec = clampNum(
      raw.endSec ?? item?.endSec ?? entry?.endSec,
      0,
      dur,
      dur
    );
    if (endSec <= startSec + 0.01) endSec = dur;

    const loop = Boolean(raw.loop ?? item?.loop ?? entry?.loop);
    const loopStartSec = clampNum(
      raw.loopStartSec ?? item?.loopStartSec ?? entry?.loopStartSec,
      startSec,
      Math.max(startSec, endSec - 0.01),
      startSec
    );
    let loopEndSec = clampNum(
      raw.loopEndSec ?? item?.loopEndSec ?? entry?.loopEndSec,
      loopStartSec,
      endSec,
      endSec
    );
    if (loopEndSec <= loopStartSec + 0.01) loopEndSec = endSec;

    const gainScale = clampNum(
      raw.gainScale ?? item?.gain ?? entry?.gain ?? item?.volume ?? entry?.volume,
      0.05,
      1.5,
      0.85
    );

    return {
      rootNote,
      fineTuneCents,
      startSec,
      endSec,
      loop,
      loopStartSec,
      loopEndSec,
      attackSec: clampNum(raw.attackSec, 0.001, 2, 0.008),
      decaySec: clampNum(raw.decaySec, 0.005, 3, 0.12),
      sustainLevel: clampNum(raw.sustainLevel, 0, 1, 0.8),
      releaseSec: clampNum(raw.releaseSec, 0.01, 4, 0.14),
      cutoffHz: clampNum(raw.cutoffHz, 120, 18000, 6500),
      resonanceQ: clampNum(raw.resonanceQ, 0.2, 18, 1.0),
      gainScale
    };
  }

  /**
   * Extractor ligero de muestras PCM del chunk `smpl` + `shdr` de un SF2 (RIFF sfbk).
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
      this.slots = new Map();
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
      if (!this._otsBus || this._otsBus.ctx !== ctx) {
        const g = ctx.createGain();
        g.gain.value = clampNum(this.app?.samplesMasterVol, 0, 1.5, 1.0);
        g.connect(audio?.masterGain || ctx.destination);
        this._otsBus = { ctx, gain: g };
      }
      return this._otsBus.gain;
    }

    refreshBus() {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const bus = this._resolveOtsBus(ctx);
      const targetVol = clampNum(this.app?.samplesMasterVol, 0, 1.5, 1.0);
      bus.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.015);
    }

    syncSlots() {
      this.slots.forEach((entry, key) => {
        if (!entry || typeof entry !== "object") return;
        const buf = entry.audioBuffer || entry.buffer || entry.sf2Samples?.[0]?.audioBuffer || null;
        if (buf && !entry.audioBuffer) entry.audioBuffer = buf;
        const edit = resolveEffectiveEdit(entry, entry.sf2Samples?.[0] || null, buf?.duration || 1);
        entry.edit = edit;
        entry.rootNote = edit.rootNote;
        entry.startSec = edit.startSec;
        entry.endSec = edit.endSec;
        entry.loop = edit.loop;
        entry.loopStartSec = edit.loopStartSec;
        entry.loopEndSec = edit.loopEndSec;
        entry.gain = edit.gainScale;
        entry.volume = edit.gainScale;
        this.slots.set(key, entry);
      });
      this.refreshBus();
    }

    stopAllVoices() {
      this.activeVoices.forEach((voice) => {
        try {
          voice.source?.stop?.();
        } catch (_) {}
      });
      this.activeVoices.clear();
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

      entry.rootNote = entry.edit.rootNote;
      entry.startSec = entry.edit.startSec;
      entry.endSec = entry.edit.endSec;
      entry.loop = entry.edit.loop;
      entry.loopStartSec = entry.edit.loopStartSec;
      entry.loopEndSec = entry.edit.loopEndSec;
      entry.gain = entry.edit.gainScale;
      entry.volume = entry.edit.gainScale;

      this.slots.set(key, entry);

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
        const buf = best.audioBuffer || best.buffer;
        return buf ? { buffer: buf, edit: resolveEffectiveEdit(entry, best, buf.duration) } : null;
      }
      const buf = entry.audioBuffer || entry.buffer;
      return buf ? { buffer: buf, edit: resolveEffectiveEdit(entry, null, buf.duration) } : null;
    }

    playNote({ bank = 0, slot = 0, part = "r1", note = 60, velocity = 100, durSec = 0.45 } = {}) {
      const key = this._slotKey(bank, slot, part);
      const entry = this.slots.get(key);
      if (!entry) return false;

      const picked = this._pickSample(entry, Number(note));
      if (!picked?.buffer) return false;

      const ctx = this._ensureCtx();
      if (!ctx) return false;

      const edit = picked.edit;
      const now = ctx.currentTime;
      const semitones = Number(note) - edit.rootNote + edit.fineTuneCents / 100;
      const rate = clampNum(Math.pow(2, semitones / 12), 0.25, 4.0, 1);

      const src = ctx.createBufferSource();
      src.buffer = picked.buffer;
      src.playbackRate.setValueAtTime(rate, now);

      if (edit.loop) {
        src.loop = true;
        src.loopStart = edit.loopStartSec;
        src.loopEnd = edit.loopEndSec;
      }

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(edit.cutoffHz, now);
      filter.Q.setValueAtTime(edit.resonanceQ, now);

      const vel = clampNum((Number(velocity) || 100) / 127, 0.04, 1.2, 0.8);
      const peak = Math.max(0.02, edit.gainScale * vel);
      const sustain = Math.max(0.0001, peak * edit.sustainLevel);

      const trimmedSpanSec = Math.max(0.04, edit.endSec - edit.startSec);
      const requestedSpan = Math.max(0.06, Math.min(3.0, Number(durSec) || 0.45));
      const span = edit.loop ? Math.max(requestedSpan, 0.35) : Math.min(trimmedSpanSec / rate, requestedSpan);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + Math.min(edit.attackSec, span * 0.4));
      gain.gain.linearRampToValueAtTime(sustain, now + Math.min(span * 0.7, edit.attackSec + edit.decaySec));

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._resolveOtsBus(ctx));

      if (this.activeVoices.size >= this.maxVoices) {
        const first = this.activeVoices.values().next().value;
        try {
          first.source?.stop?.();
        } catch (_) {}
        this.activeVoices.delete(first);
      }

      const voiceRec = { source: src, gain, ctx };
      this.activeVoices.add(voiceRec);
      src.onended = () => this.activeVoices.delete(voiceRec);

      if (edit.loop) {
        gain.gain.setValueAtTime(sustain, now + Math.max(0.02, span - edit.releaseSec));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + span + 0.05);
        src.start(now, edit.startSec);
        src.stop(now + span + 0.06);
      } else {
        const releaseAt = now + Math.max(0.02, span - Math.min(edit.releaseSec, span * 0.5));
        gain.gain.setValueAtTime(sustain, releaseAt);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + span + 0.03);
        src.start(now, edit.startSec, Math.min(trimmedSpanSec, span * rate));
      }

      return true;
    }
  }

  window.OtsSamplesEngine = OtsSamplesEngine;
  window.parseSf2Samples = parseSf2Samples;
})();
