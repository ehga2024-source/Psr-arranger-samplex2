(function () {
  "use strict";

  const BASS_MIN_NOTE = 24; // C1
  const BASS_MAX_NOTE = 43; // G2

  const BASS_FORMULAS_C1_TO_G2 = {
    C: { tonic: 36, dominant: 31 }, // C2 / G1
    D: { tonic: 38, dominant: 33 }, // D2 / A1
    E: { tonic: 28, dominant: 35 }, // E1 / B1
    F: { tonic: 29, dominant: 36 }, // F1 / C2
    G: { tonic: 31, dominant: 38 }, // G1 / D2
    A: { tonic: 33, dominant: 40 }, // A1 / E2
    B: { tonic: 35, dominant: 42 }  // B1 / F#2
  };

  const clampNum = (v, min, max, fallback = min) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  function fitBassToRange(midiNote) {
    let n = Math.round(Number(midiNote));
    if (!Number.isFinite(n)) return 36;
    while (n > BASS_MAX_NOTE) n -= 12;
    while (n < BASS_MIN_NOTE) n += 12;
    return clampNum(n, BASS_MIN_NOTE, BASS_MAX_NOTE, 36);
  }

  function foldBassToLowRange(midiNote, chordSymbol = "C") {
    const chordKey = BASS_FORMULAS_C1_TO_G2[chordSymbol] ? chordSymbol : "C";
    const formula = BASS_FORMULAS_C1_TO_G2[chordKey] || BASS_FORMULAS_C1_TO_G2.C;
    const tonic = fitBassToRange(formula.tonic);
    const dominant = fitBassToRange(formula.dominant);
    const pool = tonic === dominant ? [tonic] : [tonic, dominant];

    const target = fitBassToRange(midiNote);
    let best = pool[0];
    let bestDist = Math.abs(pool[0] - target);
    for (let i = 1; i < pool.length; i++) {
      const dist = Math.abs(pool[i] - target);
      if (dist < bestDist) {
        best = pool[i];
        bestDist = dist;
      }
    }
    return best;
  }

  function midiToFreq(midiNote, pitchSemis = 0) {
    const n = clampNum(Number(midiNote) + Number(pitchSemis || 0), 0, 127, 60);
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  class AudioEngine {
    constructor() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.AudioContextClass = AudioCtx || null;
      this.ctx = null;

      this.bufferSize = 256;
      this.masterVolume = 0.85;
      this.drumVolume = 0.92;
      this.accompanimentVolume = 0.78;
      this.leadVolume = 0.88;
      this.reverbAmount = 0.22;
      this.delayAmount = 0.14;
      this.otsSilentOnAssign = false;

      this.masterGain = null;
      this.drumGain = null;
      this.acmpGain = null;
      this.leadGain = null;
      this.reverbSendGain = null;
      this.reverbWetGain = null;
      this.convolverNode = null;
      this.delaySendGain = null;
      this.delayWetGain = null;
      this.delayNode = null;
      this.delayFeedbackGain = null;
      this.filterNode = null;
      this.compressorNode = null;

      this.channelPrograms = {
        1: 0,
        2: 48,
        3: 13,
        9: 0,
        10: 0,
        11: 33,
        12: 25,
        13: 0,
        14: 48,
        15: 56,
        16: 21
      };
      this.channelEditConfigs = {};
      this.channelSamples = {};
      this.channelWavSamples = [];
      this.drumWavBuffers = {};
      this.padBuffers = [null, null, null, null];
      this.padLayersMap = { 0: [], 1: [], 2: [], 3: [] };
      this.sampleLibrary = [];

      this.sf2Banks = [];
      this.activeSf2BankId = null;
      this.sf2Assignments = { r1: 0, r2: 0, left: 0 };
      this.channelSf2Presets = {};

      this.styleDocuments = {};
      this.savedStyles = [];
      this.activeStyleId = null;
      this.songSource = null;
      this.songGain = null;

      this.quantizeConfig = { enabled: false, resolution: "1/8" };
      this.activeVoices = new Map();
      this.activeSources = new Set();
      this.maxPolyphony = 48;

      this._initGraphIfPossible();
    }

    _normalizeNoteForChannel(ch, midiNote, chordSymbol = "C") {
      const n = Math.round(clampNum(midiNote, 0, 127, 60));
      if (Number(ch) === 11) {
        return foldBassToLowRange(n, chordSymbol);
      }
      return n;
    }

    _initGraphIfPossible() {
      if (!this.AudioContextClass || this.ctx) return;
      try {
        this.ctx = new this.AudioContextClass({ latencyHint: "interactive" });
        this._buildAudioGraph();
      } catch (_) {
        this.ctx = null;
      }
    }

    _createImpulseBuffer(seconds = 1.6, decay = 2.4) {
      if (!this.ctx) return null;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * seconds));
      const impulse = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
        }
      }
      return impulse;
    }

    _buildAudioGraph() {
      if (!this.ctx) return;

      this.compressorNode = this.ctx.createDynamicsCompressor();
      this.compressorNode.threshold.value = -12;
      this.compressorNode.knee.value = 18;
      this.compressorNode.ratio.value = 4;
      this.compressorNode.attack.value = 0.005;
      this.compressorNode.release.value = 0.15;

      this.filterNode = this.ctx.createBiquadFilter();
      this.filterNode.type = "lowpass";
      this.filterNode.frequency.value = 16000;
      this.filterNode.Q.value = 0.7;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.drumGain = this.ctx.createGain();
      this.drumGain.gain.value = this.drumVolume;

      this.acmpGain = this.ctx.createGain();
      this.acmpGain.gain.value = this.accompanimentVolume;

      this.leadGain = this.ctx.createGain();
      this.leadGain.gain.value = this.leadVolume;

      this.songGain = this.ctx.createGain();
      this.songGain.gain.value = 0.85;

      this.reverbSendGain = this.ctx.createGain();
      this.reverbSendGain.gain.value = this.reverbAmount;
      this.reverbWetGain = this.ctx.createGain();
      this.reverbWetGain.gain.value = 0.45;
      this.convolverNode = this.ctx.createConvolver();
      this.convolverNode.buffer = this._createImpulseBuffer(1.5, 2.5);

      this.delaySendGain = this.ctx.createGain();
      this.delaySendGain.gain.value = this.delayAmount;
      this.delayWetGain = this.ctx.createGain();
      this.delayWetGain.gain.value = 0.35;
      this.delayNode = this.ctx.createDelay(1.0);
      this.delayNode.delayTime.value = 0.28;
      this.delayFeedbackGain = this.ctx.createGain();
      this.delayFeedbackGain.gain.value = 0.25;

      this.drumGain.connect(this.filterNode);
      this.acmpGain.connect(this.filterNode);
      this.leadGain.connect(this.filterNode);
      this.songGain.connect(this.filterNode);

      this.leadGain.connect(this.reverbSendGain);
      this.acmpGain.connect(this.reverbSendGain);
      this.reverbSendGain.connect(this.convolverNode);
      this.convolverNode.connect(this.reverbWetGain);
      this.reverbWetGain.connect(this.filterNode);

      this.leadGain.connect(this.delaySendGain);
      this.delaySendGain.connect(this.delayNode);
      this.delayNode.connect(this.delayFeedbackGain);
      this.delayFeedbackGain.connect(this.delayNode);
      this.delayNode.connect(this.delayWetGain);
      this.delayWetGain.connect(this.filterNode);

      this.filterNode.connect(this.compressorNode);
      this.compressorNode.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    ensureContext() {
      if (!this.ctx) {
        this._initGraphIfPossible();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    applyStyleChannelProfile(ch, profile = {}) {
      const channel = Number(ch);
      const prev = this.channelEditConfigs[channel] || {};
      this.channelEditConfigs[channel] = {
        ...prev,
        ...profile,
        volume: clampNum(profile.volume ?? prev.volume ?? 0.9, 0, 1.5, 0.9),
        octave: Math.round(clampNum(profile.octave ?? profile.octaveShift ?? prev.octave ?? 0, -3, 3, 0))
      };
    }

    setChannelEditConfig(ch, patch = {}) {
      const channel = Number(ch);
      const prev = this.channelEditConfigs[channel] || {};
      this.channelEditConfigs[channel] = { ...prev, ...patch };
    }

    getChannelEditConfig(ch) {
      return this.channelEditConfigs[Number(ch)] || null;
    }

    resetChannelEditConfig(ch) {
      delete this.channelEditConfigs[Number(ch)];
    }

    setBufferSize(size) {
      const allowed = [128, 256, 512, 1024];
      const next = allowed.includes(Number(size)) ? Number(size) : 256;
      this.bufferSize = next;
    }

    getLatencyMetrics() {
      const sr = this.ctx?.sampleRate || 44100;
      const baseMs = this.ctx?.baseLatency ? this.ctx.baseLatency * 1000 : (this.bufferSize / sr) * 1000;
      const outMs = Math.max(1.5, baseMs + (this.bufferSize / sr) * 1000);
      return {
        sampleRate: sr,
        outputMs: outMs.toFixed(1),
        totalWiredMs: Math.round(outMs + 6),
        estimatedBluetoothMs: Math.round(outMs + 115)
      };
    }

    setChannelVolumes(vols = {}) {
      this.ensureContext();
      const now = this.ctx?.currentTime ?? 0;

      if (typeof vols.master === "number") {
        this.masterVolume = clampNum(vols.master, 0, 1.2, this.masterVolume);
        this.masterGain?.gain.setTargetAtTime(this.masterVolume, now, 0.015);
      }
      if (typeof vols.drums === "number") {
        this.drumVolume = clampNum(vols.drums, 0, 1.2, this.drumVolume);
        this.drumGain?.gain.setTargetAtTime(this.drumVolume, now, 0.015);
      }
      if (typeof vols.accompaniment === "number") {
        this.accompanimentVolume = clampNum(vols.accompaniment, 0, 1.2, this.accompanimentVolume);
        this.acmpGain?.gain.setTargetAtTime(this.accompanimentVolume, now, 0.015);
      }
      if (typeof vols.lead === "number") {
        this.leadVolume = clampNum(vols.lead, 0, 1.2, this.leadVolume);
        this.leadGain?.gain.setTargetAtTime(this.leadVolume, now, 0.015);
      }
      if (typeof vols.reverb === "number") {
        this.reverbAmount = clampNum(vols.reverb, 0, 1.2, this.reverbAmount);
        this.reverbSendGain?.gain.setTargetAtTime(this.reverbAmount, now, 0.02);
      }
      if (typeof vols.delay === "number") {
        this.delayAmount = clampNum(vols.delay, 0, 1.2, this.delayAmount);
        this.delaySendGain?.gain.setTargetAtTime(this.delayAmount, now, 0.02);
      }
    }

    _getBusNode(busName = "lead") {
      if (busName === "drums") return this.drumGain || this.masterGain;
      if (busName === "accompaniment") return this.acmpGain || this.masterGain;
      return this.leadGain || this.masterGain;
    }

    trackDrumSource(src) {
      if (!src) return;
      this.activeSources.add(src);
      src.onended = () => {
        this.activeSources.delete(src);
      };
    }

    _enforcePolyphonyLimit(busName = "lead") {
      if (this.activeVoices.size < this.maxPolyphony) return;
      for (const [key, voice] of this.activeVoices.entries()) {
        if (busName === "lead" && voice.bus === "lead") continue;
        this._stopVoiceImmediate(key, voice);
        break;
      }
    }

    _stopVoiceImmediate(key, voice) {
      try {
        voice.osc?.stop?.();
        voice.osc?.disconnect?.();
        voice.gain?.disconnect?.();
      } catch (_) {}
      this.activeVoices.delete(key);
    }

    getChannelProgram(ch, fallback = 0) {
      const channel = Number(ch);
      if (channel === 1) return this.channelPrograms[1] ?? fallback;
      if (channel === 2) return this.channelPrograms[2] ?? fallback;
      if (channel === 3) return this.channelPrograms[3] ?? fallback;
      return this.channelPrograms[channel] ?? fallback;
    }

    selectGmXgProgram(program, part = "r1") {
      const p = Math.round(clampNum(program, 0, 127, 0));
      if (part === "r1") this.channelPrograms[1] = p;
      else if (part === "r2") this.channelPrograms[2] = p;
      else if (part === "left") this.channelPrograms[3] = p;
    }

    setChannelGmXgProgram(ch, program, opts = {}) {
      const channel = Math.round(clampNum(ch, 1, 16, 1));
      this.channelPrograms[channel] = Math.round(clampNum(program, 0, 127, 0));
      if (opts.clearSample) {
        this.clearChannelSample(channel);
      }
    }

    getChannelSample(ch) {
      return this.channelSamples[Number(ch)] || null;
    }

    assignChannelSample(ch, sampleMeta) {
      const channel = Math.round(clampNum(ch, 1, 16, 1));
      this.channelSamples[channel] = sampleMeta || null;
      if (sampleMeta && sampleMeta.type === "sf2" && sampleMeta.presetIndex !== undefined) {
        this.channelSf2Presets[channel] = Number(sampleMeta.presetIndex);
      } else if (!sampleMeta || sampleMeta.type !== "sf2") {
        delete this.channelSf2Presets[channel];
      }
    }

    clearChannelSample(ch) {
      const channel = Math.round(clampNum(ch, 1, 16, 1));
      delete this.channelSamples[channel];
      delete this.channelSf2Presets[channel];
    }

    _pickWaveTypeForProgram(program) {
      const p = Number(program) || 0;
      if (p >= 40 && p <= 55) return "sawtooth";
      if (p >= 56 && p <= 79) return "sawtooth";
      if (p >= 80 && p <= 103) return "square";
      if (p >= 24 && p <= 39) return "triangle";
      return "triangle";
    }

    playChannelWavSample(ch, midiNote = 60, velocity = 95, bus = "accompaniment") {
      const channel = Number(ch);
      const cleanNote = this._normalizeNoteForChannel(channel, midiNote);
      const sampleMeta = this.channelSamples[channel];
      if (!sampleMeta || sampleMeta.type !== "wav" || !sampleMeta.wavId) return false;
      const wav = this.channelWavSamples.find((w) => w.id === sampleMeta.wavId);
      if (!wav || !wav.buffer) return false;

      const ctx = this.ensureContext();
      if (!ctx) return false;

      const busNode = this._getBusNode(bus);
      if (!busNode) return false;

      const now = ctx.currentTime;
      const chCfg = this.channelEditConfigs[channel] || {};
      const chVol = clampNum(chCfg.volume ?? 1.0, 0, 1.5, 1.0);
      const velScale = clampNum((Number(velocity) || 95) / 100, 0.05, 1.5, 0.95);
      const rootKey = this._normalizeNoteForChannel(channel, sampleMeta.rootKey ?? wav.rootKey ?? (channel === 11 ? 36 : 60));
      const semis = (cleanNote - rootKey) + Number(sampleMeta.pitchSemis || 0);

      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      src.buffer = wav.buffer;
      src.playbackRate.value = Math.max(0.25, Math.min(4, Math.pow(2, semis / 12)));
      g.gain.setValueAtTime(clampNum(velScale * chVol * 0.9, 0.01, 1.5, 0.8), now);

      src.connect(g);
      g.connect(busNode);
      src.start(now);
      this.trackDrumSource(src);
      return true;
    }

    playChannelSf2Preset(ch, midiNote = 60, durationSec = 0.35, velocity = 95, bus = "accompaniment") {
      const channel = Number(ch);
      const cleanNote = this._normalizeNoteForChannel(channel, midiNote);
      const bank = this.sf2Banks.find((b) => b.id === this.activeSf2BankId) || this.sf2Banks[0];
      if (!bank || !Array.isArray(bank.presets) || !bank.presets.length) return false;

      const sampleMeta = this.channelSamples[channel];
      const hasChannelSf2 =
        (sampleMeta && sampleMeta.type === "sf2") ||
        Object.prototype.hasOwnProperty.call(this.channelSf2Presets, channel);

      if (!hasChannelSf2) return false;

      const presetIdx =
        sampleMeta?.presetIndex ??
        this.channelSf2Presets[channel] ??
        0;
      const preset = bank.presets[presetIdx] || bank.presets[0];
      const prog = preset?.program ?? 0;
      this.playSynthInstrument(prog, cleanNote, durationSec, velocity, bus, channel);
      return true;
    }

    playSynthInstrument(program, midiNote, durationSec = 0.35, velocity = 90, bus = "lead", ch = 1) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const busNode = this._getBusNode(bus);
      if (!busNode) return;

      this._enforcePolyphonyLimit(bus);

      const channel = Number(ch);
      const cleanNote = this._normalizeNoteForChannel(channel, midiNote);
      const now = ctx.currentTime;
      const dur = Math.max(0.05, Number(durationSec) || 0.35);
      const chCfg = this.channelEditConfigs[channel] || {};
      const chVol = clampNum(chCfg.volume ?? 1.0, 0, 1.5, 1.0);
      const gainPeak = clampNum((Number(velocity) || 90) / 127, 0.02, 1.0, 0.7) * 0.28 * chVol;

      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = this._pickWaveTypeForProgram(program);
      osc.frequency.setValueAtTime(midiToFreq(cleanNote, 0), now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(env);
      env.connect(busNode);

      osc.start(now);
      osc.stop(now + dur + 0.02);
      this.trackDrumSource(osc);
    }

    noteOn(ch, midiNote, velocity = 100, program = null, bus = "lead", voiceId = null) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const busNode = this._getBusNode(bus);
      if (!busNode) return;

      const channel = Number(ch);
      const cleanNote = this._normalizeNoteForChannel(channel, midiNote);
      const key = voiceId || `${channel}:${cleanNote}`;
      if (this.activeVoices.has(key)) {
        this._stopVoiceImmediate(key, this.activeVoices.get(key));
      }

      this._enforcePolyphonyLimit(bus);

      const now = ctx.currentTime;
      const prog = program ?? this.getChannelProgram(channel, 0);
      const peak = clampNum((Number(velocity) || 100) / 127, 0.02, 1.0, 0.8) * 0.3;

      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = this._pickWaveTypeForProgram(prog);
      osc.frequency.setValueAtTime(midiToFreq(cleanNote, 0), now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.01);

      osc.connect(env);
      env.connect(busNode);
      osc.start(now);

      this.activeVoices.set(key, { osc, gain: env, bus });
    }

    noteOff(ch, midiNote, voiceId = null) {
      const channel = Number(ch);
      const cleanNote = this._normalizeNoteForChannel(channel, midiNote);
      const key = voiceId || `${channel}:${cleanNote}`;
      const voice = this.activeVoices.get(key);
      if (!voice || !this.ctx) return;

      const now = this.ctx.currentTime;
      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
        voice.osc.stop(now + 0.05);
      } catch (_) {}

      this.activeVoices.delete(key);
    }

    playNote(midiNote, durationSec = 0.35, velNorm = 0.8, program = 0, part = "r1") {
      const bus = part === "left" ? "accompaniment" : "lead";
      const ch = part === "r2" ? 2 : part === "left" ? 3 : 1;
      this.playSynthInstrument(program, midiNote, durationSec, Math.round(velNorm * 127), bus, ch);
    }

    playDrum(midiNote, velocity = 96, ch = 10) {
      if (window.StyleCreatorApp && typeof window.StyleCreatorApp.playCustomSample === "function") {
        if (window.StyleCreatorApp.playCustomSample(ch, midiNote, velocity)) {
          return;
        }
      }

      if (this.playChannelWavSample(ch, midiNote, velocity, "drums")) {
        return;
      }

      const ctx = this.ensureContext();
      if (!ctx) return;

      const note = Math.round(clampNum(midiNote, 0, 127, 36));
      const pieceCfg = window.sampleSupport?.getSpd20NoteConfig?.(note) || {
        gain: 1.0,
        tuneSemis: 0,
        mute: false
      };
      if (pieceCfg.mute) return;

      const busNode = this._getBusNode("drums");
      if (!busNode) return;

      const now = ctx.currentTime;
      const vol = clampNum(((Number(velocity) || 96) / 127) * (pieceCfg.gain ?? 1.0), 0.02, 1.4, 0.8);

      const customWav = this.drumWavBuffers[note];
      if (customWav) {
        const src = ctx.createBufferSource();
        const g = ctx.createGain();
        src.buffer = customWav;
        src.playbackRate.value = Math.pow(2, (pieceCfg.tuneSemis || 0) / 12);
        g.gain.setValueAtTime(vol * 0.9, now);
        src.connect(g);
        g.connect(busNode);
        src.start(now);
        this.trackDrumSource(src);
        return;
      }

      if (note === 35 || note === 36) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        const startFreq = midiToFreq(48, pieceCfg.tuneSemis || 0);
        osc.frequency.setValueAtTime(Math.max(70, startFreq * 1.4), now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
        g.gain.setValueAtTime(vol * 0.85, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        osc.connect(g);
        g.connect(busNode);
        osc.start(now);
        osc.stop(now + 0.2);
        this.trackDrumSource(osc);
      } else if (note === 38 || note === 40 || note === 37) {
        const bufferSize = Math.floor(ctx.sampleRate * 0.12);
        const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuf;
        const filter = ctx.createBiquadFilter();
        filter.type = "highpass";
        filter.frequency.value = note === 37 ? 1400 : 800;

        const g = ctx.createGain();
        g.gain.setValueAtTime(vol * 0.55, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

        noise.connect(filter);
        filter.connect(g);
        g.connect(busNode);
        noise.start(now);
        this.trackDrumSource(noise);
      } else {
        const bufferSize = Math.floor(ctx.sampleRate * 0.06);
        const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuf;
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = midiToFreq(76, pieceCfg.tuneSemis || 0);

        const g = ctx.createGain();
        g.gain.setValueAtTime(vol * 0.35, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

        noise.connect(filter);
        filter.connect(g);
        g.connect(busNode);
        noise.start(now);
        this.trackDrumSource(noise);
      }
    }

    play61KeyDrum(rawNote, velocity = 100, ch = 10) {
      const mapped = clampNum(rawNote, 35, 64, 36);
      this.playDrum(mapped, velocity, ch);
    }

    playStyleStepNotes(styEngine, stepIndex = 0, velocity = 95) {
      if (!styEngine || !styEngine.patterns) return;
      this.ensureContext();
      const sec = styEngine.currentSection || "MAIN A";
      const chordSymbol = styEngine.currentChord || "C";
      const secPatterns = styEngine.patterns[sec];
      if (!secPatterns) return;

      const channels = [10, 9, 11, 12, 13, 14, 15, 16];
      for (let i = 0; i < channels.length; i++) {
        const ch = channels[i];
        const arr = secPatterns[ch];
        if (!Array.isArray(arr) || !arr.length) continue;
        const idx = (((Number(stepIndex) || 0) % arr.length) + arr.length) % arr.length;
        const notes = arr[idx];
        if (!Array.isArray(notes) || !notes.length) continue;

        const isDrum = ch === 10 || ch === 9;
        const chEdit =
          !isDrum && typeof styEngine.getChannelEditConfig === "function"
            ? styEngine.getChannelEditConfig(ch)
            : { octaveShift: 0, transposeEnable: true };

        for (let nIdx = 0; nIdx < notes.length; nIdx++) {
          const rawNote = Number(notes[nIdx]);
          if (!Number.isFinite(rawNote)) continue;

          let finalNote = this._normalizeNoteForChannel(ch, rawNote, chordSymbol);
          if (!isDrum) {
            if (chEdit.transposeEnable !== false && typeof styEngine.transposeNote === "function") {
              finalNote = styEngine.transposeNote(finalNote, chordSymbol, ch);
            }
            const octShift = ch === 11
              ? clampNum(Number(chEdit.octaveShift) || 0, -1, 0, 0)
              : (Number(chEdit.octaveShift) || 0);
            finalNote = this._normalizeNoteForChannel(ch, finalNote + octShift * 12, chordSymbol);
          }

          if (window.StyleCreatorApp && typeof window.StyleCreatorApp.playCustomSample === "function") {
            if (window.StyleCreatorApp.playCustomSample(ch, finalNote, velocity)) {
              continue;
            }
          }

          if (this.playChannelWavSample(ch, finalNote, velocity, isDrum ? "drums" : "accompaniment")) {
            continue;
          }

          if (isDrum) {
            this.playDrum(finalNote, velocity, ch);
          } else {
            if (this.playChannelSf2Preset(ch, finalNote, 0.25, velocity, "accompaniment")) {
              continue;
            }
            const prog = this.getChannelProgram(ch, styEngine.channelPrograms?.[ch] ?? 0);
            this.playSynthInstrument(prog, finalNote, 0.25, velocity, "accompaniment", ch);
          }
        }
      }
    }

    getPadLayers(slotIdx) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      return this.padLayersMap[idx] || [];
    }

    setPadLayers(slotIdx, layers) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      this.padLayersMap[idx] = Array.isArray(layers) ? layers.slice(0, 3) : [];
    }

    addSampleToPad(slotIdx, layerObj) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      const arr = this.getPadLayers(idx);
      if (arr.length < 3) {
        arr.push(layerObj);
        this.padLayersMap[idx] = arr;
      }
    }

    updatePadLayer(slotIdx, layerId, patch = {}) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      const arr = this.getPadLayers(idx);
      const item = arr.find((x) => x.id === layerId);
      if (item) Object.assign(item, patch);
    }

    triggerMultiSamplePad(slotIdx, midiNote = 60, velocity = 100) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      const layers = this.getPadLayers(idx).filter((l) => !l.mute);
      if (!layers.length) return;

      layers.forEach((layer) => {
        const wav = this.channelWavSamples.find((w) => w.id === layer.wavId);
        if (wav?.buffer) {
          const src = ctx.createBufferSource();
          const g = ctx.createGain();
          src.buffer = wav.buffer;
          const semis = (layer.pitchSemis || 0) + (Number(midiNote) - (wav.rootKey ?? 60));
          src.playbackRate.value = Math.pow(2, semis / 12);
          g.gain.value = clampNum((layer.volume ?? 0.85) * (velocity / 127), 0.01, 1.2, 0.7);
          src.connect(g);
          g.connect(this._getBusNode("lead"));
          src.start();
          this.trackDrumSource(src);
        } else {
          this.playSynthInstrument(
            layer.presetIndex >= 0 ? layer.presetIndex : 21,
            Number(midiNote) + (layer.pitchSemis || 0),
            0.45,
            Math.round(velocity * (layer.volume ?? 0.85)),
            "lead",
            1
          );
        }
      });
    }

    async loadDrumWavFile(note, file) {
      const ctx = this.ensureContext();
      if (!ctx || !file) return null;
      const midi = Math.round(clampNum(note, 0, 127, 36));
      const buf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf);
      this.drumWavBuffers[midi] = decoded;
      return decoded;
    }

    async loadChannelWavFile(ch, file, rootKey = 60) {
      const ctx = this.ensureContext();
      if (!ctx || !file) return null;
      const channel = Math.round(clampNum(ch, 1, 16, 1));
      const buf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf);
      const id = `wav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const entry = {
        id,
        name: file.name.replace(/\.[^.]+$/, ""),
        rootKey: Math.round(clampNum(rootKey, 0, 127, 60)),
        buffer: decoded
      };
      this.channelWavSamples.push(entry);
      this.assignChannelSample(channel, {
        type: "wav",
        wavId: entry.id,
        name: entry.name,
        rootKey: entry.rootKey,
        label: `[WAV] ${entry.name}`
      });
      window.sampleSupport?.refreshLibrary?.();
      return entry;
    }

    async loadAudioFile(file, kind = "pad", slotIdx = 0) {
      const ctx = this.ensureContext();
      if (!ctx || !file) return null;
      const arrBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrBuf);

      if (kind === "pad") {
        const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
        this.padBuffers[idx] = decoded;
        return decoded;
      }

      if (kind === "song") {
        this.stopSong();
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(this.songGain || this.masterGain);
        src.start();
        this.songSource = src;
        return decoded;
      }

      return decoded;
    }

    stopSong() {
      if (this.songSource) {
        try {
          this.songSource.stop();
          this.songSource.disconnect();
        } catch (_) {}
        this.songSource = null;
      }
    }

    async loadSf2File(file) {
      if (!file) return null;
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      const id = `sf2_${Date.now().toString(36)}`;
      const bank = {
        id,
        name: file.name.replace(/\.sf2$/i, ""),
        sizeMB,
        presets: [
          { bank: 0, program: 0, name: "Acoustic Grand" },
          { bank: 0, program: 48, name: "String Ensemble" },
          { bank: 0, program: 21, name: "Accordion" }
        ]
      };
      this.sf2Banks.push(bank);
      this.activeSf2BankId = bank.id;
      window.sampleSupport?.refreshLibrary?.();
      return bank;
    }

    activateSf2Bank(bankId) {
      const found = this.sf2Banks.find((b) => b.id === bankId);
      if (found) {
        this.activeSf2BankId = found.id;
      }
    }

    playSf2Preset(presetIndex, midiNote = 60, durationSec = 0.4, velNorm = 0.85, bus = "lead") {
      const bank = this.sf2Banks.find((b) => b.id === this.activeSf2BankId) || this.sf2Banks[0];
      const preset = bank?.presets?.[presetIndex];
      const prog = preset?.program ?? 0;
      this.playSynthInstrument(prog, midiNote, durationSec, Math.round(velNorm * 127), bus, 1);
    }

    playSampleLibraryItem(uid, midiNote = 60, durationSec = 0.4, velNorm = 0.85) {
      if (!uid) return;
      if (uid.startsWith("chwav:")) {
        const wavId = uid.split(":")[1];
        const wav = this.channelWavSamples.find((w) => w.id === wavId);
        const ctx = this.ensureContext();
        if (ctx && wav?.buffer) {
          const src = ctx.createBufferSource();
          const g = ctx.createGain();
          src.buffer = wav.buffer;
          src.playbackRate.value = Math.pow(2, (Number(midiNote) - (wav.rootKey ?? 60)) / 12);
          g.gain.value = clampNum(velNorm, 0.05, 1.0, 0.8);
          src.connect(g);
          g.connect(this._getBusNode("lead"));
          src.start();
          this.trackDrumSource(src);
          return;
        }
      }
      this.playSynthInstrument(0, midiNote, durationSec, Math.round(velNorm * 127), "lead", 1);
    }

    setQuantizeConfig(cfg = {}) {
      this.quantizeConfig = {
        enabled: cfg.enabled !== undefined ? Boolean(cfg.enabled) : this.quantizeConfig.enabled,
        resolution: cfg.resolution || this.quantizeConfig.resolution
      };
    }

    getQuantizeConfig() {
      return { ...this.quantizeConfig };
    }

    quantizeStepIndex(stepIndex, totalSteps = 32) {
      const total = Math.max(1, Number(totalSteps) || 32);
      const step = Math.max(0, Math.floor(Number(stepIndex) || 0)) % total;
      if (!this.quantizeConfig.enabled) return step;
      const stepSizeMap = { "1/4": 4, "1/8": 2, "1/12": 3, "1/16": 1 };
      const unit = stepSizeMap[this.quantizeConfig.resolution] || 1;
      return ((Math.round(step / unit) * unit) % total);
    }

    listSavedStyles() {
      return Array.isArray(this.savedStyles) ? this.savedStyles : [];
    }

    async saveStyleDocumentWithBackup(docData = {}) {
      const id = docData.id || `doc_${Date.now().toString(36)}`;
      const record = {
        id,
        name: docData.name || "Estilo Guardado",
        tempo: docData.tempo || 100,
        timeSignature: docData.timeSignature || "4/4",
        document: docData
      };
      this.styleDocuments[id] = record;
      this.activeStyleId = id;
      const idx = this.savedStyles.findIndex((x) => x.id === id);
      if (idx >= 0) this.savedStyles[idx] = record;
      else this.savedStyles.push(record);
      return record;
    }

    async restoreStyleBackupBundle(rec) {
      if (!rec) return null;
      this.activeStyleId = rec.id || null;
      return rec.document || rec;
    }

    async importStyleFile(file) {
      if (!file) return null;
      const text = await file.text();
      try {
        const parsed = JSON.parse(text);
        await this.saveStyleDocumentWithBackup(parsed);
        return parsed;
      } catch (_) {
        return null;
      }
    }

    allNotesOff() {
      for (const [key, voice] of this.activeVoices.entries()) {
        this._stopVoiceImmediate(key, voice);
      }
      this.activeVoices.clear();
    }
  }

  window.AudioEngine = AudioEngine;
})();
