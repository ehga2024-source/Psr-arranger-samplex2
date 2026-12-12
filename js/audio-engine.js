(function () {
  "use strict";

  const BASS_MIN_NOTE = 28; // E1
  const BASS_MAX_NOTE = 55; // G3
  const BASS_DEFAULT_NOTE = 36; // C2

  function clampNum(v, min, max, fallback = min) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function fitBassToRange(midiNote) {
    let n = Math.round(Number(midiNote));
    if (!Number.isFinite(n)) return BASS_DEFAULT_NOTE;
    while (n < BASS_MIN_NOTE) n += 12;
    while (n > BASS_MAX_NOTE) n -= 12;
    return clampNum(n, BASS_MIN_NOTE, BASS_MAX_NOTE, BASS_DEFAULT_NOTE);
  }

  function midiToFreq(midiNote, bendSemitones = 0) {
    const note = Number(midiNote) + Number(bendSemitones || 0);
    return 440 * Math.pow(2, (note - 69) / 12);
  }

  function encodeWavFromAudioBuffer(audioBuffer) {
    const numChannels = audioBuffer.numberOfChannels || 2;
    const sampleRate = audioBuffer.sampleRate || 44100;
    const length = audioBuffer.length || 0;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let ch = 0; ch < numChannels; ch++) {
      channels.push(audioBuffer.getChannelData(ch));
    }

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const s = Math.max(-1, Math.min(1, channels[ch][i] || 0));
        const pcm = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
        view.setInt16(offset, pcm, true);
        offset += 2;
      }
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.audioCtx = null;

      this.masterGain = null;
      this.drumsGain = null;
      this.acmpGain = null;
      this.leadGain = null;
      this._recordDest = null;

      this.tempo = 100;
      this.masterVolume = 0.85;
      this.pitchBendSemitones = 0;
      this.modulationAmount = 0;

      this.sf2Loaded = false;
      this.sf2Presets = new Map();

      this._channelNodes = new Map();
      this._channelProfiles = new Map();

      this._mediaRecorder = null;
      this._recordedChunks = [];
      this._isRecording = false;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.audioCtx = this.ctx;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;

        this.drumsGain = this.ctx.createGain();
        this.drumsGain.gain.value = 0.92;

        this.acmpGain = this.ctx.createGain();
        this.acmpGain.gain.value = 0.85;

        this.leadGain = this.ctx.createGain();
        this.leadGain.gain.value = 0.9;

        this.drumsGain.connect(this.masterGain);
        this.acmpGain.connect(this.masterGain);
        this.leadGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        if (typeof this.masterGain.connect === "function" && typeof MediaStreamAudioDestinationNode === "function") {
          try {
            this._recordDest = this.ctx.createMediaStreamDestination();
            this.masterGain.connect(this._recordDest);
          } catch (_) {
            this._recordDest = null;
          }
        }

        for (const [ch, prof] of this._channelProfiles.entries()) {
          this._buildChannelNode(ch, prof);
        }
      }

      if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _getBusNode(busName = "accompaniment", channel = null) {
      this.ensureContext();
      const ch = Number(channel);
      if (Number.isFinite(ch) && (ch === 9 || ch === 10)) {
        return this.drumsGain || this.masterGain;
      }
      if (busName === "drums") return this.drumsGain || this.masterGain;
      if (busName === "lead") return this.leadGain || this.masterGain;
      return this.acmpGain || this.masterGain;
    }

    _buildChannelNode(ch, profile = {}) {
      const ctx = this.ctx;
      if (!ctx) return null;

      const existing = this._channelNodes.get(ch);
      if (existing) {
        try { existing.input.disconnect(); } catch (_) {}
      }

      const input = ctx.createGain();
      const lowFilter = ctx.createBiquadFilter();
      lowFilter.type = "lowshelf";
      lowFilter.frequency.value = 180;
      lowFilter.gain.value = clampNum(profile.eq?.low, -12, 12, 0);

      const midFilter = ctx.createBiquadFilter();
      midFilter.type = "peaking";
      midFilter.frequency.value = 1100;
      midFilter.Q.value = 1.0;
      midFilter.gain.value = clampNum(profile.eq?.mid, -12, 12, 0);

      const highFilter = ctx.createBiquadFilter();
      highFilter.type = "highshelf";
      highFilter.frequency.value = 4200;
      highFilter.gain.value = clampNum(profile.eq?.high, -12, 12, 0);

      const chGain = ctx.createGain();
      chGain.gain.value = clampNum(profile.volume, 0, 1.5, 0.9);

      const panNode = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
      if (panNode) {
        panNode.pan.value = clampNum(profile.pan, -1, 1, 0);
      }

      const busDest = this._getBusNode("accompaniment", ch);
      input.connect(lowFilter);
      lowFilter.connect(midFilter);
      midFilter.connect(highFilter);
      highFilter.connect(chGain);
      if (panNode) {
        chGain.connect(panNode);
        panNode.connect(busDest);
      } else {
        chGain.connect(busDest);
      }

      const bundle = { input, lowFilter, midFilter, highFilter, chGain, panNode };
      this._channelNodes.set(ch, bundle);
      return bundle;
    }

    applyStyleChannelProfile(ch, profile = {}) {
      const channel = Number(ch);
      this._channelProfiles.set(channel, { ...profile });
      if (!this.ctx) return;

      let bundle = this._channelNodes.get(channel);
      if (!bundle) {
        bundle = this._buildChannelNode(channel, profile);
        return;
      }

      const now = this.ctx.currentTime;
      if (profile.volume !== undefined && bundle.chGain) {
        bundle.chGain.gain.setTargetAtTime(clampNum(profile.volume, 0, 1.5, 0.9), now, 0.015);
      }
      if (profile.pan !== undefined && bundle.panNode) {
        bundle.panNode.pan.setTargetAtTime(clampNum(profile.pan, -1, 1, 0), now, 0.015);
      }
      if (profile.eq) {
        if (profile.eq.low !== undefined && bundle.lowFilter) {
          bundle.lowFilter.gain.setTargetAtTime(clampNum(profile.eq.low, -12, 12, 0), now, 0.015);
        }
        if (profile.eq.mid !== undefined && bundle.midFilter) {
          bundle.midFilter.gain.setTargetAtTime(clampNum(profile.eq.mid, -12, 12, 0), now, 0.015);
        }
        if (profile.eq.high !== undefined && bundle.highFilter) {
          bundle.highFilter.gain.setTargetAtTime(clampNum(profile.eq.high, -12, 12, 0), now, 0.015);
        }
      }
    }

    onStyleSectionChange(_sectionName) {
      // Gancho listo para cortes o transiciones de sección si se requieren
    }

    setTempo(bpm) {
      this.tempo = Math.round(clampNum(bpm, 40, 280, 100));
    }

    setMasterVolume(vol) {
      this.masterVolume = clampNum(vol, 0, 1.2, 0.85);
      const ctx = this.ensureContext();
      if (ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume, ctx.currentTime, 0.015);
      }
    }

    setPitchBend(semitones) {
      this.pitchBendSemitones = clampNum(semitones, -12, 12, 0);
    }

    setModulation(amount) {
      this.modulationAmount = clampNum(amount, 0, 1, 0);
    }

    registerSf2Preset(program, bankOrFn, maybeFn) {
      const prog = Number(program);
      if (typeof bankOrFn === "function") {
        this.sf2Presets.set(prog, bankOrFn);
      } else if (typeof maybeFn === "function") {
        this.sf2Presets.set(`${bankOrFn || 0}:${prog}`, maybeFn);
        this.sf2Presets.set(prog, maybeFn);
      }
      this.sf2Loaded = this.sf2Presets.size > 0;
    }

    playChannelSf2Preset(ch, program, midiNote, duration = 0.35, velocity = 100, bus = "accompaniment", bank = null) {
      if (!this.sf2Loaded) return false;
      const ctx = this.ensureContext();
      if (!ctx) return false;

      const prog = Number(program) || 0;
      const keyWithBank = bank !== null && bank !== undefined ? `${bank}:${prog}` : null;
      const handler = (keyWithBank && this.sf2Presets.get(keyWithBank)) || this.sf2Presets.get(prog);
      if (typeof handler !== "function") return false;

      const note = Number(ch) === 11 ? fitBassToRange(midiNote) : Number(midiNote);
      const chBundle = this._channelNodes.get(Number(ch));
      const dest = chBundle ? chBundle.input : this._getBusNode(bus, ch);

      try {
        handler({
          ctx,
          channel: Number(ch),
          program: prog,
          midiNote: note,
          frequency: midiToFreq(note, this.pitchBendSemitones),
          duration: Math.max(0.05, Number(duration) || 0.35),
          velocity: clampNum(velocity, 1, 127, 100),
          modulation: this.modulationAmount,
          destination: dest
        });
        return true;
      } catch (_) {
        return false;
      }
    }

    playDrum(midiNote, velocity = 100) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const note = Number(midiNote);
      const vel = clampNum(velocity, 1, 127, 100) / 127;
      const now = ctx.currentTime;
      const dest = this._getBusNode("drums", 10);

      if (note === 35 || note === 36) {
        // Kick
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(145, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.95 * vel, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + 0.25);
        return;
      }

      if (note === 38 || note === 40 || note === 39) {
        // Snare / Clap
        const bufferSize = Math.floor(ctx.sampleRate * 0.18);
        const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuf;

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = note === 39 ? 1400 : 1800;
        filter.Q.value = 0.9;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.65 * vel, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(dest);
        noise.start(now);
        noise.stop(now + 0.18);
        return;
      }

      // Hi-hats / Cymbals / Toms / Percussion
      const isHat = note === 42 || note === 44 || note === 46 || note === 49 || note === 51 || note === 57;
      if (isHat) {
        const dur = note === 46 || note === 49 || note === 57 ? 0.32 : 0.065;
        const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;

        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = note === 49 || note === 57 ? 5200 : 7500;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.35 * vel, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

        src.connect(hp);
        hp.connect(gain);
        gain.connect(dest);
        src.start(now);
        src.stop(now + dur + 0.01);
        return;
      }

      const tomFreq = note === 45 ? 85 : note === 47 ? 110 : note === 50 ? 145 : note === 56 ? 540 : 220;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note === 56 ? "square" : "triangle";
      osc.frequency.setValueAtTime(tomFreq * 1.25, now);
      osc.frequency.exponentialRampToValueAtTime(tomFreq, now + 0.12);

      gain.gain.setValueAtTime(0.5 * vel, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    playSynthInstrument(program = 0, midiNote = 60, duration = 0.35, velocity = 100, bus = "accompaniment", channel = null) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const chNum = Number(channel);
      const note = chNum === 11 ? fitBassToRange(midiNote) : Number(midiNote);
      const prog = Number(program) || 0;
      const vel = clampNum(velocity, 1, 127, 100) / 127;
      const dur = Math.max(0.06, Number(duration) || 0.35);
      const now = ctx.currentTime;

      const chBundle = Number.isFinite(chNum) ? this._channelNodes.get(chNum) : null;
      const dest = chBundle ? chBundle.input : this._getBusNode(bus, chNum);

      let oscType = "triangle";
      let cutoff = 2600;
      if (chNum === 11 || (prog >= 32 && prog <= 39)) {
        oscType = "sawtooth";
        cutoff = 680;
      } else if (prog >= 48 && prog <= 55) {
        oscType = "sawtooth";
        cutoff = 1500;
      } else if (prog >= 56 && prog <= 63) {
        oscType = "sawtooth";
        cutoff = 2900;
      } else if (prog >= 80 && prog <= 87) {
        oscType = "square";
        cutoff = 3200;
      } else if (prog >= 4 && prog <= 7) {
        oscType = "sine";
        cutoff = 2400;
      }

      const osc = ctx.createOscillator();
      osc.type = oscType;
      osc.frequency.setValueAtTime(midiToFreq(note, this.pitchBendSemitones), now);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      const modBoost = this.modulationAmount * 2200;
      filter.frequency.setValueAtTime(Math.min(12000, cutoff + modBoost), now);
      filter.Q.value = 1.2;

      const env = ctx.createGain();
      const peak = Math.min(0.45, 0.28 * vel);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    startRecording() {
      this.ensureContext();
      if (!this._recordDest || !this._recordDest.stream || typeof MediaRecorder === "undefined") {
        this._isRecording = false;
        return false;
      }
      this._recordedChunks = [];
      try {
        this._mediaRecorder = new MediaRecorder(this._recordDest.stream);
        this._mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this._recordedChunks.push(ev.data);
          }
        };
        this._mediaRecorder.start();
        this._isRecording = true;
        return true;
      } catch (_) {
        this._isRecording = false;
        return false;
      }
    }

    async stopRecording() {
      if (!this._mediaRecorder || !this._isRecording) {
        this._isRecording = false;
        return null;
      }

      const recorder = this._mediaRecorder;
      this._isRecording = false;

      const rawBlob = await new Promise((resolve) => {
        recorder.onstop = () => {
          const mime = recorder.mimeType || "audio/webm";
          resolve(new Blob(this._recordedChunks, { type: mime }));
        };
        try {
          recorder.stop();
        } catch (_) {
          resolve(null);
        }
      });

      this._recordedChunks = [];
      this._mediaRecorder = null;
      if (!rawBlob || rawBlob.size === 0) return null;

      try {
        const ctx = this.ensureContext();
        if (ctx && typeof ctx.decodeAudioData === "function") {
          const arrBuf = await rawBlob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrBuf);
          return encodeWavFromAudioBuffer(decoded);
        }
      } catch (_) {}

      return rawBlob;
    }
  }

  window.AudioEngine = AudioEngine;
})();
