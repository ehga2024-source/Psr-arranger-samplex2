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
      decaySec: 0.36,
      sustainLevel: 0.54,
      releaseSec: 0.85,
      brightness: 0.78,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2,
      stereoSpread: 0.38,
      roomSend: 0.24
    },
    {
      prog: 12,
      msb: 0,
      lsb: 0,
      name: "Korg Mallet Marimba",
      shortName: "Marimba",
      family: "Chromatic Percussion",
      velCurve: 1.06,
      attackSec: 0.002,
      decaySec: 0.16,
      sustainLevel: 0.18,
      releaseSec: 0.34,
      brightness: 0.74,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2,
      stereoSpread: 0.22,
      roomSend: 0.25
    },
    {
      prog: 27,
      msb: 0,
      lsb: 0,
      name: "Korg Clean Chorus Guitar",
      shortName: "Guitar Clean",
      family: "Guitar",
      velCurve: 0.96,
      attackSec: 0.005,
      decaySec: 0.25,
      sustainLevel: 0.62,
      releaseSec: 0.46,
      brightness: 0.7,
      vibratoRate: 5.1,
      vibratoDepth: 0.0014,
      vibratoDelay: 0.16,
      stereoSpread: 0.58,
      roomSend: 0.28
    },
    {
      prog: 33,
      msb: 0,
      lsb: 0,
      name: "Korg Fingered Bass",
      shortName: "Bass",
      family: "Bass",
      velCurve: 1.08,
      attackSec: 0.006,
      decaySec: 0.18,
      sustainLevel: 0.78,
      releaseSec: 0.3,
      brightness: 0.48,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2,
      stereoSpread: 0.04,
      roomSend: 0.05
    },
    {
      prog: 65,
      msb: 0,
      lsb: 0,
      name: "Korg Expressive Alto Sax",
      shortName: "Sax",
      family: "Reed",
      velCurve: 0.99,
      attackSec: 0.03,
      decaySec: 0.13,
      sustainLevel: 0.85,
      releaseSec: 0.28,
      brightness: 0.8,
      vibratoRate: 5.5,
      vibratoDepth: 0.0038,
      vibratoDelay: 0.14,
      stereoSpread: 0.24,
      roomSend: 0.26
    },
    {
      prog: 21,
      msb: 0,
      lsb: 0,
      name: "Korg Musette Accordion",
      shortName: "Accordion",
      family: "Accordion",
      velCurve: 0.95,
      attackSec: 0.02,
      decaySec: 0.11,
      sustainLevel: 0.88,
      releaseSec: 0.22,
      brightness: 0.7,
      vibratoRate: 5.3,
      vibratoDepth: 0.0018,
      vibratoDelay: 0.18,
      stereoSpread: 0.44,
      roomSend: 0.2
    },
    {
      prog: 56,
      msb: 0,
      lsb: 0,
      name: "Korg Brass Trumpet",
      shortName: "Trumpet",
      family: "Brass",
      velCurve: 1.03,
      attackSec: 0.026,
      decaySec: 0.12,
      sustainLevel: 0.83,
      releaseSec: 0.22,
      brightness: 0.86,
      vibratoRate: 5.8,
      vibratoDepth: 0.003,
      vibratoDelay: 0.16,
      stereoSpread: 0.3,
      roomSend: 0.24
    },
    {
      prog: 57,
      msb: 0,
      lsb: 0,
      name: "Korg Warm Trombone",
      shortName: "Trombone",
      family: "Brass",
      velCurve: 1.0,
      attackSec: 0.034,
      decaySec: 0.15,
      sustainLevel: 0.8,
      releaseSec: 0.26,
      brightness: 0.66,
      vibratoRate: 5.0,
      vibratoDepth: 0.0025,
      vibratoDelay: 0.18,
      stereoSpread: 0.26,
      roomSend: 0.22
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
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
      }
      this._noiseBuffer = buf;
      this._noiseCtx = ctx;
      return buf;
    }

    _createHallImpulse(ctx, seconds = 1.25, decay = 2.7) {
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
      masterComp.threshold.setValueAtTime(-11, now);
      masterComp.knee.setValueAtTime(18, now);
      masterComp.ratio.setValueAtTime(4, now);
      masterComp.attack.setValueAtTime(0.004, now);
      masterComp.release.setValueAtTime(0.15, now);

      const presenceEq = ctx.createBiquadFilter();
      presenceEq.type = "peaking";
      presenceEq.frequency.setValueAtTime(2900, now);
      presenceEq.Q.setValueAtTime(1.1, now);
      presenceEq.gain.setValueAtTime(2.4, now);

      const roomSend = ctx.createGain();
      roomSend.gain.setValueAtTime(0.24, now);
      const convolver = ctx.createConvolver();
      convolver.buffer = this._createHallImpulse(ctx, 1.2, 2.8);
      const roomWet = ctx.createGain();
      roomWet.gain.setValueAtTime(0.28, now);

      const dryBus = ctx.createGain();
      dryBus.gain.setValueAtTime(1.0, now);

      dryBus.connect(presenceEq);
      roomSend.connect(convolver);
      convolver.connect(roomWet);
      roomWet.connect(presenceEq);

      presenceEq.connect(masterComp);
      masterComp.connect(rawMaster);

      this._busGraph = { dryBus, roomSend };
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
      return { ctx, dest: graph.dryBus, roomSend: graph.roomSend };
    }

    playFallback(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      return this.playNote(prog, midiNote, durSec, velocity, bus);
    }

    playNote(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      const spec = getVoiceSpec(prog);
      const { ctx, dest, roomSend } = this._getContextAndBus(bus);
      if (!ctx || !dest) return false;

      const noteNum = clampSafe(midiNote, 21, 108, 60);
      const freq = midiToFreq(noteNum);
      const now = ctx.currentTime;

      const rawVel = clampSafe(velocity, 1, 127, 96) / 127;
      const velNorm = clampSafe(Math.pow(rawVel, 0.78) * spec.velCurve, 0.06, 1.15, 0.7);
      const keyScale = 1 - Math.max(0, (noteNum - 60) / 120) * 0.28;
      const noteDur = clampSafe(durSec, 0.06, 8, 0.42);

      const attack = Math.min(spec.attackSec, noteDur * 0.45);
      const decay = Math.min(spec.decaySec, Math.max(0.02, noteDur * 0.45));
      const release = clampSafe(spec.releaseSec * (spec.prog === 0 ? keyScale : 1), 0.06, 2.8, 0.35);
      const releaseStart = now + Math.max(attack + 0.01, noteDur);
      const totalEnd = releaseStart + release;

      const ampGain = ctx.createGain();
      const peakAmp = (bus === "accompaniment" ? 0.21 : 0.25) * Math.min(1.12, velNorm);
      const sustainAmp = Math.max(0.0008, peakAmp * spec.sustainLevel);

      ampGain.gain.setValueAtTime(0.0001, now);
      ampGain.gain.linearRampToValueAtTime(peakAmp, now + attack);
      ampGain.gain.exponentialRampToValueAtTime(Math.max(0.0008, sustainAmp), now + attack + decay);
      ampGain.gain.setValueAtTime(Math.max(0.0008, sustainAmp), Math.max(now + attack + decay + 0.005, releaseStart));
      ampGain.gain.exponentialRampToValueAtTime(0.0001, totalEnd);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(this._qFor(spec.prog), now);

      const velFactor = 0.48 + Math.min(1, velNorm) * 0.85;
      const sustainCutoff = clampSafe(freq * (1.7 + spec.brightness * 5.8) * velFactor, 140, 13500, 2400);
      const peakCutoff = clampSafe(
        spec.prog === 56 || spec.prog === 57 || spec.prog === 65
          ? sustainCutoff * (1.25 + velNorm * 0.42)
          : sustainCutoff * (1.6 + velNorm * 0.65),
        200,
        16000,
        3900
      );
      const endCutoff = clampSafe(sustainCutoff * 0.56, 120, 9500, 1350);

      if (spec.prog === 56 || spec.prog === 57) {
        filter.frequency.setValueAtTime(clampSafe(sustainCutoff * 0.55, 140, 8000, 1400), now);
        filter.frequency.exponentialRampToValueAtTime(peakCutoff, now + attack + 0.025);
      } else {
        filter.frequency.setValueAtTime(peakCutoff, now);
        filter.frequency.exponentialRampToValueAtTime(sustainCutoff, now + attack + decay);
      }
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
        const jitter = (Math.random() * 2 - 1) * spec.stereoSpread * 0.35;
        panner.pan.setValueAtTime(clampSafe(jitter, -0.85, 0.85, 0), now);
        voiceOut.connect(panner);
        panner.connect(ampGain);
      } else {
        voiceOut.connect(ampGain);
      }

      ampGain.connect(dest);

      if (roomSend && spec.roomSend > 0) {
        const sendGain = ctx.createGain();
        sendGain.gain.setValueAtTime(spec.roomSend * (spec.prog === 33 ? 0.22 : 1), now);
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
        lfoGain.gain.linearRampToValueAtTime(freq * spec.vibratoDepth, now + spec.vibratoDelay + 0.14);
        lfo.connect(lfoGain);
      }

      this._buildVoiceNodes(ctx, filter, spec.prog, freq, noteNum, Math.min(1.15, velNorm), now, totalEnd, lfoGain);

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
          f.frequency.setValueAtTime(220, now);
          f.gain.setValueAtTime(3.2, now);
          return f;
        case 12:
          f.type = "bandpass";
          f.frequency.setValueAtTime(880, now);
          f.Q.setValueAtTime(0.8, now);
          return f;
        case 27:
          f.type = "peaking";
          f.frequency.setValueAtTime(1500, now);
          f.Q.setValueAtTime(1.4, now);
          f.gain.setValueAtTime(2.8, now);
          return f;
        case 33:
          f.type = "lowshelf";
          f.frequency.setValueAtTime(115, now);
          f.gain.setValueAtTime(4.5, now);
          return f;
        case 65:
          f.type = "peaking";
          f.frequency.setValueAtTime(1150, now);
          f.Q.setValueAtTime(2.5, now);
          f.gain.setValueAtTime(4.6 * vel, now);
          return f;
        case 21:
          f.type = "peaking";
          f.frequency.setValueAtTime(640, now);
          f.Q.setValueAtTime(1.35, now);
          f.gain.setValueAtTime(2.6, now);
          return f;
        case 56:
          f.type = "peaking";
          f.frequency.setValueAtTime(2250, now);
          f.Q.setValueAtTime(2.1, now);
          f.gain.setValueAtTime(4.8 * vel, now);
          return f;
        case 57:
          f.type = "peaking";
          f.frequency.setValueAtTime(680, now);
          f.Q.setValueAtTime(1.8, now);
          f.gain.setValueAtTime(3.4 * vel, now);
          return f;
        default:
          return null;
      }
    }

    _qFor(prog) {
      switch (prog) {
        case 65: return 2.5;
        case 56: return 2.9;
        case 57: return 2.0;
        case 27: return 1.45;
        case 12: return 1.55;
        default: return 1.05;
      }
    }

    _attachFreq(ctx, osc, baseFreq, now, lfoGain) {
      osc.frequency.setValueAtTime(baseFreq, now);
      if (lfoGain) {
        lfoGain.connect(osc.frequency);
      }
    }

    _buildVoiceNodes(ctx, target, prog, freq, midiNote, vel, now, endTime, lfoGain) {
      const totalDur = Math.max(0.08, endTime - now);

      const addOsc = (type, mult, detuneCents, gainLevel, durationSec = totalDur, fadeOutSec = 0.08, pan = 0) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const dur = Math.max(0.04, Math.min(totalDur, durationSec));
        osc.type = type;
        osc.detune.setValueAtTime(detuneCents, now);
        this._attachFreq(ctx, osc, freq * mult, now, lfoGain);

        const peak = Math.max(0.0005, gainLevel);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.005);
        if (fadeOutSec > 0 && dur > fadeOutSec + 0.02) {
          g.gain.setValueAtTime(peak, now + dur - fadeOutSec);
          g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        }

        if (ctx.createStereoPanner && pan !== 0) {
          const p = ctx.createStereoPanner();
          p.pan.setValueAtTime(clampSafe(pan, -0.8, 0.8, 0), now);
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

      const addNoiseArticulation = (centerHz, qVal, gainLevel, durSec, type = "bandpass") => {
        const src = ctx.createBufferSource();
        src.buffer = this._getNoiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.setValueAtTime(clampSafe(centerHz, 180, 11000, 1800), now);
        filter.Q.setValueAtTime(qVal, now);

        const g = ctx.createGain();
        const d = Math.max(0.01, Math.min(totalDur, durSec));
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(Math.max(0.001, gainLevel * vel), now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + d);

        src.connect(filter);
        filter.connect(g);
        g.connect(target);
        src.start(now, Math.random() * 0.4, d + 0.01);
      };

      switch (prog) {
        case 0:
          addOsc("triangle", 1, -3.0, 0.54, totalDur, 0.18, -0.28);
          addOsc("triangle", 1, +3.2, 0.54, totalDur, 0.18, +0.28);
          addOsc("sine", 2, +4.0, 0.36 * vel, totalDur * 0.74, 0.15, 0.14);
          addOsc("sine", 3, +5.5, 0.16 * vel, totalDur * 0.45, 0.11, -0.14);
          addNoiseArticulation(freq * 4.8 + 950, 1.35, 0.25, 0.018, "bandpass");
          break;

        case 12:
          addOsc("sine", 1, 0, 0.88, Math.min(totalDur, 0.64), 0.16, 0);
          addOsc("triangle", 1, 0, 0.26 * vel, Math.min(totalDur, 0.4), 0.12, 0);
          addOsc("sine", 4, 0, 0.3 * vel, Math.min(totalDur, 0.15), 0.07, 0);
          addNoiseArticulation(2450, 2.1, 0.34, 0.013, "bandpass");
          break;

        case 27:
          addOsc("triangle", 1, -5.5, 0.5, totalDur, 0.11, -0.38);
          addOsc("triangle", 1, +6.0, 0.46, totalDur, 0.11, +0.38);
          addOsc("sine", 2, 0, 0.2 * vel, totalDur * 0.7, 0.1, 0);
          addNoiseArticulation(1900, 1.85, 0.18, 0.016, "bandpass");
          break;

        case 33:
          addOsc("sine", 1, 0, 0.92, totalDur, 0.09, 0);
          addOsc("triangle", 1, -1.5, 0.5 * vel, totalDur * 0.9, 0.1, 0);
          addOsc("sine", 2, 0, 0.22 * vel, Math.min(totalDur, 0.25), 0.08, 0);
          addNoiseArticulation(980, 2.1, 0.24, 0.016, "bandpass");
          break;

        case 65:
          addOsc("sawtooth", 1, -4.0, 0.48, totalDur, 0.09, -0.18);
          addOsc("square", 1, +4.5, 0.24, totalDur, 0.09, +0.18);
          addOsc("sine", 2, 0, 0.24 * vel, totalDur, 0.09, 0);
          addNoiseArticulation(1600, 1.45, 0.2, Math.min(totalDur, 0.2), "bandpass");
          break;

        case 21:
          addOsc("sawtooth", 1, -9.0, 0.35, totalDur, 0.08, -0.3);
          addOsc("sawtooth", 1, +9.5, 0.35, totalDur, 0.08, +0.3);
          addOsc("triangle", 1, 0, 0.36, totalDur, 0.08, 0);
          addNoiseArticulation(680, 1.6, 0.08, Math.min(totalDur, 0.14), "bandpass");
          break;

        case 56:
          addOsc("sawtooth", 1, -2.5, 0.56, totalDur, 0.07, -0.2);
          addOsc("square", 1, +3.0, 0.26, totalDur, 0.07, +0.2);
          addOsc("sine", 2, 0, 0.28 * vel, totalDur, 0.07, 0);
          addNoiseArticulation(2950, 2.3, 0.22, 0.022, "bandpass");
          break;

        case 57:
          addOsc("sawtooth", 1, -3.2, 0.58, totalDur, 0.08, -0.18);
          addOsc("triangle", 1, +3.2, 0.36, totalDur, 0.08, +0.18);
          addOsc("sine", 0.5, 0, 0.24 * vel, totalDur, 0.08, 0);
          addNoiseArticulation(1120, 1.55, 0.14, 0.024, "bandpass");
          break;

        default:
          addOsc("triangle", 1, 0, 0.78, totalDur, 0.09, 0);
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
