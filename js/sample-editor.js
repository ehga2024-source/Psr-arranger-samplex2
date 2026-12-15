(function () {
  "use strict";

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  function midiToNoteName(midi) {
    const m = Math.max(0, Math.min(127, Math.round(Number(midi) || 60)));
    const octave = Math.floor(m / 12) - 1;
    return `${NOTE_NAMES[m % 12]}${octave}`;
  }

  function ensureSampleEdit(item) {
    if (!item) return null;
    const dur = item.audioBuffer ? Number(item.audioBuffer.duration) || 1 : 1;
    if (!item.edit || typeof item.edit !== "object") {
      item.edit = {};
    }
    item.edit = {
      rootNote: Number.isFinite(Number(item.edit.rootNote))
        ? Number(item.edit.rootNote)
        : (Number(item.rootNote) || 60),
      fineTuneCents: Number.isFinite(Number(item.edit.fineTuneCents))
        ? Number(item.edit.fineTuneCents)
        : 0,
      startSec: Number.isFinite(Number(item.edit.startSec))
        ? Math.max(0, Number(item.edit.startSec))
        : 0,
      endSec: Number.isFinite(Number(item.edit.endSec))
        ? Number(item.edit.endSec)
        : dur,
      loop: Boolean(item.edit.loop),
      loopStartSec: Number.isFinite(Number(item.edit.loopStartSec))
        ? Math.max(0, Number(item.edit.loopStartSec))
        : 0,
      loopEndSec: Number.isFinite(Number(item.edit.loopEndSec))
        ? Number(item.edit.loopEndSec)
        : dur,
      attackSec: Number.isFinite(Number(item.edit.attackSec))
        ? Math.max(0.001, Number(item.edit.attackSec))
        : 0.008,
      decaySec: Number.isFinite(Number(item.edit.decaySec))
        ? Math.max(0.005, Number(item.edit.decaySec))
        : 0.12,
      sustainLevel: Number.isFinite(Number(item.edit.sustainLevel))
        ? Math.max(0, Math.min(1, Number(item.edit.sustainLevel)))
        : 0.8,
      releaseSec: Number.isFinite(Number(item.edit.releaseSec))
        ? Math.max(0.01, Number(item.edit.releaseSec))
        : 0.14,
      cutoffHz: Number.isFinite(Number(item.edit.cutoffHz))
        ? Math.max(120, Math.min(18000, Number(item.edit.cutoffHz)))
        : 6500,
      resonanceQ: Number.isFinite(Number(item.edit.resonanceQ))
        ? Math.max(0.2, Math.min(18, Number(item.edit.resonanceQ)))
        : 1.0,
      gainScale: Number.isFinite(Number(item.edit.gainScale))
        ? Math.max(0.05, Math.min(1.5, Number(item.edit.gainScale)))
        : 0.85
    };
    item.rootNote = item.edit.rootNote;
    return item.edit;
  }

  class KorgSampleEditor {
    constructor(app) {
      this.app = app;
      this.isOpen = false;
      this.selectedIndex = 0;
      this.testNote = 60;
      this._overlay = null;
    }

    _getEditableSamples() {
      const audio = this.app?.audio;
      if (!audio) return [];

      const bank = Math.max(0, Number(this.app?.activeOtsBank ?? this.app?.otsBankIndex ?? 0) || 0);
      const slot = Math.max(0, Number(this.app?.activeOtsSlot ?? this.app?.otsSlotIndex ?? 0) || 0);
      const part = String(
        this.app?.activePart || (this.app?.partR1 ? "r1" : (this.app?.partLeft ? "left" : "r1"))
      ).toLowerCase();

      const slotKey = `${bank}:${slot}:${part}`;
      const hasOtsAssignment = Boolean(
        this.app?.customOtsAssignments && this.app.customOtsAssignments[slotKey]
      );

      // 1) Samples de audio (WAV/MP3/OGG) cargados en el bank/parte de OTS
      const sampleEntry = typeof audio.getSampleEntry === "function"
        ? audio.getSampleEntry(bank, part)
        : null;

      if (sampleEntry && Array.isArray(sampleEntry.items) && sampleEntry.items.length) {
        return sampleEntry.items
          .filter((it) => it && it.audioBuffer)
          .map((it, idx) => ({
            sourceType: "ots-sample",
            index: idx,
            bank,
            slot,
            part,
            label: it.fileName || `OTS Sample ${idx + 1}`,
            item: it
          }));
      }

      // 2) Solo si este bank/slot/parte de OTS tiene un SF2 cargado/asignado
      if (audio.sf2Loaded && audio.sf2Banks instanceof Map) {
        const sf2Entry = audio.sf2Banks.get(`${bank}:${part}`)
          || audio.sf2Banks.get(`${bank}:*`)
          || (hasOtsAssignment ? audio.defaultSf2 : null);

        if (sf2Entry && Array.isArray(sf2Entry.samples) && sf2Entry.samples.length) {
          return sf2Entry.samples
            .filter((s) => s && s.buffer)
            .map((s, idx) => {
              if (!s.audioBuffer) s.audioBuffer = s.buffer;
              return {
                sourceType: "ots-sf2",
                index: idx,
                bank,
                slot,
                part,
                label: `${sf2Entry.fileName || "SF2"} • ${s.name || `Sample ${idx + 1}`}`,
                item: s
              };
            });
        }
      }

      return [];
    }

    open() {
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
      el.style.cssText = `
        position:fixed;inset:0;z-index:9999;background:rgba(8,12,20,0.88);
        display:flex;align-items:center;justify-content:center;padding:12px;
      `;
      document.body.appendChild(el);
      this._overlay = el;
    }

    _drawWaveform(canvas, audioBuffer, edit) {
      if (!canvas) return;
      const ctx2d = canvas.getContext("2d");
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
        const y1 = ((1 - max) * 0.5) * h;
        const y2 = ((1 - min) * 0.5) * h;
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
      const audio = this.app?.audio;
      if (!audio || !entryObj?.item?.audioBuffer) return;
      const ctx = audio.ensureContext();
      if (!ctx) return;

      const edit = ensureSampleEdit(entryObj.item);
      const buf = entryObj.item.audioBuffer;
      const now = ctx.currentTime;

      const semitoneDiff = (this.testNote - edit.rootNote) + (edit.fineTuneCents / 100);
      const rate = Math.max(0.25, Math.min(4.0, Math.pow(2, semitoneDiff / 12)));

      const src = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      src.buffer = buf;
      src.playbackRate.setValueAtTime(rate, now);

      if (edit.loop) {
        src.loop = true;
        src.loopStart = Math.max(0, Math.min(buf.duration - 0.01, edit.loopStartSec));
        src.loopEnd = Math.max(src.loopStart + 0.01, Math.min(buf.duration, edit.loopEndSec || buf.duration));
      }

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(edit.cutoffHz, now);
      filter.Q.setValueAtTime(edit.resonanceQ, now);

      const startOffset = Math.max(0, Math.min(buf.duration - 0.01, edit.startSec));
      const endSec = Math.max(startOffset + 0.02, Math.min(buf.duration, edit.endSec || buf.duration));
      const playSpan = edit.loop ? 0.65 : Math.min(1.5, (endSec - startOffset) / rate);

      const peak = Math.max(0.02, edit.gainScale * 0.85);
      const sustain = Math.max(0.01, peak * edit.sustainLevel);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + edit.attackSec);
      gain.gain.linearRampToValueAtTime(sustain, now + edit.attackSec + edit.decaySec);
      gain.gain.setValueAtTime(sustain, now + Math.max(edit.attackSec + edit.decaySec + 0.01, playSpan - edit.releaseSec));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + playSpan);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(audio.leadGain || audio.masterGain || ctx.destination);

      src.start(now, startOffset, edit.loop ? playSpan + 0.05 : Math.max(0.02, endSec - startOffset));
      src.stop(now + playSpan + 0.06);
    }

    render() {
      if (!this._overlay) return;
      const list = this._getEditableSamples();

      if (!list.length) {
        this._overlay.innerHTML = `
          <div style="background:#111827;color:#f8fafc;border:1px solid #334155;border-radius:10px;padding:16px;max-width:460px;width:100%;font-family:sans-serif;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:14px;">🎛️ Korg OTS Sample Editor</strong>
              <button type="button" id="btnCloseSampleEditor" class="hw-btn small">✕</button>
            </div>
            <p style="font-size:12px;color:#94a3b8;margin:0;">Este editor solo aplica a samples/SF2 cargados en OTS. Carga primero un archivo en el Bank/OTS actual.</p>
          </div>
        `;
        this._overlay.querySelector("#btnCloseSampleEditor")?.addEventListener("click", () => this.close());
        return;
      }

      this.selectedIndex = Math.max(0, Math.min(list.length - 1, this.selectedIndex));
      const current = list[this.selectedIndex];
      const edit = ensureSampleEdit(current.item);
      const dur = Number(current.item.audioBuffer.duration) || 1;
      const endVal = Math.min(dur, edit.endSec ?? dur);
      const loopEndVal = Math.min(dur, edit.loopEndSec ?? dur);

      this._overlay.innerHTML = `
        <div style="background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:10px;padding:14px;max-width:780px;width:100%;max-height:92vh;overflow-y:auto;font-family:sans-serif;display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid #1e293b;padding-bottom:8px;">
            <div>
              <strong style="font-size:14px;color:#38bdf8;">🎛️ KORG OTS SAMPLE EDITOR</strong>
              <span style="font-size:11px;color:#94a3b8;margin-left:8px;">Bank ${current.bank + 1} • OTS ${current.slot + 1} • ${current.part.toUpperCase()}</span>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              <select id="selSampleIndex" style="background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:5px;padding:4px 8px;font-size:12px;">
                ${list.map((s, i) => `<option value="${i}" ${i === this.selectedIndex ? "selected" : ""}>${i + 1}. ${s.label} (${midiToNoteName(ensureSampleEdit(s.item).rootNote)})</option>`).join("")}
              </select>
              <button type="button" id="btnPreviewSample" class="hw-btn small led-blue">▶ Test (${midiToNoteName(this.testNote)})</button>
              <button type="button" id="btnCloseSampleEditor" class="hw-btn small">✕ Cerrar</button>
            </div>
          </div>

          <canvas id="korgWaveCanvas" width="740" height="110" style="width:100%;height:110px;border-radius:6px;border:1px solid #1e293b;"></canvas>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;font-size:12px;">
            <div style="background:#1e293b;padding:10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <strong style="color:#facc15;">PITCH & ZONE</strong>
              <label>Root Key: <strong>${midiToNoteName(edit.rootNote)} (${edit.rootNote})</strong>
                <input type="range" min="21" max="108" step="1" value="${edit.rootNote}" data-korg="rootNote" style="width:100%;" />
              </label>
              <label>Fine Tune: <strong>${edit.fineTuneCents > 0 ? `+${edit.fineTuneCents}` : edit.fineTuneCents} ct</strong>
                <input type="range" min="-100" max="100" step="1" value="${edit.fineTuneCents}" data-korg="fineTuneCents" style="width:100%;" />
              </label>
              <label>Test Note: <strong>${midiToNoteName(this.testNote)}</strong>
                <input type="range" min="36" max="96" step="1" value="${this.testNote}" id="rngTestNote" style="width:100%;" />
              </label>
              <label>Level: <strong>${Math.round(edit.gainScale * 100)}%</strong>
                <input type="range" min="0.1" max="1.5" step="0.02" value="${edit.gainScale}" data-korg="gainScale" style="width:100%;" />
              </label>
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <strong style="color:#22c55e;">TRIM & LOOP</strong>
              <label>Start: <strong>${edit.startSec.toFixed(3)}s</strong>
                <input type="range" min="0" max="${Math.max(0.05, dur - 0.02).toFixed(3)}" step="0.005" value="${edit.startSec}" data-korg="startSec" style="width:100%;" />
              </label>
              <label>End: <strong>${endVal.toFixed(3)}s</strong>
                <input type="range" min="0.02" max="${dur.toFixed(3)}" step="0.005" value="${endVal}" data-korg="endSec" style="width:100%;" />
              </label>
              <label style="display:flex;align-items:center;gap:6px;">
                <input type="checkbox" ${edit.loop ? "checked" : ""} data-korg="loop" /> Loop Enabled
              </label>
              <label>Loop Start: <strong>${edit.loopStartSec.toFixed(3)}s</strong>
                <input type="range" min="0" max="${Math.max(0.01, loopEndVal - 0.01).toFixed(3)}" step="0.005" value="${edit.loopStartSec}" data-korg="loopStartSec" style="width:100%;" />
              </label>
              <label>Loop End: <strong>${loopEndVal.toFixed(3)}s</strong>
                <input type="range" min="0.01" max="${dur.toFixed(3)}" step="0.005" value="${loopEndVal}" data-korg="loopEndSec" style="width:100%;" />
              </label>
            </div>

            <div style="background:#1e293b;padding:10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <strong style="color:#38bdf8;">AMP EG & FILTER</strong>
              <label>Attack: <strong>${edit.attackSec.toFixed(3)}s</strong>
                <input type="range" min="0.001" max="0.5" step="0.002" value="${edit.attackSec}" data-korg="attackSec" style="width:100%;" />
              </label>
              <label>Decay: <strong>${edit.decaySec.toFixed(3)}s</strong>
                <input type="range" min="0.005" max="1.0" step="0.005" value="${edit.decaySec}" data-korg="decaySec" style="width:100%;" />
              </label>
              <label>Sustain: <strong>${Math.round(edit.sustainLevel * 100)}%</strong>
                <input type="range" min="0" max="1" step="0.02" value="${edit.sustainLevel}" data-korg="sustainLevel" style="width:100%;" />
              </label>
              <label>Release: <strong>${edit.releaseSec.toFixed(3)}s</strong>
                <input type="range" min="0.01" max="1.2" step="0.01" value="${edit.releaseSec}" data-korg="releaseSec" style="width:100%;" />
              </label>
              <label>Cutoff: <strong>${Math.round(edit.cutoffHz)} Hz</strong>
                <input type="range" min="180" max="16000" step="20" value="${edit.cutoffHz}" data-korg="cutoffHz" style="width:100%;" />
              </label>
              <label>Resonance Q: <strong>${edit.resonanceQ.toFixed(1)}</strong>
                <input type="range" min="0.2" max="12" step="0.1" value="${edit.resonanceQ}" data-korg="resonanceQ" style="width:100%;" />
              </label>
            </div>
          </div>
        </div>
      `;

      const canvas = this._overlay.querySelector("#korgWaveCanvas");
      this._drawWaveform(canvas, current.item.audioBuffer, edit);

      this._overlay.querySelector("#btnCloseSampleEditor")?.addEventListener("click", () => this.close());
      this._overlay.querySelector("#selSampleIndex")?.addEventListener("change", (e) => {
        this.selectedIndex = Number(e.target.value) || 0;
        this.render();
      });
      this._overlay.querySelector("#rngTestNote")?.addEventListener("input", (e) => {
        this.testNote = Number(e.target.value) || 60;
        this._previewCurrentItem(current);
      });
      this._overlay.querySelector("#btnPreviewSample")?.addEventListener("click", () => {
        this._previewCurrentItem(current);
      });

      this._overlay.querySelectorAll("[data-korg]").forEach((inp) => {
        const prop = inp.getAttribute("data-korg");
        const evName = inp.type === "checkbox" ? "change" : "input";
        inp.addEventListener(evName, () => {
          if (inp.type === "checkbox") {
            edit[prop] = inp.checked;
          } else {
            edit[prop] = Number(inp.value);
          }
          if (prop === "rootNote") {
            current.item.rootNote = edit.rootNote;
          }
          this._drawWaveform(canvas, current.item.audioBuffer, edit);
          if (this.app && typeof this.app._persistBankConfigs === "function") {
            this.app._persistBankConfigs();
          }
        });
      });
    }
  }

  window.KorgSampleEditor = KorgSampleEditor;
})();
