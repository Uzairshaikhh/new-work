import { useEffect, useRef, useState } from "react";
import { Trash2, Upload, Minus, Plus, Info } from "lucide-react";
import ToolShell, { Panel, fieldCls } from "../components/ToolShell";
import ProductPicker from "../components/ProductPicker";
import RequestSubmitForm from "../components/RequestSubmitForm";
import { resolveMedia } from "../lib/api";
import { validateImageFile, loadImage, canvasToBlob } from "../lib/customization";
import { renderMockup, SIZE } from "../lib/mockup";

const PACKAGING = ["Premium Black Box", "Kraft Eco Box", "Wooden Box", "Gift Bag", "Tin Box", "Custom (describe in notes)"];
const BOX_COLOURS = { "Premium Black Box": "#141418", "Kraft Eco Box": "#b08a5a", "Wooden Box": "#7a5232", "Gift Bag": "#1d2a4a", "Tin Box": "#9aa0a6", "Custom (describe in notes)": "#202028" };
const MAX_ITEMS = 8;
// how a logo is usually finished on each packaging type
const LID_FINISH = { "Premium Black Box": "foil_gold", "Kraft Eco Box": "engrave_dark", "Wooden Box": "engrave_dark", "Gift Bag": "foil_silver", "Tin Box": "engrave_light", "Custom (describe in notes)": "print" };
const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
};
const priceNum = (p) => { const m = String(p || "").match(/(\d[\d,]*(?:\.\d+)?)/); return m ? parseFloat(m[1].replace(/,/g, "")) : null; };

