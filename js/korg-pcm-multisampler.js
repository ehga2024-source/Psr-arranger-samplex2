(function () {
  "use strict";

  const VOICE_PROGS = [0, 12, 21, 27, 33, 56, 57, 65];

  const DEFAULT_ZONES = {
    0:  [36, 48, 60, 72, 84], // Piano
    12: [48, 60, 72, 84],     // Marimba
    21: [48, 60, 72, 84],     // Accordion Musette
    27: [48, 60, 72, 84],     // Guitar Clean
    33: [28, 36, 43, 55],     // Bass
    56: [55, 62, 69, 76],     // Trumpet
    57: [43, 50, 57, 64],     // Trombone
    65: [53, 60, 67, 74]      // Alto Sax
  };

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function createSoftClipCurve(amount = 1.45, samples = 256) {
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    return curve;
  }

  function applyLoopCrossfade(buffer, loopStartSec, loopEndSec, xfadeSec = 0.03) {
    const sr = buffer.sampleRate;
    const start = Math.max(0, Math.floor(loopStartSec * sr));
    const end = Math.min(buffer.length - 2, Math.floor(loopEndSec * sr));
    const xfade = Math.max(16, Math.min(Math.floor(xfadeSec * sr), Math.floor((end - start) * 0.25)));
    if (end <= start + xfade * 2) return null;

    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < xfade; i++) {
        const t = i / xfade;
        const tailIdx = end - xfade + i;
        const headIdx = start + i;
        data[tailIdx] = data[tailIdx] * (1 - t) + data[headIdx] * t;
      }
    }
    return { loopStart: start / sr, loopEnd: end / sr };
  }

  class KorgPcmMultiSampler {
    constructor(opts = {}) {
      this.basePath = opts.basePath || "assets/audio/pcm";
      this.sampleRate = opts.sampleRate || 44100;
      this.maxVoices = opts.maxVoices || 32;
      this.synth = opts.synth || null;

      this.ctx = opts.ctx || null;
      this.masterOut = opts.masterOut || null;
      this.bus = null;

      this.bank = new Map();
      this.activeVoices = new Set();
      this._rrCounter = 0;
      this._buildPromise = null;
      this.ready = false;

      this.dbName = opts.dbName || "korg_pcm_bank_v1";
      this.persistCache = Boolean(opts.persistCache);
    }

    attachAudio(ctx, destination = null) {
      this.ctx = ctx;
      this.masterOut = destination || ctx.destination;
      this.bus = null;
      this._ensureBus();
    }

    _resolveSynth() {
      if (this.synth) return this.synth;
      if (window.proXgSynth) {
        this.synth = window.proXgSynth;
        return this.synth;
      }
      if (window.ProXgArrangerSynth) {
        this.synth = new window.ProXgArrangerSynth(window.psrApp?.audio || null);
        return this.synth;
      }
      return null;
    }

    _ensureCtx() {
      const synth = this._resolveSynth();
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx =
          synth?.audio?.ctx ||
          window.psrApp?.audio?.ctx ||
          window.__proXgAudioCtx ||
          (AudioCtx ? (window.__proXgAudioCtx = new AudioCtx()) : null);
      }
      if (!this.ctx) return null;
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      if (!this.masterOut) {
        this.masterOut =
          synth?.audio?.masterGain ||
          window.psrApp?.audio?.masterGain ||
          this.ctx.destination;
      }
      return this._ensureBus();
    }

    _ensureBus() {
      const ctx = this.ctx;
      if (!ctx) return null;
      if (this.bus && this.bus.ctx === ctx) return this.bus;

      const now = ctx.currentTime;
      const input = ctx.createGain();
      input.gain.setValueAtTime(1, now);

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(28, now);

      const shaper = ctx.createWaveShaper();
      shaper.curve = createSoftClipCurve(1.45);
      shaper.oversample = "2x";

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-13, now);
      comp.knee.setValueAtTime(18, now);
      comp.ratio.setValueAtTime(3.5, now);
      comp.attack.setValueAtTime(0.005, now);
      comp.release.setValueAtTime(0.16, now);

      const out = ctx.createGain();
      out.gain.setValueAtTime(0.92, now);

      input.connect(hp);
      hp.connect(shaper);
      shaper.connect(comp);
      comp.connect(out);
      out.connect(this.masterOut || ctx.destination);

      this.bus = { ctx, input, out };
      return this.bus;
    }

    async _openDb() {
      if (!this.persistCache || typeof indexedDB === "undefined") return null;
      return new Promise((resolve) => {
        const req = indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("zones")) {
            db.createObjectStore("zones", { keyPath: "id" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      });
    }

    async _saveZoneToDb(prog, zone) {
      const db = await this._openDb();
      if (!db) return;
      const ch0 = Array.from(zone.buffer.getChannelData(0));
      const ch1 = zone.buffer.numberOfChannels > 1 ? Array.from(zone.buffer.getChannelData(1)) : ch0;
      const tx = db.transaction("zones", "readwrite");
      tx.objectStore("zones").put({
        id: `${prog}:${zone.rootMidi}:${zone.layer}`,
        prog,
        rootMidi: zone.rootMidi,
        layer: zone.layer,
        sampleRate: zone.buffer.sampleRate,
        loop: zone.loop || null,
        ch0,
        ch1
      });
    }

    async _loadZoneFromDb(prog, rootMidi, layer) {
      const db = await this._openDb();
      if (!db) return null;
      return new Promise((resolve) => {
        const tx = db.transaction("zones", "readonly");
        const req = tx.objectStore("zones").get(`${prog}:${rootMidi}:${layer}`);
        req.onsuccess = () => {
          const row = req.result;
          if (!row || !this.ctx) return resolve(null);
          const buf = this.ctx.createBuffer(2, row.ch0.length, row.sampleRate);
          buf.getChannelData(0).set(row.ch0);
          buf.getChannelData(1).set(row.ch1);
          resolve({
            rootMidi: row.rootMidi,
            layer: row.layer,
            buffer: buf,
            loop: row.loop,
            sourceType: "idb-pcm",
            gain: 1
          });
        };
        req.onerror = () => resolve(null);
      });
    }

    async loadManifest(manifestUrl = `${this.basePath}/manifest.json`) {
      const bus = this._ensureCtx();
      if (!bus) return false;
      try {
        const res = await fetch(manifestUrl, { cache: "no-store" });
        if (!res.ok) return false;
        const manifest = await res.json();
        const entries = manifest.zones || [];

        for (const z of entries) {
          const prog = Number(z.prog);
          if (!VOICE_PROGS.includes(prog)) continue;
          const url = z.url.startsWith("http") || z.url.startsWith("/") ? z.url : `${this.basePath}/${z.url}`;
          const audioRes = await fetch(url);
          if (!audioRes.ok) continue;
          const arr = await audioRes.arrayBuffer();
          const buffer = await bus.ctx.decodeAudioData(arr);

          const zone = {
            rootMidi: Number(z.rootMidi ?? 60),
            layer: z.layer === "hard" ? "hard" : "soft",
            buffer,
            loop: z.loopStart != null && z.loopEnd != null
              ? { loopStart: Number(z.loopStart), loopEnd: Number(z.loopEnd) }
              : null,
            sourceType: "wav-pcm",
            gain: clamp(z.gain ?? 1, 0.1, 2.5, 1)
          };

          const existing = this.bank.get(prog) || [];
          const filtered = existing.filter((item) => !(item.rootMidi === zone.rootMidi && item.layer === zone.layer));
          filtered.push(zone);
          filtered.sort((a, b) => a.rootMidi - b.rootMidi);
          this.bank.set(prog, filtered);
        }
        this.ready = this.bank.size > 0;
        return this.ready;
      } catch {
        return false;
      }
    }

    async synthesizeProgramZones(prog, { force = false } = {}) {
      const p = Number(prog);
      if (!VOICE_PROGS.includes(p)) return [];
      const bus = this._ensureCtx();
      const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!bus || !OfflineCtx) return [];

      const roots = DEFAULT_ZONES[p] || [60];
      const existing = this.bank.get(p) || [];
      const result = [];
      const synth = this._resolveSynth();

      for (const rootMidi of roots) {
        for (const layer of ["soft", "hard"]) {
          const alreadyWav = existing.find((z) => z.rootMidi === rootMidi && z.layer === layer && z.sourceType === "wav-pcm");
          if (alreadyWav && !force) {
            result.push(alreadyWav);
            continue;
          }

          const cached = !force ? await this._loadZoneFromDb(p, rootMidi, layer) : null;
          if (cached) {
            result.push(cached);
            continue;
          }

          const vel = layer === "hard" ? 118 : 66;
          const isSustained = p === 21 || p === 56 || p === 57 || p === 65;
          const durSec = p === 0 ? 1.5 : p === 33 ? 0.85 : isSustained ? 1.15 : 0.95;

          const offline = new OfflineCtx(2, Math.ceil(this.sampleRate * durSec), this.sampleRate);
          let rendered = null;

          if (synth && typeof synth._ensureBusGraph === "function" && typeof synth.playNote === "function") {
            const prevAudio = synth.audio;
            const prevBus = synth._busGraph;
            const prevBusCtx = synth._busCtx;
            try {
              synth.audio = { ctx: offline, masterGain: offline.destination };
              synth._busGraph = null;
              synth._busCtx = null;
              synth.playNote(p, rootMidi, durSec * 0.72, vel, "lead");
              rendered = await offline.startRendering();
            } catch {
              rendered = null;
            } finally {
              synth.audio = prevAudio;
              synth._busGraph = prevBus;
              synth._busCtx = prevBusCtx;
            }
          }

          if (!rendered) {
            const osc = offline.createOscillator();
            const gain = offline.createGain();
            osc.frequency.setValueAtTime(midiToFreq(rootMidi), 0);
            gain.gain.setValueAtTime(0.001, 0);
            gain.gain.linearRampToValueAtTime(layer === "hard" ? 0.5 : 0.3, 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, durSec);
            osc.connect(gain);
            gain.connect(offline.destination);
            osc.start(0);
            osc.stop(durSec);
            rendered = await offline.startRendering();
          }

          const loop = isSustained ? applyLoopCrossfade(rendered, durSec * 0.35, durSec * 0.72, 0.03) : null;
          const zone = {
            rootMidi,
            layer,
            buffer: rendered,
            loop,
            sourceType: "synth-pcm",
            gain: 1
          };

          await this._saveZoneToDb(p, zone);
          result.push(zone);
        }
      }

      result.sort((a, b) => a.rootMidi - b.rootMidi);
      this.bank.set(p, result);
      this.ready = this.bank.size > 0;
      return result;
    }

    async buildAll(progs = VOICE_PROGS, opts = {}) {
      if (this._buildPromise) return this._buildPromise;
      this._buildPromise = (async () => {
        const list = Array.isArray(progs) && progs.length ? progs : VOICE_PROGS;
        for (let i = 0; i < list.length; i += 2) {
          await Promise.all(
            list.slice(i, i + 2).map((p) => this.synthesizeProgramZones(Number(p), opts))
          );
        }
        this.ready = this.bank.size > 0;
        return this.bank;
      })();
      try {
        return await this._buildPromise;
      } finally {
        this._buildPromise = null;
      }
    }

    _selectZones(prog, midiNote, velocity) {
      const zones = this.bank.get(Number(prog)) || [];
      if (!zones.length) return { soft: null, hard: null, velNorm: 0.75 };

      let nearestRoot = zones[0].rootMidi;
      let bestDist = Infinity;
      for (const z of zones) {
        const d = Math.abs(z.rootMidi - midiNote);
        if (d < bestDist) {
          bestDist = d;
          nearestRoot = z.rootMidi;
        }
      }

      const atRoot = zones.filter((z) => z.rootMidi === nearestRoot);
      const soft = atRoot.find((z) => z.layer === "soft") || atRoot[0] || null;
      const hard = atRoot.find((z) => z.layer === "hard") || soft;
      const velNorm = clamp((Number(velocity) || 96) / 127, 0.05, 1, 0.75);
      return { soft, hard, velNorm };
    }

    _trimVoicePool() {
      if (this.activeVoices.size < this.maxVoices) return;
      const oldest = this.activeVoices.values().next().value;
      if (oldest) {
        try { oldest.stop(); } catch {}
        this.activeVoices.delete(oldest);
      }
    }

    playNote(prog, midiNote, durSec = 0.45, velocity = 100, opts = {}) {
      const rawNum = Number(prog);
      const snapped = window.snapToAllowedXgProgram ? window.snapToAllowedXgProgram(rawNum) : rawNum;
      const p = this.bank.has(rawNum) ? rawNum : snapped;
      const { soft, hard, velNorm } = this._selectZones(p, midiNote, velocity);
      if (!soft && !hard) return false;

      const bus = this._ensureCtx();
      if (!bus) return false;

      this._trimVoicePool();

      const now = bus.ctx.currentTime;
      const note = clamp(midiNote, 21, 108, 60);
      const dur = clamp(durSec, 0.05, 8, 0.45);
      const rr = ((this._rrCounter++) % 3) - 1;
      const detuneCents = rr * 1.4 + (opts.detuneCents || 0);

      const hardMix = clamp((velNorm - 0.35) / 0.65, 0, 1, 0.5);
      const softMix = 1 - hardMix * 0.65;

      const masterGain = bus.ctx.createGain();
      const peak = clamp(0.68 * Math.pow(velNorm, 0.8), 0.06, 0.95, 0.55);
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.linearRampToValueAtTime(peak, now + 0.005);
      masterGain.gain.setValueAtTime(peak, now + Math.max(0.02, dur * 0.82));
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.22);

      const filter = bus.ctx.createBiquadFilter();
      filter.type = "lowpass";
      const baseCut = midiToFreq(note) * (2.4 + hardMix * 4.2);
      filter.frequency.setValueAtTime(clamp(baseCut, 240, 14000, 3600), now);

      const panner = bus.ctx.createStereoPanner ? bus.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(clamp((opts.pan || 0) + rr * 0.06, -0.85, 0.85, 0), now);
        filter.connect(panner);
        panner.connect(masterGain);
      } else {
        filter.connect(masterGain);
      }
      masterGain.connect(bus.input);

      const spawnLayer = (zone, mix) => {
        if (!zone || !zone.buffer || mix <= 0.01) return;
        const src = bus.ctx.createBufferSource();
        const g = bus.ctx.createGain();
        src.buffer = zone.buffer;
        src.playbackRate.setValueAtTime(Math.pow(2, (note - zone.rootMidi) / 12), now);
        src.detune.setValueAtTime(detuneCents, now);

        const sustain = Boolean(opts.sustain && zone.loop);
        if (sustain) {
          src.loop = true;
          src.loopStart = zone.loop.loopStart;
          src.loopEnd = zone.loop.loopEnd;
        }

        g.gain.setValueAtTime(mix * (zone.gain || 1), now);
        src.connect(g);
        g.connect(filter);

        this.activeVoices.add(src);
        src.onended = () => this.activeVoices.delete(src);

        src.start(now);
        src.stop(now + dur + 0.28);
      };

      spawnLayer(soft, softMix);
      if (hard !== soft) spawnLayer(hard, hardMix);

      return true;
    }

    playFallback(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      if (this.playNote(prog, midiNote, durSec, velocity, { sustain: bus === "lead" })) {
        return true;
      }
      const synth = this._resolveSynth();
      if (synth && typeof synth.playFallback === "function") {
        return synth.playFallback(prog, midiNote, durSec, velocity, bus);
      }
      return false;
    }

    getStats() {
      const out = {};
      for (const [prog, zones] of this.bank.entries()) {
        out[prog] = zones.map((z) => ({
          rootMidi: z.rootMidi,
          layer: z.layer,
          sourceType: z.sourceType,
          durationSec: Number((z.buffer.length / z.buffer.sampleRate).toFixed(3)),
          hasLoop: Boolean(z.loop)
        }));
      }
      return out;
    }
  }

  window.KorgPcmMultiSampler = KorgPcmMultiSampler;
  window.korgPcmBank = new KorgPcmMultiSampler({
    synth: window.proXgSynth || null,
    persistCache: false
  });
})();
