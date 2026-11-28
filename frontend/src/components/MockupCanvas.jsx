import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { resolveMedia } from "../lib/api";
import { loadImage } from "../lib/customization";
import { SIZE, renderLayers, transformQuad, pointInQuad } from "../lib/mockup";

/**
 * Product photo with logo / text layers rendered ON it (perspective + lighting + finish).
 *  layers: [{ id, img, corners, effect, color, opacity, removeWhite, align }] — drawn in order
 *  selectedId / onSelect(id) / onCorners(id, corners)
 *  zones: optional [{ corners, label }] drawn as faint guides (admin-configured print areas)
 *  exportRef: receives the main <canvas>
 */
const MockupCanvas = ({ image, layers, selectedId, onSelect, onCorners, zones = [], exportRef, onRealistic }) => {
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const [base, setBase] = useState(null);
  const [loading, setLoading] = useState(false);
  const drag = useRef(null);
  const frame = useRef(0);

  useEffect(() => { if (exportRef) exportRef.current = canvasRef.current; });

  useEffect(() => {
    if (!image) { setBase(null); return; }
    let live = true;
    setLoading(true);
    loadImage(resolveMedia(image, 1200)).then((img) => { if (live) { setBase(img); setLoading(false); } });
    return () => { live = false; };
  }, [image]);

  // main render, throttled to one per frame
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!canvasRef.current) return;
      const r = renderLayers(canvasRef.current, base, layers);
      onRealistic?.(r.realistic);
    });
    return () => cancelAnimationFrame(frame.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, layers]);

  // overlay: print-area guides, outlines, handles for the selected layer
  useEffect(() => {
    const o = overlayRef.current;
    if (!o) return;
    o.width = SIZE; o.height = SIZE;
    const ctx = o.getContext("2d");
    const px = (c) => c.map(([x, y]) => [x * SIZE, y * SIZE]);
    const path = (q) => { ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath(); };
    zones.forEach((z) => {
      if (!z?.corners) return;
      ctx.setLineDash([4, 6]); ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(120,120,120,0.55)";
      path(px(z.corners)); ctx.stroke();
    });
    layers.forEach((l) => {
      if (!l.corners) return;
      const q = px(l.corners);
      const sel = l.id === selectedId;
      ctx.setLineDash(sel ? [10, 8] : [5, 7]); ctx.lineWidth = sel ? 2 : 1;
      ctx.strokeStyle = sel ? "rgba(212,175,55,0.95)" : "rgba(212,175,55,0.35)";
      path(q); ctx.stroke();
      if (!sel) return;
      ctx.setLineDash([]);
      q.forEach(([x, y]) => {
        ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fillStyle = "#d4af37"; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = "#0a0a0d"; ctx.stroke();
      });
    });
  }, [layers, selectedId, zones]);

  const toCanvas = (e) => {
    const r = overlayRef.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE, SIZE / r.width];
  };
  const onDown = (e) => {
    const [x, y, k] = toCanvas(e);
    const sel = layers.find((l) => l.id === selectedId);
    if (sel?.corners) {
      const q = sel.corners.map(([cx, cy]) => [cx * SIZE, cy * SIZE]);
      const hit = q.findIndex(([cx, cy]) => Math.hypot(cx - x, cy - y) < 26 * Math.max(k, 1));
      if (hit >= 0) drag.current = { id: sel.id, type: "corner", i: hit };
    }
    if (!drag.current) {
      // topmost layer under the pointer
      const target = [...layers].reverse().find((l) => l.corners && pointInQuad([x, y], l.corners.map(([cx, cy]) => [cx * SIZE, cy * SIZE])));
      if (!target) return;
      if (target.id !== selectedId) onSelect?.(target.id);
      drag.current = { id: target.id, type: "move", last: [x, y] };
    }
    overlayRef.current.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const l = layers.find((x) => x.id === d.id);
    if (!l) return;
    const [x, y] = toCanvas(e);
    if (d.type === "corner") {
      const fx = Math.min(Math.max(x / SIZE, -0.1), 1.1), fy = Math.min(Math.max(y / SIZE, -0.1), 1.1);
      onCorners?.(d.id, l.corners.map((p, i) => (i === d.i ? [fx, fy] : p)));
    } else {
      const [lx, ly] = d.last;
      d.last = [x, y];
      onCorners?.(d.id, transformQuad(l.corners, { dx: (x - lx) / SIZE, dy: (y - ly) / SIZE }));
    }
  };
  const onUp = () => { drag.current = null; };

  return (
    <div className="relative w-full aspect-square rounded-lg overflow-hidden border border-[#d4af37]/15 bg-white select-none">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-label="Customised product preview" data-testid="mockup-canvas" />
      <canvas ref={overlayRef} className="absolute inset-0 w-full h-full touch-none cursor-move"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
      {loading && <div className="absolute inset-0 flex items-center justify-center bg-black/30"><Loader2 className="animate-spin text-[#d4af37]" /></div>}
    </div>
  );
};

export default MockupCanvas;
