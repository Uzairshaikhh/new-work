import { useEffect, useRef, useState } from "react";
import { api, resolveMedia } from "../../lib/api";
import { toast } from "sonner";
import { Loader2, Wand2, Copy, Save, Check, Trash2, Search, Upload, Download, ImageUp } from "lucide-react";
import { loadImage, canvasToBlob } from "../../lib/customization";

const inputCls = "w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-2.5 text-white text-sm font-light";
const card = "bg-[#0e0e0e] border border-[#D4AF37]/15 p-6";

const ProductSearch = ({ onPick, label = "Product" }) => {
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); return; }
    const t = setTimeout(() => api.get("/products/page", { params: { q, limit: 8 } }).then((r) => setItems(r.data.items)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="relative">
      <label className="eyebrow block mb-2">{label}</label>
      <Search size={13} className="absolute left-3 top-[42px] text-neutral-500" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search…" className={`${inputCls} pl-9`} />
      {items.length > 0 && (
        <div className="absolute z-10 left-0 right-0 bg-[#0a0a0a] border border-[#D4AF37]/30 max-h-64 overflow-y-auto">
          {items.map((p) => (
            <button key={p.id} type="button" onClick={() => { onPick(p); setQ(""); setItems([]); }} className="w-full flex items-center gap-2 p-2 hover:bg-[#D4AF37]/10 text-left">
              <img src={resolveMedia(p.image_url, 80)} alt="" className="w-8 h-8 object-cover" /><span className="text-sm text-neutral-200 line-clamp-1">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------- Marketing ----------------
const CHANNELS = [
  ["instagram", "Instagram caption"], ["facebook", "Facebook post"], ["whatsapp", "WhatsApp message"], ["email", "Email draft"],
  ["festival_campaign", "Festival campaign"], ["product_description", "Product description"], ["highlights", "Product highlights"],
  ["seo_title", "SEO title"], ["meta_description", "Meta description"],
];
const Marketing = () => {
  const [product, setProduct] = useState(null);
  const [form, setForm] = useState({ channel: "instagram", occasion: "", tone: "professional", language: "en", use_ai: true });
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState([]);
  const loadDrafts = () => api.get("/admin/ai/marketing/drafts").then((r) => setDrafts(r.data)).catch(() => {});
  useEffect(() => { loadDrafts(); }, []);

  const generate = async () => {
    setBusy(true);
    try { const { data } = await api.post("/admin/ai/marketing", { ...form, product_id: product?.id || "" }); setOut(data); }
    catch (e) { toast.error(e?.response?.status === 503 ? "AI Marketing is switched off in the AI Control Centre" : "Could not generate"); }
    finally { setBusy(false); }
  };
  const saveDraft = async (status) => {
    try {
      await api.post("/admin/ai/marketing/drafts", { channel: form.channel, title: `${CHANNELS.find((c) => c[0] === form.channel)[1]}${product ? ` — ${product.name}` : ""}`, content: out.content, product_id: product?.id || "", method: out.method, status });
      toast.success(status === "approved" ? "Saved as approved" : "Saved as draft"); loadDrafts();
    } catch { toast.error("Could not save"); }
  };

  return (
    <div className="grid xl:grid-cols-2 gap-6">
      <div className={`${card} space-y-4`}>
        <ProductSearch onPick={setProduct} label="Product (optional)" />
        {product && <div className="text-xs text-neutral-400">Selected: <span className="text-white">{product.name}</span> <button onClick={() => setProduct(null)} className="text-neutral-500 ml-2">clear</button></div>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className="eyebrow block mb-2">Type</label><select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} className={inputCls}>{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className="eyebrow block mb-2">Occasion</label><input value={form.occasion} maxLength={60} onChange={(e) => setForm({ ...form, occasion: e.target.value })} placeholder="e.g. Diwali" className={inputCls} /></div>
          <div><label className="eyebrow block mb-2">Tone</label><select value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })} className={inputCls}>{["professional", "friendly", "premium", "festive"].map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label className="eyebrow block mb-2">Language (AI only)</label><select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} className={inputCls}><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option></select></div>
        </div>
        <label className="flex items-center gap-2 text-xs text-neutral-400"><input type="checkbox" checked={form.use_ai} onChange={(e) => setForm({ ...form, use_ai: e.target.checked })} className="accent-[#D4AF37]" /> Use Gemini if available (otherwise a template is used)</label>
        <button onClick={generate} disabled={busy} className="btn-gold">{busy ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />} Generate</button>
        {out && (
          <div className="space-y-2">
            <textarea rows={10} value={out.content} onChange={(e) => setOut({ ...out, content: e.target.value })} className={inputCls} />
            <p className="text-[11px] text-neutral-500">{out.note}</p>
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => { navigator.clipboard?.writeText(out.content); toast.success("Copied"); }} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><Copy size={12} /> Copy</button>
              <button onClick={() => saveDraft("draft")} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><Save size={12} /> Save draft</button>
              <button onClick={() => saveDraft("approved")} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><Check size={12} /> Approve & save</button>
            </div>
            <p className="text-[11px] text-neutral-600">Nothing is published automatically — copy approved text to your channels yourself.</p>
          </div>
        )}
      </div>
      <div className={card}>
        <div className="eyebrow mb-4">Saved drafts ({drafts.length})</div>
        {drafts.length === 0 ? <p className="text-sm text-neutral-500">No drafts yet.</p> : (
          <div className="space-y-3 max-h-[640px] overflow-y-auto">
            {drafts.map((d) => (
              <div key={d.id} className="border border-[#D4AF37]/10 p-3">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="text-sm text-white line-clamp-1">{d.title}</div>
                  <span className={`text-[9px] uppercase px-2 py-0.5 rounded-full border ${d.status === "approved" ? "border-emerald-600 text-emerald-300" : "border-neutral-600 text-neutral-400"}`}>{d.status}</span>
                </div>
                <p className="text-xs text-neutral-400 whitespace-pre-line line-clamp-4">{d.content}</p>
                <div className="flex gap-3 mt-2 text-[10px]">
                  <button onClick={() => { navigator.clipboard?.writeText(d.content); toast.success("Copied"); }} className="text-[#D4AF37]">Copy</button>
                  {d.status !== "approved" && <button onClick={() => api.patch(`/admin/ai/marketing/drafts/${d.id}`, { ...d, status: "approved" }).then(loadDrafts)} className="text-emerald-400">Approve</button>}
                  <button onClick={() => window.confirm("Delete draft?") && api.delete(`/admin/ai/marketing/drafts/${d.id}`).then(loadDrafts)} className="text-red-400"><Trash2 size={11} className="inline" /> Delete</button>
                  <span className="text-neutral-600 ml-auto">{d.method}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------- Insights ----------------
const Insights = () => {
  const [questions, setQuestions] = useState([]);
  const [q, setQ] = useState("");
  const [ans, setAns] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/admin/ai/insights").then((r) => setQuestions(r.data.questions)).catch(() => {}); }, []);
  const ask = async (text) => {
    const question = (text ?? q).trim();
    if (!question) return;
    setQ(question); setBusy(true);
    try { const { data } = await api.post("/admin/ai/insights", { question }); setAns(data); }
    catch (e) { toast.error(e?.response?.status === 503 ? "AI Analytics is switched off in the AI Control Centre" : "Could not answer"); }
    finally { setBusy(false); }
  };
  const cols = ans?.table?.length ? Object.keys(ans.table.reduce((a, r) => ({ ...a, ...r }), {})) : [];
  return (
    <div className={`${card} space-y-5`}>
      <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Ask about your business data…" className={inputCls} />
        <button className="btn-gold !px-5" disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : "Ask"}</button>
      </form>
      <div className="flex flex-wrap gap-2">
        {questions.map((x) => <button key={x} onClick={() => ask(x)} className="px-3 py-1.5 rounded-full text-xs border border-[#D4AF37]/25 text-neutral-300 hover:text-white">{x}</button>)}
      </div>
      {ans && (
        <div>
          <p className="text-neutral-200 mb-3">{ans.answer}</p>
          {cols.length > 0 && (
            <table className="w-full text-sm border border-[#D4AF37]/15">
              <thead className="bg-[#0a0a0a] text-[10px] uppercase text-neutral-500"><tr>{cols.map((c) => <th key={c} className="text-left px-3 py-2">{c}</th>)}</tr></thead>
              <tbody>{ans.table.map((r, i) => <tr key={i} className="border-t border-[#D4AF37]/10">{cols.map((c) => <td key={c} className="px-3 py-2 text-neutral-300">{r[c] ?? ""}</td>)}</tr>)}</tbody>
            </table>
          )}
          <p className="text-[10px] text-neutral-600 mt-2">Method: {ans.method} — figures come straight from your database; nothing is estimated.</p>
        </div>
      )}
    </div>
  );
};

// ---------------- Photo studio (browser canvas) ----------------
const ASPECTS = { original: null, "1:1": 1, "4:3": 4 / 3, "3:4": 3 / 4, "16:9": 16 / 9 };
const PhotoStudio = () => {
  const [src, setSrc] = useState(null); // {img, name, product?, bytes?}
  const [opts, setOpts] = useState({ aspect: "1:1", size: 1200, bg: "#ffffff", pad: 4, whiten: false, format: "image/jpeg", quality: 0.85 });
  const [outInfo, setOutInfo] = useState(null);
  const [checks, setChecks] = useState([]);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef(null);

  const fromFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Choose an image file");
    const url = URL.createObjectURL(f);
    const img = await loadImage(url);
    if (!img) return toast.error("Could not read image");
    setSrc({ img, name: f.name.replace(/\.\w+$/, ""), bytes: f.size });
  };
  const fromProduct = async (p) => {
    const img = await loadImage(resolveMedia(p.image_url, 2000));
    if (!img) return toast.error("Could not load that product image (it may block editing)");
    setSrc({ img, name: p.name.replace(/\W+/g, "-").toLowerCase(), product: p });
  };

  useEffect(() => {
    if (!src || !canvasRef.current) return;
    const { img } = src;
    const c = canvasRef.current;
    const ratio = ASPECTS[opts.aspect] || img.width / img.height;
    const W = Number(opts.size) || 1200, H = Math.round(W / ratio);
    c.width = W; c.height = H;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, W, H);
    const pad = (Math.min(W, H) * opts.pad) / 100;
    const s = Math.min((W - 2 * pad) / img.width, (H - 2 * pad) / img.height);
    ctx.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
    const list = [];
    try {
      const data = ctx.getImageData(0, 0, W, H);
      const px = data.data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (opts.whiten && px[i] > 225 && px[i + 1] > 225 && px[i + 2] > 225) { px[i] = px[i + 1] = px[i + 2] = 255; }
        sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
      }
      if (opts.whiten) ctx.putImageData(data, 0, 0);
      const bright = sum / (px.length / 4);
      if (bright < 70) list.push("Image looks quite dark.");
      if (bright > 245) list.push("Image looks washed out / mostly white.");
    } catch { list.push("This image can't be edited pixel-by-pixel (host blocks it); export may fail."); }
    if (Math.min(img.width, img.height) < 800) list.push(`Source is small (${img.width}×${img.height}px) — may look blurry when enlarged.`);
    if (Math.abs(img.width / img.height - 1) > 0.25 && opts.aspect === "original") list.push("Not square — product grids look best with 1:1.");
    setChecks(list);
    canvasToBlob(c, opts.format, opts.quality).then((b) => setOutInfo(b ? { kb: Math.round(b.size / 1024), w: W, h: H } : null));
  }, [src, opts]);

  const ext = { "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" }[opts.format];
  const download = async () => {
    const b = await canvasToBlob(canvasRef.current, opts.format, opts.quality);
    if (!b) return toast.error("Export blocked for this image");
    const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `${src.name}-edited.${ext}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const uploadNew = async (replace) => {
    const b = await canvasToBlob(canvasRef.current, opts.format, opts.quality);
    if (!b) return toast.error("Export blocked for this image");
    if (replace && !window.confirm(`Replace the main image of “${src.product.name}”? The old image is kept in its gallery.`)) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append("file", b, `${src.name}.${ext}`);
      const { data } = await api.post("/admin/upload", fd, { headers: { "Content-Type": "multipart/form-data" } });
      if (replace) {
        const { data: p } = await api.get(`/products/${src.product.id}?include_inactive=true`);
        const images = [p.image_url, ...(p.images || [])].filter((x, i, arr) => x && arr.indexOf(x) === i);
        await api.put(`/admin/products/${p.id}`, { ...p, image_url: data.url, images });
        toast.success("Product image replaced (old one kept in gallery)");
      } else {
        await navigator.clipboard?.writeText(data.url);
        toast.success("Uploaded — URL copied to clipboard");
      }
    } catch (e) { toast.error(e?.response?.data?.detail || "Upload failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid xl:grid-cols-[360px_1fr] gap-6">
      <div className={`${card} space-y-4`}>
        <label className="btn-ghost-gold !py-2 !px-4 !text-xs cursor-pointer inline-flex"><Upload size={13} /> Open image file<input type="file" accept="image/*" onChange={fromFile} className="hidden" /></label>
        <ProductSearch onPick={fromProduct} label="…or edit a product image" />
        <div className="grid grid-cols-2 gap-3">
          <div><label className="eyebrow block mb-2">Crop</label><select value={opts.aspect} onChange={(e) => setOpts({ ...opts, aspect: e.target.value })} className={inputCls}>{Object.keys(ASPECTS).map((a) => <option key={a}>{a}</option>)}</select></div>
          <div><label className="eyebrow block mb-2">Width (px)</label><select value={opts.size} onChange={(e) => setOpts({ ...opts, size: Number(e.target.value) })} className={inputCls}>{[600, 800, 1000, 1200, 1600, 2000].map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label className="eyebrow block mb-2">Background</label><input type="color" value={opts.bg} onChange={(e) => setOpts({ ...opts, bg: e.target.value })} className="w-full h-10 bg-transparent" /></div>
          <div><label className="eyebrow block mb-2">Padding {opts.pad}%</label><input type="range" min={0} max={20} value={opts.pad} onChange={(e) => setOpts({ ...opts, pad: Number(e.target.value) })} className="w-full accent-[#D4AF37] mt-3" /></div>
          <div><label className="eyebrow block mb-2">Format</label><select value={opts.format} onChange={(e) => setOpts({ ...opts, format: e.target.value })} className={inputCls}><option value="image/jpeg">JPG</option><option value="image/webp">WEBP</option><option value="image/png">PNG</option></select></div>
          <div><label className="eyebrow block mb-2">Quality {Math.round(opts.quality * 100)}</label><input type="range" min={0.4} max={1} step={0.05} value={opts.quality} onChange={(e) => setOpts({ ...opts, quality: Number(e.target.value) })} className="w-full accent-[#D4AF37] mt-3" /></div>
        </div>
        <label className="flex items-start gap-2 text-xs text-neutral-400"><input type="checkbox" checked={opts.whiten} onChange={(e) => setOpts({ ...opts, whiten: e.target.checked })} className="mt-0.5 accent-[#D4AF37]" /> Clean light background to pure white (works on near-white backgrounds only — this is not AI background removal)</label>
        <p className="text-[11px] text-neutral-600">Runs entirely in your browser. AI background removal isn't included: free models are too heavy for the current server and the browser-based ones carry licence restrictions.</p>
      </div>
      <div className={card}>
        {!src ? <p className="text-sm text-neutral-500 py-20 text-center">Open an image to start.</p> : (
          <>
            <canvas ref={canvasRef} className="max-w-full max-h-[520px] mx-auto block border border-[#D4AF37]/15" />
            <div className="text-xs text-neutral-400 mt-3">Original {src.img.width}×{src.img.height}px{src.bytes ? ` · ${Math.round(src.bytes / 1024)} KB` : ""} → Output {outInfo ? `${outInfo.w}×${outInfo.h}px · ~${outInfo.kb} KB` : "—"}</div>
            {checks.length > 0 ? <ul className="text-xs text-amber-400 mt-2 list-disc pl-5">{checks.map((c) => <li key={c}>{c}</li>)}</ul> : <p className="text-xs text-emerald-400 mt-2">Quality checks passed.</p>}
            <div className="flex flex-wrap gap-2 mt-4">
              <button onClick={download} className="btn-ghost-gold !py-2 !px-4 !text-[10px]"><Download size={12} /> Download</button>
              <button onClick={() => uploadNew(false)} disabled={busy} className="btn-ghost-gold !py-2 !px-4 !text-[10px]"><ImageUp size={12} /> Upload & copy URL</button>
              {src.product && <button onClick={() => uploadNew(true)} disabled={busy} className="btn-gold !py-2 !px-4 !text-[10px]">Replace product image…</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const TABS = [["marketing", "Marketing Generator"], ["insights", "Business Insights"], ["photo", "Photo Studio"]];

const AdminAITools = () => {
  const [tab, setTab] = useState("marketing");
  return (
    <div className="p-10 lg:p-14" data-testid="admin-ai-tools">
      <div className="mb-8">
        <div className="eyebrow mb-3">AI</div>
        <h1 className="font-display text-4xl md:text-5xl text-white">AI Tools</h1>
      </div>
      <div className="flex gap-2 mb-6">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-full text-xs font-semibold border ${tab === k ? "bg-[#D4AF37] text-[#0a0a0d] border-[#D4AF37]" : "text-neutral-400 border-[#D4AF37]/25 hover:text-white"}`}>{l}</button>
        ))}
      </div>
      {tab === "marketing" && <Marketing />}
      {tab === "insights" && <Insights />}
      {tab === "photo" && <PhotoStudio />}
    </div>
  );
};

export default AdminAITools;
