(function () {
  "use strict";

  function midiToFreq(midi) {
    const m = Math.max(12, Math.min(120, Number(midi) || 48));
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  class InternalBassSynth {
    constructor(opts = {}) {
      this.audio = opts.audio || null;
      this.ctx = null;
      this.compressor = null;
      this.makeupGain = null;
      this.shaper = null;
      this.activeVoices = [];

      this.config = {
        threshold: -18,
        knee: 12,
        ratio: 4.5,
        attack: 0.004,
        release: 0.14,
        makeupGain: 1.4,
        subLevel: 0.65,
        bodyLevel: 0.82,
        filterCutoff: 760,
        filterEnvAmt: 1300,
        filterQ: 2.2,
        drive: 0.2
      };
    }

    _ensureGraph() {
      const baseAudio = this.audio || window.audioEngine || window.audio || null;
      const ctx = (baseAudio && typeof baseAudio.ensureContext === "function")
        ? baseAudio.ensureContext()
        : (baseAudio?.ctx || baseAudio?.audioCtx || null);
      if (!ctx) return null;

      this.ctx = ctx;
      if (this.compressor && this.compressor.context === ctx) {
        return { ctx, input: this.shaper || this.compressor };
      }

      const shaper = ctx.createWaveShaper();
      const samples = 256;
      const curve = new Float32Array(samples);
      const amt = Math.max(0.01, Math.min(0.9, this.config.drive));
      for (let i = 0; i < samples; i++) {
        const x = (i * 2) / samples - 1;
        curve[i] = ((3 + amt * 20) * x * 20 * (Math.PI / 180)) / (Math.PI + amt * 20 * Math.abs(x));
      }
      shaper.curve = curve;
      shaper.oversample = "2x";

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = this.config.threshold;
      compressor.knee.value = this.config.knee;
      compressor.ratio.value = this.config.ratio;
      compressor.attack.value = this.config.attack;
      compressor.release.value = this.config.release;

      const makeupGain = ctx.createGain();
      makeupGain.gain.value = this.config.makeupGain;

      const dest = baseAudio?.acmpGain || baseAudio?.masterGain || ctx.destination;

      shaper.connect(compressor);
      compressor.connect(makeupGain);
      makeupGain.connect(dest);

      this.shaper = shaper;
      this.compressor = compressor;
      this.makeupGain = makeupGain;

      return { ctx, input: shaper };
    }

    setConfig(patch = {}) {
      this.config = { ...this.config, ...patch };
      if (this.compressor && this.ctx) {
        const now = this.ctx.currentTime;
        if (patch.threshold !== undefined) this.compressor.threshold.setTargetAtTime(this.config.threshold, now, 0.01);
        if (patch.knee !== undefined) this.compressor.knee.setTargetAtTime(this.config.knee, now, 0.01);
        if (patch.ratio !== undefined) this.compressor.ratio.setTargetAtTime(this.config.ratio, now, 0.01);
        if (patch.attack !== undefined) this.compressor.attack.setTargetAtTime(this.config.attack, now, 0.01);
        if (patch.release !== undefined) this.compressor.release.setTargetAtTime(this.config.release, now, 0.01);
        if (patch.makeupGain !== undefined && this.makeupGain) {
          this.makeupGain.gain.setTargetAtTime(this.config.makeupGain, now, 0.01);
        }
      }
    }

    async playNote(midiNote, durationSec = 0.25, velocity = 100, prog = 33) {
      const graph = this._ensureGraph();
      if (!graph) return false;
      const { ctx, input } = graph;

      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        try { await ctx.resume(); } catch (_) {}
      }

      const now = ctx.currentTime;
      const dur = Math.max(0.08, Number(durationSec) || 0.25);
      const velNorm = Math.max(0.15, Math.min(1.25, (Number(velocity) || 100) / 100));

      const mainFreq = midiToFreq(midiNote);
      const subFreq = midiToFreq(Number(midiNote) - 12);

      const oscMain = ctx.createOscillator();
      oscMain.type = Number(prog) === 38 || Number(prog) === 34 ? "sawtooth" : "triangle";
      oscMain.frequency.setValueAtTime(mainFreq, now);

      const oscSub = ctx.createOscillator();
      oscSub.type = "sine";
      oscSub.frequency.setValueAtTime(subFreq, now);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = Number(prog) === 34 ? Math.max(2.6, this.config.filterQ) : this.config.filterQ;

      const baseCut = Number(prog) === 34 ? this.config.filterCutoff * 1.25 : this.config.filterCutoff;
      const peakCut = Math.min(4200, baseCut + this.config.filterEnvAmt * velNorm);

      filter.frequency.setValueAtTime(Math.max(90, peakCut), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(110, baseCut), now + Math.min(dur * 0.85, 0.2));

      // Evitamos escalar velNorm dos veces: el cuerpo mantiene su peso y env controla la dinámica
      const gainMain = ctx.createGain();
      gainMain.gain.setValueAtTime(this.config.bodyLevel, now);

      const gainSub = ctx.createGain();
      gainSub.gain.setValueAtTime(this.config.subLevel, now);

      const env = ctx.createGain();
      const attackSec = 0.005;
      const releaseSec = Math.min(0.12, dur * 0.35);
      const peakLevel = Math.min(0.95, 0.85 * velNorm);
      const sustainLevel = Math.min(0.85, 0.72 * velNorm);
      const sustainEnd = Math.max(attackSec + 0.015, dur - releaseSec);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peakLevel, now + attackSec);
      env.gain.linearRampToValueAtTime(sustainLevel, now + Math.min(dur * 0.45, 0.09));
      env.gain.setValueAtTime(sustainLevel, now + sustainEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      oscMain.connect(gainMain);
      oscSub.connect(gainSub);
      gainMain.connect(filter);
      gainSub.connect(filter);
      filter.connect(env);
      env.connect(input);

      oscMain.start(now);
      oscSub.start(now);
      oscMain.stop(now + dur + 0.03);
      oscSub.stop(now + dur + 0.03);

      const voice = { oscMain, oscSub, env };
      this.activeVoices.push(voice);
      oscMain.onended = () => {
        const idx = this.activeVoices.indexOf(voice);
        if (idx !== -1) this.activeVoices.splice(idx, 1);
      };

      return true;
    }

    stopAll() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.activeVoices.forEach((v) => {
        try {
          v.env.gain.cancelScheduledValues(now);
          v.env.gain.setTargetAtTime(0.0001, now, 0.01);
          v.oscMain.stop(now + 0.03);
          v.oscSub.stop(now + 0.03);
        } catch (_) {}
      });
      this.activeVoices = [];
    }
  }

  window.InternalBassSynth = InternalBassSynth;
})();
