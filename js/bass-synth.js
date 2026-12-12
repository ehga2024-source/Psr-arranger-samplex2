(function () {
  "use strict";

  function midiToFreq(midi) {
    const m = Math.max(12, Math.min(120, Number(midi) || 36));
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  function makeWarmSaturationCurve(amount = 0.35) {
    const k = Math.max(1, Math.min(80, amount * 65));
    const nSamples = 512;
    const curve = new Float32Array(nSamples);
    for (let i = 0; i < nSamples; i++) {
      const x = (i * 2) / nSamples - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  class InternalBassSynth {
    constructor(opts = {}) {
      this.audio = opts.audio || null;
      this.ctx = null;
      this.preGain = null;
      this.shaper = null;
      this.lowShelf = null;
      this.compressor = null;
      this.makeupGain = null;
      this.activeVoices = [];

      this.config = {
        threshold: -22,
        knee: 16,
        ratio: 6,
        attack: 0.003,
        release: 0.18,
        makeupGain: 1.65,
        subLevel: 0.95,
        bodyLevel: 0.85,
        detuneLevel: 0.38,
        detuneCents: 7,
        lowBoostDb: 5.5,
        filterCutoff: 540,
        filterEnvAmt: 1450,
        filterQ: 2.5,
        drive: 0.35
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
        return { ctx, input: this.preGain };
      }

      const preGain = ctx.createGain();
      preGain.gain.value = 1.15;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeWarmSaturationCurve(this.config.drive);
      shaper.oversample = "4x";

      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = "lowshelf";
      lowShelf.frequency.value = 115;
      lowShelf.gain.value = this.config.lowBoostDb;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = this.config.threshold;
      compressor.knee.value = this.config.knee;
      compressor.ratio.value = this.config.ratio;
      compressor.attack.value = this.config.attack;
      compressor.release.value = this.config.release;

      const makeupGain = ctx.createGain();
      makeupGain.gain.value = this.config.makeupGain;

      const dest = baseAudio?.acmpGain || baseAudio?.masterGain || ctx.destination;

      preGain.connect(shaper);
      shaper.connect(lowShelf);
      lowShelf.connect(compressor);
      compressor.connect(makeupGain);
      makeupGain.connect(dest);

      this.preGain = preGain;
      this.shaper = shaper;
      this.lowShelf = lowShelf;
      this.compressor = compressor;
      this.makeupGain = makeupGain;

      return { ctx, input: preGain };
    }

    setConfig(patch = {}) {
      this.config = { ...this.config, ...patch };
      if (!this.ctx) return;
      const now = this.ctx.currentTime;

      if (patch.drive !== undefined && this.shaper) {
        this.shaper.curve = makeWarmSaturationCurve(this.config.drive);
      }
      if (patch.lowBoostDb !== undefined && this.lowShelf) {
        this.lowShelf.gain.setTargetAtTime(this.config.lowBoostDb, now, 0.01);
      }
      if (this.compressor) {
        if (patch.threshold !== undefined) this.compressor.threshold.setTargetAtTime(this.config.threshold, now, 0.01);
        if (patch.knee !== undefined) this.compressor.knee.setTargetAtTime(this.config.knee, now, 0.01);
        if (patch.ratio !== undefined) this.compressor.ratio.setTargetAtTime(this.config.ratio, now, 0.01);
        if (patch.attack !== undefined) this.compressor.attack.setTargetAtTime(this.config.attack, now, 0.01);
        if (patch.release !== undefined) this.compressor.release.setTargetAtTime(this.config.release, now, 0.01);
      }
      if (patch.makeupGain !== undefined && this.makeupGain) {
        this.makeupGain.gain.setTargetAtTime(this.config.makeupGain, now, 0.01);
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
      const dur = Math.max(0.1, Number(durationSec) || 0.25);
      const velNorm = Math.max(0.25, Math.min(1.25, (Number(velocity) || 100) / 100));

      const mainFreq = midiToFreq(midiNote);
      const subFreq = midiToFreq(Number(midiNote) - 12);

      // Sub grave envolvente para dar peso real bajo el bombo
      const oscSub = ctx.createOscillator();
      oscSub.type = "sine";
      oscSub.frequency.setValueAtTime(subFreq, now);

      // Oscilador principal con cuerpo
      const oscMain = ctx.createOscillator();
      oscMain.type = Number(prog) === 38 || Number(prog) === 34 ? "sawtooth" : "triangle";
      oscMain.frequency.setValueAtTime(mainFreq, now);

      // Segunda capa con leve detune para engordar el timbre
      const oscDetune = ctx.createOscillator();
      oscDetune.type = "sawtooth";
      oscDetune.frequency.setValueAtTime(mainFreq, now);
      oscDetune.detune.setValueAtTime(this.config.detuneCents, now);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = Number(prog) === 34 ? Math.max(2.8, this.config.filterQ) : this.config.filterQ;

      const baseCut = Number(prog) === 34 ? this.config.filterCutoff * 1.3 : this.config.filterCutoff;
      const peakCut = Math.min(3600, baseCut + this.config.filterEnvAmt * velNorm);

      filter.frequency.setValueAtTime(Math.max(100, peakCut), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, baseCut), now + Math.min(dur * 0.9, 0.22));

      const gainSub = ctx.createGain();
      gainSub.gain.setValueAtTime(this.config.subLevel, now);

      const gainMain = ctx.createGain();
      gainMain.gain.setValueAtTime(this.config.bodyLevel, now);

      const gainDetune = ctx.createGain();
      gainDetune.gain.setValueAtTime(this.config.detuneLevel, now);

      const env = ctx.createGain();
      const attackSec = 0.004;
      const releaseSec = Math.min(0.16, dur * 0.4);
      const peakLevel = Math.min(1.0, 0.92 * velNorm);
      const sustainLevel = Math.min(0.92, 0.82 * velNorm);
      const sustainEnd = Math.max(attackSec + 0.02, dur - releaseSec);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peakLevel, now + attackSec);
      env.gain.linearRampToValueAtTime(sustainLevel, now + Math.min(dur * 0.45, 0.08));
      env.gain.setValueAtTime(sustainLevel, now + sustainEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      oscSub.connect(gainSub);
      oscMain.connect(gainMain);
      oscDetune.connect(gainDetune);

      gainSub.connect(filter);
      gainMain.connect(filter);
      gainDetune.connect(filter);

      filter.connect(env);
      env.connect(input);

      oscSub.start(now);
      oscMain.start(now);
      oscDetune.start(now);

      const stopTime = now + dur + 0.04;
      oscSub.stop(stopTime);
      oscMain.stop(stopTime);
      oscDetune.stop(stopTime);

      const voice = { oscSub, oscMain, oscDetune, env };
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
          v.env.gain.setTargetAtTime(0.0001, now, 0.012);
          v.oscSub.stop(now + 0.03);
          v.oscMain.stop(now + 0.03);
          v.oscDetune.stop(now + 0.03);
        } catch (_) {}
      });
      this.activeVoices = [];
    }
  }

  window.InternalBassSynth = InternalBassSynth;
})();
