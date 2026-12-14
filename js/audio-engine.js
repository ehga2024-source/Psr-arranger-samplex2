(function () {
  "use strict";

  function midiToFreq(midi) {
    const m = Math.max(12, Math.min(127, Number(midi) || 60));
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  class AudioEngine {
    constructor() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.AudioCtx = AudioCtx || null;
      this.ctx = null;
      this.masterGain = null;
      this.acmpGain = null;
      this.leadGain = null;
      this.drumsGain = null;

      // Nodos de efectos reales en Web Audio
      this.compressorNode = null;
      this.acmpEqNode = null;
      this.leadEqNode = null;
      this.drumsEqNode = null;
      this.chorusDelay = null;
      this.chorusLfo = null;
      this.chorusLfoGain = null;
      this.chorusWetGain = null;

      this.masterVolume = 0.85;
      this.tempo = 100;
      this.sf2Loaded = false;

      this.channelFx = {};
      this.drumPadVolumes = {};

      // Registro de bancos/recursos .ncn: clave `${bank}:${part}` o `${bank}:*`
      this.ncnBanks = new Map();

      this._mediaDest = null;
      this._mediaRecorder = null;
      this._recordedChunks = [];
    }

    ensureContext() {
      if (!this.AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new this.AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;

        // Compresor dinámico real
        this.compressorNode = this.ctx.createDynamicsCompressor();
        this.compressorNode.threshold.value = -18;
        this.compressorNode.knee.value = 18;
        this.compressorNode.ratio.value = 4;
        this.compressorNode.attack.value = 0.005;
        this.compressorNode.release.value = 0.15;

        // Buses + EQ por bus
        this.acmpGain = this.ctx.createGain();
        this.acmpGain.gain.value = 0.85;
        this.acmpEqNode = this.ctx.createBiquadFilter();
        this.acmpEqNode.type = "peaking";
        this.acmpEqNode.frequency.value = 650;
        this.acmpEqNode.Q.value = 1.1;
        this.acmpEqNode.gain.value = 0;

        this.leadGain = this.ctx.createGain();
        this.leadGain.gain.value = 0.9;
        this.leadEqNode = this.ctx.createBiquadFilter();
        this.leadEqNode.type = "peaking";
        this.leadEqNode.frequency.value = 1400;
        this.leadEqNode.Q.value = 1.0;
        this.leadEqNode.gain.value = 0;

        this.drumsGain = this.ctx.createGain();
        this.drumsGain.gain.value = 0.95;
        this.drumsEqNode = this.ctx.createBiquadFilter();
        this.drumsEqNode.type = "lowshelf";
        this.drumsEqNode.frequency.value = 120;
        this.drumsEqNode.gain.value = 0;

        // Chorus estéreo/modulado ligero
        this.chorusDelay = this.ctx.createDelay(0.1);
        this.chorusDelay.delayTime.value = 0.018;

        this.chorusLfo = this.ctx.createOscillator();
        this.chorusLfo.type = "sine";
        this.chorusLfo.frequency.value = 1.35;

        this.chorusLfoGain = this.ctx.createGain();
        this.chorusLfoGain.gain.value = 0.004;

        this.chorusWetGain = this.ctx.createGain();
        this.chorusWetGain.gain.value = 0.0;

        this.chorusLfo.connect(this.chorusLfoGain);
        this.chorusLfoGain.connect(this.chorusDelay.delayTime);
        this.chorusLfo.start();

        // Conexiones: buses -> EQ -> compresor -> masterGain -> ctx.destination
        this.acmpGain.connect(this.acmpEqNode);
        this.acmpEqNode.connect(this.compressorNode);

        this.leadGain.connect(this.leadEqNode);
        this.leadEqNode.connect(this.compressorNode);

        this.drumsGain.connect(this.drumsEqNode);
        this.drumsEqNode.connect(this.compressorNode);

        // Envío de acompañamiento y lead al Chorus
        this.acmpEqNode.connect(this.chorusDelay);
        this.leadEqNode.connect(this.chorusDelay);
        this.chorusDelay.connect(this.chorusWetGain);
        this.chorusWetGain.connect(this.compressorNode);

        this.compressorNode.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }

      if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMasterVolume(val) {
      this.masterVolume = Math.max(0, Math.min(1, Number(val) || 0));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
      }
    }

    setTempo(bpm) {
      this.tempo = Math.max(40, Math.min(280, Number(bpm) || 100));
    }

    setPitchBend() {}
    setModulation() {}

    setDrumPadVolume(note, vol) {
      const n = Number(note);
      this.drumPadVolumes[n] = Math.max(0, Math.min(1.5, Number(vol)));
    }

    getDrumPadVolume(note) {
      const v = this.drumPadVolumes[Number(note)];
      return Number.isFinite(v) ? v : 1.0;
    }

    setChannelFx(ch, fx = {}) {
      const channel = Number(ch);
      this.channelFx[channel] = {
        ...(this.channelFx[channel] || {}),
        ...fx
      };

      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (fx.comp !== undefined && this.compressorNode) {
        const compAmt = Math.max(0, Math.min(1, Number(fx.comp) || 0));
        const threshold = -6 - compAmt * 24;
        const ratio = 1.5 + compAmt * 6.5;
        this.compressorNode.threshold.setTargetAtTime(threshold, now, 0.02);
        this.compressorNode.ratio.setTargetAtTime(ratio, now, 0.02);
      }

      if (fx.chorus !== undefined && this.chorusWetGain) {
        const chAmt = Math.max(0, Math.min(1, Number(fx.chorus) || 0));
        this.chorusWetGain.gain.setTargetAtTime(chAmt * 0.55, now, 0.02);
      }

      if (fx.eq !== undefined) {
        const eqDb = Math.max(-12, Math.min(12, Number(fx.eq) || 0));
        if (channel === 10 || channel === 9) {
          if (this.drumsEqNode) this.drumsEqNode.gain.setTargetAtTime(eqDb, now, 0.02);
        } else if (channel === 15 || channel === 16) {
          if (this.leadEqNode) this.leadEqNode.gain.setTargetAtTime(eqDb, now, 0.02);
        } else if (this.acmpEqNode) {
          this.acmpEqNode.gain.setTargetAtTime(eqDb, now, 0.02);
        }
      }
    }

    async loadNcnBuffer(arrayBuffer, bank = 0, part = "*", fileName = "") {
      if (!arrayBuffer) return null;
      const ctx = this.ensureContext();
      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanPart = String(part || "*").toLowerCase();

      let audioBuffer = null;
      if (ctx && typeof ctx.decodeAudioData === "function") {
        try {
          const copy = arrayBuffer.slice(0);
          audioBuffer = await ctx.decodeAudioData(copy);
        } catch (_) {
          audioBuffer = null;
        }
      }

      let config = null;
      if (!audioBuffer) {
        try {
          const text = new TextDecoder("utf-8", { fatal: false }).decode(arrayBuffer).trim();
          if (text.startsWith("{")) {
            config = JSON.parse(text);
          }
        } catch (_) {
          config = null;
        }
      }

      const entry = {
        fileName: fileName || "ncn_asset.ncn",
        bank: cleanBank,
        part: cleanPart,
        audioBuffer,
        config,
        rootNote: Number(config?.rootNote ?? 60) || 60
      };

      this.ncnBanks.set(`${cleanBank}:${cleanPart}`, entry);
      if (cleanPart !== "*") {
        this.ncnBanks.set(`${cleanBank}:*`, entry);
      }
      return entry;
    }

    async loadNcnFile(file, bank = 0, part = "*") {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadNcnBuffer(buf, bank, part, file.name);
    }

    getNcnEntry(bank = 0, part = null) {
      const b = Math.max(0, Number(bank) || 0);
      if (part) {
        const p = String(part).toLowerCase();
        if (this.ncnBanks.has(`${b}:${p}`)) return this.ncnBanks.get(`${b}:${p}`);
      }
      return this.ncnBanks.get(`${b}:*`) || null;
    }

    playNcnNote(note, durSec = 0.35, velocity = 95, bus = "lead", ch = null, bank = 0, part = null) {
      const entry = this.getNcnEntry(bank, part);
      if (!entry) return false;

      const ctx = this.ensureContext();
      if (!ctx) return false;

      const dest = bus === "accompaniment"
        ? (this.acmpGain || this.masterGain || ctx.destination)
        : (bus === "drums"
            ? (this.drumsGain || this.masterGain || ctx.destination)
            : (this.leadGain || this.masterGain || ctx.destination));

      const vel = Math.max(0.05, Math.min(1.25, (Number(velocity) || 95) / 127));
      const now = ctx.currentTime;

      if (entry.audioBuffer) {
        try {
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = entry.audioBuffer;
          const semitoneDiff = Number(note) - (Number(entry.rootNote) || 60);
          src.playbackRate.setValueAtTime(Math.pow(2, semitoneDiff / 12), now);
          const volScale = Number(entry.config?.gain ?? 0.9) || 0.9;
          gain.gain.setValueAtTime(Math.max(0.01, volScale * vel), now);
          src.connect(gain);
          gain.connect(dest);
          src.start(now);
          if (durSec > 0 && !entry.config?.oneShot) {
            src.stop(now + Math.max(0.05, Number(durSec)));
          }
          return true;
        } catch (_) {
          return false;
        }
      }

      if (entry.config && typeof entry.config === "object") {
        const prog = Number(entry.config.program ?? 0) || 0;
        const n = Number(note) + (Number(entry.config.transpose ?? 0) || 0);
        this.playSynthInstrument(prog, n, durSec, velocity, bus, ch);
        return true;
      }

      return false;
    }

    playDrum(note, velocity = 100) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const n = Number(note);
      const padVol = this.getDrumPadVolume(n);
      if (padVol <= 0.005) return;

      const now = ctx.currentTime;
      const vel = Math.max(0.05, Math.min(1.35, ((Number(velocity) || 100) / 127) * padVol));
      const dest = this.drumsGain || this.masterGain || ctx.destination;

      if (n === 36 || n === 35) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

        gain.gain.setValueAtTime(0.85 * vel, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + 0.18);
      } else if (n === 38 || n === 40 || n === 37 || n === 39) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = n === 37 ? "square" : "triangle";
        osc.frequency.setValueAtTime(n === 37 ? 420 : 210, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.11);

        gain.gain.setValueAtTime(0.45 * vel, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + 0.13);
      } else {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const isTom = n === 45 || n === 47 || n === 50;
        const isOpen = n === 46 || n === 49 || n === 57;

        if (isTom) {
          osc.type = "sine";
          const startFreq = n === 50 ? 190 : (n === 47 ? 145 : 110);
          osc.frequency.setValueAtTime(startFreq, now);
          osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);
          gain.gain.setValueAtTime(0.55 * vel, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        } else {
          osc.type = "square";
          osc.frequency.setValueAtTime(isOpen ? 6400 : 8800, now);
          gain.gain.setValueAtTime(0.16 * vel, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + (isOpen ? 0.18 : 0.05));
        }

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + (isOpen ? 0.2 : 0.19));
      }
    }

    playSynthInstrument(prog, note, durSec = 0.25, velocity = 95, bus = "lead", ch = null) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const fx = ch !== null && this.channelFx[Number(ch)] ? this.channelFx[Number(ch)] : {};
      const attack = Math.max(0.002, Math.min(0.35, Number(fx.attack) || 0.01));
      const cutTail = Boolean(fx.cutTail);
      const releaseTail = cutTail ? 0.02 : Math.max(0.01, Math.min(0.8, Number(fx.release) || 0.08));

      const now = ctx.currentTime;
      const baseDur = cutTail ? Math.min(Number(durSec) || 0.12, 0.12) : Math.max(0.06, Number(durSec) || 0.25);
      const totalDur = Math.max(attack + 0.02, baseDur + releaseTail);
      const vel = Math.max(0.05, Math.min(1.25, (Number(velocity) || 95) / 127));
      const freq = midiToFreq(note);
      const p = Number(prog) || 0;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      if (p >= 24 && p <= 27) {
        osc.type = "triangle";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2200, now);
      } else if (p === 48 || p === 52 || p === 88 || p === 89) {
        osc.type = "sawtooth";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(1400, now);
      } else if (p === 80 || p === 81) {
        osc.type = p === 80 ? "square" : "sawtooth";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2800, now);
      } else {
        osc.type = "triangle";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(3200, now);
      }

      osc.frequency.setValueAtTime(freq, now);

      const peakGain = 0.34 * vel;
      const sustainGain = 0.28 * vel;
      const releaseTime = Math.min(0.08, totalDur * 0.3);
      const sustainEnd = Math.max(now + attack + 0.01, now + totalDur - releaseTime);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + attack);
      gain.gain.linearRampToValueAtTime(sustainGain, now + Math.min(now + totalDur, now + attack + 0.04));
      gain.gain.setValueAtTime(sustainGain, sustainEnd);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      const dest = bus === "accompaniment"
        ? (this.acmpGain || this.masterGain || ctx.destination)
        : (bus === "drums"
            ? (this.drumsGain || this.masterGain || ctx.destination)
            : (this.leadGain || this.masterGain || ctx.destination));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);

      osc.start(now);
      osc.stop(now + totalDur + 0.02);
    }

    startRecording() {
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain || typeof MediaRecorder === "undefined") return false;
      try {
        if (!this._mediaDest) {
          this._mediaDest = ctx.createMediaStreamDestination();
          this.masterGain.connect(this._mediaDest);
        }
        this._recordedChunks = [];
        this._mediaRecorder = new MediaRecorder(this._mediaDest.stream);
        this._mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) this._recordedChunks.push(e.data);
        };
        this._mediaRecorder.start();
        return true;
      } catch (_) {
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
})();
