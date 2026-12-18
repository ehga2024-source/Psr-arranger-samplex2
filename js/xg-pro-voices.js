(function () {
  "use strict";

  const PRO_XG_VOICES = [
    {
      prog: 0,
      msb: 0,
      lsb: 0,
      name: "Korg Stereo Grand",
      shortName: "Piano",
      family: "Piano",
      velCurve: 1.0,
      attackSec: 0.004,
      decaySec: 0.42,
      sustainLevel: 0.52,
      releaseSec: 0.95,
      brightness: 0.62,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2,
      stereoSpread: 0.22,
      roomSend: 0.16,
      chorusMix: 0.04
    },
    {
      prog: 12,
      msb: 0,
      lsb: 0,
      name: "Korg Mallet Marimba",
      shortName: "Marimba",
      family: "Chromatic Percussion",
      velCurve: 1.04,
      attackSec: 0.002,
      decaySec: 0.19,
      sustainLevel: 0.14,
      releaseSec: 0.36,
      brightness: 0.56,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2,
      stereoSpread: 0.14,
      roomSend: 0.16,
      chorusMix: 0
    },
    {
      prog: 27,
      msb: 0,
      lsb: 0,
      name: "Korg Clean Chorus Guitar",
      shortName: "Guitar Clean",
      family: "Guitar",
      velCurve: 0.96,
      attackSec: 0.006,
      decaySec: 0.28,
      sustainLevel: 0.62,
      releaseSec: 0.48,
      brightness: 0.54,
      vibratoRate: 4.8,
      vibratoDepth: 0.001,
      vibratoDelay: 0.18,
      stereoSpread: 0.32,
      roomSend: 0.18,
      chorusMix: 0.12
    },
    {
      prog: 33,
      msb: 0,
      lsb: 0,
      name: "Korg Fingered Bass",
      shortName: "Bass",
      family: "Bass",
      velCurve: 1.06,
      attackSec: 0.007,
      decaySec: 0.18,
      sustainLevel: 0.8,
      releaseSec: 0.28,
      brightness: 0.36,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2,
      stereoSpread: 0.02,
      roomSend: 0.02,
      chorusMix: 0
    },
    {
      prog: 65,
      msb: 0,
      lsb: 0,
      name: "Korg Expressive Alto Sax",
      shortName: "Sax",
      family: "Reed",
      velCurve: 0.98,
      attackSec: 0.036,
      decaySec: 0.14,
      sustainLevel: 0.84,
      releaseSec: 0.28,
      brightness: 0.58,
      vibratoRate: 5.2,
      vibratoDepth: 0.0028,
      vibratoDelay: 0.18,
      stereoSpread: 0.14,
      roomSend: 0.18,
      chorusMix: 0.03
    },
    {
      prog: 21,
      msb: 0,
      lsb: 0,
      name: "Korg Musette Accordion",
      shortName: "Accordion",
      family: "Accordion",
      velCurve: 0.95,
      attackSec: 0.024,
      decaySec: 0.12,
      sustainLevel: 0.88,
      releaseSec: 0.22,
      brightness: 0.52,
      vibratoRate: 5.0,
      vibratoDepth: 0.0014,
      vibratoDelay: 0.2,
      stereoSpread: 0.26,
      roomSend: 0.14,
      chorusMix: 0.08
    },
    {
      prog: 56,
      msb: 0,
      lsb: 0,
      name: "Korg Brass Trumpet",
      shortName: "Trumpet",
      family: "Brass",
      velCurve: 1.0,
      attackSec: 0.032,
      decaySec: 0.13,
      sustainLevel: 0.82,
      releaseSec: 0.22,
      brightness: 0.62,
      vibratoRate: 5.4,
      vibratoDepth: 0.002,
      vibratoDelay: 0.2,
      stereoSpread: 0.16,
      roomSend: 0.16,
      chorusMix: 0.02
    },
    {
      prog: 57,
      msb: 0,
      lsb: 0,
      name: "Korg Warm Trombone",
      shortName: "Trombone",
      family: "Brass",
      velCurve: 0.98,
      attackSec: 0.042,
      decaySec: 0.16,
      sustainLevel: 0.8,
      releaseSec: 0.26,
      brightness: 0.48,
      vibratoRate: 4.8,
      vibratoDepth: 0.0018,
      vibratoDelay: 0.2,
      stereoSpread: 0.14,
      roomSend: 0.16,
      chorusMix: 0.03
    }
  ];

  const ALLOWED_PROGS = PRO_XG_VOICES.map((v) => v.prog);

  function snapToAllowedProgram(rawProg) {
    const p = Math.max(0, Math.min(127, Math.round(Number(rawProg) || 0)));
    if (ALLOWED_PROGS.includes(p)) return p;

    if (p <= 7) return 0;
    if (p >= 8 && p <= 15) return 12;
    if (p >= 16 && p <= 23) return 21;
    if (p >= 24 && p <= 31) return 27;
    if (p >= 32 && p <= 39) return 33;
    if (p >= 40 && p <= 55) return 57;
    if (p === 56 || (p >= 59 && p <= 60)) return 56;
    if (p === 57 || p === 58 || (p >= 61 && p <= 63)) return 57;
    if (p >= 64 && p <= 79) return 65;
    if (p >= 80 && p <= 87) return 27;
    if (p >= 88 && p <= 103) return 0;
    return 12;
  }

  function getVoiceSpec(prog) {
    const snapped = snapToAllowedProgram(prog);
    return PRO_XG_VOICES.find((v) => v.prog === snapped) || PRO_XG_VOICES[0];
  }

  function midiToFreq(midiNote) {
    return 440 * Math.pow(2, (Number(midiNote) - 69) / 12);
  }

  function clampSafe(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  class ProXgArrangerSynth {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this._busGraph = null;
      this._busCtx = null;
      this._noiseBuffer = null;
      this._noiseCtx = null;
    }

    _getNoiseBuffer(ctx) {
      if (this._noiseBuffer && this._noiseCtx === ctx) return this._noiseBuffer;
      const len = Math.floor(ctx.sampleRate * 1.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
      }
      this._noiseBuffer = buf;
      this._noiseCtx = ctx;
      return buf;
    }

    _createHallImpulse(ctx, seconds = 1.1, decay = 3.2) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
      const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const env = Math.pow(1 - t, decay);
          data[i] = (Math.random() * 2 - 1) * env;
        }
      }
      return impulse;
    }

    _ensureBusGraph(ctx, rawMaster) {
      if (this._busGraph && this._busCtx === ctx) return this._busGraph;

      const now = ctx.currentTime;
      const masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.setValueAtTime(-14, now);
      masterComp.knee.setValueAtTime(22, now);
      masterComp.ratio.setValueAtTime(3, now);
      masterComp.attack.setValueAtTime(0.008, now);
      masterComp.release.setValueAtTime(0.18, now);

      const lowBody = ctx.createBiquadFilter();
      lowBody.type = "lowshelf";
      lowBody.frequency.setValueAtTime(160, now);
      lowBody.gain.setValueAtTime(2.0, now);

      const deHarsh = ctx.createBiquadFilter();
      deHarsh.type = "highshelf";
      deHarsh.frequency.setValueAtTime(4800, now);
      deHarsh.gain.setValueAtTime(-3.5, now);

      // Chorus muy sutil sin efecto peine metálico
      const chorusSend = ctx.createGain();
      chorusSend.gain.setValueAtTime(0.12, now);
      const chorusDelayL = ctx.createDelay(0.06);
      const chorusDelayR = ctx.createDelay(0.06);
      chorusDelayL.delayTime.setValueAtTime(0.018, now);
      chorusDelayR.delayTime.setValueAtTime(0.024, now);

      const chorusLfo = ctx.createOscillator();
      chorusLfo.type = "sine";
      chorusLfo.frequency.setValueAtTime(0.55, now);
      const lfoDepthL = ctx.createGain();
      const lfoDepthR = ctx.createGain();
      lfoDepthL.gain.setValueAtTime(0.0014, now);
      lfoDepthR.gain.setValueAtTime(-0.0016, now);
      chorusLfo.connect(lfoDepthL);
      chorusLfo.connect(lfoDepthR);
      lfoDepthL.connect(chorusDelayL.delayTime);
      lfoDepthR.connect(chorusDelayR.delayTime);

      const chorusMerger = ctx.createChannelMerger(2);
      const chorusWet = ctx.createGain();
      chorusWet.gain.setValueAtTime(0.16, now);
      chorusSend.connect(chorusDelayL);
      chorusSend.connect(chorusDelayR);
      chorusDelayL.connect(chorusMerger, 0, 0);
      chorusDelayR.connect(chorusMerger, 0, 1);
      chorusMerger.connect(chorusWet);
      chorusLfo.start(now);

      const roomSend = ctx.createGain();
      roomSend.gain.setValueAtTime(0.18, now);
      const convolver = ctx.createConvolver();
      convolver.buffer = this._createHallImpulse(ctx, 1.1, 3.2);
      const roomWet = ctx.createGain();
      roomWet.gain.setValueAtTime(0.2, now);

      const dryBus = ctx.createGain();
      dryBus.gain.setValueAtTime(1.0, now);

      dryBus.connect(lowBody);
      chorusWet.connect(lowBody);

      roomSend.connect(convolver);
      convolver.connect(roomWet);
      roomWet.connect(lowBody);

      lowBody.connect(deHarsh);
      deHarsh.connect(masterComp);
      masterComp.connect(rawMaster);

      this._busGraph = { dryBus, roomSend, chorusSend };
      this._busCtx = ctx;
      return this._busGraph;
    }

    _getContextAndBus(bus = "lead") {
      const ctx =
        this.audio?.ctx ||
        window.psrApp?.audio?.ctx ||
        window.__proXgAudioCtx ||
        (window.__proXgAudioCtx = new (window.AudioContext || window.webkitAudioContext)());

      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      const rawMaster =
        (bus === "accompaniment" && (this.audio?.acmpGain || window.psrApp?.audio?.acmpGain)) ||
        this.audio?.masterGain ||
        window.psrApp?.audio?.masterGain ||
        ctx.destination;

      const graph = this._ensureBusGraph(ctx, rawMaster);
      return { ctx, dest: graph.dryBus, roomSend: graph.roomSend, chorusSend: graph.chorusSend };
    }

    playFallback(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      return this.playNote(prog, midiNote, durSec, velocity, bus);
    }

    playNote(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      const spec = getVoiceSpec(prog);
      const { ctx, dest, roomSend, chorusSend } = this._getContextAndBus(bus);
      if (!ctx || !dest) return false;

      const noteNum = clampSafe(midiNote, 21, 108, 60);
      const freq = midiToFreq(noteNum);
      const now = ctx.currentTime;

      const rawVel = clampSafe(velocity, 1, 127, 96) / 127;
      const velNorm = clampSafe(Math.pow(rawVel, 0.82) * spec.velCurve, 0.06, 1.1, 0.7);
      const keyScale = 1 - Math.max(0, (noteNum - 60) / 120) * 0.28;
      const noteDur = clampSafe(durSec, 0.06, 8, 0.42);

      const attack = Math.min(spec.attackSec, noteDur * 0.45);
      const decay = Math.min(spec.decaySec, Math.max(0.02, noteDur * 0.45));
      const release = clampSafe(spec.releaseSec * (spec.prog === 0 ? keyScale : 1), 0.06, 3.0, 0.38);
      const releaseStart = now + Math.max(attack + 0.01, noteDur);
      const totalEnd = releaseStart + release;

      const ampGain = ctx.createGain();
      const peakAmp = (bus === "accompaniment" ? 0.2 : 0.24) * Math.min(1.08, velNorm);
      const sustainAmp = Math.max(0.0008, peakAmp * spec.sustainLevel);

      ampGain.gain.setValueAtTime(0.0001, now);
      ampGain.gain.linearRampToValueAtTime(peakAmp, now + attack);
      ampGain.gain.exponentialRampToValueAtTime(Math.max(0.0008, sustainAmp), now + attack + decay);
      ampGain.gain.setValueAtTime(Math.max(0.0008, sustainAmp), Math.max(now + attack + decay + 0.005, releaseStart));
      ampGain.gain.exponentialRampToValueAtTime(0.0001, totalEnd);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(this._qFor(spec.prog), now);

      const velFactor = 0.45 + Math.min(1, velNorm) * 0.75;
      const sustainCutoff = clampSafe(freq * (1.4 + spec.brightness * 4.2) * velFactor, 120, 9200, 1900);
      const peakCutoff = clampSafe(sustainCutoff * (1.25 + velNorm * 0.35), 180, 11500, 2700);
      const endCutoff = clampSafe(sustainCutoff * 0.55, 110, 6500, 1100);

      filter.frequency.setValueAtTime(peakCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(sustainCutoff, now + attack + decay);
      filter.frequency.setValueAtTime(sustainCutoff, Math.max(now + attack + decay + 0.005, releaseStart));
      filter.frequency.exponentialRampToValueAtTime(endCutoff, totalEnd);

      let voiceOut = filter;
      const formant = this._createFormantNode(ctx, spec.prog, now, velNorm);
      if (formant) {
        filter.connect(formant);
        voiceOut = formant;
      }

      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (panner) {
        const jitter = (Math.random() * 2 - 1) * spec.stereoSpread * 0.3;
        panner.pan.setValueAtTime(clampSafe(jitter, -0.75, 0.75, 0), now);
        voiceOut.connect(panner);
        panner.connect(ampGain);
      } else {
        voiceOut.connect(ampGain);
      }

      ampGain.connect(dest);

      if (chorusSend && spec.chorusMix > 0) {
        const cGain = ctx.createGain();
        cGain.gain.setValueAtTime(spec.chorusMix * (bus === "accompaniment" ? 0.65 : 1), now);
        ampGain.connect(cGain);
        cGain.connect(chorusSend);
      }

      if (roomSend && spec.roomSend > 0) {
        const sendGain = ctx.createGain();
        sendGain.gain.setValueAtTime(spec.roomSend * (spec.prog === 33 ? 0.1 : 1), now);
        ampGain.connect(sendGain);
        sendGain.connect(roomSend);
      }

      let lfo = null;
      let lfoGain = null;
      if (spec.vibratoRate > 0 && spec.vibratoDepth > 0) {
        lfo = ctx.createOscillator();
        lfoGain = ctx.createGain();
        lfo.type = "sine";
        lfo.frequency.setValueAtTime(spec.vibratoRate, now);
        lfoGain.gain.setValueAtTime(0.0001, now);
        lfoGain.gain.setValueAtTime(0.0001, now + spec.vibratoDelay);
        lfoGain.gain.linearRampToValueAtTime(freq * spec.vibratoDepth, now + spec.vibratoDelay + 0.16);
        lfo.connect(lfoGain);
      }

      this._buildVoiceNodes(ctx, filter, spec.prog, freq, noteNum, Math.min(1.1, velNorm), now, totalEnd, lfoGain);

      if (lfo) {
        lfo.start(now + spec.vibratoDelay);
        lfo.stop(totalEnd + 0.04);
      }

      return true;
    }

    _createFormantNode(ctx, prog, now, vel) {
      const f = ctx.createBiquadFilter();
      switch (prog) {
        case 0:
          f.type = "lowshelf";
          f.frequency.setValueAtTime(240, now);
          f.gain.setValueAtTime(3.0, now);
          return f;
        case 12:
          f.type = "bandpass";
          f.frequency.setValueAtTime(760, now);
          f.Q.setValueAtTime(0.7, now);
          return f;
        case 27:
          f.type = "peaking";
          f.frequency.setValueAtTime(1100, now);
          f.Q.setValueAtTime(1.1, now);
          f.gain.setValueAtTime(1.8, now);
          return f;
        case 33:
          f.type = "lowshelf";
          f.frequency.setValueAtTime(120, now);
          f.gain.setValueAtTime(4.2, now);
          return f;
        case 65:
          f.type = "peaking";
          f.frequency.setValueAtTime(920, now);
          f.Q.setValueAtTime(1.7, now);
          f.gain.setValueAtTime(2.6 * vel, now);
          return f;
        case 21:
          f.type = "peaking";
          f.frequency.setValueAtTime(540, now);
          f.Q.setValueAtTime(1.1, now);
          f.gain.setValueAtTime(1.8, now);
          return f;
        case 56:
          f.type = "peaking";
          f.frequency.setValueAtTime(1650, now);
          f.Q.setValueAtTime(1.5, now);
          f.gain.setValueAtTime(2.5 * vel, now);
          return f;
        case 57:
          f.type = "peaking";
          f.frequency.setValueAtTime(520, now);
          f.Q.setValueAtTime(1.3, now);
          f.gain.setValueAtTime(2.2 * vel, now);
          return f;
        default:
          return null;
      }
    }

    _qFor(prog) {
      switch (prog) {
        case 65: return 1.5;
        case 56: return 1.65;
        case 57: return 1.25;
        case 27: return 1.0;
        case 12: return 1.1;
        default: return 0.85;
      }
    }

    _attachFreq(ctx, osc, baseFreq, now, lfoGain, pitchDipCents = 0, dipDurSec = 0.015) {
      if (pitchDipCents !== 0) {
        const startFreq = baseFreq * Math.pow(2, pitchDipCents / 1200);
        osc.frequency.setValueAtTime(startFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq, now + dipDurSec);
      } else {
        osc.frequency.setValueAtTime(baseFreq, now);
      }
      if (lfoGain) {
        lfoGain.connect(osc.frequency);
      }
    }

    _buildVoiceNodes(ctx, target, prog, freq, midiNote, vel, now, endTime, lfoGain) {
      const totalDur = Math.max(0.08, endTime - now);
      const lowScale = Math.max(0.65, 1 - Math.max(0, (60 - midiNote) / 60) * 0.25);

      const addOsc = (type, mult, detuneCents, gainLevel, durationSec = totalDur, fadeOutSec = 0.09, pan = 0, dipCents = 0, dipDur = 0.015) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const dur = Math.max(0.04, Math.min(totalDur, durationSec));
        osc.type = type;
        osc.detune.setValueAtTime(detuneCents, now);
        this._attachFreq(ctx, osc, freq * mult, now, lfoGain, dipCents, dipDur);

        const peak = Math.max(0.0005, gainLevel);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.006);
        if (fadeOutSec > 0 && dur > fadeOutSec + 0.02) {
          g.gain.setValueAtTime(peak, now + dur - fadeOutSec);
          g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        }

        if (ctx.createStereoPanner && pan !== 0) {
          const p = ctx.createStereoPanner();
          p.pan.setValueAtTime(clampSafe(pan, -0.75, 0.75, 0), now);
          osc.connect(g);
          g.connect(p);
          p.connect(target);
        } else {
          osc.connect(g);
          g.connect(target);
        }

        osc.start(now);
        osc.stop(now + dur + 0.03);
      };

      const addNoiseArticulation = (centerHz, qVal, gainLevel, durSec) => {
        const src = ctx.createBufferSource();
        src.buffer = this._getNoiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(clampSafe(centerHz, 180, 6500, 1200), now);
        filter.Q.setValueAtTime(qVal, now);

        const g = ctx.createGain();
        const d = Math.max(0.01, Math.min(totalDur, durSec));
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(Math.max(0.001, gainLevel * vel), now + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, now + d);

        src.connect(filter);
        filter.connect(g);
        g.connect(target);
        src.start(now, Math.random() * 0.4, d + 0.01);
      };

      switch (prog) {
        case 0: // Piano: madera y cuerpo sin filo metálico
          addOsc("sine", 1, -0.8, 0.65, totalDur, 0.22, -0.14);
          addOsc("triangle", 1, +1.2, 0.42, totalDur * 0.85, 0.18, +0.14);
          addOsc("sine", 2, +1.8, 0.24 * vel, totalDur * 0.62, 0.15, 0.08);
          addOsc("sine", 3, +2.5, 0.07 * vel * lowScale, totalDur * 0.32, 0.1, -0.08);
          addNoiseArticulation(freq * 3.2 + 650, 1.1, 0.12, 0.012);
          break;

        case 12: // Marimba: resonador suave
          addOsc("sine", 1, 0, 0.92, Math.min(totalDur, 0.62), 0.18, 0, 12, 0.008);
          addOsc("sine", 4, 0, 0.18 * vel, Math.min(totalDur, 0.11), 0.06, 0);
          addNoiseArticulation(1400, 1.4, 0.14, 0.01);
          break;

        case 27: // Guitarra limpia: cuerda cálida
          addOsc("sine", 1, -1.8, 0.56, totalDur, 0.14, -0.18);
          addOsc("triangle", 1, +2.2, 0.44, totalDur, 0.14, +0.18);
          addOsc("sine", 2, 0, 0.12 * vel, totalDur * 0.55, 0.1, 0);
          addNoiseArticulation(1250, 1.3, 0.09, 0.012);
          break;

        case 33: // Bajo: redondo y firme
          addOsc("sine", 1, 0, 0.95, totalDur, 0.1, 0, 16, 0.01);
          addOsc("triangle", 1, -0.6, 0.36 * vel, totalDur * 0.85, 0.1, 0);
          addNoiseArticulation(620, 1.4, 0.08, 0.01);
          break;

        case 65: // Saxo: triángulo + senoidal (menos zumbido square)
          addOsc("triangle", 1, -1.6, 0.62, totalDur, 0.12, -0.1, -10, 0.02);
          addOsc("sine", 2, +1.5, 0.28 * vel, totalDur, 0.12, +0.1);
          addOsc("sawtooth", 1, +2.2, 0.14, totalDur, 0.12, 0);
          addNoiseArticulation(1100, 1.1, 0.14, Math.min(totalDur, 0.18));
          break;

        case 21: // Acordeón: musette suave
          addOsc("triangle", 1, -4.5, 0.48, totalDur, 0.1, -0.16);
          addOsc("triangle", 1, +4.8, 0.48, totalDur, 0.1, +0.16);
          addOsc("sine", 2, 0, 0.14 * vel, totalDur * 0.7, 0.09, 0);
          break;

        case 56: // Trompeta: articulación limpia sin estridencia
          addOsc("triangle", 1, -1.2, 0.62, totalDur, 0.09, -0.12, -14, 0.018);
          addOsc("sawtooth", 1, +1.4, 0.24, totalDur, 0.09, +0.12, -14, 0.018);
          addOsc("sine", 2, 0, 0.22 * vel, totalDur, 0.09, 0);
          addNoiseArticulation(1700, 1.3, 0.12, 0.016);
          break;

        case 57: // Trombón: cálido y grave
          addOsc("triangle", 1, -1.5, 0.66, totalDur, 0.1, -0.1, -12, 0.022);
          addOsc("sine", 0.5, 0, 0.28 * vel, totalDur, 0.1, 0);
          addOsc("sawtooth", 1, +1.8, 0.16, totalDur, 0.1, +0.1);
          addNoiseArticulation(780, 1.2, 0.08, 0.018);
          break;

        default:
          addOsc("triangle", 1, 0, 0.72, totalDur, 0.1, 0);
          break;
      }

      void midiNote;
    }
  }

  const restrictedMap = {};
  PRO_XG_VOICES.forEach((v) => {
    restrictedMap[v.prog] = {
      name: v.name,
      shortName: v.shortName,
      family: v.family,
      msb: v.msb,
      lsb: v.lsb
    };
  });

  function hookChannelSampleFallback(creatorApp) {
    if (!creatorApp || creatorApp._proXgSampleFallbackHooked) return;
    const origPlayCustom = creatorApp.playCustomSample?.bind(creatorApp);
    if (!origPlayCustom) return;

    creatorApp._proXgSampleFallbackHooked = true;
    creatorApp.playCustomSample = async function (ch, note, velocity = 100, durSec = null) {
      const playedWav = await origPlayCustom(ch, note, velocity, durSec);
      if (playedWav) return true;

      const channel = Number(ch);
      if (channel === 10 || channel === 9) return false;

      const rawProg = this.sty?.channelPrograms?.[channel] ?? (channel === 11 ? 33 : 0);
      const snappedProg = snapToAllowedProgram(rawProg);
      const bus = channel === 11 || channel >= 12 ? "accompaniment" : "lead";
      const synth = window.proXgSynth || new ProXgArrangerSynth(this.audio || null);
      synth.audio = this.audio || synth.audio;
      const effDur = durSec !== null ? Number(durSec) : 0.35;
      return synth.playFallback(snappedProg, note, effDur, velocity, bus);
    };
  }

  window.PRO_XG_VOICES = PRO_XG_VOICES;
  window.GM_XG_MAP = restrictedMap;
  window.XG_MAP = restrictedMap;
  window.snapToAllowedXgProgram = snapToAllowedProgram;
  window.ProXgArrangerSynth = ProXgArrangerSynth;
  window.hookChannelSampleFallback = hookChannelSampleFallback;

  function hookArrangerEngine() {
    const synth = new ProXgArrangerSynth(window.psrApp?.audio || null);
    window.proXgSynth = synth;

    const app = window.psrApp;
    if (app) {
      app.r1Program = snapToAllowedProgram(app.r1Program ?? 0);
      app.r2Program = snapToAllowedProgram(app.r2Program ?? 27);
      app.leftProgram = snapToAllowedProgram(app.leftProgram ?? 33);

      if (app.styleCreator) {
        hookChannelSampleFallback(app.styleCreator);
      }

      const origFallback = app._playFallbackChannelAudio?.bind(app);
      if (origFallback && !app._proXgHooked) {
        app._proXgHooked = true;
        app._playFallbackChannelAudio = function (channel, note, velocity, isDrum, durSec = 0.35, cutTail = false) {
          if (isDrum) {
            return origFallback(channel, note, velocity, isDrum, durSec, cutTail);
          }
          const rawProg = this.sty?.channelPrograms?.[channel] ?? (channel === 11 ? 33 : 0);
          const snappedProg = snapToAllowedProgram(rawProg);
          synth.audio = this.audio;
          const bus = channel === 11 || channel >= 12 ? "accompaniment" : "lead";
          synth.playFallback(snappedProg, note, durSec, velocity, bus);
        };
      }
    }
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", () => setTimeout(hookArrangerEngine, 60), { once: true });
  } else {
    setTimeout(hookArrangerEngine, 60);
  }
})();
