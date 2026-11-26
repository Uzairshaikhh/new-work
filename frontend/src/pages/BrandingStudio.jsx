import { useEffect, useRef, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Upload, Download, X } from "lucide-react";
import ToolShell, { Panel, fieldCls } from "../components/ToolShell";
import ProductPicker from "../components/ProductPicker";
import RequestSubmitForm from "../components/RequestSubmitForm";
import { api, resolveMedia } from "../lib/api";
import { validateImageFile, loadImage, canvasToBlob } from "../lib/customization";

const POSITIONS = {
  center: [0.5, 0.5], "top-left": [0.25, 0.22], "top-right": [0.75, 0.22],
  "bottom-left": [0.25, 0.78], "bottom-right": [0.75, 0.78], "top-center": [0.5, 0.2], "bottom-center": [0.5, 0.8],
};
const TINTS = { original: null, white: "#ffffff", black: "#111111", gold: "#d4af37", silver: "#c0c0c0" };
const METHODS = ["Screen / Pad Printing", "Laser Engraving", "Embossing / Debossing", "UV Printing", "Embroidery", "Not sure — please advise"];
const SIZE = 900;

const BrandingStudio = () => {
  const [params] = useSearchParams();
  const [product, setProduct] = useState(null);
  const [logo, setLogo] = useState(null); // {file, url}
  const [logoErr, setLogoErr] = useState("");
  const [pos, setPos] = useState({ x: 0.5, y: 0.5, preset: "center" });
  const [scale, setScale] = useState(0.3);
  const [tint, setTint] = useState("original");
  const [opacity, setOpacity] = useState(0.95);
  const [method, setMethod] = useState(METHODS[0]);
  const [qty, setQty] = useState(100);
  const [instructions, setInstructions] = useState("");
  const [tainted, setTainted] = useState(false);
  const canvasRef = useRef(null);
  const imgs = useRef({ product: null, logo: null });
  const drag = useRef(false);

  useEffect(() => {
    const id = params.get("product");
    if (id) api.get(`/products/${id}`).then((r) => setProduct(r.data)).catch(() => {});
  }, [params]);

  useEffect(() => {
    let live = true;
    loadImage(product ? resolveMedia(product.image_url, 1000) : null).then((i) => { if (live) { imgs.current.product = i; draw(); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product]);
  useEffect(() => {
    let live = true;
    loadImage(logo?.url).then((i) => { if (live) { imgs.current.logo = i; draw(); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logo]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => draw(), [pos, scale, tint, opacity]);
  useEffect(() => () => logo?.url && URL.revokeObjectURL(logo.url), [logo]);

  function draw() {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    c.width = SIZE; c.height = SIZE;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, SIZE, SIZE);
    const p = imgs.current.product;
    if (p) {
      const s = Math.min(SIZE / p.width, SIZE / p.height);
      ctx.drawImage(p, (SIZE - p.width * s) / 2, (SIZE - p.height * s) / 2, p.width * s, p.height * s);
    } else {
      ctx.fillStyle = "#888"; ctx.font = "28px Outfit, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(product ? "Product image could not be loaded" : "Choose a product to start", SIZE / 2, SIZE / 2);
    }
    const l = imgs.current.logo;
    if (l) {
      const w = SIZE * scale, h = (l.height / l.width) * w;
      let src = l;
      if (TINTS[tint]) {
        // recolour the logo's shape (single-colour print look)
        const off = document.createElement("canvas");
        off.width = l.width; off.height = l.height;
        const o = off.getContext("2d");
        o.drawImage(l, 0, 0);
        o.globalCompositeOperation = "source-in";
        o.fillStyle = TINTS[tint]; o.fillRect(0, 0, l.width, l.height);
        src = off;
      }
      ctx.globalAlpha = opacity;
      ctx.drawImage(src, pos.x * SIZE - w / 2, pos.y * SIZE - h / 2, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(0, SIZE - 40, SIZE, 40);
    ctx.fillStyle = "#ffffff"; ctx.font = "600 18px Outfit, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("MOCKUP PREVIEW — not a final production proof · Amazing Groups", SIZE / 2, SIZE - 14);
    try { ctx.getImageData(0, 0, 1, 1); setTainted(false); } catch { setTainted(true); }
  }

  const onLogo = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const err = validateImageFile(f);
    setLogoErr(err);
    if (err) return;
    setLogo({ file: f, url: URL.createObjectURL(f) });
  };

  const pointer = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    const pt = e.touches?.[0] || e;
    return { x: Math.min(1, Math.max(0, (pt.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (pt.clientY - r.top) / r.height)) };
  };
  const onDown = (e) => { if (!logo) return; drag.current = true; setPos({ ...pointer(e), preset: "custom" }); };
  const onMove = (e) => { if (drag.current) { e.preventDefault?.(); setPos({ ...pointer(e), preset: "custom" }); } };
  const onUp = () => { drag.current = false; };

  const download = async () => {
    const blob = await canvasToBlob(canvasRef.current);
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mockup-${(product?.name || "product").replace(/\W+/g, "-").toLowerCase()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const buildPayload = () => ({
    request_type: "branding",
    product_ids: product ? [product.id] : [],
    quantity: Number(qty) || null,
    branding_instructions: `${method}. ${instructions}`.trim(),
    branding: { position: pos.preset, x: pos.x.toFixed(3), y: pos.y.toFixed(3), size_percent: Math.round(scale * 100), colour: tint, method },
  });
  const getFiles = async () => {
    const out = {};
    if (logo?.file) out.logo = logo.file;
    if (product && logo && !tainted) out.mockup = await canvasToBlob(canvasRef.current, "image/jpeg", 0.88);
    return out;
  };

  return (
    <ToolShell feature="branding" badge="Branding Studio" title="Preview Your Logo on Our Products"
      subtitle="Upload your logo, position it on a product, and send it to us. Previews are mockups to help discuss placement — our team will share a production proof.">
      <div className="grid lg:grid-cols-[1.1fr_1fr] gap-6">
        <div className="space-y-6">
          <Panel title="Preview (drag the logo to move it)">
            <canvas
              ref={canvasRef}
              onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
              onTouchStart={onDown} onTouchMove={onMove} onTouchEnd={onUp}
              className={`w-full h-auto rounded-lg border border-[#d4af37]/15 touch-none ${logo ? "cursor-move" : ""}`}
              aria-label="Branding mockup preview"
            />
            <div className="flex flex-wrap gap-3 mt-4">
              <button type="button" onClick={download} disabled={!product || tainted} className="btn-ghost-gold !py-2 !px-4 !text-xs disabled:opacity-40">
                <Download size={13} /> Download mockup
              </button>
              {tainted && <span className="text-[11px] text-gray-500 self-center">This product image can't be exported; you can still submit your request.</span>}
            </div>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="1. Product">
            {product ? (
              <div className="flex items-center gap-3">
                <img src={resolveMedia(product.image_url, 200)} alt="" className="w-14 h-14 rounded-lg object-cover" />
                <div className="flex-1 min-w-0">
                  <Link to={`/product/${product.id}`} className="text-sm text-white hover:text-amber-brand line-clamp-2">{product.name}</Link>
                  <div className="text-[11px] text-gray-500">MOQ {product.moq || 1}</div>
                </div>
                <button type="button" onClick={() => setProduct(null)} className="text-gray-500 hover:text-white" aria-label="Change product"><X size={16} /></button>
              </div>
            ) : (
              <ProductPicker selectedIds={[]} onPick={setProduct} max={1} />
            )}
          </Panel>
          <Panel title="2. Logo & placement">
            <div className="space-y-4">
              <div>
                <label className="btn-ghost-gold !py-2 !px-4 !text-xs cursor-pointer inline-flex">
                  <Upload size={13} /> {logo ? "Change logo" : "Upload logo (PNG/JPG/WEBP)"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onLogo} className="hidden" />
                </label>
                <p className="text-[11px] text-gray-500 mt-1.5">Tip: a PNG with a transparent background looks best. Max 5 MB.</p>
                {logoErr && <p className="text-xs text-red-400 mt-1">{logoErr}</p>}
              </div>
              <div>
                <label className="eyebrow block mb-1.5">Position</label>
                <select value={pos.preset} onChange={(e) => { const v = e.target.value; if (POSITIONS[v]) setPos({ x: POSITIONS[v][0], y: POSITIONS[v][1], preset: v }); }} className={fieldCls}>
                  {Object.keys(POSITIONS).map((k) => <option key={k} value={k}>{k.replace("-", " ")}</option>)}
                  {pos.preset === "custom" && <option value="custom">custom (dragged)</option>}
                </select>
              </div>
              <div>
                <label className="eyebrow block mb-1.5">Logo size: {Math.round(scale * 100)}% of width</label>
                <input type="range" min={0.08} max={0.7} step={0.01} value={scale} onChange={(e) => setScale(Number(e.target.value))} className="w-full accent-[#d4af37]" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="eyebrow block mb-1.5">Logo colour</label>
                  <select value={tint} onChange={(e) => setTint(e.target.value)} className={fieldCls}>
                    {Object.keys(TINTS).map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
                <div>
                  <label className="eyebrow block mb-1.5">Opacity</label>
                  <input type="range" min={0.3} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="w-full accent-[#d4af37] mt-3" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="eyebrow block mb-1.5">Branding method</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value)} className={fieldCls}>
                    {METHODS.map((m) => <option key={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="eyebrow block mb-1.5">Quantity</label>
                  <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className={fieldCls} />
                </div>
              </div>
              {product && Number(qty) < (product.moq || 1) && <p className="text-[11px] text-amber-400">Minimum order for this product is {product.moq} pieces.</p>}
              <div>
                <label className="eyebrow block mb-1.5">Branding instructions</label>
                <textarea rows={2} maxLength={1500} value={instructions} onChange={(e) => setInstructions(e.target.value)} className={`${fieldCls} resize-none`} placeholder="e.g. logo on both sides, Pantone 286C, add employee names" />
              </div>
            </div>
          </Panel>
          <Panel title="3. Send to our team">
            <RequestSubmitForm buildPayload={buildPayload} getFiles={getFiles} disabled={!product} submitLabel="Submit Branding Request" />
            {!product && <p className="text-xs text-gray-500 mt-2 text-center">Choose a product first.</p>}
          </Panel>
        </div>
      </div>
    </ToolShell>
  );
};

export default BrandingStudio;
