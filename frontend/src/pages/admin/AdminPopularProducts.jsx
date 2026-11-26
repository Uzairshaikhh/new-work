import { useEffect, useState } from "react";
import { api, resolveMedia } from "../../lib/api";
import { toast } from "sonner";
import { GripVertical, ArrowUp, ArrowDown, X, Search, Plus, Eye, EyeOff, Loader2 } from "lucide-react";
import PopularCorporateCarousel from "../../components/PopularCorporateCarousel";

const inputCls = "w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light";

const AdminPopularProducts = () => {
  const [cfg, setCfg] = useState(null);
  const [selected, setSelected] = useState([]); // product objects in display order
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const [dragIdx, setDragIdx] = useState(null);

  useEffect(() => {
    api.get("/admin/popular-corporate").then((r) => {
      setCfg(r.data);
      setSelected(r.data.products || []);
      if (r.data.missing_ids?.length) toast.warning(`${r.data.missing_ids.length} previously selected product(s) no longer exist and were dropped.`);
    }).catch(() => toast.error("Could not load settings"));
  }, []);

  useEffect(() => {
    let live = true;
    setSearching(true);
    const t = setTimeout(() => {
      api.get("/products/page", { params: { q: q.trim() || undefined, limit: 24 } })
        .then((r) => live && setResults(r.data.items)).catch(() => {}).finally(() => live && setSearching(false));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const add = (p) => {
    if (selected.some((s) => s.id === p.id)) return toast.info("Already in the list");
    setSelected([...selected, p]);
  };
  const remove = (id) => setSelected(selected.filter((s) => s.id !== id));
  const move = (from, to) => {
    if (to < 0 || to >= selected.length) return;
    const next = [...selected];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    setSelected(next);
  };

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put("/admin/popular-corporate", {
        enabled: cfg.enabled, heading: cfg.heading, subtitle: cfg.subtitle, max_items: Number(cfg.max_items) || 12,
        product_ids: selected.map((s) => s.id),
      });
      if (data.rejected_ids?.length) {
        setSelected(selected.filter((s) => data.saved_ids.includes(s.id)));
        toast.warning(`${data.rejected_ids.length} inactive or deleted product(s) were removed from the list.`);
      }
      toast.success("Popular Corporate Products saved");
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not save"); }
    finally { setSaving(false); }
  };

  if (!cfg) return <div className="p-14 flex justify-center"><Loader2 className="animate-spin text-[#D4AF37]" /></div>;

  const shown = selected.filter((p) => p.status !== "inactive" && p.image_url).slice(0, Number(cfg.max_items) || 12);

  return (
    <div className="p-10 lg:p-14" data-testid="admin-popular-page">
      <div className="flex items-center justify-between mb-8 gap-4 flex-wrap">
        <div>
          <div className="eyebrow mb-3">Homepage</div>
          <h1 className="font-display text-4xl md:text-5xl text-white">Popular Corporate Products</h1>
          <p className="text-xs text-neutral-500 mt-2">Separate from the “Featured Products” section, which is unchanged.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setPreview((p) => !p)} className="btn-ghost-gold !py-2 !px-4 !text-xs">{preview ? <EyeOff size={12} /> : <Eye size={12} />} Preview</button>
          <button onClick={save} disabled={saving} className="btn-gold">{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>

      {preview && (
        <div className="mb-8 border border-[#D4AF37]/20 bg-[#0a0a0d] rounded">
          {cfg.enabled && shown.length > 0 ? <PopularCorporateCarousel data={{ ...cfg, products: shown }} />
            : <p className="p-10 text-center text-sm text-neutral-500">The section is hidden on the homepage ({cfg.enabled ? "no valid products selected" : "disabled"}).</p>}
        </div>
      )}

      <div className="grid xl:grid-cols-2 gap-8">
        <div className="space-y-5">
          <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-6 space-y-5">
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} className="w-4 h-4 accent-[#D4AF37]" />
              <span className="text-sm text-neutral-300">Show this section on the homepage</span>
            </label>
            <div><label className="eyebrow block mb-3">Heading</label><input maxLength={120} value={cfg.heading} onChange={(e) => setCfg({ ...cfg, heading: e.target.value })} className={inputCls} /></div>
            <div><label className="eyebrow block mb-3">Subtitle</label><textarea rows={2} maxLength={300} value={cfg.subtitle} onChange={(e) => setCfg({ ...cfg, subtitle: e.target.value })} className={inputCls} /></div>
            <div><label className="eyebrow block mb-3">Maximum products shown</label><input type="number" min={1} max={40} value={cfg.max_items} onChange={(e) => setCfg({ ...cfg, max_items: e.target.value })} className={inputCls} /></div>
          </div>

          <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-6">
            <div className="eyebrow mb-4">Selected products ({selected.length}) — drag to reorder</div>
            {selected.length === 0 ? <p className="text-sm text-neutral-500">No products selected. The section stays hidden until you add some.</p> : (
              <ul className="space-y-2">
                {selected.map((p, i) => (
                  <li key={p.id} draggable onDragStart={() => setDragIdx(i)} onDragOver={(e) => e.preventDefault()}
                    onDrop={() => { if (dragIdx !== null) move(dragIdx, i); setDragIdx(null); }}
                    className={`flex items-center gap-3 p-2 border ${dragIdx === i ? "border-[#D4AF37]" : "border-[#D4AF37]/15"} bg-[#0a0a0a] cursor-grab`}>
                    <GripVertical size={14} className="text-neutral-600" />
                    <span className="text-[10px] w-5 text-neutral-600 tabular-nums">{i + 1}</span>
                    <img src={resolveMedia(p.image_url, 120)} alt="" className="w-10 h-10 object-cover" />
                    <span className="flex-1 text-sm text-neutral-200 line-clamp-1">{p.name}{p.status === "inactive" && <span className="text-red-400 text-[10px]"> · inactive (will be skipped)</span>}{i >= (Number(cfg.max_items) || 12) && <span className="text-neutral-500 text-[10px]"> · beyond max</span>}</span>
                    <button onClick={() => move(i, i - 1)} className="text-neutral-500 hover:text-white" aria-label="Move up"><ArrowUp size={14} /></button>
                    <button onClick={() => move(i, i + 1)} className="text-neutral-500 hover:text-white" aria-label="Move down"><ArrowDown size={14} /></button>
                    <button onClick={() => remove(p.id)} className="text-neutral-500 hover:text-red-400" aria-label="Remove"><X size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-6">
          <div className="eyebrow mb-4">Add from catalogue (active products only)</div>
          <div className="relative mb-4">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none pl-9 pr-3 py-2.5 text-sm text-white" />
            {searching && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[#D4AF37]" />}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[640px] overflow-y-auto pr-1">
            {results.map((p) => {
              const picked = selected.some((s) => s.id === p.id);
              return (
                <button key={p.id} onClick={() => add(p)} disabled={picked} className={`text-left border ${picked ? "border-[#D4AF37] opacity-60" : "border-[#D4AF37]/15 hover:border-[#D4AF37]/50"} bg-[#0a0a0a]`}>
                  <img src={resolveMedia(p.image_url, 240)} alt="" loading="lazy" className="w-full aspect-square object-cover" />
                  <div className="p-2 text-[11px] text-neutral-300 line-clamp-2 flex gap-1">{!picked && <Plus size={11} className="text-[#D4AF37] flex-shrink-0 mt-0.5" />}{p.name}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminPopularProducts;
