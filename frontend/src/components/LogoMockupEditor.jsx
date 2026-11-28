import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ZoomIn, ZoomOut, RotateCcw, RotateCw, RefreshCw, Move } from "lucide-react";
import { resolveMedia } from "../lib/api";
import { loadImage } from "../lib/customization";
import {
  EFFECTS, SIZE, renderMockup, defaultCorners, transformQuad, pointInQuad, sampleLogo,
} from "../lib/mockup";

const COLORS = [
  ["", "Logo's own colours"], ["#ffffff", "White"], ["#111111", "Black"], ["#d4af37", "Gold"], ["custom", "Custom colour…"],
];
const fieldCls = "w-full bg-[#0a0a0a] border border-[#d4af37]/20 focus:border-[#d4af37] outline-none px-3 py-2 text-white text-sm rounded-lg";

/**
 * Interactive logo mockup.
 * value: { image, corners, effect, color, opacity, removeWhite }
 * logo:  HTMLImageElement/Canvas, or null to show a sample "YOUR LOGO" (admin set-up).
 * exportRef: receives the <canvas> so parents can download / upload the mockup.
 */
const LogoMockupEditor = ({ images = [], logo = null, value, onChange, exportRef, admin = false }) => {
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const [base, setBase] = useState(null);
  const [loadingBase, setLoadingBase] = useState(false);
  const [realistic, setRealistic] = useState(true);
  const drag = useRef(null);
  const frame = useRef(0);
  const sample = useRef(null);
  if (!logo && !sample.current) sample.current = sampleLogo();
  const logoToUse = logo || sample.current;
  const v = value;
  const set = (patch) => onChange({ ...v, ...patch });

  useEffect(() => { if (exportRef) exportRef.current = canvasRef.current; });

  // load the selected product photo
  useEffect(() => {
    if (!v.image) { setBase(null); return; }
    let live = true;
    setLoadingBase(true);
    loadImage(resolveMedia(v.image, 1200)).then((img) => { if (live) { setBase(img); setLoadingBase(false); } });
    return () => { live = false; };
  }, [v.image]);

  const drawOverlay = useCallback(() => {
    const o = overlayRef.current;
    if (!o) return;
    o.width = SIZE; o.height = SIZE;
    const ctx = o.getContext("2d");
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (!v.corners) return;
    const q = v.corners.map(([x, y]) => [x * SIZE, y * SIZE]);
    ctx.setLineDash([10, 8]); ctx.lineWidth = 2; ctx.strokeStyle = "rgba(212,175,55,0.9)";
    ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath(); ctx.stroke();
    ctx.setLineDash([]);
    q.forEach(([x, y]) => {
      ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fillStyle = "#d4af37"; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = "#0a0a0d"; ctx.stroke();
    });
  }, [v.corners]);

  // render (throttled to one frame)
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!canvasRef.current) return;
      const color = v.color === "custom" ? v.customColor : v.color;
      const r = renderMockup(canvasRef.current, {
        base, logo: logoToUse, corners: v.corners, effect: v.effect, color: color || null,
        opacity: v.opacity ?? 1, removeWhite: v.removeWhite !== false,
      });
      setRealistic(r.realistic);
      drawOverlay();
    });
    return () => cancelAnimationFrame(frame.current);
  }, [base, logoToUse, v.corners, v.effect, v.color, v.customColor, v.opacity, v.removeWhite, drawOverlay]);

  // ----- pointer interaction (mouse + touch) -----
  const toCanvas = (e) => {
    const r = overlayRef.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE, SIZE / r.width];
  };
  const onDown = (e) => {
    if (!v.corners) return;
    const [x, y, k] = toCanvas(e);
    const q = v.corners.map(([cx, cy]) => [cx * SIZE, cy * SIZE]);
    const hit = q.findIndex(([cx, cy]) => Math.hypot(cx - x, cy - y) < 26 * Math.max(k, 1));
    if (hit >= 0) drag.current = { type: "corner", i: hit };
    else if (pointInQuad([x, y], q)) drag.current = { type: "move", last: [x, y] };
    else return;
    overlayRef.current.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e) => {
    if (!drag.current) return;
    const [x, y] = toCanvas(e);
    const fx = Math.min(Math.max(x / SIZE, -0.1), 1.1), fy = Math.min(Math.max(y / SIZE, -0.1), 1.1);
    if (drag.current.type === "corner") {
      set({ corners: v.corners.map((p, i) => (i === drag.current.i ? [fx, fy] : p)) });
    } else {
      const [lx, ly] = drag.current.last;
      drag.current.last = [x, y];
      set({ corners: transformQuad(v.corners, { dx: (x - lx) / SIZE, dy: (y - ly) / SIZE }) });
    }
  };
  const onUp = () => { drag.current = null; };

  const nudge = (t) => set({ corners: transformQuad(v.corners, t) });
  const aspect = logoToUse ? logoToUse.width / logoToUse.height : 2.5;
  const reset = () => set({ corners: defaultCorners(aspect) });

  const allImages = Array.from(new Set(images.filter(Boolean)));

  return (
    <div className="space-y-4">
      <div className="relative w-full aspect-square rounded-lg overflow-hidden border border-[#d4af37]/15 bg-white select-none">
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-label="Logo mockup preview" />
        <canvas
          ref={overlayRef}
          className="absolute inset-0 w-full h-full touch-none cursor-move"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        />
        {loadingBase && <div className="absolute inset-0 flex items-center justify-center bg-black/30"><Loader2 className="animate-spin text-[#d4af37]" /></div>}
      </div>
      <p className="text-[11px] text-gray-500 flex items-start gap-1.5">
        <Move size={12} className="mt-0.5 flex-shrink-0 text-[#d4af37]" />
        Drag the gold corners onto the surface where the logo goes (e.g. the diary cover or the front of the bottle); drag inside to move it.
        {!realistic && " This photo can't be shaded realistically, so a flat preview is shown."}
      </p>

      {allImages.length > 1 && (
        <div>
          <div className="eyebrow mb-2">Choose the clearest product photo</div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {allImages.map((src) => (
              <button key={src} type="button" onClick={() => set({ image: src })}
                className={`w-16 h-16 flex-shrink-0 rounded-md overflow-hidden border-2 ${v.image === src ? "border-[#d4af37]" : "border-transparent opacity-70 hover:opacity-100"}`}>
                <img src={resolveMedia(src, 160)} alt="" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[[ZoomIn, "Bigger", { scale: 1.08 }], [ZoomOut, "Smaller", { scale: 1 / 1.08 }],
          [RotateCcw, "Rotate left", { angle: -Math.PI / 36 }], [RotateCw, "Rotate right", { angle: Math.PI / 36 }]].map(([Icon, label, t]) => (
          <button key={label} type="button" onClick={() => nudge(t)} title={label} aria-label={label}
            className="w-9 h-9 rounded-lg border border-[#d4af37]/25 text-[#d4af37] flex items-center justify-center hover:bg-[#d4af37]/10">
            <Icon size={15} />
          </button>
        ))}
        <button type="button" onClick={reset} className="h-9 px-3 rounded-lg border border-[#d4af37]/25 text-xs text-white/70 hover:text-white flex items-center gap-1.5">
          <RefreshCw size={13} /> Reset position
        </button>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="eyebrow block mb-1.5">{admin ? "Default finish for this product" : "Branding finish"}</label>
          <select value={v.effect} onChange={(e) => set({ effect: e.target.value })} className={fieldCls}>
            {Object.entries(EFFECTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {!admin && v.effect === "print" && (
          <div>
            <label className="eyebrow block mb-1.5">Print colour</label>
            <div className="flex gap-2">
              <select value={v.color || ""} onChange={(e) => set({ color: e.target.value })} className={fieldCls}>
                {COLORS.map(([k, l]) => <option key={l} value={k}>{l}</option>)}
              </select>
              {v.color === "custom" && (
                <input type="color" value={v.customColor || "#c8102e"} onChange={(e) => set({ customColor: e.target.value })} className="w-11 h-10 bg-transparent flex-shrink-0" aria-label="Custom colour" />
              )}
            </div>
          </div>
        )}
        {!admin && (
          <div>
            <label className="eyebrow block mb-1.5">Strength</label>
            <input type="range" min={0.4} max={1} step={0.05} value={v.opacity ?? 1} onChange={(e) => set({ opacity: Number(e.target.value) })} className="w-full accent-[#d4af37] mt-2" />
          </div>
        )}
        {!admin && (
          <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer self-end pb-2">
            <input type="checkbox" checked={v.removeWhite !== false} onChange={(e) => set({ removeWhite: e.target.checked })} className="accent-[#d4af37]" />
            Remove white background from my logo
          </label>
        )}
      </div>
    </div>
  );
};

export default LogoMockupEditor;
