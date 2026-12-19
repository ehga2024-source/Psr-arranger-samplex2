(function () {
  "use strict";

  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];

  const DEFAULT_FX = Object.freeze({
    volume: 1.0,
    attack: 0.005,
    release: 0.14,
    cutTail: false,
    chorus: 0.0,
    comp: 0.45,
    eq: 0,
    delay: 0.0,
    delayTime: 0.28,
    delayFeedback: 0.35,
    echo: 0.0,
    reverb: 0.0,
    mute: false
  });

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function createImpulseBuffer(ctx, seconds = 1.7, decay = 2.3) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  function arrayBufferToBase64(arrBuf) {
    const bytes =
      arrBuf instanceof ArrayBuffer
        ? new Uint8Array(arrBuf)
        : ArrayBuffer.isView(arrBuf)
          ? new Uint8Array(arrBuf.buffer, arrBuf.byteOffset, arrBuf.byteLength)
          : null;
    if (!bytes?.length) return null;
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function audioBufferToWavArrayBuffer(audioBuffer) {
    if (!audioBuffer?.getChannelData || !audioBuffer.length) return null;
    const chCount = Math.max(1, Math.min(2, audioBuffer.numberOfChannels || 1));
    const sr = audioBuffer.sampleRate || 44100;
    const len = audioBuffer.length;
    const dataSize = len * chCount * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, chCount, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * chCount * 2, true);
    view.setUint16(32, chCount * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);
    const chans = Array.from({ length: chCount }, (_, c) => audioBuffer.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < chCount; c++) {
        const s = Math.max(-1, Math.min(1, chans[c][i] || 0));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return buf;
  }

  // Parser ligero de SF2 (extrae muestras PCM de chunks sdta/pdta si existen)
  function parseSf2Basic(arrayBuffer, fileName) {
    const entry = {
      fileName,
      defaultRootNote: 60,
      samples: [],
      rawBuffer: arrayBuffer.slice(0)
    };
    try {
      const view = new DataView(arrayBuffer);
      const readStr = (off, len) => {
        let s = "";
        for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(off + i) || 0);
        return s;
      };
      if (readStr(0, 4) !== "RIFF" || readStr(8, 4) !== "sfbk") return entry;

      let smplData = null;
      let shdrData = null;
      let p = 12;
      while (p + 8 <= view.byteLength) {
        const id = readStr(p, 4);
        const size = view.getUint32(p + 4, true);
        const dataStart = p + 8;
        const next = dataStart + size + (size % 2);
        if (id === "LIST" && size >= 4) {
          const listType = readStr(dataStart, 4);
          let sp = dataStart + 4;
          const end = Math.min(view.byteLength, dataStart + size);
          while (sp + 8 <= end) {
            const sid = readStr(sp, 4);
            const ssize = view.getUint32(sp + 4, true);
            const sdata = sp + 8;
            if (sid === "smpl") smplData = new Int16Array(arrayBuffer, sdata, Math.floor(ssize / 2));
            if (sid === "shdr") shdrData = { offset: sdata, size: ssize };
            sp = sdata + ssize + (ssize % 2);
          }
        }
        p = next;
      }

      if (smplData && shdrData) {
        const hdrCount = Math.floor(shdrData.size / 46);
        const sr = 44100;
        for (let i = 0; i < Math.min(hdrCount - 1, 64); i++) {
          const base = shdrData.offset + i * 46;
          const name = readStr(base, 20).replace(/\0+$/, "") || `${fileName}_${i}`;
          const start = view.getUint32(base + 20, true);
          const end = view.getUint32(base + 24, true);
          const sampleRate = view.getUint32(base + 36, true) || sr;
          const origPitch = view.getUint8(base + 40);
          const pitchCorrection = view.getInt8(base + 41);
          const len = Math.max(0, Math.min(end - start, smplData.length - start));
          if (len < 32) continue;
          const ctx = window.__mx1AudioCtx || new (window.AudioContext || window.webkitAudioContext)();
          const buf = ctx.createBuffer(1, len, sampleRate);
          const ch = buf.getChannelData(0);
          for (let j = 0; j < len; j++) ch[j] = smplData[start + j] / 32768;
          entry.samples.push({
            name,
            buffer: buf,
            rootNote: origPitch >= 12 && origPitch <= 120 ? origPitch : 60,
            pitchCorrection
          });
        }
      }
    } catch (_) {}
    return entry;
  }

  class StyleAudioEngine {
    constructor(opts = {}) {
      this.ctx = opts.ctx || null;
      this.masterGain = null;
      this.drumsGain = null;
      this.acmpGain = null;
      this.leadGain = null;

      this.tempo = 120;
      this.pitchBendSemitones = 0;
      this.modulation = 0;
      this.expression = 1;
      this.masterVolume = 0.9;

      this.pcmBank = opts.pcmBank || window.korgPcmBank || null;
      this.wavRack =
        opts.wavRack || (typeof window.MX1WavRack === "function" ? new window.MX1WavRack(this) : null);

      this.channelPrograms = { 10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65 };
      this.channelBanks = {};
      this.channelFx = {};
      this.mutedChannels = new Set();
      this.soloChannels = new Set();
      this.drumPadVolumes = new Map();

      // Exigencias de PSRWorkstationApp (SF2 + WAV/Samples + OTS)
      this.sf2ByFileName = new Map(); // fileName -> sfEntry
      this.sf2Banks = new Map(); // `${bank}:${part}` -> sfEntry
      this.sf2Loaded = false;
      this.defaultSf2 = null;

      this.sampleBanks = new Map(); // `${bank}:${part}` -> { name, buffer, rawBuffer, mimeType }
      this.customAudioByName = new Map(); // fileName -> { name, buffer, rawBuffer, mimeType }

      this._noiseBuffer = null;
      this._reverbImpulse = null;
      this.activeStyle = null;

      CHANNELS.forEach((ch) => {
        this.channelFx[ch] = { ...DEFAULT_FX };
      });
    }

    ensureContext(resume = true) {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = window.__mx1AudioCtx || (window.__mx1AudioCtx = new AudioCtx());
      }
      if (!this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(clamp(this.masterVolume, 0, 1.5, 0.9), now);

        this.drumsGain = this.ctx.createGain();
        this.acmpGain = this.ctx.createGain();
        this.leadGain = this.ctx.createGain();

        this.drumsGain.connect(this.masterGain);
        this.acmpGain.connect(this.masterGain);
        this.leadGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }
      if (resume && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      this.pcmBank?.attachAudio?.(this.ctx, this.masterGain);
      return this.ctx;
    }

    unlockAudio() {
      const ctx = this.ensureContext(true);
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }

    setMasterVolume(val) {
      this.masterVolume = clamp(val, 0, 1.5, 0.9);
      this.ensureContext(false);
      if (this.masterGain?.gain && this.ctx) {
        this.masterGain.gain.setValueAtTime(this.masterVolume, this.ctx.currentTime);
      }
    }

    _resolveBusDest(busName = "lead", ctx = this.ctx) {
      this.ensureContext(false);
      if (busName === "drums") return this.drumsGain || ctx.destination;
      if (busName === "accompaniment") return this.acmpGain || ctx.destination;
      return this.leadGain || ctx.destination;
    }

    _getReverbImpulse(ctx) {
      if (!this._reverbImpulse || this._reverbImpulse.sampleRate !== ctx.sampleRate) {
        this._reverbImpulse = createImpulseBuffer(ctx, 1.7, 2.3);
      }
      return this._reverbImpulse;
    }

    setTempo(bpm) {
      this.tempo = clamp(bpm, 40, 280, 120);
    }

    setPitchBend(semitones) {
      this.pitchBendSemitones = clamp(semitones, -24, 24, 0);
      this.pcmBank?.setPitchBend?.(this.pitchBendSemitones);
    }

    setModulation(amount) {
      this.modulation = clamp(amount, 0, 1, 0);
      this.pcmBank?.setModulation?.(this.modulation);
    }

    setDrumPadVolume(note, vol) {
      const n = Number(note);
      const v = clamp(vol, 0, 1.5, 1);
      this.drumPadVolumes.set(n, v);
      this.pcmBank?.setDrumPadVolume?.(n, v);
    }

    getDrumPadVolume(note) {
      const v = this.drumPadVolumes.get(Number(note));
      return Number.isFinite(v) ? v : 1;
    }

    setChannelFx(ch, patch = {}) {
      const c = Number(ch);
      const cur = this.channelFx[c] || { ...DEFAULT_FX };
      this.channelFx[c] = { ...cur, ...patch };
      if (patch.mute === true) this.mutedChannels.add(c);
      if (patch.mute === false) this.mutedChannels.delete(c);
    }

    setChannelProgram(ch, prog, bank = 0) {
      const c = Number(ch);
      this.channelPrograms[c] = Number(prog) || 0;
      this.channelBanks[c] = Number(bank) || 0;
    }

    setSoloChannels(channels = []) {
      this.soloChannels = new Set((Array.isArray(channels) ? channels : []).map(Number));
    }

    isChannelAudible(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) return false;
      return this.soloChannels.size > 0 ? this.soloChannels.has(c) : true;
    }

    refreshStyle(sty) {
      if (!sty) return;
      this.setTempo(sty.tempo ?? this.tempo);
      if (sty.channelPrograms && typeof sty.channelPrograms === "object") {
        Object.entries(sty.channelPrograms).forEach(([ch, prog]) => {
          this.setChannelProgram(ch, prog, sty.channelBanks?.[ch] ?? 0);
        });
      }
      this.pcmBank?.syncFromAudioEngine?.(this);
    }

    applyBankSnapshot(snap = {}) {
      if (snap.tempo != null) this.setTempo(snap.tempo);
      if (snap.channelPrograms && typeof snap.channelPrograms === "object") {
        Object.entries(snap.channelPrograms).forEach(([ch, prog]) => {
          this.setChannelProgram(ch, prog, snap.channelBanks?.[ch] ?? 0);
        });
      }
      if (snap.channelFx && typeof snap.channelFx === "object") {
        Object.entries(snap.channelFx).forEach(([ch, fx]) => this.setChannelFx(ch, fx));
      }
      if (snap.drumNoteVolumes && typeof snap.drumNoteVolumes === "object") {
        Object.entries(snap.drumNoteVolumes).forEach(([note, vol]) => this.setDrumPadVolume(note, vol));
      }
      if (Array.isArray(snap.mutedChannels)) {
        this.mutedChannels = new Set(snap.mutedChannels.map(Number));
      }
      if (Array.isArray(snap.soloChannels)) {
        this.soloChannels = new Set(snap.soloChannels.map(Number));
      }
      this.pcmBank?.syncFromAudioEngine?.(this);
    }

    // --- SF2 API ---
    async loadSf2Buffer(arrayBuffer, bank = 0, part = "r1", fileName = "soundfont.sf2") {
      if (!arrayBuffer) return null;
      const entry = parseSf2Basic(arrayBuffer, fileName);
      this.sf2ByFileName.set(fileName, entry);
      this.sf2Banks.set(`${Number(bank) || 0}:${String(part || "r1").toLowerCase()}`, entry);
      this.defaultSf2 = entry;
      this.sf2Loaded = true;
      return entry;
    }

    async loadSf2File(file, bank = 0, part = "r1") {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadSf2Buffer(buf, bank, part, file.name);
    }

    _pickSf2SampleForNote(sfEntry, prog = 0, note = 60) {
      if (!sfEntry?.samples?.length) return null;
      const target = Number(note) || 60;
      let best = sfEntry.samples[0];
      let bestDiff = Math.abs((best.rootNote ?? 60) - target);
      for (const s of sfEntry.samples) {
        const diff = Math.abs((s.rootNote ?? 60) - target);
        if (diff < bestDiff) {
          best = s;
          bestDiff = diff;
        }
      }
      return best;
    }

    playChannelSf2Preset(ch, prog, note, durSec = 0.45, vel = 100, bus = "lead", bank = 0, part = "r1") {
      const ctx = this.ensureContext(true);
      if (!ctx || !this.isChannelAudible(ch)) return false;
      const sfEntry =
        this.sf2Banks.get(`${Number(bank) || 0}:${String(part || "r1").toLowerCase()}`) ||
        this.defaultSf2 ||
        Array.from(this.sf2ByFileName.values())[0] ||
        null;
      const chosen = this._pickSf2SampleForNote(sfEntry, prog, note);
      if (!chosen?.buffer) return false;

      try {
        const now = ctx.currentTime;
        const root = Number(chosen.rootNote ?? 60);
        const semitones = Number(note) - root + (Number(chosen.pitchCorrection ?? 0) / 100) + this.pitchBendSemitones;
        const src = ctx.createBufferSource();
        src.buffer = chosen.buffer;
        src.playbackRate.setValueAtTime(clamp(Math.pow(2, semitones / 12), 0.25, 4.0, 1), now);

        const g = ctx.createGain();
        const peak = clamp(((Number(vel) || 100) / 127) * 0.85, 0.02, 1.2, 0.7);
        const endAt = now + Math.max(0.06, Number(durSec) || 0.45);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.01);
        g.gain.setValueAtTime(peak, Math.max(now + 0.015, endAt - 0.04));
        g.gain.exponentialRampToValueAtTime(0.0001, endAt);

        const dest = this._resolveBusDest(bus, ctx);
        src.connect(g);
        g.connect(dest);
        src.start(now);
        src.stop(endAt + 0.02);
        return true;
      } catch (_) {
        return false;
      }
    }

    // --- WAV / Custom Sample API ---
    async loadAudioBuffer(arrayBuffer, bank = 0, part = "*", fileName = "sample.wav", registerOnly = false) {
      if (!arrayBuffer) return null;
      const ctx = this.ensureContext(true);
      if (!ctx?.decodeAudioData) return null;
      const rawCopy = arrayBuffer.slice(0);
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const record = { name: fileName, buffer: audioBuffer, rawBuffer: rawCopy, mimeType: "audio/wav" };
      this.customAudioByName.set(fileName, record);
      if (!registerOnly && part !== "*") {
        this.sampleBanks.set(`${Number(bank) || 0}:${String(part).toLowerCase()}`, record);
      }
      return { audioBuffer, record };
    }

    async loadAudioFile(file, bank = 0, part = "*", registerOnly = false) {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadAudioBuffer(buf, bank, part, file.name, registerOnly);
    }

    getSampleEntry(bank = 0, part = "r1") {
      return this.sampleBanks.get(`${Number(bank) || 0}:${String(part).toLowerCase()}`) || null;
    }

    playCustomSampleNote(note, durSec = 0.45, vel = 100, bus = "lead", ch = 1, bank = 0, part = "r1") {
      const ctx = this.ensureContext(true);
      if (!ctx || !this.isChannelAudible(ch)) return false;
      const entry = this.getSampleEntry(bank, part);
      if (!entry?.buffer) return false;
      try {
        const now = ctx.currentTime;
        const semitones = (Number(note) || 60) - 60 + this.pitchBendSemitones;
        const src = ctx.createBufferSource();
        src.buffer = entry.buffer;
        src.playbackRate.setValueAtTime(clamp(Math.pow(2, semitones / 12), 0.25, 4.0, 1), now);

        const g = ctx.createGain();
        const peak = clamp(((Number(vel) || 100) / 127) * 0.9, 0.02, 1.3, 0.8);
        const endAt = now + Math.max(0.06, Math.min(entry.buffer.duration || 2, Number(durSec) || 0.45));
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, endAt);

        const dest = this._resolveBusDest(bus, ctx);
        src.connect(g);
        g.connect(dest);
        src.start(now);
        src.stop(endAt + 0.02);
        return true;
      } catch (_) {
        return false;
      }
    }

    // --- Backup / Export / Import Media ---
    async exportBankMedia(bankIdx = 0) {
      const b = Number(bankIdx) || 0;
      const sf2Entries = [];
      for (const [fileName, entry] of this.sf2ByFileName.entries()) {
        const raw = entry?.rawBuffer;
        if (!raw) continue;
        const b64 = arrayBufferToBase64(raw);
        if (b64) sf2Entries.push({ fileName, bank: b, base64: b64 });
      }

      const sampleEntries = [];
      for (const [name, rec] of this.customAudioByName.entries()) {
        const raw = rec?.rawBuffer || audioBufferToWavArrayBuffer(rec?.buffer);
        if (!raw) continue;
        const b64 = arrayBufferToBase64(raw);
        if (b64) sampleEntries.push({ name, bank: b, mimeType: rec?.mimeType || "audio/wav", base64: b64 });
      }

      if (this.wavRack?.exportAssets) {
        try {
          const rackAssets = await this.wavRack.exportAssets();
          if (Array.isArray(rackAssets)) {
            rackAssets.forEach((a) => {
              if (a?.name && a?.base64) sampleEntries.push({ ...a, bank: b });
            });
          }
        } catch (_) {}
      }

      return { sf2Entries, sampleEntries };
    }

    async importBankMedia(bankIdx = 0, media = {}) {
      const b = Number(bankIdx) || 0;
      if (!media || typeof media !== "object") return false;
      for (const sf of media.sf2Entries || []) {
        if (!sf?.fileName || !sf?.base64) continue;
        try {
          const buf = base64ToArrayBuffer(sf.base64);
          await this.loadSf2Buffer(buf, b, sf.part || "r1", sf.fileName);
        } catch (_) {}
      }
      for (const smp of media.sampleEntries || []) {
        if (!smp?.name || !smp?.base64) continue;
        try {
          const buf = base64ToArrayBuffer(smp.base64);
          await this.loadAudioBuffer(buf, b, smp.part || "*", smp.name, true);
        } catch (_) {}
      }
      return true;
    }

    playSynthInstrument(prog, note, durSec = 0.35, vel = 100, bus = "lead", ch = 1) {
      const ctx = this.ensureContext(true);
      if (!ctx || !this.isChannelAudible(ch)) return false;
      const fx = this.channelFx[Number(ch)] || DEFAULT_FX;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = Number(prog) === 33 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(midiToFreq(note) * Math.pow(2, this.pitchBendSemitones / 12), now);

      const peak = clamp(((Number(vel) || 100) / 127) * 0.25, 0.01, 0.6, 0.2);
      const endAt = now + Math.max(0.08, Number(durSec) || 0.35);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, endAt);

      const dest = this._resolveBusDest(bus, ctx);
      osc.connect(g);
      g.connect(dest);
      this._routeTimeEffects(ctx, g, dest, fx, now);
      osc.start(now);
      osc.stop(endAt + 0.03);
      return true;
    }

    _getNoiseBuffer(ctx) {
      if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
        return this._noiseBuffer;
      }
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
      return buf;
    }

    _routeTimeEffects(ctx, sourceNode, destNode, fx, now) {
      const delayMix = clamp(fx.delay, 0, 1, 0);
      const echoMix = clamp(fx.echo, 0, 1, 0);
      const reverbMix = clamp(fx.reverb, 0, 1, 0);

      if (delayMix > 0.01) {
        const dNode = ctx.createDelay(1.2);
        dNode.delayTime.setValueAtTime(clamp(fx.delayTime, 0.05, 0.9, 0.28), now);
        const fb = ctx.createGain();
        fb.gain.setValueAtTime(clamp(fx.delayFeedback, 0, 0.85, 0.35), now);
        const dMix = ctx.createGain();
        dMix.gain.setValueAtTime(delayMix * 0.65, now);
        sourceNode.connect(dNode);
        dNode.connect(fb);
        fb.connect(dNode);
        dNode.connect(dMix);
        dMix.connect(destNode);
      }

      if (echoMix > 0.01) {
        [0.16, 0.32, 0.48].forEach((t, idx) => {
          const eDelay = ctx.createDelay(1.0);
          eDelay.delayTime.setValueAtTime(t, now);
          const eGain = ctx.createGain();
          eGain.gain.setValueAtTime(echoMix * Math.pow(0.55, idx + 1), now);
          sourceNode.connect(eDelay);
          eDelay.connect(eGain);
          eGain.connect(destNode);
        });
      }

      if (reverbMix > 0.01) {
        const conv = ctx.createConvolver();
        conv.buffer = this._getReverbImpulse(ctx);
        const rMix = ctx.createGain();
        rMix.gain.setValueAtTime(reverbMix * 0.6, now);
        sourceNode.connect(conv);
        conv.connect(rMix);
        rMix.connect(destNode);
      }
    }

    async loadStylePackage(styleJson) {
      if (!styleJson || typeof styleJson !== "object") return false;
      let normalized = styleJson;
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(styleJson);
        if (!res.ok || !res.style) return false;
        normalized = res.style;
      }
      const meta = normalized.meta || normalized;
      const mixer = normalized.mixer || normalized;
      this.activeStyle = normalized;
      this.setTempo(meta.tempo ?? 120);
      if (mixer.channelPrograms) {
        Object.entries(mixer.channelPrograms).forEach(([ch, prog]) => {
          this.setChannelProgram(ch, prog, mixer.channelBanks?.[ch] ?? 0);
        });
      }
      if (mixer.channelFx) {
        Object.entries(mixer.channelFx).forEach(([ch, fx]) => this.setChannelFx(ch, fx));
      }
      if (mixer.drumNoteVolumes) {
        Object.entries(mixer.drumNoteVolumes).forEach(([note, vol]) => this.setDrumPadVolume(note, vol));
      }
      this.mutedChannels = new Set((mixer.mutedChannels || []).map(Number));
      this.soloChannels = new Set((mixer.soloChannels || []).map(Number));
      this.pcmBank?.syncFromAudioEngine?.(this);
      return true;
    }

    playDrum(note, velocity = 100) {
      const ctx = this.ensureContext(true);
      if (!ctx || !this.isChannelAudible(10)) return false;
      const padVol = this.getDrumPadVolume(note);
      const fx = this.channelFx[10] || DEFAULT_FX;
      const vel = clamp(((Number(velocity) || 100) / 127) * padVol * fx.volume * this.expression, 0.02, 1.5, 0.8);

      if (this.wavRack?.play({ channel: 10, note, velocity: Math.round(vel * 127), bus: "drums" })) return true;
      if (this.pcmBank?.playDrum) {
        this.pcmBank.syncFromAudioEngine?.(this);
        return this.pcmBank.playDrum(note, Math.round(vel * 127), true);
      }

      const now = ctx.currentTime;
      const noise = ctx.createBufferSource();
      noise.buffer = this._getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(note === 38 || note === 40 ? 1100 : 7500, now);

      const g = ctx.createGain();
      const atk = clamp(fx.attack, 0, 0.08, 0.003);
      const rel = fx.cutTail ? 0.04 : clamp(fx.release, 0.04, 0.8, 0.14);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.35 * vel, now + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, now + atk + rel);

      const dest = this._resolveBusDest("drums", ctx);
      noise.connect(hp);
      hp.connect(g);
      g.connect(dest);
      this._routeTimeEffects(ctx, g, dest, fx, now);
      noise.start(now);
      noise.stop(now + atk + rel + 0.02);
      return true;
    }

    triggerChannelNote({ channel, note, velocity = 100, durSec = 0.35, prog, bus = "lead", preScaledVel = false }) {
      const ch = Number(channel);
      if (!this.isChannelAudible(ch)) return false;
      if (ch === 10 || ch === 9) return this.playDrum(note, velocity);

      const fx = this.channelFx[ch] || DEFAULT_FX;
      const velNorm = preScaledVel
        ? clamp(velocity / 127, 0.02, 1.5, 0.75)
        : clamp(((Number(velocity) || 100) / 127) * fx.volume * this.expression, 0.02, 1.5, 0.75);

      const atk = clamp(fx.attack, 0, 0.4, 0.005);
      const rel = fx.cutTail ? 0.04 : clamp(fx.release, 0.02, 1.5, 0.14);
      const totalDur = Math.max(0.08, Number(durSec) + rel);

      if (
        this.wavRack?.play({
          channel: ch,
          note,
          velocity: Math.round(velNorm * 127),
          durSec: totalDur,
          rootNote: 60,
          bus,
          pitchBend: this.pitchBendSemitones
        })
      ) {
        return true;
      }

      const program = prog ?? this.channelPrograms[ch] ?? 0;
      if (this.pcmBank?.playNote) {
        this.pcmBank.syncFromAudioEngine?.(this);
        return this.pcmBank.playNote(program, note, totalDur, Math.round(velNorm * 127), {
          pitchBend: this.pitchBendSemitones,
          modulation: this.modulation
        });
      }

      return this.playSynthInstrument(program, note, totalDur, Math.round(velNorm * 127), bus, ch);
    }
  }

  window.StyleAudioEngine = StyleAudioEngine;
})();
