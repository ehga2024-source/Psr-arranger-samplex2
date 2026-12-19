/* Ruta: js/ots-loader.js */
(function () {
  "use strict";

  const ACCEPT_ATTR = ".sf2,.wav,.mp3,.ogg,audio/*,application/octet-stream,*/*";
  const SUPPORTED_EXTS = [".sf2", ".wav", ".mp3", ".ogg"];

  function getExt(name = "") {
    const s = String(name || "").toLowerCase();
    const i = s.lastIndexOf(".");
    return i >= 0 ? s.slice(i) : "";
  }

  function resolveApp() {
    return window.psrApp || null;
  }

  function ensureOtsEngine(app) {
    if (app?.otsSamples) return app.otsSamples;
    if (typeof window.OtsSamplesEngine === "function") {
      const eng = new window.OtsSamplesEngine({
        app,
        audio: app?.audio || null,
        support: app?.sampleSupport || null
      });
      if (app) app.otsSamples = eng;
      return eng;
    }
    return null;
  }

  function getActiveTarget(app, overrides = {}) {
    const bank = Math.max(
      0,
      Number(overrides.bank ?? app?.activeOtsBank ?? app?.otsBankIndex ?? 0) || 0
    );
    const slot = Math.max(
      0,
      Number(overrides.slot ?? app?.activeOtsSlot ?? app?.otsSlotIndex ?? 0) || 0
    );
    const rawPart = String(
      overrides.part ??
        app?.activePart ??
        (app?.partLeft ? "left" : app?.partR2 ? "r2" : "r1")
    ).toLowerCase();
    const part = ["r1", "r2", "left"].includes(rawPart) ? rawPart : "r1";
    return { bank, slot, part };
  }

  function updateLcdOts(app, target, fileName) {
    const grid = document.getElementById("lcdOtsSamplesGrid");
    if (!grid) return;
    const items = grid.querySelectorAll(".lcd-ots-item");
    const el = items[target.slot];
    if (el) {
      el.innerHTML = `<strong>OTS ${target.slot + 1}:</strong> ${escapeHtml(fileName)} (${target.part.toUpperCase()})`;
    }
    if (typeof app?._updateLcdOts === "function") {
      app._updateLcdOts();
    }
  }

  function escapeHtml(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg, isError = false) {
    let box = document.getElementById("otsLoaderToast");
    if (!box) {
      box = document.createElement("div");
      box.id = "otsLoaderToast";
      box.style.cssText =
        "position:fixed;right:12px;bottom:12px;z-index:10000;max-width:340px;padding:8px 12px;" +
        "border-radius:8px;font-size:12px;font-weight:700;pointer-events:none;transition:opacity .2s;" +
        "box-shadow:0 6px 18px rgba(0,0,0,.5);";
      document.body.appendChild(box);
    }
    box.textContent = msg;
    box.style.background = isError ? "#7f1d1d" : "#0c4a6e";
    box.style.color = isError ? "#fecaca" : "#e0f2fe";
    box.style.border = isError ? "1px solid #f87171" : "1px solid #38bdf8";
    box.style.opacity = "1";

    clearTimeout(box._timer);
    box._timer = setTimeout(() => {
      box.style.opacity = "0";
    }, 3200);
  }

  async function loadOtsFile(file, overrides = {}) {
    if (!file) return { ok: false, error: "No se seleccionó ningún archivo." };

    const ext = getExt(file.name);
    if (!SUPPORTED_EXTS.includes(ext)) {
      const msg = `Formato no soportado (${ext || "desconocido"}). Usa .sf2, .wav, .mp3 o .ogg.`;
      showToast(msg, true);
      return { ok: false, error: msg };
    }

    const app = resolveApp();
    const target = getActiveTarget(app, overrides);

    // Desbloquea contexto de audio si estaba suspendido (sin tocar buses del style)
    try {
      app?.audio?.unlockAudio?.();
    } catch (_) {}

    const engine = ensureOtsEngine(app);
    let result = null;

    if (engine && typeof engine.loadFileForOts === "function") {
      result = await engine.loadFileForOts(file, target);
    } else if (app?.sampleSupport && typeof app.sampleSupport.registerAssetForOtsPart === "function") {
      result = await app.sampleSupport.registerAssetForOtsPart(target.part, file, target.bank);
    } else {
      const msg = "No hay motor de samples OTS cargado.";
      showToast(msg, true);
      return { ok: false, error: msg };
    }

    if (!result?.ok) {
      const msg = result?.error || `No se pudo cargar ${file.name}.`;
      showToast(msg, true);
      return result;
    }

    updateLcdOts(app, target, file.name);
    if (app?.sampleEditor?.isOpen) {
      app.sampleEditor.selectedIndex = 0;
      app.sampleEditor.render();
    }

    const countInfo = result.sampleCount ? ` (${result.sampleCount} muestras)` : "";
    showToast(`OTS ${target.slot + 1} [${target.part.toUpperCase()}]: ${file.name}${countInfo}`);
    return result;
  }

  class OtsFileLoaderUI {
    constructor() {
      this.input = this._createInput();
      this._pendingOverrides = {};
      this._bindInput();
      this._bindExistingControls();
    }

    _createInput() {
      let inp = document.getElementById("otsUniversalFileInput");
      if (!inp) {
        inp = document.createElement("input");
        inp.type = "file";
        inp.id = "otsUniversalFileInput";
        inp.style.display = "none";
        document.body.appendChild(inp);
      }
      inp.disabled = false;
      inp.removeAttribute("disabled");
      inp.accept = ACCEPT_ATTR;
      inp.multiple = false;
      return inp;
    }

    _bindInput() {
      this.input.addEventListener("change", async (e) => {
        const file = e.target?.files?.[0];
        const overrides = { ...this._pendingOverrides };
        this._pendingOverrides = {};
        e.target.value = "";
        if (file) {
          await loadOtsFile(file, overrides);
        }
      });
    }

    openPicker(overrides = {}) {
      this._pendingOverrides = { ...overrides };
      this.input.disabled = false;
      this.input.removeAttribute("disabled");
      this.input.accept = ACCEPT_ATTR;
      this.input.value = "";
      this.input.click();
    }

    _bindExistingControls() {
      // Habilita cualquier <input type="file"> existente que mencione sf2/sample/ots
      document.querySelectorAll('input[type="file"]').forEach((inp) => {
        const hint = `${inp.id} ${inp.name} ${inp.accept}`.toLowerCase();
        if (/sf2|sample|ots|audio/.test(hint)) {
          inp.disabled = false;
          inp.removeAttribute("disabled");
          inp.accept = ACCEPT_ATTR;
          if (!inp._otsBound) {
            inp._otsBound = true;
            inp.addEventListener("change", async (e) => {
              const file = e.target?.files?.[0];
              e.target.value = "";
              if (!file) return;
              const part = inp.dataset.part || undefined;
              const slot = inp.dataset.ots !== undefined ? Number(inp.dataset.ots) : undefined;
              await loadOtsFile(file, { part, slot });
            });
          }
        }
      });

      // Delegación para botones marcados con data-ots-load o id/texto de carga SF2/Sample
      document.addEventListener("click", (e) => {
        const btn = e.target.closest("button, [role='button'], label");
        if (!btn) return;
        const id = (btn.id || "").toLowerCase();
        const act = (btn.dataset.action || btn.dataset.otsLoad || "").toLowerCase();
        const txt = (btn.textContent || "").trim().toLowerCase();

        const isLoadBtn =
          btn.hasAttribute("data-ots-load") ||
          /loadsf2|loadsample|otsload|cargarsf2|cargarsample/.test(id + act) ||
          /^(cargar sf2|load sf2|cargar sample|load sample|ots sample)$/.test(txt);

        if (!isLoadBtn) return;
        e.preventDefault();

        btn.disabled = false;
        btn.removeAttribute("disabled");
        this.openPicker({
          part: btn.dataset.part || undefined,
          slot: btn.dataset.ots !== undefined ? Number(btn.dataset.ots) : undefined
        });
      });
    }
  }

  const loaderUI = new OtsFileLoaderUI();

  window.otsLoader = {
    open: (overrides = {}) => loaderUI.openPicker(overrides),
    loadFile: loadOtsFile,
    accept: ACCEPT_ATTR
  };

  // Exponer atajo en app si existe o cuando se cree
  const attachToApp = () => {
    const app = resolveApp();
    if (!app) return;
    app.openOtsFilePicker = (overrides = {}) => loaderUI.openPicker(overrides);
    app.loadOtsSampleFile = (file, overrides = {}) => loadOtsFile(file, overrides);
  };

  attachToApp();
  window.addEventListener("DOMContentLoaded", attachToApp);
})();
