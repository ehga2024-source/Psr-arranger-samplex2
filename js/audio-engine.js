(function () {
  "use strict";

  const MIXER_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];

  const clamp01 = (v, fallback = 1) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, n));
  };

  const clampGain = (v, max = 1.5, fallback = 1) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(max, n));
  };

  const clampProg = (p) => Math.max(0, Math.min(127, Math.round(Number(p) || 0)));

  const midiToFreq = (midi) => 440 * Math.pow(2, (Number(midi) - 69) / 12);

  function base64ToArrayBuffer(b64) {
    const bin = atob(String(b64 || ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  class FallbackWavRack {
    constructor(engine) {
      this.engine = engine;
      this.buffers = new Map();
      this.pending = new Map();
      this.activeSources = new Set();
      this.activePackId = null;
    }

    _makeKey(channel, note, name = "") {
      if (name) return `name:${String(name).toLowerCase()}`;
      return `ch:${Number(channel)}:n:${Number(note)}`;
    }

    clearMemoryRack() {
      this.stopAll();
      this.buffers.clear();
      this.pending.clear();
      this.activePackId = null;
    }

    setActivePack(packId = null) {
      this.activePackId = packId || null;
    }

    registerBuffer(audioBuffer, opts = {}) {
      if (!audioBuffer) return null;
      const ch = opts.channel != null ? Number(opts.channel) : null;
      const note = opts.note != null ? Number(opts.note) : null;
      const key =
        opts.key ||
        (ch != null && note != null
          ? this._makeKey(ch, note)
          : this._makeKey(0, 0, opts.name || `buf_${this.buffers.size}`));
      this.buffers.set(key, {
        buffer: audioBuffer,
        rootNote: Number.isFinite(Number(opts.rootNote)) ? Number(opts.rootNote) : (note ?? 60),
        volume: clampGain(opts.volume ?? 1.0, 1.5, 1.0),
        channel: ch,
        note,
        packId: opts.packId || this.activePackId || null,
        name: opts.name || key
      });
      return key;
    }

    queuePending(key, entry) {
      if (key && entry) this.pending.set(key, entry);
    }

    async hydratePendingBuffers() {
      const ctx = this.engine?.ensureContext?.(false);
      if (!ctx || !this.pending.size) return 0;
      let restored = 0;
      for (const [key, item] of Array.from(this.pending.entries())) {
        try {
          const arrBuf = item.arrayBuffer
            ? item.arrayBuffer.slice(0)
            : item.base64
              ? base64ToArrayBuffer(item.base64)
              : null;
          if (!arrBuf) continue;
          const decoded = await ctx.decodeAudioData(arrBuf);
          this.registerBuffer(decoded, {
            key,
            channel: item.channel,
            note: item.note,
            rootNote: item.rootNote ?? item.note ?? 60,
            volume: item.volume ?? 1.0,
            packId: item.packId || this.activePackId || null,
            name: item.name || key
          });
          this.pending.delete(key);
          restored++;
        } catch (_) {}
      }
      return restored;
    }

    _findEntry(channel, note, name = "") {
      if (name) {
        const byName = this.buffers.get(this._makeKey(0, 0, name));
        if (byName && (!this.activePackId || !byName.packId || byName.packId === this.activePackId)) return byName;
      }
      const exact = this.buffers.get(this._makeKey(channel, note));
      if (exact && (!this.activePackId || !exact.packId || exact.packId === this.activePackId)) return exact;

      let best = null;
      let bestDist = Infinity;
      for (const entry of this.buffers.values()) {
        if (entry.channel !== Number(channel)) continue;
        if (this.activePackId && entry.packId && entry.packId !== this.activePackId) continue;
        const dist = Math.abs((entry.note ?? 60) - Number(note));
        if (dist < bestDist) {
          bestDist = dist;
          best = entry;
        }
      }
      return bestDist <= 12 ? best : null;
    }

    play(opts = {}) {
      const engine = this.engine;
      const ctx = engine?.ensureContext?.(true);
      if (!ctx) return false;

      const channel = Number(opts.channel ?? 0);
      const note = Number(opts.note ?? 60);
      const entry = this._findEntry(channel, note, opts.name || "");
      if (!entry?.buffer) return false;

      const isDrum = channel === 10 || channel === 9;
      const fx = engine.getChannelFx(channel);
      if (fx.mute || fx.volume <= 0.005) return true;

      const normVel = Math.max(0.02, Math.min(1.25, (Number(opts.velocity ?? 92)) / 127));
      const gainScale = opts.preScaledVel ? 1.0 : fx.volume;
      const peak = Math.max(0.001, Math.min(1.35, normVel * entry.volume * gainScale * 0.85));

      const now = ctx.currentTime;
      const durSec = Math.max(0.04, Math.min(entry.buffer.duration || 4, Number(opts.durSec) || 0.45));

      try {
        const src = ctx.createBufferSource();
        src.buffer = entry.buffer;
        if (!isDrum) {
          const root = Number(opts.rootNote ?? entry.rootNote ?? 60);
          const bend = Number(opts.pitchBend ?? engine.pitchBendSemitones ?? 0);
          src.playbackRate.setValueAtTime(
            Math.max(0.25, Math.min(4.0, Math.pow(2, (note - root + bend) / 12))),
            now
          );
        }

        const g = ctx.createGain();
        const release = Math.max(0.02, Math.min(0.6, fx.release || 0.08));
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.008);
        if (!isDrum && entry.buffer.duration > durSec + 0.05) {
          g.gain.setValueAtTime(peak, Math.max(now + 0.015, now + durSec - release));
          g.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
        } else {
          g.gain.exponentialRampToValueAtTime(
            0.0001,
            now + Math.min(entry.buffer.duration || durSec, durSec + release)
          );
        }

        const dest = engine._resolveBusGain(opts.bus || (isDrum ? "drums" : "accompaniment"));
        src.connect(g);
        g.connect(dest);

        this.activeSources.add(src);
        src.onended = () => {
          this.activeSources.delete(src);
          try {
            src.disconnect();
            g.disconnect();
          } catch (_) {}
        };

        src.start(now);
        if (!isDrum) src.stop(now + durSec + release + 0.02);
        return true;
      } catch (_) {
        return false;
      }
    }

    stopAll() {
      for (const src of Array.from(this.activeSources)) {
        try {
          src.stop();
        } catch (_) {}
      }
      this.activeSources.clear();
    }
  }

  function createWavRack(engine) {
    const ExternalRack = window.MX1WavRack;
    if (typeof ExternalRack === "function") {
      try {
        const rack = new ExternalRack(engine);
        if (rack && typeof rack.play === "function") {
          if (!rack.engine) rack.engine = engine;
          return rack;
        }
      } catch (_) {}
    }
    return new FallbackWavRack(engine);
  }

  class StyleAudioEngine {
    constructor(opts = {}) {
      this.ctx = null;
      this.masterGain = null;
      this.acmpGain = null;
      this.drumsGain = null;
      this.leadGain = null;
      this._externalEqInserted = false;

      this.tempo = Number(opts.tempo) || 120;
      this.masterVolume = clamp01(opts.masterVolume ?? 0.85, 0.85);
      this.pitchBendSemitones = 0;
      this.modulation = 0;

      this.channelPrograms = {};
      this.channelBanks = {};
      this.channelFx = {};
      this.drumNoteVolumes = {};
      this.mutedChannels = [];
      this.soloChannels = [];

      MIXER_CHANNELS.forEach((ch) => {
        this.channelFx[ch] = { volume: 1.0, mute: false, release: 0.12, cutTail: false };
      });

      this.pcmBank = opts.pcmBank || null;
      this.wavRack = createWavRack(this);

      this.loopInfo = null;
      this.loopAsset = null;
      this.loopBuffer = null;
      this._loopSource = null;
      this._loopBus = null;
      this._loopGain = null;
      this._loopDecodingPromise = null;
      this.loopIsPlaying = false;
      this.loopVolume = clampGain(opts.loopVolume ?? 0.85, 1.5, 0.85);

      this.sf2Loaded = false;
      this.defaultSf2 = null;
      this.sf2Banks = new Map();
      this.sf2ByFileName = new Map();
      this.sampleEntries = new Map();

      this._activeNotes = new Set();
    }

    unlockAudio() {
      const ctx = this.ensureContext(true);
      if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      if (ctx && this.loopInfo && !this.loopBuffer) {
        void this.setLoopAsset(this.loopInfo);
      }
      return ctx;
    }

    ensureContext(resume = false) {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;

        this.acmpGain = this.ctx.createGain();
        this.acmpGain.gain.value = 1.0;

        this.drumsGain = this.ctx.createGain();
        this.drumsGain.gain.value = 1.0;

        this.leadGain = this.ctx.createGain();
        this.leadGain.gain.value = 1.0;

        this.acmpGain.connect(this.masterGain);
        this.drumsGain.connect(this.masterGain);
        this.leadGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        if (this.pcmBank && typeof this.pcmBank.attachAudio === "function") {
          this.pcmBank.attachAudio(this.ctx, this.masterGain);
        }
      }

      if (resume && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _resolveBusGain(bus) {
      this.ensureContext(false);
      if (bus === "drums") return this.drumsGain || this.masterGain || this.ctx?.destination;
      if (bus === "lead") return this.leadGain || this.masterGain || this.ctx?.destination;
      return this.acmpGain || this.masterGain || this.ctx?.destination;
    }

    _resolveBusDest(bus, ctx = null) {
      return this._resolveBusGain(bus) || ctx?.destination || null;
    }

    _ensureLoopBus() {
      const ctx = this.ensureContext(false);
      if (!ctx) return null;
      if (!this._loopBus || this._loopGain?.context !== ctx) {
        const gain = ctx.createGain();
        gain.gain.value = this.loopVolume;
        const dest = this._resolveBusGain("accompaniment");
        gain.connect(dest);
        this._loopGain = gain;
        this._loopBus = gain;
      }
      return this._loopBus;
    }

    setLoopVolume(val) {
      this.loopVolume = clampGain(val, 1.5, 0.85);
      if (this._loopGain && this.ctx) {
        this._loopGain.gain.setTargetAtTime(this.loopVolume, this.ctx.currentTime, 0.015);
      }
    }

    async _extractLoopArrayBuffer(info) {
      if (!info) return null;
      if (info.arrayBuffer instanceof ArrayBuffer) return info.arrayBuffer.slice(0);
      if (ArrayBuffer.isView(info.arrayBuffer)) return info.arrayBuffer.buffer.slice(0);
      if (info.blob instanceof Blob) return info.blob.arrayBuffer();
      if (info.audioBuffer && typeof info.audioBuffer.getChannelData === "function") {
        const numCh = info.audioBuffer.numberOfChannels || 1;
        const sr = info.audioBuffer.sampleRate || 44100;
        const len = info.audioBuffer.length || 0;
        const out = new ArrayBuffer(44 + len * numCh * 2);
        const view = new DataView(out);
        const writeStr = (off, s) => {
          for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
        };
        writeStr(0, "RIFF");
        view.setUint32(4, 36 + len * numCh * 2, true);
        writeStr(8, "WAVE");
        writeStr(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, numCh, true);
        view.setUint32(24, sr, true);
        view.setUint32(28, sr * numCh * 2, true);
        view.setUint16(32, numCh * 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, "data");
        view.setUint32(40, len * numCh * 2, true);
        let off = 44;
        for (let i = 0; i < len; i++) {
          for (let c = 0; c < numCh; c++) {
            const s = Math.max(-1, Math.min(1, info.audioBuffer.getChannelData(c)[i] || 0));
            view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
            off += 2;
          }
        }
        return out;
      }
      if (info.base64) {
        return base64ToArrayBuffer(info.base64);
      }
      return null;
    }

    async setLoopAsset(info = null, { autoStart = false } = {}) {
      this.stopLoop();
      if (!info) {
        this.loopInfo = null;
        this.loopAsset = null;
        this.loopBuffer = null;
        return false;
      }

      const normalized = {
        hash: info.hash || null,
        name: info.name || "loop.wav",
        mime: info.mime || "audio/wav",
        isLooping: info.isLooping !== false,
        blob: info.blob instanceof Blob ? info.blob : null,
        arrayBuffer: info.arrayBuffer instanceof ArrayBuffer ? info.arrayBuffer.slice(0) : null,
        base64: info.base64 || null,
        audioBuffer: info.audioBuffer || null
      };

      this.loopInfo = normalized;
      this.loopAsset = normalized;
      this.loopBuffer = null;

      const ctx = this.ensureContext(false);
      if (!ctx) return false;

      if (this._loopDecodingPromise) {
        await this._loopDecodingPromise.catch(() => null);
      }

      const decodeTask = (async () => {
        if (normalized.audioBuffer && typeof normalized.audioBuffer.getChannelData === "function") {
          return normalized.audioBuffer;
        }
        const arrBuf = await this._extractLoopArrayBuffer(normalized);
        if (!arrBuf || !arrBuf.byteLength) return null;
        return ctx.decodeAudioData(arrBuf.slice(0));
      })();

      this._loopDecodingPromise = decodeTask;
      try {
        const decoded = await decodeTask;
        if (this.loopInfo !== normalized) return false;
        this.loopBuffer = decoded;
        if (decoded && autoStart) {
          this.startLoop();
        }
        return Boolean(decoded);
      } catch (_) {
        this.loopBuffer = null;
        return false;
      } finally {
        if (this._loopDecodingPromise === decodeTask) {
          this._loopDecodingPromise = null;
        }
      }
    }

    async loadLoopBlob(blob, info = {}, opts = {}) {
      return this.setLoopAsset({ ...info, blob }, opts);
    }

    startLoop(opts = {}) {
      const shouldLoop = opts.loop != null ? Boolean(opts.loop) : this.loopInfo?.isLooping !== false;
      if (!this.loopBuffer) {
        if (this.loopInfo) {
          void this.setLoopAsset(this.loopInfo, { autoStart: true });
        }
        return false;
      }

      const ctx = this.ensureContext(true);
      if (!ctx) return false;

      this.stopLoop();

      const bus = this._ensureLoopBus();
      if (!bus) return false;

      try {
        const src = ctx.createBufferSource();
        src.buffer = this.loopBuffer;
        src.loop = shouldLoop;
        if (shouldLoop) {
          src.loopStart = 0;
          src.loopEnd = this.loopBuffer.duration || 0;
        }
        src.connect(bus);

        this._loopSource = src;
        this.loopIsPlaying = true;
        src.onended = () => {
          if (this._loopSource === src) {
            this._loopSource = null;
            this.loopIsPlaying = false;
          }
        };

        src.start(0);
        return true;
      } catch (_) {
        this._loopSource = null;
        this.loopIsPlaying = false;
        return false;
      }
    }

    stopLoop() {
      if (this._loopSource) {
        const src = this._loopSource;
        this._loopSource = null;
        try {
          src.onended = null;
        } catch (_) {}
        try {
          src.stop();
        } catch (_) {}
        try {
          src.disconnect();
        } catch (_) {}
      }
      this.loopIsPlaying = false;
    }

    setMasterVolume(val) {
      this.masterVolume = clamp01(val, 0.85);
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
      }
    }

    setTempo(bpm) {
      this.tempo = Math.max(40, Math.min(280, Math.round(Number(bpm) || 120)));
    }

    setPitchBend(semitones) {
      this.pitchBendSemitones = Math.max(-12, Math.min(12, Number(semitones) || 0));
    }

    setModulation(val) {
      this.modulation = clamp01(val, 0);
    }

    getChannelFx(ch) {
      const channel = Number(ch);
      const cur = this.channelFx[channel];
      return {
        volume: clampGain(cur?.volume ?? 1.0, 1.5, 1.0),
        mute: Boolean(cur?.mute),
        release: Math.max(0.01, Math.min(2.0, Number(cur?.release ?? 0.12) || 0.12)),
        cutTail: Boolean(cur?.cutTail)
      };
    }

    setChannelFx(ch, nextFx = {}) {
      const channel = Number(ch);
      const merged = { ...this.getChannelFx(channel), ...nextFx };
      this.channelFx[channel] = merged;
      return merged;
    }

    setChannelProgram(ch, prog, bank = 0) {
      const channel = Number(ch);
      this.channelPrograms[channel] = clampProg(prog);
      this.channelBanks[channel] = Math.max(0, Math.round(Number(bank) || 0));
    }

    applyBankSnapshot(snap = {}) {
      if (!snap || typeof snap !== "object") return;
      if (snap.tempo != null) this.setTempo(snap.tempo);

      this.channelPrograms = {};
      this.channelBanks = {};
      this.drumNoteVolumes = {};
      this.mutedChannels = [];
      this.soloChannels = [];
      MIXER_CHANNELS.forEach((ch) => {
        this.channelFx[ch] = { volume: 1.0, mute: false, release: 0.12, cutTail: false };
      });

      if (snap.channelPrograms && typeof snap.channelPrograms === "object") {
        Object.entries(snap.channelPrograms).forEach(([ch, prog]) => {
          this.channelPrograms[Number(ch)] = clampProg(prog);
        });
      }
      if (snap.channelBanks && typeof snap.channelBanks === "object") {
        Object.entries(snap.channelBanks).forEach(([ch, bank]) => {
          this.channelBanks[Number(ch)] = Math.max(0, Math.round(Number(bank) || 0));
        });
      }
      if (snap.channelFx && typeof snap.channelFx === "object") {
        Object.entries(snap.channelFx).forEach(([ch, fx]) => {
          if (fx && typeof fx === "object") this.setChannelFx(Number(ch), fx);
        });
      }
      if (snap.drumNoteVolumes && typeof snap.drumNoteVolumes === "object") {
        this.drumNoteVolumes = { ...snap.drumNoteVolumes };
      }
      if (Array.isArray(snap.mutedChannels)) this.mutedChannels = snap.mutedChannels.map(Number);
      if (Array.isArray(snap.soloChannels)) this.soloChannels = snap.soloChannels.map(Number);
    }

    refreshStyle(styEngine) {
      if (!styEngine) return;
      if (styEngine.tempo) this.setTempo(styEngine.tempo);
      this.channelPrograms = {};
      if (styEngine.channelPrograms) {
        Object.entries(styEngine.channelPrograms).forEach(([ch, prog]) => {
          this.channelPrograms[Number(ch)] = clampProg(prog);
        });
      }
      this.mutedChannels = Array.isArray(styEngine.mutedChannels) ? styEngine.mutedChannels.map(Number) : [];
      this.soloChannels = Array.isArray(styEngine.soloChannels) ? styEngine.soloChannels.map(Number) : [];
    }

    triggerChannelNote(opts = {}) {
      const ch = Number(opts.channel ?? 0);
      const note = Number(opts.note ?? 60);
      if (!Number.isFinite(note)) return false;

      const isDrum = ch === 10 || ch === 9;
      const fx = this.getChannelFx(ch);
      if (fx.mute || fx.volume <= 0.005) return true;

      const drumVol = isDrum ? clampGain(this.drumNoteVolumes?.[note] ?? 1.0, 1.5, 1.0) : 1.0;
      const baseVel = Math.max(1, Math.min(127, Number(opts.velocity ?? 92)));
      const singleScaledVel = Math.max(1, Math.min(127, Math.round(baseVel * fx.volume * drumVol)));

      const prog = clampProg(opts.prog ?? this.channelPrograms[ch] ?? (ch === 11 ? 33 : 0));
      const durSec = Math.max(0.05, Number(opts.durSec) || 0.35);
      const bus = opts.bus || (isDrum ? "drums" : ch === 11 ? "accompaniment" : "lead");

      if (
        this.wavRack?.play?.({
          channel: ch,
          note,
          velocity: singleScaledVel,
          durSec,
          rootNote: isDrum ? note : 60,
          bus,
          pitchBend: this.pitchBendSemitones,
          preScaledVel: true
        })
      ) {
        return true;
      }

      const bank = Number(this.channelBanks[ch] ?? 0);
      if (!isDrum && this.playChannelSf2Preset(ch, prog, note, durSec, singleScaledVel, bus, bank)) {
        return true;
      }

      if (!isDrum && this.pcmBank && (this.pcmBank.ready || this.pcmBank.bank?.size > 0)) {
        if (this.pcmBank.playFallback?.(prog, note, durSec, singleScaledVel, bus)) return true;
      }

      if (isDrum) {
        this.playDrum(note, singleScaledVel, bus);
        return true;
      }
      this.playSynthInstrument(prog, note, durSec, singleScaledVel, bus, ch);
      return true;
    }

    playDrum(note, velocity = 96, bus = "drums") {
      const ctx = this.ensureContext(true);
      if (!ctx) return;
      const now = ctx.currentTime;
      const vel = Math.max(0.05, Math.min(1.2, (Number(velocity) || 96) / 127));
      const dest = this._resolveBusGain(bus);
      const n = Number(note);

      if (n === 35 || n === 36) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(145, now);
        osc.frequency.exponentialRampToValueAtTime(46, now + 0.14);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.85 * vel, now + 0.005);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + 0.3);
        return;
      }

      if (n === 38 || n === 40 || n === 37) {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(n === 37 ? 420 : 195, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
        og.gain.setValueAtTime(0.45 * vel, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(og);
        og.connect(dest);
        osc.start(now);
        osc.stop(now + 0.13);

        const bufLen = Math.floor(ctx.sampleRate * 0.14);
        const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.45));
        const noise = ctx.createBufferSource();
        noise.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 1100;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.42 * vel, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        noise.connect(hp);
        hp.connect(ng);
        ng.connect(dest);
        noise.start(now);
        return;
      }

      const isOpen = n === 46 || n === 49;
      const dur = isOpen ? 0.26 : 0.065;
      const bufLen = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.35));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = isOpen ? 5500 : 7200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28 * vel, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(hp);
      hp.connect(g);
      g.connect(dest);
      src.start(now);
    }

    playSynthInstrument(prog = 0, note = 60, durSec = 0.35, velocity = 90, bus = "lead", ch = 0) {
      const ctx = this.ensureContext(true);
      if (!ctx) return;
      const now = ctx.currentTime;
      const p = clampProg(prog);
      const isBass = ch === 11 || (p >= 32 && p <= 39);
      const freq = midiToFreq(Number(note) + this.pitchBendSemitones);
      const vel = Math.max(0.03, Math.min(1.0, (Number(velocity) || 90) / 127));
      const dur = Math.max(0.06, Math.min(2.5, Number(durSec) || 0.35));

      const osc = ctx.createOscillator();
      osc.type = isBass ? "triangle" : p >= 56 && p <= 71 ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(freq, now);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(isBass ? Math.min(1200, freq * 4) : Math.min(6500, freq * 5), now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vel * (isBass ? 0.52 : 0.28), now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this._resolveBusGain(bus));

      osc.start(now);
      osc.stop(now + dur + 0.03);
    }

    async loadSf2Buffer(arrayBuffer, bank = 0, part = "r1", fileName = "bank.sf2") {
      if (!arrayBuffer) return null;
      const entry = {
        fileName,
        bank: Number(bank) || 0,
        part: String(part || "r1"),
        defaultRootNote: 60,
        samples: []
      };
      this.sf2ByFileName.set(fileName, entry);
      this.sf2Banks.set(Number(bank) || 0, entry);
      this.defaultSf2 = entry;
      this.sf2Loaded = true;
      return entry;
    }

    async loadSf2File(file, bank = 0, part = "r1") {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadSf2Buffer(buf, bank, part, file.name);
    }

    async loadAudioBuffer(arrayBuffer, bank = 0, part = "*", fileName = "sample.wav", registerInRack = true) {
      const ctx = this.ensureContext(true);
      if (!ctx || !arrayBuffer) return null;
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const key = `${Number(bank) || 0}:${String(part || "*")}`;
      const record = { name: fileName, bank: Number(bank) || 0, part: String(part || "*"), audioBuffer };
      this.sampleEntries.set(key, record);
      if (registerInRack && typeof this.wavRack?.registerBuffer === "function") {
        this.wavRack.registerBuffer(audioBuffer, {
          name: fileName,
          rootNote: 60,
          volume: 1.0,
          packId: this.wavRack.activePackId || null
        });
      }
      return record;
    }

    getSampleEntry(bank = 0, part = "r1") {
      return this.sampleEntries.get(`${Number(bank) || 0}:${String(part || "r1")}`) || null;
    }

    _pickSf2SampleForNote(sfEntry) {
      return sfEntry?.samples?.[0] || null;
    }

    playChannelSf2Preset(ch, prog, note, durSec, vel, bus = "lead", bank = 0) {
      const entry = this.sf2Banks.get(Number(bank) || 0) || this.defaultSf2;
      if (!entry?.samples?.length) return false;
      const ctx = this.ensureContext(true);
      const sample = this._pickSf2SampleForNote(entry, prog, note);
      if (!ctx || !sample?.buffer) return false;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = sample.buffer;
      const root = Number(sample.rootNote ?? entry.defaultRootNote ?? 60);
      src.playbackRate.setValueAtTime(
        Math.max(0.25, Math.min(4.0, Math.pow(2, (Number(note) - root) / 12))),
        now
      );
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.02, Math.min(1.0, (Number(vel) || 90) / 127)), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.08, Number(durSec) || 0.4));
      src.connect(g);
      g.connect(this._resolveBusGain(bus));
      src.start(now);
      src.stop(now + Math.max(0.1, Number(durSec) || 0.4) + 0.03);
      return true;
    }

    playCustomSampleNote(note, durSec, vel, bus, ch, bank = 0, part = "r1") {
      const rec = this.getSampleEntry(bank, part);
      if (!rec?.audioBuffer || typeof this.wavRack?.play !== "function") return false;
      return this.wavRack.play({
        channel: ch,
        note,
        velocity: vel,
        durSec,
        rootNote: 60,
        bus,
        name: rec.name,
        preScaledVel: true
      });
    }

    async exportBankMedia(bankIdx = 0) {
      const b = Number(bankIdx) || 0;
      const sampleEntries = [];
      for (const [key, rec] of this.sampleEntries.entries()) {
        if (!key.startsWith(`${b}:`)) continue;
        sampleEntries.push({ key, name: rec.name, bank: rec.bank, part: rec.part });
      }
      return { sf2Entries: [], sampleEntries };
    }

    async importBankMedia(bankIdx = 0, media = {}) {
      const b = Number(bankIdx) || 0;
      for (const smp of media?.sampleEntries || []) {
        if (!smp?.base64) continue;
        try {
          await this.loadAudioBuffer(
            base64ToArrayBuffer(smp.base64),
            b,
            smp.part || "*",
            smp.name || "sample.wav",
            true
          );
        } catch (_) {}
      }
    }

    stopAll() {
      this.stopLoop();
      this.wavRack?.stopAll?.();
      this._activeNotes.clear();
    }
  }

  window.StyleAudioEngine = StyleAudioEngine;
  window.AudioEngine = StyleAudioEngine;
})();