const GiftBoxDesigner = () => {
  const [items, setItems] = useState([]); // {product, qty}
  const [packaging, setPackaging] = useState(PACKAGING[0]);
  const [message, setMessage] = useState("");
  const [boxes, setBoxes] = useState(100);
  const [budget, setBudget] = useState("");
  const [occasion, setOccasion] = useState("");
  const [colours, setColours] = useState("");
  const [logo, setLogo] = useState(null); // {file, url}
  const [logoErr, setLogoErr] = useState("");
  const [previewOk, setPreviewOk] = useState(true);
  const canvasRef = useRef(null);

  const toggle = (p) =>
    setItems((cur) => (cur.some((i) => i.product.id === p.id) ? cur.filter((i) => i.product.id !== p.id) : cur.length >= MAX_ITEMS ? cur : [...cur, { product: p, qty: 1 }]));
  const setQty = (id, d) => setItems((cur) => cur.map((i) => (i.product.id === id ? { ...i, qty: Math.max(1, Math.min(20, i.qty + d)) } : i)));

  const onLogo = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const err = validateImageFile(f);
    setLogoErr(err);
    if (err) return;
    if (logo?.url) URL.revokeObjectURL(logo.url);
    setLogo({ file: f, url: URL.createObjectURL(f) });
  };
  useEffect(() => () => logo?.url && URL.revokeObjectURL(logo.url), [logo]);

  // Browser-side preview: the box lid with the customer's logo finished to suit the packaging,
  // beside the REAL catalogue photos of what goes inside (not AI-generated).
  useEffect(() => {
    let cancelled = false;
    const draw = async () => {
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      const W = 1200, H = 900;
      c.width = W; c.height = H;
      ctx.fillStyle = "#0a0a0d"; ctx.fillRect(0, 0, W, H);

      // ---- lid (left) ----
      const lid = document.createElement("canvas");
      lid.width = SIZE; lid.height = SIZE;
      const lc = lid.getContext("2d");
      const boxColor = BOX_COLOURS[packaging] || "#141418";
      const grad = lc.createLinearGradient(0, 0, SIZE, SIZE);
      grad.addColorStop(0, shade(boxColor, 1.25)); grad.addColorStop(0.55, boxColor); grad.addColorStop(1, shade(boxColor, 0.7));
      lc.fillStyle = grad; lc.fillRect(0, 0, SIZE, SIZE);
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // fixed texture, no flicker
      for (let k = 0; k < 2500; k++) { // subtle paper / wood texture
        lc.fillStyle = `rgba(255,255,255,${rnd() * 0.035})`;
        lc.fillRect(rnd() * SIZE, rnd() * SIZE, 2, 2);
      }
      lc.strokeStyle = "rgba(212,175,55,0.55)"; lc.lineWidth = 6; lc.strokeRect(40, 40, SIZE - 80, SIZE - 80);
      const lidOut = document.createElement("canvas");
      if (logo?.url) {
        const li = await loadImage(logo.url);
        if (cancelled) return;
        if (li) {
          const aspect = li.width / li.height, w = 0.62, h = Math.min(0.42, w / aspect);
          renderMockup(lidOut, { base: lid, logo: li, corners: [[0.5 - w / 2, 0.42 - h / 2], [0.5 + w / 2, 0.42 - h / 2], [0.5 + w / 2, 0.42 + h / 2], [0.5 - w / 2, 0.42 + h / 2]], effect: LID_FINISH[packaging] || "foil_gold" });
        }
      }
      const lidSrc = lidOut.width > 0 ? lidOut : lid;
      const lx = 50, ly = 130, ls = 500;
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 14;
      ctx.drawImage(lidSrc, lx, ly, ls, ls); ctx.restore();
      if (!logo?.url) {
        ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.font = "22px Outfit, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("Upload your logo to see it on the lid", lx + ls / 2, ly + ls / 2);
      }
      ctx.fillStyle = "#d4af37"; ctx.font = "600 22px Outfit, sans-serif"; ctx.textAlign = "left";
      ctx.fillText(`${packaging.toUpperCase()} — LID`, lx, ly - 22);
      if (message.trim()) {
        ctx.fillStyle = "#f5efe0"; ctx.fillRect(lx, ly + ls + 30, ls, 74);
        ctx.fillStyle = "#2a2418"; ctx.font = "italic 22px Georgia, serif"; ctx.textAlign = "center";
        ctx.fillText(`“${message.trim().slice(0, 60)}”`, lx + ls / 2, ly + ls + 75);
      }

      // ---- contents (right) ----
      const gx = 610, gy = 130, gw = 540, gh = 600;
      ctx.fillStyle = "#d4af37"; ctx.font = "600 22px Outfit, sans-serif"; ctx.textAlign = "left";
      ctx.fillText("INSIDE THE BOX", gx, gy - 22);
      const n = items.length;
      if (n === 0) {
        ctx.strokeStyle = "rgba(212,175,55,0.3)"; ctx.setLineDash([10, 8]); ctx.strokeRect(gx, gy, gw, gh); ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255,255,255,0.45)"; ctx.font = "24px Outfit, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("Add products to fill your box", gx + gw / 2, gy + gh / 2);
      } else {
        const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
        const rows = Math.ceil(n / cols), pad = 16;
        const cw = (gw - pad * (cols - 1)) / cols, ch = Math.min(cw * 1.18, (gh - pad * (rows - 1)) / rows);
        const imgs = await Promise.all(items.map((i) => loadImage(resolveMedia(i.product.image_url, 500))));
        if (cancelled) return;
        imgs.forEach((img, k) => {
          const x = gx + (k % cols) * (cw + pad), y = gy + Math.floor(k / cols) * (ch + pad);
          ctx.fillStyle = "#ffffff"; ctx.fillRect(x, y, cw, ch - 40);
          if (img) {
            const sc = Math.max(cw / img.width, (ch - 40) / img.height); // fill the tile
            ctx.save(); ctx.beginPath(); ctx.rect(x, y, cw, ch - 40); ctx.clip();
            ctx.drawImage(img, x + (cw - img.width * sc) / 2, y + (ch - 40 - img.height * sc) / 2, img.width * sc, img.height * sc);
            ctx.restore();
          }
          ctx.fillStyle = "#15151a"; ctx.fillRect(x, y + ch - 40, cw, 40);
          ctx.fillStyle = "#ffffff"; ctx.font = "17px Outfit, sans-serif"; ctx.textAlign = "left";
          const label = `${items[k].qty > 1 ? items[k].qty + " × " : ""}${items[k].product.name}`;
          ctx.fillText(label.length > 34 ? label.slice(0, 33) + "…" : label, x + 10, y + ch - 14);
        });
      }
      ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.font = "16px Outfit, sans-serif"; ctx.textAlign = "right";
      ctx.fillText("Preview using catalogue photos — final packaging and print are confirmed with a proof", W - 20, H - 14);
      try { ctx.getImageData(0, 0, 1, 1); setPreviewOk(true); } catch { setPreviewOk(false); }
    };
    draw();
    return () => { cancelled = true; };
  }, [items, packaging, message, logo]);

  const unitPrices = items.map((i) => priceNum(i.product.price));
  const allPriced = items.length > 0 && unitPrices.every((p) => p);
  const perBox = allPriced ? items.reduce((s, i, k) => s + unitPrices[k] * i.qty, 0) : null;
  const moqIssues = items.filter((i) => (i.product.moq || 1) > boxes * i.qty);

  const buildPayload = () => ({
    request_type: "gift_box",
    gift_box_items: items.map((i) => ({ product_id: i.product.id, qty: i.qty })),
    product_ids: items.map((i) => i.product.id),
    quantity: Number(boxes) || null,
    recipients: Number(boxes) || null,
    budget_per_person: budget ? Number(budget) : null,
    packaging,
    gift_message: message,
    occasion,
    colours,
  });

  const getFiles = async () => {
    const out = {};
    if (logo?.file) out.logo = logo.file;
    if (previewOk && canvasRef.current && items.length) out.mockup = await canvasToBlob(canvasRef.current, "image/jpeg", 0.85);
    return out;
  };

  return (
    <ToolShell
      feature="giftbox"
      badge="Gift Box Designer"
      title="Design Your Custom Gift Box"
      subtitle="Pick real products from our catalogue, choose packaging, and see your logo finished on the box lid (foil, print or engraving). Then send it to us for a quotation."
    >
      <div className="grid lg:grid-cols-[1fr_1.1fr] gap-6">
        <div className="space-y-6">
          <Panel title={`1. Choose products (${items.length}/${MAX_ITEMS})`}>
            <ProductPicker selectedIds={items.map((i) => i.product.id)} onPick={toggle} max={MAX_ITEMS} />
          </Panel>
          <Panel title="2. Packaging, message & logo">
            <div className="space-y-4">
              <div>
                <label className="eyebrow block mb-1.5">Packaging</label>
                <select value={packaging} onChange={(e) => setPackaging(e.target.value)} className={fieldCls}>
                  {PACKAGING.map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="eyebrow block mb-1.5">Personalised message (optional)</label>
                <input maxLength={90} value={message} onChange={(e) => setMessage(e.target.value)} className={fieldCls} placeholder="e.g. Happy Diwali from Team Acme" />
              </div>
              <div>
                <label className="eyebrow block mb-1.5">Company logo (PNG / JPG / WEBP, max 5 MB)</label>
                <label className="btn-ghost-gold !py-2 !px-4 !text-xs cursor-pointer inline-flex">
                  <Upload size={13} /> {logo ? "Change logo" : "Upload logo"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onLogo} className="hidden" />
                </label>
                {logo && <button type="button" onClick={() => setLogo(null)} className="ml-3 text-xs text-gray-500 hover:text-red-400">Remove</button>}
                {logoErr && <p className="text-xs text-red-400 mt-1">{logoErr}</p>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="eyebrow block mb-1.5">Number of boxes</label>
                  <input type="number" min={1} max={1000000} value={boxes} onChange={(e) => setBoxes(Math.max(1, Number(e.target.value) || 1))} className={fieldCls} />
                </div>
                <div>
                  <label className="eyebrow block mb-1.5">Budget per box (₹)</label>
                  <input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} className={fieldCls} placeholder="optional" />
                </div>
                <div>
                  <label className="eyebrow block mb-1.5">Occasion</label>
                  <input maxLength={120} value={occasion} onChange={(e) => setOccasion(e.target.value)} className={fieldCls} placeholder="e.g. Diwali" />
                </div>
                <div>
                  <label className="eyebrow block mb-1.5">Preferred colours</label>
                  <input maxLength={300} value={colours} onChange={(e) => setColours(e.target.value)} className={fieldCls} placeholder="e.g. black & gold" />
                </div>
              </div>
            </div>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Preview">
            <canvas ref={canvasRef} className="w-full h-auto rounded-lg border border-[#d4af37]/15" aria-label="Gift box preview" />
            {items.length > 0 && (
              <ul className="mt-4 space-y-2">
                {items.map((i) => (
                  <li key={i.product.id} className="flex items-center gap-3 text-sm">
                    <span className="flex-1 text-white/85 line-clamp-1">{i.product.name}</span>
                    <span className="text-[10px] text-gray-500">MOQ {i.product.moq || 1}</span>
                    <button type="button" onClick={() => setQty(i.product.id, -1)} className="w-6 h-6 rounded border border-[#d4af37]/25 text-white/70 flex items-center justify-center"><Minus size={11} /></button>
                    <span className="w-5 text-center text-white">{i.qty}</span>
                    <button type="button" onClick={() => setQty(i.product.id, 1)} className="w-6 h-6 rounded border border-[#d4af37]/25 text-white/70 flex items-center justify-center"><Plus size={11} /></button>
                    <button type="button" onClick={() => toggle(i.product)} className="text-gray-500 hover:text-red-400" aria-label="Remove"><Trash2 size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 p-3 rounded-lg bg-[#0e0e13] border border-[#d4af37]/10 text-sm">
              {items.length === 0 ? (
                <span className="text-gray-500">Add products to estimate cost.</span>
              ) : allPriced ? (
                <>
                  <div className="flex justify-between text-white/80"><span>Indicative price per box</span><span className="text-amber-brand font-semibold">₹{perBox.toLocaleString("en-IN")}</span></div>
                  <div className="flex justify-between text-white/80 mt-1"><span>× {boxes} boxes</span><span className="text-amber-brand font-semibold">₹{(perBox * boxes).toLocaleString("en-IN")}</span></div>
                  <p className="text-[11px] text-gray-500 mt-1">From listed prices; packaging & branding are quoted separately.</p>
                </>
              ) : (
                <span className="text-gray-400 flex items-start gap-2"><Info size={14} className="mt-0.5 flex-shrink-0 text-amber-brand" />Prices for some of these products are given on request — our team will send an exact quotation{budget ? ` within your ₹${budget} per box budget where possible` : ""}.</span>
              )}
              {moqIssues.length > 0 && (
                <p className="text-[11px] text-amber-400 mt-2">Below minimum order: {moqIssues.map((i) => `${i.product.name} (MOQ ${i.product.moq})`).join(", ")}</p>
              )}
            </div>
            {!previewOk && <p className="text-[11px] text-gray-500 mt-2">Some images can't be included in the saved preview; your product selection is still sent.</p>}
          </Panel>
          <Panel title="3. Send for quotation">
            <RequestSubmitForm buildPayload={buildPayload} getFiles={getFiles} disabled={items.length === 0} submitLabel="Submit Gift Box Request" />
            {items.length === 0 && <p className="text-xs text-gray-500 mt-2 text-center">Add at least one product first.</p>}
          </Panel>
        </div>
      </div>
    </ToolShell>
  );
};

export default GiftBoxDesigner;
