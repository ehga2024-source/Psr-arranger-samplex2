(function () {
  "use strict";

  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];

  const DEFAULT_FX = Object.freeze({
    volume: 1.0,
    pan: 0.0,
    attack: 0.005,
    decay: 0.06,
    sustain: 0.85,
    release: 0.14,
    cutTail: false,
    cutoff: 8500,
    resonance: 1.0,
    chorus: 0.0,
    comp: 0.35,
    eq: 0,
    dry: 1.0,
    wet: 0.5,
    delay: 0.0,
    delayTime: 0.28,
    delayFeedback: 0.35,
    echo: 0.0,
    reverb: 0.0,
    bypass: false,
    mute: false
  });

  const NOTE_MAP = {
    C: 0, "C#": 1, Db: 1,
    D: 2, "D#": 3, Eb: 3,
    E: 4,
    F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8,
    A: 9, "A#": 10, Bb: 10,
    B: 11
  };

  const clampNum = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (clampNum(midi, 12, 127, 60) - 69) / 12);
  }

  function readAscii(view, offset, length) {
    let out = "";
    const end = Math.min(view.byteLength, offset + length);
    for (let i = offset; i < end; i++) out += String.fromCharCode(view.getUint8(i));
    return out;
  }

  function isSf2BufferHeader(arrayBuffer) {
    if (!arrayBuffer || arrayBuffer.byteLength < 12) return false;
    const view = new DataView(arrayBuffer);
    return readAscii(view, 0, 4) === "RIFF" && readAscii(view, 8, 4) === "sfbk";
  }

  function parseNoteFromFilename(fileName = "") {
    const base = String(fileName).replace(/\.[^.]+$/, "");
    const match = base.match(/(?:^|[^A-Ga-g])([A-Ga-g][#b]?)[-_]?(-?\d{1,2})(?:$|[^0-9])/);
    if (!match) return 60;
    const pitchName = match[1].charAt(0).toUpperCase() + match[1].slice(1);
    const octave = Number(match[2]);
    if (!(pitchName in NOTE_MAP) || !Number.isFinite(octave)) return 60;
    return Math.round(clampNum((octave + 1) * 12 + NOTE_MAP[pitchName], 12, 120, 60));
  }

  function createImpulseBuffer(ctx, seconds = 1.7, decay = 2.3) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return impulse;
  }

  function arrayBufferToBase64(buf) {
    const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function parseSf2SampleBuffers(arrayBuffer, ctx) {
    const result = { samples: [], defaultBuffer: null, defaultRootNote: 60 };
    if (!arrayBuffer || !ctx || arrayBuffer.byteLength < 16 || !isSf2BufferHeader(arrayBuffer)) return result;

    const view = new DataView(arrayBuffer);
    let smplInfo = null;
    const shdrList = [];

    const parseListChunks = (start, end, depth = 0) => {
      if (depth > 10) return;
      let pos = start;
      while (pos + 8 <= end) {
        const chunkId = readAscii(view, pos, 4);
        const chunkSize = view.getUint32(pos + 4, true);
        const dataStart = pos + 8;
        if (dataStart + chunkSize > end) {
          pos += 8;
          continue;
        }
        const dataEnd = dataStart + chunkSize;

        if (chunkId === "LIST" && dataStart + 4 <= dataEnd) {
          parseListChunks(dataStart + 4, dataEnd, depth + 1);
        } else if (chunkId === "smpl" && chunkSize >= 4) {
          smplInfo = { offset: dataStart, size: chunkSize };
        } else if (chunkId === "shdr" && chunkSize >= 46) {
          for (let p = dataStart; p + 46 <= dataEnd; p += 46) {
            const name = readAscii(view, p, 20).replace(/\0+$/, "").trim() || `SF2 Sample ${shdrList.length + 1}`;
            const dwStart = view.getUint32(p + 20, true);
            const dwEnd = view.getUint32(p + 24, true);
            const dwStartloop = view.getUint32(p + 28, true);
            const dwEndloop = view.getUint32(p + 32, true);
            const dwSampleRate = view.getUint32(p + 36, true) || 44100;
            const byOriginalPitch = view.getUint8(p + 40);
            const chPitchCorrection = view.getInt8(p + 41);
            const sampleType = view.getUint16(p + 44, true);

            const rootNote = byOriginalPitch >= 12 && byOriginalPitch <= 120 ? byOriginalPitch + chPitchCorrection / 100 : 60;
            shdrList.push({
              name,
              dwStart,
              dwEnd,
              dwStartloop,
              dwEndloop,
              sampleRate: clampNum(dwSampleRate, 8000, 96000, 44100),
              rootNote,
              sampleType
            });
          }
        }
        pos = dataEnd + (chunkSize % 2);
      }
    };

    parseListChunks(12, view.byteLength, 0);

    if (smplInfo && smplInfo.size >= 4) {
      const totalPcmSamples = Math.floor(smplInfo.size / 2);
      const pcm16 = new Int16Array(arrayBuffer, smplInfo.offset, totalPcmSamples);

      for (const hdr of shdrList) {
        if ((hdr.sampleType & 0x8000) !== 0 || hdr.sampleType === 8) continue;
        const s0 = Math.max(0, Math.min(totalPcmSamples - 1, hdr.dwStart));
        const s1 = Math.max(s0 + 1, Math.min(totalPcmSamples, hdr.dwEnd));
        const len = s1 - s0;
        if (len < 8) continue;

        const audioBuf = ctx.createBuffer(1, len, hdr.sampleRate);
        const chData = audioBuf.getChannelData(0);
        for (let i = 0; i < len; i++) chData[i] = pcm16[s0 + i] / 32768;

        result.samples.push({
          name: hdr.name,
          buffer: audioBuf,
          audioBuffer: audioBuf,
          rootNote: hdr.rootNote,
          loop: hdr.dwEndloop > hdr.dwStartloop + 16,
          loopStart: Math.max(0, (hdr.dwStartloop - hdr.dwStart) / hdr.sampleRate),
          loopEnd: Math.min(audioBuf.duration, Math.max(0.01, (hdr.dwEndloop - hdr.dwStart) / hdr.sampleRate)),
          edit: null
        });
      }

      if (!result.samples.length && totalPcmSamples >= 32) {
        const audioBuf = ctx.createBuffer(1, totalPcmSamples, 44100);
        const chData = audioBuf.getChannelData(0);
        for (let i = 0; i < totalPcmSamples; i++) chData[i] = pcm16[i] / 32768;
        result.samples.push({
          name: "SF2 PCM",
          buffer: audioBuf,
          audioBuffer: audioBuf,
          rootNote: 60,
          loop: false,
          loopStart: 0,
          loopEnd: audioBuf.duration,
          edit: null
        });
      }
    }

    if (result.samples.length) {
      result.defaultBuffer = result.samples[0].buffer;
      result.defaultRootNote = result.samples[0].rootNote;
    }
    return result;
  }

  function parseWave16Buffer(arrayBuffer, ctx) {
    if (!arrayBuffer || !ctx || arrayBuffer.byteLength < 44) return null;
    const view = new DataView(arrayBuffer);
    if (readAscii(view, 0, 4) !== "RIFF" || readAscii(view, 8, 4) !== "WAVE") return null;

    let fmtRate = 44100;
    let fmtChannels = 1;
    let fmtBits = 16;
    let dataStart = -1;
    let dataSize = 0;

    let pos = 12;
    while (pos + 8 <= view.byteLength) {
      const id = readAscii(view, pos, 4);
      const sz = view.getUint32(pos + 4, true);
      const bodyStart = pos + 8;
      const bodyEnd = Math.min(view.byteLength, bodyStart + sz);

      if (id === "fmt " && bodyStart + 16 <= bodyEnd) {
        fmtChannels = clampNum(view.getUint16(bodyStart + 2, true), 1, 2, 1);
        fmtRate = clampNum(view.getUint32(bodyStart + 4, true), 8000, 96000, 44100);
        fmtBits = view.getUint16(bodyStart + 14, true) || 16;
      } else if (id === "data") {
        dataStart = bodyStart;
        dataSize = bodyEnd - bodyStart;
        break;
      }
      pos = bodyEnd + (sz % 2);
    }

    if (dataStart < 0 || dataSize < 32 || fmtBits !== 16) return null;
    const frameBytes = 2 * fmtChannels;
    const frames = Math.floor(dataSize / frameBytes);
    if (frames < 16) return null;

    const audioBuf = ctx.createBuffer(fmtChannels, frames, fmtRate);
    for (let ch = 0; ch < fmtChannels; ch++) {
      const outCh = audioBuf.getChannelData(ch);
      for (let i = 0; i < frames; i++) outCh[i] = view.getInt16(dataStart + i * frameBytes + ch * 2, true) / 32768;
    }
    return audioBuf;
  }

  function createBufferFactory(ctx) {
    if (typeof ctx?.createBuffer === "function") return ctx;
    if (typeof window.OfflineAudioContext === "function") return new window.OfflineAudioContext(1, 1, 44100);
    return null;
  }

  function pickNearestByRoot(items, targetNote, getBuffer) {
    const valid = (Array.isArray(items) ? items : []).filter((it) => Boolean(getBuffer(it)));
    if (!valid.length) return null;
    const target = Number(targetNote) || 60;
    let best = valid[0];
    let bestDist = Math.abs((Number(best.edit?.rootNote ?? best.rootNote) || 60) - target);
    for (const it of valid) {
      const dist = Math.abs((Number(it.edit?.rootNote ?? it.rootNote) || 60) - target);
      if (dist < bestDist) {
        best = it;
        bestDist = dist;
      }
    }
    return best;
  }

  function computePitchRate(note, item, pitchBendSemitones = 0) {
    const edit = item.edit || {};
    const root = Number.isFinite(Number(edit.rootNote)) ? Number(edit.rootNote) : Number(item.rootNote) || 60;
    const fineCents = Number.isFinite(Number(edit.fineTuneCents)) ? Number(edit.fineTuneCents) : 0;
    const bend = Number(pitchBendSemitones) || 0;
    return clampNum(Math.pow(2, (Number(note) - root + fineCents / 100 + bend) / 12), 0.25, 4.0, 1);
  }

  class AudioEngine {
    constructor(opts = {}) {
      this.AudioCtx = window.AudioContext || window.webkitAudioContext || null;
      this.ctx = opts.ctx || null;

      this.masterGain = null;
      this.acmpGain = null;
      this.leadGain = null;
      this.drumsGain = null;

      // Compresor opcional (desactivado por defecto para no bombear como MX1 Style Creator)
      this.useCompressor = opts.useCompressor === true;
      this.compressorNode = null;

      this.acmpEqNode = null;
      this.leadEqNode = null;
      this.drumsEqNode = null;
      this.chorusDelay = null;
      this.chorusLfo = null;
      this.chorusLfoGain = null;
      this.chorusWetGain = null;

      this._reverbSend = null;
      this._reverbNode = null;
      this._reverbOut = null;
      this._delaySend = null;
      this._delayNode = null;
      this._delayFb = null;
      this._delayOut = null;

      this.masterVolume = 0.85;
      this.tempo = 120;
      this.pitchBend = 0;
      this.pitchBendSemitones = 0;
      this.modulation = 0;
      this.expression = 1;

      this.pcmBank = opts.pcmBank || window.korgPcmBank || null;
      this.wavRack = opts.wavRack || (typeof window.MX1WavRack === "function" ? new window.MX1WavRack(this) : null);

      this.sf2Loaded = false;
      this.sf2Banks = new Map();
      this.sf2ByFileName = new Map();
      this.defaultSf2 = null;

      this.channelPrograms = { 10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65 };
      this.channelBanks = {};
      this.channelFx = {};
      this.mutedChannels = new Set();
      this.soloChannels = new Set();
      this.drumPadVolumes = new Map();
      this.sampleBanks = new Map();
      this.activeStyle = null;

      this._noiseBuffer = null;
      this._reverbImpulse = null;
      this._mediaDest = null;
      this._mediaRecorder = null;
      this._recordedChunks = [];
      this._masterConnectedToDest = false;
      this._masterConnectedToMedia = false;

      CHANNELS.forEach((ch) => {
        this.channelFx[ch] = { ...DEFAULT_FX };
      });
    }

    _busSink() {
      return this.useCompressor && this.compressorNode ? this.compressorNode : this.masterGain;
    }

    _ensureMasterDestination(ctx) {
      if (!ctx || !this.masterGain) return;
      const sink = this._busSink();
      try {
        if (this.useCompressor && this.compressorNode && this.masterGain.numberOfInputs === 0) {
          this.compressorNode.connect(this.masterGain);
        }
        if (!this._masterConnectedToDest) {
          this.masterGain.connect(ctx.destination);
          this._masterConnectedToDest = true;
        }
        if (this._mediaDest && !this._masterConnectedToMedia) {
          this.masterGain.connect(this._mediaDest);
          this._masterConnectedToMedia = true;
        }
        if (sink && this.drumsGain && this.drumsGain.numberOfOutputs === 0) {
          this.drumsGain.connect(sink);
          this.acmpGain?.connect(sink);
          this.leadGain?.connect(sink);
        }
      } catch (_) {}
    }

    _applyMasterGainNow(ctx, vol = this.masterVolume) {
      if (!ctx || !this.masterGain) return;
      const clamped = clampNum(vol, 0, 1, 0);
      const now = ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(clamped, now);
    }

    async unlockAudio() {
      const ctx = this.ensureContext(true);
      if (!ctx) return null;
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        try {
          await ctx.resume();
        } catch (err) {
          console.warn("[AudioEngine] unlockAudio resume error:", err);
        }
      }
      this._ensureMasterDestination(ctx);
      this._applyMasterGainNow(ctx, this.masterVolume);
      this.wavRack?.hydratePendingBuffers?.().catch(() => {});
      return ctx;
    }

    ensureContext(allowCreate = false) {
      if (!this.AudioCtx) return null;

      if (!this.ctx) {
        if (!allowCreate) return null;
        this.ctx = window.__mx1AudioCtx || (window.__mx1AudioCtx = new this.AudioCtx());
        this._masterConnectedToDest = false;
        this._masterConnectedToMedia = false;

        const now = this.ctx.currentTime;
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.masterVolume > 0 ? this.masterVolume : 0.9, now);

        if (this.useCompressor) {
          this.compressorNode = this.ctx.createDynamicsCompressor();
          this.compressorNode.threshold.value = -8;
          this.compressorNode.knee.value = 18;
          this.compressorNode.ratio.value = 2;
          this.compressorNode.attack.value = 0.008;
          this.compressorNode.release.value = 0.2;
          this.compressorNode.connect(this.masterGain);
        }

        const sink = this._busSink();

        const makeBus = (gainVal, eqType, eqFreq, eqQ) => {
          const g = this.ctx.createGain();
          g.gain.value = gainVal;
          const eq = this.ctx.createBiquadFilter();
          eq.type = eqType;
          eq.frequency.value = eqFreq;
          eq.Q.value = eqQ;
          eq.gain.value = 0;
          g.connect(eq);
          eq.connect(sink);
          return { gain: g, eq };
        };

        const acmp = makeBus(0.9, "peaking", 650, 1.1);
        const lead = makeBus(0.95, "peaking", 1400, 1.0);
        const drums = makeBus(0.98, "lowshelf", 120, 1.0);
        this.acmpGain = acmp.gain;
        this.acmpEqNode = acmp.eq;
        this.leadGain = lead.gain;
        this.leadEqNode = lead.eq;
        this.drumsGain = drums.gain;
        this.drumsEqNode = drums.eq;

        this.chorusDelay = this.ctx.createDelay(0.1);
        this.chorusDelay.delayTime.value = 0.018;

        this.chorusLfo = this.ctx.createOscillator();
        this.chorusLfo.type = "sine";
        this.chorusLfo.frequency.value = 1.35;

        this.chorusLfoGain = this.ctx.createGain();
        this.chorusLfoGain.gain.setValueAtTime(0.0, now);

        this.chorusWetGain = this.ctx.createGain();
        this.chorusWetGain.gain.setValueAtTime(0.0, now);

        this.chorusLfo.connect(this.chorusLfoGain);
        this.chorusLfoGain.connect(this.chorusDelay.delayTime);
        this.chorusLfo.start();
        this.chorusLfoGain.gain.setTargetAtTime(0.004, now + 0.03, 0.02);

        this.acmpEqNode.connect(this.chorusDelay);
        this.leadEqNode.connect(this.chorusDelay);
        this.chorusDelay.connect(this.chorusWetGain);
        this.chorusWetGain.connect(sink);

        // Buses globales compartidos (evita desvanecimiento por crear Convolver/Delay en cada nota)
        this._reverbSend = this.ctx.createGain();
        this._reverbSend.gain.value = 1.0;
        this._reverbNode = this.ctx.createConvolver();
        this._reverbNode.buffer = this._getReverbImpulse(this.ctx);
        this._reverbOut = this.ctx.createGain();
        this._reverbOut.gain.value = 0.42;
        this._reverbSend.connect(this._reverbNode);
        this._reverbNode.connect(this._reverbOut);
        this._reverbOut.connect(sink);

        this._delaySend = this.ctx.createGain();
        this._delaySend.gain.value = 1.0;
        this._delayNode = this.ctx.createDelay(1.2);
        this._delayNode.delayTime.value = 0.28;
        this._delayFb = this.ctx.createGain();
        this._delayFb.gain.value = 0.35;
        this._delayOut = this.ctx.createGain();
        this._delayOut.gain.value = 0.42;
        this._delaySend.connect(this._delayNode);
        this._delayNode.connect(this._delayFb);
        this._delayFb.connect(this._delayNode);
        this._delayNode.connect(this._delayOut);
        this._delayOut.connect(sink);

        this._ensureMasterDestination(this.ctx);
        this.wavRack?.hydratePendingBuffers?.().catch(() => {});
      } else if (allowCreate) {
        this._ensureMasterDestination(this.ctx);
      }

      this.pcmBank?.attachAudio?.(this.ctx, this.masterGain || this.ctx.destination);

      const targetVol = this.masterVolume > 0 ? this.masterVolume : 0.85;
      if (allowCreate && this.ctx) {
        const now = this.ctx.currentTime;
        if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
          this.ctx
            .resume()
            .then(() => {
              if (!this.ctx) return;
              this._ensureMasterDestination(this.ctx);
              this._applyMasterGainNow(this.ctx, this.masterVolume > 0 ? this.masterVolume : targetVol);
            })
            .catch((err) => console.warn("[AudioEngine] resume error:", err));
        } else {
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setTargetAtTime(targetVol, now, 0.02);
        }
      }
      return this.ctx;
    }

    _getNoiseBuffer(ctx) {
      if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) return this._noiseBuffer;
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
      return buf;
    }

    _getReverbImpulse(ctx) {
      if (!this._reverbImpulse || this._reverbImpulse.sampleRate !== ctx.sampleRate) {
        this._reverbImpulse = createImpulseBuffer(ctx, 1.7, 2.3);
      }
      return this._reverbImpulse;
    }

    _applyPanAndOutput(ctx, node, destNode, fx, now) {
      const dry = fx?.bypass ? 1.0 : clampNum(fx?.dry, 0, 1.5, 1.0);
      const dryGain = ctx.createGain();
      dryGain.gain.setValueAtTime(dry, now);
      node.connect(dryGain);

      const panVal = clampNum(fx?.pan, -1, 1, 0);
      if (typeof ctx.createStereoPanner === "function") {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(panVal, now);
        dryGain.connect(panner);
        panner.connect(destNode);
        return panner;
      }

      dryGain.connect(destNode);
      return dryGain;
    }

    _routeTimeEffects(ctx, sourceNode, _destNode, fx, now) {
      if (!fx || fx.bypass) return;

      const wetScale = clampNum(fx.wet, 0, 1.5, 0.5);
      const delayMix = clampNum(fx.delay, 0, 1, 0) * wetScale;
      const echoMix = clampNum(fx.echo, 0, 1, 0) * wetScale;
      const reverbMix = clampNum(fx.reverb, 0, 1, 0) * wetScale;

      if ((delayMix > 0.01 || echoMix > 0.01) && this._delaySend && this._delayNode && this._delayFb) {
        const dt = clampNum(fx.delayTime, 0.05, 0.9, 0.28);
        const fb = clampNum(fx.delayFeedback, 0, 0.68, 0.35);
        this._delayNode.delayTime.setTargetAtTime(dt, now, 0.02);
        this._delayFb.gain.setTargetAtTime(fb, now, 0.02);

        const dMix = ctx.createGain();
        dMix.gain.setValueAtTime(Math.min(0.6, (delayMix + echoMix * 0.6) * 0.5), now);
        sourceNode.connect(dMix);
        dMix.connect(this._delaySend);
      }

      if (reverbMix > 0.01 && this._reverbSend) {
        const rMix = ctx.createGain();
        rMix.gain.setValueAtTime(Math.min(0.65, reverbMix * 0.45), now);
        sourceNode.connect(rMix);
        rMix.connect(this._reverbSend);
      }
    }

    setMasterVolume(val) {
      this.masterVolume = clampNum(val, 0, 1, 0);
      if (this.masterGain && this.ctx) {
        this._ensureMasterDestination(this.ctx);
        this._applyMasterGainNow(this.ctx, this.masterVolume);
      }
    }

    setTempo(bpm) {
      this.tempo = clampNum(bpm, 40, 280, 120);
    }

    setPitchBend(val) {
      const n = Number(val) || 0;
      this.pitchBend = n;
      this.pitchBendSemitones = clampNum(n, -24, 24, 0);
      this.pcmBank?.setPitchBend?.(this.pitchBendSemitones);
    }

    setModulation(val) {
      this.modulation = clampNum(val, 0, 1, 0);
      this.pcmBank?.setModulation?.(this.modulation);
    }

    setChannelProgram(ch, prog, bank = 0) {
      const channel = Number(ch);
      this.channelPrograms[channel] = Number(prog) || 0;
      this.channelBanks[channel] = Number(bank) || 0;
    }

    _applyChannelMap(programs, banks) {
      if (!programs || typeof programs !== "object") return;
      Object.entries(programs).forEach(([ch, prog]) => this.setChannelProgram(ch, prog, banks?.[ch] ?? 0));
    }

    setSoloChannels(channels = []) {
      this.soloChannels = new Set((Array.isArray(channels) ? channels : []).map(Number));
    }

    isChannelAudible(ch) {
      const c = Number(ch);
      const fx = this.channelFx[c] || DEFAULT_FX;
      if (fx.mute || this.mutedChannels.has(c)) return false;
      if (Number.isFinite(Number(fx.volume)) && Number(fx.volume) <= 0.005) return false;
      return this.soloChannels.size > 0 ? this.soloChannels.has(c) : true;
    }

    refreshStyle(sty) {
      if (!sty) return;
      if (sty.tempo) this.setTempo(sty.tempo);
      this._applyChannelMap(sty.channelPrograms, sty.channelBanks);
    }

    setChorus(amount) {
      const ctx = this.ensureContext(false);
      if (!ctx || !this.chorusWetGain) return;
      this.chorusWetGain.gain.setTargetAtTime(clampNum(amount, 0, 1, 0) * 0.5, ctx.currentTime, 0.02);
    }

    setCompressor(amount) {
      const ctx = this.ensureContext(false);
      if (!ctx || !this.compressorNode) return;
      const compAmt = clampNum(amount, 0, 1, 0);
      this.compressorNode.threshold.setTargetAtTime(-6 - compAmt * 12, ctx.currentTime, 0.02);
      this.compressorNode.ratio.setTargetAtTime(1.5 + compAmt * 2.0, ctx.currentTime, 0.02);
    }

    setEq(ch, dbVal, allowCreate = false) {
      const ctx = this.ensureContext(allowCreate);
      if (!ctx) return;
      const channel = Number(ch);
      const eqDb = clampNum(dbVal, -12, 12, 0);
      const now = ctx.currentTime;
      if (channel === 10 || channel === 9) this.drumsEqNode?.gain.setTargetAtTime(eqDb, now, 0.02);
      else if (channel === 15 || channel === 16) this.leadEqNode?.gain.setTargetAtTime(eqDb, now, 0.02);
      else this.acmpEqNode?.gain.setTargetAtTime(eqDb, now, 0.02);
    }

    applyBankSnapshot(bankData) {
      if (!bankData || typeof bankData !== "object") return;
      if (bankData.tempo) this.setTempo(bankData.tempo);
      this._applyChannelMap(bankData.channelPrograms, bankData.channelBanks);
      if (bankData.channelFx && typeof bankData.channelFx === "object") {
        Object.entries(bankData.channelFx).forEach(([ch, fx]) => this.setChannelFx(ch, fx));
      }
      if (bankData.drumNoteVolumes && typeof bankData.drumNoteVolumes === "object") {
        Object.entries(bankData.drumNoteVolumes).forEach(([note, vol]) => this.setDrumPadVolume(note, vol));
      }
      if (Array.isArray(bankData.mutedChannels)) {
        this.mutedChannels = new Set(bankData.mutedChannels.map(Number));
      }
      if (Array.isArray(bankData.soloChannels)) {
        this.setSoloChannels(bankData.soloChannels);
      }
      this.pcmBank?.syncFromAudioEngine?.(this);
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
      this.applyBankSnapshot({
        tempo: meta.tempo ?? 120,
        channelPrograms: mixer.channelPrograms,
        channelBanks: mixer.channelBanks,
        channelFx: mixer.channelFx,
        drumNoteVolumes: mixer.drumNoteVolumes,
        mutedChannels: mixer.mutedChannels,
        soloChannels: mixer.soloChannels
      });
      return true;
    }

    setDrumPadVolume(note, vol) {
      const n = Number(note);
      const clamped = clampNum(vol, 0, 1.5, 1.0);
      this.drumPadVolumes.set(n, clamped);
      this.pcmBank?.setDrumPadVolume?.(n, clamped);
    }

    getDrumPadVolume(note) {
      const v = this.drumPadVolumes.get(Number(note));
      return Number.isFinite(v) ? v : 1.0;
    }

    setChannelFx(ch, fx = {}, allowCreate = false) {
      const channel = Number(ch);
      const merged = { ...(this.channelFx[channel] || DEFAULT_FX), ...fx };
      this.channelFx[channel] = merged;
      if (fx.mute === true) this.mutedChannels.add(channel);
      if (fx.mute === false) this.mutedChannels.delete(channel);
      if (fx.comp !== undefined && allowCreate && this.useCompressor) this.setCompressor(fx.comp);
      if (fx.chorus !== undefined && allowCreate) this.setChorus(fx.chorus);
      if (fx.eq !== undefined) this.setEq(channel, fx.eq, allowCreate);
    }

    _resolveBusDest(bus, ctx) {
      if (bus === "accompaniment") return this.acmpGain || this.masterGain || ctx.destination;
      if (bus === "drums") return this.drumsGain || this.masterGain || ctx.destination;
      return this.leadGain || this.masterGain || ctx.destination;
    }

    async loadSf2Buffer(arrayBuffer, bank = 0, part = "*", fileName = "", allowCreate = true) {
      if (!arrayBuffer) return null;
      const bufCtx = createBufferFactory(this.ensureContext(allowCreate));
      if (!bufCtx) return null;

      const parsed = parseSf2SampleBuffers(arrayBuffer, bufCtx);
      if (!parsed.samples.length) return null;

      const cleanBank = Math.max(0, Number(bank) || 0);
      const entry = {
        fileName: fileName || "soundfont.sf2",
        bank: cleanBank,
        part: String(part || "*").toLowerCase(),
        samples: parsed.samples,
        defaultBuffer: parsed.defaultBuffer,
        defaultRootNote: parsed.defaultRootNote,
        rawBuffer: arrayBuffer
      };

      this.sf2ByFileName.set(entry.fileName, entry);
      if (!this.sf2Banks.has(`${cleanBank}:*`)) this.sf2Banks.set(`${cleanBank}:*`, entry);
      if (!this.defaultSf2) this.defaultSf2 = entry;
      this.sf2Loaded = true;
      return entry;
    }

    async loadSf2File(file, bank = 0, part = "*", allowCreate = true) {
      if (!file) return null;
      return this.loadSf2Buffer(await file.arrayBuffer(), bank, part, file.name, allowCreate);
    }

    async hydrateSf2FromStored(fileName, arrayBuffer, bank = 0, part = "*") {
      if (!fileName || !arrayBuffer) return null;
      return this.loadSf2Buffer(arrayBuffer, bank, part, fileName, false);
    }

    playChannelSf2Preset(channel, prog, note, durSec = 0.35, velocity = 95, bus = "lead", bank = 0, part = null) {
      const hasAnySf2 = this.sf2Loaded || Boolean(this.defaultSf2) || this.sf2Banks.size > 0 || this.sf2ByFileName.size > 0;
      if (!hasAnySf2) return false;
      const ctx = this.ensureContext(true);
      if (!ctx) return false;

      const b = Math.max(0, Number(bank) || 0);
      const pKey = part ? String(part).toLowerCase() : null;
      const entry =
        (pKey && this.sf2Banks.get(`${b}:${pKey}`)) ||
        this.sf2Banks.get(`${b}:*`) ||
        this.defaultSf2 ||
        this.sf2ByFileName.values().next().value ||
        this.sf2Banks.values().next().value;

      const chosen = pickNearestByRoot(entry?.samples, note, (s) => (s?.buffer?.duration >= 0.01 ? s.buffer : null));
      if (!chosen?.buffer) return false;

      const dest = this._resolveBusDest(bus, ctx);
      const vel = clampNum((Number(velocity) || 95) / 127, 0.05, 1.25, 0.75);
      const now = ctx.currentTime;
      const edit = chosen.edit || {};
      const rate = computePitchRate(note, chosen, this.pitchBendSemitones);
      const fx = channel !== null ? this.channelFx[Number(channel)] || DEFAULT_FX : DEFAULT_FX;

      try {
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        src.buffer = chosen.buffer;
        src.playbackRate.setValueAtTime(rate, now);

        const cutoff = fx.bypass
          ? 8500
          : Number.isFinite(Number(edit.cutoffHz))
            ? Number(edit.cutoffHz)
            : clampNum(fx.cutoff, 120, 18000, 8500);
        const res = fx.bypass
          ? 1.0
          : Number.isFinite(Number(edit.resonanceQ))
            ? Number(edit.resonanceQ)
            : clampNum(fx.resonance, 0.2, 18, 1.0);

        filter.type = "lowpass";
        filter.frequency.setValueAtTime(cutoff, now);
        filter.Q.setValueAtTime(res, now);

        const effDur = fx.cutTail ? Math.min(0.14, Math.max(0.04, Number(durSec) || 0.12)) : Math.max(0.08, Number(durSec) || 0.35);
        const peak = (Number.isFinite(Number(edit.gainScale)) ? Number(edit.gainScale) : 0.95) * vel;

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(Math.max(0.04, peak), now + 0.008);
        gain.gain.setValueAtTime(Math.max(0.04, peak * 0.92), now + Math.max(0.015, effDur - 0.03));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + effDur);

        src.connect(filter);
        filter.connect(gain);
        this._applyPanAndOutput(ctx, gain, dest, fx, now);
        this._routeTimeEffects(ctx, gain, dest, fx, now);
        src.start(now);
        src.stop(now + effDur + 0.02);
        this.sf2Loaded = true;
        return true;
      } catch (err) {
        console.warn("[AudioEngine] playChannelSf2Preset error:", err);
        return false;
      }
    }

    async loadAudioBuffer(arrayBuffer, bank = 0, part = "*", fileName = "", append = false, allowCreate = true) {
      if (!arrayBuffer) return null;
      const bufCtx = createBufferFactory(this.ensureContext(allowCreate));
      if (!bufCtx) return null;

      if (isSf2BufferHeader(arrayBuffer)) {
        const sf2Res = await this.loadSf2Buffer(arrayBuffer, bank, part, fileName, allowCreate);
        if (sf2Res?.defaultBuffer) {
          return { fileName: sf2Res.fileName, audioBuffer: sf2Res.defaultBuffer, rootNote: sf2Res.defaultRootNote || 60, edit: null };
        }
      }

      let audioBuffer = null;
      if (typeof bufCtx.decodeAudioData === "function") {
        try {
          audioBuffer = await bufCtx.decodeAudioData(arrayBuffer.slice(0));
        } catch (_) {
          audioBuffer = null;
        }
      }

      audioBuffer ??= parseWave16Buffer(arrayBuffer, bufCtx);
      if (!audioBuffer) return null;

      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanPart = String(part || "*").toLowerCase();
      const item = { fileName: fileName || "sample", audioBuffer, rootNote: parseNoteFromFilename(fileName), edit: null };

      const keys = cleanPart !== "*" ? [`${cleanBank}:${cleanPart}`, `${cleanBank}:*`] : [`${cleanBank}:*`];
      for (const k of keys) {
        const existing = this.sampleBanks.get(k);
        if (append && Array.isArray(existing?.items)) {
          existing.items.push(item);
          existing.fileName = `${existing.items.length} samples (${item.fileName})`;
        } else {
          this.sampleBanks.set(k, { fileName: item.fileName, bank: cleanBank, part: cleanPart, items: [item] });
        }
      }
      return item;
    }

    async loadAudioFile(file, bank = 0, part = "*", append = false, allowCreate = true) {
      if (!file) return null;
      return this.loadAudioBuffer(await file.arrayBuffer(), bank, part, file.name, append, allowCreate);
    }

    getSampleEntry(bank = 0, part = null) {
      const b = Math.max(0, Number(bank) || 0);
      if (part) {
        const pKey = `${b}:${String(part).toLowerCase()}`;
        if (this.sampleBanks.has(pKey)) return this.sampleBanks.get(pKey);
      }
      if (this.sampleBanks.has(`${b}:*`)) return this.sampleBanks.get(`${b}:*`);
      for (const [, val] of this.sampleBanks.entries()) {
        if (Array.isArray(val?.items) && val.items.some((it) => it?.audioBuffer)) return val;
      }
      return null;
    }

    playCustomSampleNote(note, durSec = 0.35, velocity = 95, bus = "lead", ch = null, bank = 0, part = null) {
      const entry = this.getSampleEntry(bank, part);
      if (!entry) return false;
      const ctx = this.ensureContext(true);
      if (!ctx) return false;

      const chosen = pickNearestByRoot(entry.items, note, (it) => it?.audioBuffer);
      if (!chosen?.audioBuffer) return false;

      const dest = this._resolveBusDest(bus, ctx);
      const vel = clampNum((Number(velocity) || 95) / 127, 0.05, 1.25, 0.75);
      const now = ctx.currentTime;
      const edit = chosen.edit || {};
      const rate = computePitchRate(note, chosen, this.pitchBendSemitones);
      const fx = ch !== null ? this.channelFx[Number(ch)] || DEFAULT_FX : DEFAULT_FX;

      const bufDur = Number(chosen.audioBuffer.duration) || 0.45;
      const startOffset = clampNum(edit.startSec, 0, Math.max(0, bufDur - 0.01), 0);
      const endSec = Number.isFinite(Number(edit.endSec)) ? clampNum(edit.endSec, startOffset + 0.02, bufDur, bufDur) : bufDur;

      try {
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        src.buffer = chosen.audioBuffer;
        src.playbackRate.setValueAtTime(rate, now);

        if (edit.loop) {
          src.loop = true;
          src.loopStart = clampNum(edit.loopStartSec, 0, Math.max(0, bufDur - 0.01), 0);
          src.loopEnd = Number.isFinite(Number(edit.loopEndSec))
            ? clampNum(edit.loopEndSec, src.loopStart + 0.01, bufDur, bufDur)
            : bufDur;
        }

        const cutoff = fx.bypass
          ? 6500
          : Number.isFinite(Number(edit.cutoffHz))
            ? Number(edit.cutoffHz)
            : clampNum(fx.cutoff, 120, 18000, 6500);
        const res = fx.bypass
          ? 1.0
          : Number.isFinite(Number(edit.resonanceQ))
            ? Number(edit.resonanceQ)
            : clampNum(fx.resonance, 0.2, 18, 1.0);

        filter.type = "lowpass";
        filter.frequency.setValueAtTime(cutoff, now);
        filter.Q.setValueAtTime(res, now);

        const maxSpan = edit.loop ? Math.max(0.08, Number(durSec) || 0.45) : Math.max(0.05, (endSec - startOffset) / rate);
        const effDur = fx.cutTail
          ? Math.min(0.14, Math.max(0.04, Number(durSec) || 0.12))
          : Math.max(0.08, Math.min(maxSpan, Number(durSec) || maxSpan));

        const atk = Math.max(0.001, Number(edit.attackSec ?? fx.attack) || 0.01);
        const dec = Math.max(0.005, Number(edit.decaySec ?? fx.decay) || 0.05);
        const sus = clampNum(edit.sustainLevel ?? fx.sustain, 0.01, 1, 0.85);
        const rel = Math.max(0.01, Number(edit.releaseSec ?? fx.release) || 0.04);
        const basePeak = (Number.isFinite(Number(edit.gainScale)) ? Number(edit.gainScale) : 0.85) * vel;

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(Math.max(0.02, basePeak), now + Math.min(atk, effDur * 0.4));
        gain.gain.linearRampToValueAtTime(Math.max(0.015, basePeak * sus), now + Math.min(effDur * 0.7, atk + dec));
        gain.gain.setValueAtTime(Math.max(0.015, basePeak * sus), now + Math.max(0.015, effDur - rel));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + effDur);

        src.connect(filter);
        filter.connect(gain);
        this._applyPanAndOutput(ctx, gain, dest, fx, now);
        this._routeTimeEffects(ctx, gain, dest, fx, now);

        if (edit.loop) {
          src.start(now, startOffset);
          src.stop(now + effDur + 0.02);
        } else {
          src.start(now, startOffset, Math.max(0.02, endSec - startOffset));
        }
        return true;
      } catch (err) {
        console.warn("[AudioEngine] playCustomSampleNote error:", err);
        return false;
      }
    }

    playDrum(note, velocity = 100, skipPadVol = false) {
      const ctx = this.ensureContext(true);
      if (!ctx || !this.isChannelAudible(10)) return false;

      const n = Number(note);
      const padVol = skipPadVol ? 1.0 : this.getDrumPadVolume(n);
      if (padVol <= 0.005) return false;

      const fx = this.channelFx[10] || DEFAULT_FX;
      const vel = clampNum(((Number(velocity) || 100) / 127) * padVol * (skipPadVol ? 1 : fx.volume * this.expression), 0.02, 1.5, 0.8);
      const dest = this.drumsGain || this.masterGain || ctx.destination;

      if (this.wavRack?.play?.({ channel: 10, note: n, velocity: Math.round(vel * 127), bus: "drums" })) return true;

      if (this.pcmBank?.playDrum) {
        this.pcmBank.syncFromAudioEngine?.(this);
        if (this.pcmBank.playDrum(n, Math.round(vel * 127), true)) return true;
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      let stopAt = now + 0.19;

      if (n === 36 || n === 35) {
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.85 * vel, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      } else if (n === 38 || n === 40 || n === 37 || n === 39) {
        osc.type = n === 37 ? "square" : "triangle";
        osc.frequency.setValueAtTime(n === 37 ? 420 : 210, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.11);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.55 * vel, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        stopAt = now + 0.14;
      } else {
        const isTom = n === 45 || n === 47 || n === 50;
        const isOpen = n === 46 || n === 49 || n === 57;
        if (isTom) {
          osc.type = "sine";
          const startFreq = n === 50 ? 190 : n === 47 ? 145 : 110;
          osc.frequency.setValueAtTime(startFreq, now);
          osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(0.6 * vel, now + 0.005);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        } else {
          osc.type = "square";
          osc.frequency.setValueAtTime(isOpen ? 6400 : 8800, now);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(0.22 * vel, now + 0.004);
          gain.gain.exponentialRampToValueAtTime(0.001, now + (isOpen ? 0.18 : 0.06));
          stopAt = now + (isOpen ? 0.2 : 0.19);
        }
      }

      osc.connect(gain);
      this._applyPanAndOutput(ctx, gain, dest, fx, now);
      this._routeTimeEffects(ctx, gain, dest, fx, now);
      osc.start(now);
      osc.stop(stopAt);
      return true;
    }

    playSynthInstrument(prog, note, durSec = 0.25, velocity = 95, bus = "lead", ch = null) {
      const ctx = this.ensureContext(true);
      if (!ctx) return;

      const fx = ch !== null ? this.channelFx[Number(ch)] || DEFAULT_FX : DEFAULT_FX;
      const attack = fx.bypass ? 0.005 : clampNum(fx.attack, 0.002, 0.35, 0.01);
      const decay = fx.bypass ? 0.06 : clampNum(fx.decay, 0.005, 0.5, 0.06);
      const sustain = fx.bypass ? 0.85 : clampNum(fx.sustain, 0.05, 1.0, 0.85);
      const cutTail = Boolean(fx.cutTail);
      const releaseTail = cutTail ? 0.02 : clampNum(fx.release, 0.01, 0.8, 0.08);

      const now = ctx.currentTime;
      const baseDur = cutTail ? Math.min(Number(durSec) || 0.12, 0.12) : Math.max(0.08, Number(durSec) || 0.25);
      const totalDur = Math.max(attack + 0.03, baseDur + releaseTail);
      const vel = clampNum((Number(velocity) || 95) / 127, 0.1, 1.25, 0.75);
      const p = Number(prog) || 0;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      if (p >= 24 && p <= 27) osc.type = "triangle";
      else if (p === 48 || p === 52 || p === 88 || p === 89) osc.type = "sawtooth";
      else if (p === 80 || p === 81) osc.type = p === 80 ? "square" : "sawtooth";
      else osc.type = "triangle";

      const baseCutoff = midiToFreq(note) * Math.pow(2, this.pitchBendSemitones / 12);
      const fxCutoff = fx.bypass ? baseCutoff * 2.5 : clampNum(fx.cutoff, 120, 18000, baseCutoff * 2.5);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(Math.max(120, Math.min(18000, Math.min(baseCutoff * 2.2, fxCutoff))), now);
      filter.Q.setValueAtTime(fx.bypass ? 1.0 : clampNum(fx.resonance, 0.2, 18, 1.0), now);

      const peakGain = 0.42 * vel;
      const sustainGain = peakGain * sustain;
      const sustainEnd = Math.max(now + attack + 0.015, now + totalDur - releaseTail);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + attack);
      gain.gain.linearRampToValueAtTime(sustainGain, now + Math.min(sustainEnd, attack + decay));
      gain.gain.setValueAtTime(sustainGain, sustainEnd);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      const dest = this._resolveBusDest(bus, ctx);
      osc.connect(filter);
      filter.connect(gain);
      this._applyPanAndOutput(ctx, gain, dest, fx, now);
      this._routeTimeEffects(ctx, gain, dest, fx, now);
      osc.start(now);
      osc.stop(now + totalDur + 0.02);
    }

    triggerChannelNote({ channel, note, velocity = 100, durSec = 0.25, prog = null, bank = 0, part = null, bus = null, preScaledVel = false }) {
      const ch = Number(channel);
      if (!this.isChannelAudible(ch)) return false;

      const fx = this.channelFx[ch] || DEFAULT_FX;
      const isDrum = ch === 10 || ch === 9;
      const resolvedProg = prog !== null ? Number(prog) : this.channelPrograms[ch] ?? 0;
      const resolvedBank = bank || this.channelBanks[ch] || 0;
      const resolvedBus = bus || (isDrum ? "drums" : ch === 11 ? "accompaniment" : "lead");
      const volScale = preScaledVel ? 1.0 : Number.isFinite(Number(fx.volume)) ? Number(fx.volume) * this.expression : this.expression;
      const effVel = Math.round(clampNum((Number(velocity) || 100) * volScale, 1, 127, 100));

      const resolvedPart = part || (isDrum ? `ch${ch}` : null);
      if (this.playCustomSampleNote(note, durSec, effVel, resolvedBus, ch, resolvedBank, resolvedPart)) return true;

      if (isDrum) {
        return this.playDrum(note, effVel, Boolean(preScaledVel));
      }

      if (
        this.wavRack?.play?.({
          channel: ch,
          note,
          velocity: effVel,
          durSec,
          rootNote: 60,
          bus: resolvedBus,
          pitchBend: this.pitchBendSemitones
        })
      ) {
        return true;
      }

      if (this.pcmBank?.playNote) {
        this.pcmBank.syncFromAudioEngine?.(this);
        if (
          this.pcmBank.playNote(resolvedProg, note, durSec, effVel, {
            pitchBend: this.pitchBendSemitones,
            modulation: this.modulation
          })
        ) {
          return true;
        }
      }

      if (this.playChannelSf2Preset(ch, resolvedProg, note, durSec, effVel, resolvedBus, resolvedBank, part)) return true;

      this.playSynthInstrument(resolvedProg, note, durSec, effVel, resolvedBus, ch);
      return true;
    }

    async exportBankMedia(bankIdx = 0) {
      const b = Math.max(0, Number(bankIdx) || 0);
      const rackAssets = (await this.wavRack?.exportAssets?.().catch(() => [])) || [];
      const sampleEntries = [];

      for (const asset of rackAssets) {
        if (!asset?.blob) continue;
        const buf = await asset.blob.arrayBuffer();
        sampleEntries.push({
          bank: b,
          channel: asset.channel,
          note: asset.note,
          name: asset.name,
          mime: asset.mime || "audio/wav",
          params: asset.params || null,
          base64: arrayBufferToBase64(buf)
        });
      }

      const sf2Entries = [];
      for (const entry of this.sf2ByFileName.values()) {
        if (!entry?.rawBuffer) continue;
        sf2Entries.push({
          bank: Number(entry.bank ?? b),
          part: entry.part || "*",
          fileName: entry.fileName || "soundfont.sf2",
          base64: arrayBufferToBase64(entry.rawBuffer)
        });
      }

      return { sf2Entries, sampleEntries };
    }

    async importBankMedia(bankIdx = 0, media = {}) {
      const b = Math.max(0, Number(bankIdx) || 0);

      if (Array.isArray(media?.sf2Entries)) {
        for (const sf of media.sf2Entries) {
          if (!sf?.base64) continue;
          const buf = base64ToArrayBuffer(sf.base64);
          await this.loadSf2Buffer(buf, sf.bank ?? b, sf.part || "*", sf.fileName || "soundfont.sf2", false);
        }
      }

      if (this.wavRack && Array.isArray(media?.sampleEntries)) {
        for (const entry of media.sampleEntries) {
          if (!entry?.base64) continue;
          const buf = base64ToArrayBuffer(entry.base64);
          const mime = entry.mime || "audio/wav";
          const fileName = entry.name || `ch${entry.channel}.wav`;
          const file = new File([buf], fileName, { type: mime });
          await this.wavRack.loadWavFile(Number(entry.channel), entry.note ?? null, file);
          if (entry.params) {
            this.wavRack.updateParams(Number(entry.channel), entry.note ?? null, entry.params);
          }
        }
      }
    }

    startRecording() {
      const ctx = this.ensureContext(true);
      if (!ctx || !this.masterGain || typeof MediaRecorder === "undefined") return false;
      try {
        if (!this._mediaDest) {
          this._mediaDest = ctx.createMediaStreamDestination();
          this._ensureMasterDestination(ctx);
        }
        this._recordedChunks = [];
        this._mediaRecorder = new MediaRecorder(this._mediaDest.stream);
        this._mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) this._recordedChunks.push(e.data);
        };
        this._mediaRecorder.start();
        return true;
      } catch (err) {
        console.warn("[AudioEngine] startRecording error:", err);
        return false;
      }
    }

    stopRecording() {
      return new Promise((resolve) => {
        if (!this._mediaRecorder || this._mediaRecorder.state === "inactive") {
          resolve(null);
          return;
        }
        this._mediaRecorder.onstop = () => {
          const blob = new Blob(this._recordedChunks, { type: "audio/webm" });
          this._recordedChunks = [];
          resolve(blob);
        };
        this._mediaRecorder.stop();
      });
    }
  }

  window.AudioEngine = AudioEngine;
  window.StyleAudioEngine = AudioEngine;
})();
