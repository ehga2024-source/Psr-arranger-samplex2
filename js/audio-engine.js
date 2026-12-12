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
      this.masterVolume = 0.85;
      this.tempo = 100;
      this.sf2Loaded = false;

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

        this.acmpGain = this.ctx.createGain();
        this.acmpGain.gain.value = 0.85;

        this.leadGain = this.ctx.createGain();
        this.leadGain.gain.value = 0.9;

        this.drumsGain = this.ctx.createGain();
        this.drumsGain.gain.value = 0.95;

        this.acmpGain.connect(this.masterGain);
        this.leadGain.connect(this.masterGain);
        this.drumsGain.connect(this.masterGain);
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

    playDrum(note, velocity = 100) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const vel = Math.max(0.05, Math.min(1.2, (Number(velocity) || 100) / 127));
      const dest = this.drumsGain || this.masterGain || ctx.destination;
      const n = Number(note);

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

    playSynthInstrument(prog, note, durSec = 0.25, velocity = 95, bus = "lead") {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const dur = Math.max(0.06, Number(durSec) || 0.25);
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

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32 * vel, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      const dest = bus === "accompaniment"
        ? (this.acmpGain || this.masterGain || ctx.destination)
        : (bus === "drums"
            ? (this.drumsGain || this.masterGain || ctx.destination)
            : (this.leadGain || this.masterGain || ctx.destination));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);

      osc.start(now);
      osc.stop(now + dur + 0.02);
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
