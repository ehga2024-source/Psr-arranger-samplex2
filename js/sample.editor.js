(function () {
  "use strict";

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const PART_KEYS = ["r1", "r2", "left"];

  const clampNum = (val, min, max, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  const escHtml = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  function midiToNoteName(midi) {
    const m = Math.round(clampNum(midi, 0, 127, 60));
    return `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
  }

  function extractAudioBuffer(entry) {
    if (!entry || typeof entry !== "object") return null;
    if (entry.audioBuffer instanceof AudioBuffer) return entry.audioBuffer;
    if (entry.buffer instanceof AudioBuffer) return entry.buffer;
    if (entry.trimmedBuffer instanceof AudioBuffer) return entry.trimmedBuffer;
    if (Array.isArray(entry.zones)) {
      const z = entry.zones.find((zn) => zn?.audioBuffer instanceof AudioBuffer || zn?.buffer instanceof AudioBuffer);
      if (z) return z.audioBuffer || z.buffer;
    }
    if (Array.isArray(entry.samples)) {
      const s = entry.samples.find((sm) => sm?.audioBuffer instanceof AudioBuffer || sm?.buffer instanceof AudioBuffer);
      if (s) return s.audioBuffer || s.buffer;
    }
    return null;
  }

  function ensureSampleEdit(item, fallbackMeta = null) {
    if (!item) return null;
    const buf = extractAudioBuffer(item);
    if (buf && !item.audioBuffer) item.audioBuffer = buf;

    const dur = Math.max(0.05, Number(buf?.duration) || Number(item.duration) || 1);
    const prev = item.edit && typeof item.edit === "object" ? item.edit : {};

    const rootNote = Math.round(
      clampNum(prev.rootNote ?? item.rootNote ?? item.baseNote ?? fallbackMeta?.rootNote, 21, 108, 60)
    );
    const startSec = clampNum(prev.startSec ?? item.startSec, 0, Math.max(0, dur - 0.02), 0);
    const endSec = clampNum(prev.endSec ?? item.endSec, Math.min(dur, startSec + 0.02), dur, dur);
    const loopStartSec = clampNum(prev.loopStartSec ?? item.loopStartSec, 0, Math.max(0, dur - 0.02), startSec);
    const loopEndSec = clampNum(prev.loopEndSec ?? item.loopEndSec, Math.min(dur, loopStartSec + 0.02), dur, endSec);

    item.edit = {
      rootNote,
      fineTuneCents: Math.round(clampNum(prev.fineTuneCents ?? item.fineTuneCents, -100, 100, 0)),
      startSec,
      endSec,
      loop: Boolean(prev.loop ?? item.loop),
      loopStartSec,
      loopEndSec,
      attackSec: clampNum(prev.attackSec, 0.001, 2, 0.008),
      decaySec: clampNum(prev.decaySec, 0.005, 3, 0.12),
      sustainLevel: clampNum(prev.sustainLevel, 0, 1, 0.8),
      releaseSec: clampNum(prev.releaseSec, 0.01, 4, 0.14),
      cutoffHz: clampNum(prev.cutoffHz, 120, 18000, 6500),
      resonanceQ: clampNum(prev.resonanceQ, 0.2, 18, 1.0),
      gainScale: clampNum(prev.gainScale ?? item.gain ?? item.volume, 0.05, 1.5, 0.85)
    };
    item.rootNote = rootNote;
    return item.edit;
  }

  function formatEditValue(prop, edit, testNote) {
    switch (prop) {
      case "rootNote":
        return `${midiToNoteName(edit.rootNote)} (${edit.rootNote})`;
      case "fineTuneCents":
        return `${edit.fineTuneCents > 0 ? "+" : ""}${edit.fineTuneCents} ct`;
      case "testNote":
        return midiToNoteName(testNote);
      case "gainScale":
      case "sustainLevel":
        return `${Math.round(edit[prop] * 100)}%`;
      case "cutoffHz":
        return `${Math.round(edit.cutoffHz)} Hz`;
      case "resonanceQ":
        return edit.resonanceQ.toFixed(1);
      default:
        return `${Number(edit[prop] || 0).toFixed(3)}s`;
    }
  }

  class KorgSampleEditor {
    constructor(app) {
      this.app = app || window.psrApp || null;
      this.audio = this.app?.audio || null;
      this.samples = this.app?.samples || null;
      this.activePart = this.app?.activePart || "r1";
      this.isOpen = false;
      this.selectedIndex = 0;
      this.testNote = 60;
      this._overlay = null;
      this._statusMessage = "";
    }

    _getOtsEngine() {
      const app = this.app || window.psrApp || null;
      if (app) {
        this.app = app;
        this.audio = app.audio || this.audio;
        this.samples = app.samples || this.samples;
      }
      return app?.otsSamples || window.otsSamplesEngine || window.otsSamples || null;
    }

    _getContextCoords() {
      const app = this.app || {};
      const bank = Math.max(0, Number(app.activeOtsBank ?? app.otsBankIndex ?? 0) || 0);
      const slot = Math.max(0, Math.min(3, Number(app.activeOtsSlot ?? app.otsSlotIndex ?? 0) || 0));
      const rawPart = String(
        this.activePart || app.activePart || (app.partR1 ? "r1" : app.partLeft ? "left" : "r1")
      ).toLowerCase();
      const part = PART_KEYS.includes(rawPart) ? rawPart : "r1";
      return { bank, slot, part };
    }

    _collectFromOtsSlots(engine, bank, slot, part) {
      const slotsMap = engine?.slots instanceof Map ? engine.slots : null;
      if (!slotsMap || !slotsMap.size) return [];

      const exactKey = `${bank}:${slot}:${part}`;
      const orderedKeys = [];
      const seen = new Set();
      const pushKey = (k) => {
        if (k && slotsMap.has(k) && !seen.has(k)) {
          seen.add(k);
          orderedKeys.push(k);
        }
      };

      pushKey(exactKey);
      for (const p of PART_KEYS) pushKey(`${bank}:${slot}:${p}`);
      for (const s of [0, 1, 2, 3]) {
        for (const p of PART_KEYS) pushKey(`${bank}:${s}:${p}`);
      }
      for (const k of slotsMap.keys()) {
        if (String(k).startsWith(`${bank}:`)) pushKey(k);
      }

      const out = [];
      for (const key of orderedKeys) {
        const entry = slotsMap.get(key);
        if (!entry) continue;
        const parts = String(key).split(":");
        const entryBank = Math.max(0, Number(entry.bank ?? parts[0] ?? bank) || 0);
        const entrySlot = Math.max(0, Number(entry.slot ?? parts[1] ?? slot) || 0);
        const entryPart = PART_KEYS.includes(String(entry.part || parts[2] || "").toLowerCase())
          ? String(entry.part || parts[2]).toLowerCase()
          : part;

        if (Array.isArray(entry.items) && entry.items.length) {
          entry.items.forEach((it, idx) => {
            const buf = extractAudioBuffer(it);
            if (!buf) return;
            it.audioBuffer = buf;
            out.push({
              sourceType: "ots-engine-slot",
              slotKey: key,
              index: idx,
              bank: entryBank,
              slot: entrySlot,
              part: entryPart,
              label: `${entry.fileName || it.fileName || `OTS ${entrySlot + 1}`} • ${it.name || `Item ${idx + 1}`}`,
              item: it,
              slotEntry: entry
            });
          });
        } else {
          const buf = extractAudioBuffer(entry);
          if (!buf) continue;
          entry.audioBuffer = buf;
          out.push({
            sourceType: "ots-engine-slot",
            slotKey: key,
            index: 0,
            bank: entryBank,
            slot: entrySlot,
            part: entryPart,
            label: entry.fileName || entry.name || `OTS ${entrySlot + 1} (${entryPart.toUpperCase()})`,
            item: entry,
            slotEntry: entry
          });
        }
      }
      return out;
    }

    _getEditableSamples() {
      const { bank, slot, part } = this._getContextCoords();
      const otsEngine = this._getOtsEngine();

      // 1. Prioridad absoluta: otsSamples.slots
      const otsItems = this._collectFromOtsSlots(otsEngine, bank, slot, part);
      if (otsItems.length) return otsItems;

      // 2. Respaldo secundario si no hay slots cargados en otsSamples
      const audio = this.app?.audio || this.audio;
      if (!audio) return [];

      const slotKey = `${bank}:${slot}:${part}`;
      const hasOtsAssignment = Boolean(this.app?.customOtsAssignments?.[slotKey]);

      const sampleEntry = typeof audio.getSampleEntry === "function" ? audio.getSampleEntry(bank, part) : null;
      if (Array.isArray(sampleEntry?.items) && sampleEntry.items.length) {
        return sampleEntry.items
          .map((it, idx) => {
            const buf = extractAudioBuffer(it);
            if (!buf) return null;
            it.audioBuffer = buf;
            return {
              sourceType: "ots-sample",
              slotKey,
              index: idx,
              bank,
              slot,
              part,
              label: it.fileName || `OTS Sample ${idx + 1}`,
              item: it
            };
          })
          .filter(Boolean);
      }

      if (audio.sf2Loaded && audio.sf2Banks instanceof Map) {
        const sf2Entry =
          audio.sf2Banks.get(`${bank}:${part}`) ||
          audio.sf2Banks.get(`${bank}:*`) ||
          (hasOtsAssignment ? audio.defaultSf2 : null);

        if (Array.isArray(sf2Entry?.samples) && sf2Entry.samples.length) {
          return sf2Entry.samples
            .map((s, idx) => {
              const buf = extractAudioBuffer(s);
              if (!buf) return null;
              s.audioBuffer = buf;
              return {
                sourceType: "ots-sf2",
                slotKey,
                index: idx,
                bank,
                slot,
                part,
                label: `${sf2Entry.fileName || "SF2"} • ${s.name || `Sample ${idx + 1}`}`,
                item: s
              };
            })
            .filter(Boolean);
        }
      }

      return [];
    }

    _syncEditToOtsEngine(current, edit) {
      if (!current?.item || !edit) return;
      const engine = this._getOtsEngine();
      const key = current.slotKey || `${current.bank}:${current.slot}:${current.part}`;

      current.item.rootNote = edit.rootNote;
      current.item.startSec = edit.startSec;
      current.item.endSec = edit.endSec;
      current.item.loop = edit.loop;
      current.item.loopStartSec = edit.loopStartSec;
      current.item.loopEndSec = edit.loopEndSec;
      current.item.gain = edit.gainScale;
      current.item.volume = edit.gainScale;

      if (engine?.slots instanceof Map) {
        const slotEntry = current.slotEntry || engine.slots.get(key) || current.item;
        slotEntry.rootNote = edit.rootNote;
        slotEntry.startSec = edit.startSec;
        slotEntry.endSec = edit.endSec;
        slotEntry.loop = edit.loop;
        slotEntry.loopStartSec = edit.loopStartSec;
        slotEntry.loopEndSec = edit.loopEndSec;
        slotEntry.gain = edit.gainScale;
        slotEntry.volume = edit.gainScale;
        slotEntry.edit = { ...edit };

        if (Array.isArray(slotEntry.items) && slotEntry.items[current.index]) {
          slotEntry.items[current.index].edit = { ...edit };
          slotEntry.items[current.index].rootNote = edit.rootNote;
        }

        engine.slots.set(key, slotEntry);

        for (const fn of ["saveSlotToStorage", "persistSlots", "saveToStorage"]) {
          if (typeof engine[fn] === "function") {
            try {
              engine[fn](key, slotEntry);
            } catch (_) {}
            break;
          }
        }
        for (const fn of ["refreshBus", "rebuildRouting", "syncSlots"]) {
          if (typeof engine[fn] === "function") {
            try {
              engine[fn]();
            } catch (_) {}
            break;
          }
        }
      }

      if (this.app) {
        this.app.otsSlotAssets ??= {};
        const prev = this.app.otsSlotAssets[key] || {};
        this.app.otsSlotAssets[key] = {
          ...prev,
          type: prev.type || "ots-sample",
          fileName: current.item.fileName || prev.fileName || current.label,
          name: current.item.fileName || prev.name || current.label,
          rootNote: edit.rootNote,
          gain: edit.gainScale,
          loop: edit.loop
        };
        this.app.lastOtsStatus = `OTS ${current.slot + 1} (${current.part.toUpperCase()}) actualizado`;
        this.app._persistBankConfigs?.();
        this.app.refreshAllUI?.();
      }
    }

    open(partKey = null) {
      if (PART_KEYS.includes(String(partKey || "").toLowerCase())) {
        this.activePart = String(partKey).toLowerCase();
      }
      this._ensureOverlay();
      this.isOpen = true;
      this._overlay.hidden = false;
      this._overlay.classList.add("open");
      this.render();
    }

    close() {
      if (!this._overlay) return;
      this.isOpen = false;
      this._overlay.hidden = true;
      this._overlay.classList.remove("open");
    }

    _ensureOverlay() {
      if (this._overlay) return;
      const el = document.createElement("div");
      el.id = "korgSampleEditorOverlay";
      el.hidden = true;
      el.style.cssText =
        "position:fixed;inset:0;z-index:9999;background:rgba(8,12,20,0.88);display:flex;align-items:center;justify-content:center;padding:12px;";
      el.addEventListener("click", (e) => {
        if (e.target === el) this.close();
      });
      document.body.appendChild(el);
      this._overlay = el;
    }

    _drawWaveform(canvas, audioBuffer, edit) {
      if (!canvas) return;
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx2d.clearRect(0, 0, w, h);

      ctx2d.fillStyle = "#0b111c";
      ctx2d.fillRect(0, 0, w, h);

      ctx2d.strokeStyle = "#1f2d42";
      ctx2d.beginPath();
      ctx2d.moveTo(0, h / 2);
      ctx2d.lineTo(w, h / 2);
      ctx2d.stroke();

      if (!audioBuffer) return;
      const dur = Math.max(0.001, Number(audioBuffer.duration) || 1);
      const data = audioBuffer.getChannelData(0);
      const step = Math.max(1, Math.floor(data.length / w));

      ctx2d.strokeStyle = "#38bdf8";
      ctx2d.lineWidth = 1.2;
      ctx2d.beginPath();
      for (let x = 0; x < w; x++) {
        const startIdx = Math.min(data.length - 1, x * step);
        const endIdx = Math.min(data.length, startIdx + step);
        let min = 1;
        let max = -1;
        for (let i = startIdx; i < endIdx; i++) {
          const v = data[i];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const y1 = (1 - max) * 0.5 * h;
        const y2 = (1 - min) * 0.5 * h;
        ctx2d.moveTo(x, y1);
        ctx2d.lineTo(x, Math.max(y1 + 1, y2));
      }
      ctx2d.stroke();

      const toX = (sec) => Math.max(0, Math.min(w, (Number(sec) / dur) * w));
      const xStart = toX(edit.startSec);
      const xEnd = toX(edit.endSec ?? dur);

      ctx2d.fillStyle = "rgba(0,0,0,0.55)";
      ctx2d.fillRect(0, 0, xStart, h);
      ctx2d.fillRect(xEnd, 0, w - xEnd, h);

      ctx2d.strokeStyle = "#22c55e";
      ctx2d.beginPath();
      ctx2d.moveTo(xStart, 0);
      ctx2d.lineTo(xStart, h);
      ctx2d.stroke();

      ctx2d.strokeStyle = "#ef4444";
      ctx2d.beginPath();
      ctx2d.moveTo(xEnd, 0);
      ctx2d.lineTo(xEnd, h);
      ctx2d.stroke();

      if (edit.loop) {
        const xLs = toX(edit.loopStartSec);
        const xLe = toX(edit.loopEndSec ?? dur);
        ctx2d.fillStyle = "rgba(250, 204, 21, 0.14)";
        ctx2d.fillRect(xLs, 0, Math.max(2, xLe - xLs), h);
        ctx2d.strokeStyle = "#facc15";
        ctx2d.setLineDash([4, 3]);
        ctx2d.beginPath();
        ctx2d.moveTo(xLs, 0);
        ctx2d.lineTo(xLs, h);
        ctx2d.moveTo(xLe, 0);
        ctx2d.lineTo(xLe, h);
        ctx2d.stroke();
        ctx2d.setLineDash([]);
      }
    }

    _previewCurrentItem(entryObj) {
      const audio = this.app?.audio || this.audio;
      const buf = extractAudioBuffer(entryObj?.item);
      if (!audio || !buf) return;
      const ctx = audio.ensureContext?.();
      if (!ctx) return;

      const edit = ensureSampleEdit(entryObj.item);
      const now = ctx.currentTime;
      const semitoneDiff = this.testNote - edit.rootNote + edit.fineTuneCents / 100;
      const rate = clampNum(Math.pow(2, semitoneDiff / 12), 0.25, 4.0, 1);

      const src = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      src.buffer = buf;
      src.playbackRate.setValueAtTime(rate, now);

      if (edit.loop) {
        src.loop = true;
        src.loopStart = clampNum(edit.loopStartSec, 0, Math.max(0, buf.duration - 0.01), 0);
        src.loopEnd = clampNum(edit.loopEndSec, Math.min(buf.duration, src.loopStart + 0.01), buf.duration, buf.duration);
      }

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(edit.cutoffHz, now);
      filter.Q.setValueAtTime(edit.resonanceQ, now);

      const startOffset = clampNum(edit.startSec, 0, Math.max(0, buf.duration - 0.01), 0);
      const endSec = clampNum(edit.endSec, Math.min(buf.duration, startOffset + 0.02), buf.duration, buf.duration);
      const span = Math.max(0.02, endSec - startOffset);
      const playSpan = edit.loop ? 0.65 : Math.min(1.5, span / rate);

      const peak = Math.max(0.02, edit.gainScale * 0.85);
      const sustain = Math.max(0.0001, peak * edit.sustainLevel);
      const decayEnd = now + edit.attackSec + edit.decaySec;
      const releaseStart = Math.max(decayEnd + 0.01, now + playSpan - edit.releaseSec);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + edit.attackSec);
      gain.gain.linearRampToValueAtTime(sustain, decayEnd);
      gain.gain.setValueAtTime(sustain, releaseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + playSpan);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._getOtsEngine()?._otsBus || audio.leadGain || audio.masterGain || ctx.destination);

      src.start(now, startOffset, edit.loop ? playSpan + 0.05 : span);
      src.stop(now + playSpan + 0.06);
    }

    _syncLabels(edit) {
      if (!this._overlay) return;
      this._overlay.querySelectorAll("[data-val]").forEach((el) => {
        const key = el.getAttribute("data-val");
        if (key) el.textContent = formatEditValue(key, edit, this.testNote);
      });
      const btnPrev = this._overlay.querySelector("#btnPreviewSample");
      if (btnPrev) btnPrev.textContent = `▶ Test (${midiToNoteName(this.testNote)})`;
      const st = this._overlay.querySelector("#otsEditorStatus");
      if (st && this._statusMessage) st.textContent = this._statusMessage;
    }

    render() {
      if (!this._overlay) return;
      const list = this._getEditableSamples();

      if (!list.length) {
        this._overlay.innerHTML = `
          <div style="background:#111827;color:#f8fafc;border:1px solid #334155;border-radius:10px;padding:16px;max-width:460px;width:100%;font-family:sans-serif;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:14px;">🎛️ OTS Sample Editor</strong>
              <button type="button" id="btnCloseSampleEditor" class="hw-btn small" data-close-editor>✕</button>
            </div>
            <p style="font-size:12px;color:#94a3b8;margin:0;">Este editor solo aplica a samples/SF2 cargados en OTS. Carga primero un archivo en el Bank/OTS actual.</p>
          </div>`;
        this._overlay.querySelector("#btnCloseSampleEditor")?.addEventListener("click", () => this.close());
        return;
      }

      this.selectedIndex = Math.max(0, Math.min(list.length - 1, this.selectedIndex));
      const current = list[this.selectedIndex];
      const edit = ensureSampleEdit(current.item, current.slotEntry);
      const dur = Math.max(0.05, Number(current.item.audioBuffer.duration) || 1);

      const sliderRow = (label, prop, min, max, step, val, id = "") => `
        <label>${escHtml(label)}: <strong data-val="${escHtml(id || prop)}">${escHtml(formatEditValue(id || prop, edit, this.testNote))}</strong>
          <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" ${id ? `id="${id}"` : `data-korg="${prop}"`} style="width:100%;" />
        </label>`;

      this._overlay.innerHTML = `
        <div style="background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:10px;padding:14px;max-width:780px;width:100%;max-height:92vh;overflow-y:auto;font-family:sans-serif;display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid #1e293b;padding-bottom:8px;">
            <div>
              <strong style="font-size:14px;color:#38bdf8;">🎛️ OTS SAMPLE EDITOR</strong>
              <span style="font-size:11px;color:#94a3b8;margin-left:8px;">Bank ${current.bank + 1} • OTS ${current.slot + 1} • ${escHtml(current.part.toUpperCase())} • ${escHtml(current.sourceType)}</span>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <select id="selSampleIndex" style="background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:5px;padding:4px 8px;font-size:12px;">
                ${list
                  .map(
                    (s, i) =>
                      `<option value="${i}" ${i === this.selectedIndex ? "selected" : ""}>${i + 1}. ${escHtml(s.label)} (${midiToNoteName(ensureSampleEdit(s.item, s.slotEntry).rootNote)})</option>`
                  )
                  .join("")}
              </select>
              <button type="button" id="btnSaveOtsEditor" class="hw-btn small active">Guardar OTS</button>
              <button type="button" id="btnPreviewSample" class="hw-btn small led-blue">▶ Test (${midiToNoteName(this.testNote)})</button>
              <button type="button" id="btnCloseSampleEditor" class="hw-btn small" data-close-editor>✕ Cerrar</button>
            </div>
          </div>

          <canvas id="korgWaveCanvas" width="740" height="110" style="width:100%;height:110px;border-radius:6px;border:1px solid #1e293b;"></canvas>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;font-size:12px;">
            <div style="background:#1e293b;padding:10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <strong style="color:#facc15;">PITCH & ZONE</strong>
              ${sliderRow("Root Key", "rootNote", 21, 108, 1, edit.rootNote)}
              ${sliderRow("Fine Tune", "fineTuneCents", -100, 100, 1, edit.fineTuneCents)}
              ${sliderRow("Test Note", "testNote", 36, 96, 1, this.testNote, "rngTestNote")}
              ${sliderRow("Level", "gainScale", 0.1, 1.5, 0.02, edit.gainScale)}
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <strong style="color:#22c55e;">TRIM & LOOP</strong>
              ${sliderRow("Start", "startSec", 0, Math.max(0.05, dur - 0.02).toFixed(3), 0.005, edit.startSec)}
              ${sliderRow("End", "endSec", 0.02, dur.toFixed(3), 0.005, edit.endSec)}
              <label style="display:flex;align-items:center;gap:6px;">
                <input type="checkbox" ${edit.loop ? "checked" : ""} data-korg="loop" /> Loop Enabled
              </label>
              ${sliderRow("Loop Start", "loopStartSec", 0, Math.max(0.01, edit.loopEndSec - 0.01).toFixed(3), 0.005, edit.loopStartSec)}
              ${sliderRow("Loop End", "loopEndSec", 0.01, dur.toFixed(3), 0.005, edit.loopEndSec)}
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <strong style="color:#38bdf8;">AMP EG & FILTER</strong>
              ${sliderRow("Attack", "attackSec", 0.001, 0.5, 0.002, edit.attackSec)}
              ${sliderRow("Decay", "decaySec", 0.005, 1.0, 0.005, edit.decaySec)}
              ${sliderRow("Sustain", "sustainLevel", 0, 1, 0.02, edit.sustainLevel)}
              ${sliderRow("Release", "releaseSec", 0.01, 1.2, 0.01, edit.releaseSec)}
              ${sliderRow("Cutoff", "cutoffHz", 180, 16000, 20, edit.cutoffHz)}
              ${sliderRow("Resonance Q", "resonanceQ", 0.2, 12, 0.1, edit.resonanceQ)}
            </div>
          </div>

          <div id="otsEditorStatus" style="font-size:11px;color:#4ade80;min-height:14px;">${escHtml(this._statusMessage)}</div>
        </div>`;

      const canvas = this._overlay.querySelector("#korgWaveCanvas");
      this._drawWaveform(canvas, current.item.audioBuffer, edit);

      this._overlay.querySelector("#btnCloseSampleEditor")?.addEventListener("click", () => this.close());
      this._overlay.querySelector("#selSampleIndex")?.addEventListener("change", (e) => {
        this.selectedIndex = Number(e.target.value) || 0;
        this._statusMessage = "";
        this.render();
      });
      this._overlay.querySelector("#rngTestNote")?.addEventListener("input", (e) => {
        this.testNote = Number(e.target.value) || 60;
        this._syncLabels(edit);
        this._previewCurrentItem(current);
      });
      this._overlay.querySelector("#btnPreviewSample")?.addEventListener("click", () => this._previewCurrentItem(current));
      this._overlay.querySelector("#btnSaveOtsEditor")?.addEventListener("click", () => {
        this._syncEditToOtsEngine(current, edit);
        this._statusMessage = `Guardado en OtsSamplesEngine (${current.slotKey})`;
        this._syncLabels(edit);
      });

      this._overlay.querySelectorAll("[data-korg]").forEach((inp) => {
        const prop = inp.getAttribute("data-korg");
        const evName = inp.type === "checkbox" ? "change" : "input";
        inp.addEventListener(evName, () => {
          edit[prop] = inp.type === "checkbox" ? inp.checked : Number(inp.value);
          if (prop === "rootNote") current.item.rootNote = edit.rootNote;
          this._syncLabels(edit);
          this._drawWaveform(canvas, current.item.audioBuffer, edit);
          this._syncEditToOtsEngine(current, edit);
          this._statusMessage = `Sincronizado con OtsSamplesEngine (${current.slotKey})`;
          this._syncLabels(edit);
        });
      });
    }
  }

  window.KorgSampleEditor = KorgSampleEditor;
})();
