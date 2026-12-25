(function () {
  "use strict";

  function findAudioEngine() {
    return (
      window.audioEngine ||
      window.styleAudio ||
      window.engine?.audio ||
      window.app?.audio ||
      null
    );
  }

  window.mx1GetDiag = function (customEngine) {
    const audio = customEngine || findAudioEngine();
    const sf2 = audio?.sf2Rack || null;
    const wav = audio?.wavRack || null;

    const sf2Keys = sf2?.rawBlobs ? Array.from(sf2.rawBlobs.keys()) : [];
    const sf2MetaKeys = sf2?.meta ? Object.keys(sf2.meta) : [];
    const sf2Channels = [11, 12, 13, 14, 15, 16].map((ch) => ({
      ch,
      has: Boolean(sf2?.hasSf2?.(ch)),
      fx: audio?.channelFx?.[ch] || null,
      prog: audio?.channelPrograms?.[ch] ?? null
    }));

    return {
      hasMX1Sf2Rack: typeof window.MX1Sf2Rack,
      hasAudio: Boolean(audio),
      ctxState: audio?.ctx?.state || "none",
      masterVol: audio?.masterVolume ?? null,
      wavScope: wav?.activeScope || null,
      sf2Scope: sf2?.activeScope || null,
      sf2BlobCount: sf2Keys.length,
      sf2Keys,
      sf2MetaKeys,
      channelSf2: audio?.channelSf2 || null,
      sf2Channels,
      lastError: sf2?.lastError || null,
      diagMethod: typeof sf2?.getDiagnostics === "function" ? sf2.getDiagnostics() : null
    };
  };

  window.mx1ShowDiag = function (customEngine) {
    const data = window.mx1GetDiag(customEngine);
    const text = JSON.stringify(data, null, 2);

    let box = document.getElementById("mx1-diag-box");
    if (!box) {
      box = document.createElement("pre");
      box.id = "mx1-diag-box";
      box.style.cssText = [
        "position:fixed",
        "left:8px",
        "right:8px",
        "bottom:8px",
        "max-height:42vh",
        "overflow:auto",
        "z-index:99999",
        "background:rgba(10,14,22,0.95)",
        "color:#8ef",
        "border:1px solid #38bdf8",
        "border-radius:10px",
        "padding:10px",
        "font-size:11px",
        "line-height:1.35",
        "white-space:pre-wrap"
      ].join(";");

      const closeBtn = document.createElement("button");
      closeBtn.textContent = "Cerrar DIAG";
      closeBtn.style.cssText =
        "display:block;margin-bottom:6px;padding:4px 8px;background:#ef4444;color:#fff;border:0;border-radius:6px;font-size:11px;";
      closeBtn.onclick = () => box.remove();

      const content = document.createElement("code");
      content.id = "mx1-diag-code";
      box.appendChild(closeBtn);
      box.appendChild(content);
      document.body.appendChild(box);
    }

    const code = document.getElementById("mx1-diag-code");
    if (code) code.textContent = text;
    console.log("[MX1 DIAG]", data);
    return data;
  };
})();
