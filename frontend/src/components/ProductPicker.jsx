import { useEffect, useState } from "react";
import { Search, Plus, Check, Loader2 } from "lucide-react";
import { api, resolveMedia } from "../lib/api";

// Searches the real catalogue (server-side) and lets the user pick products.
const ProductPicker = ({ selectedIds = [], onPick, max = 8, placeholder = "Search products (e.g. diary, bottle, pen)…" }) => {
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .get("/products/page", { params: { q: q.trim() || undefined, limit: 12 } })
        .then((r) => active && setItems(r.data.items))
        .catch(() => active && setItems([]))
        .finally(() => active && setLoading(false));
    }, q ? 250 : 0);
    return () => { active = false; clearTimeout(t); };
  }, [q]);

  const full = selectedIds.length >= max;

  return (
    <div>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          className="w-full bg-[#0a0a0a] border border-[#d4af37]/20 focus:border-[#d4af37] outline-none pl-9 pr-9 py-2.5 text-sm text-white placeholder:text-gray-500 rounded-lg"
        />
        {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-amber-brand" />}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[340px] overflow-y-auto pr-1">
        {items.map((p) => {
          const picked = selectedIds.includes(p.id);
          return (
            <button
              type="button"
              key={p.id}
              onClick={() => onPick(p)}
              disabled={!picked && full}
              className={`text-left rounded-lg border overflow-hidden transition-all disabled:opacity-40 ${
                picked ? "border-[#d4af37] bg-[#d4af37]/10" : "border-[#d4af37]/15 hover:border-[#d4af37]/50 bg-[#15151a]"
              }`}
            >
              <div className="relative aspect-square bg-[#0e0e13]">
                <img src={resolveMedia(p.image_url, 300)} alt={p.name} loading="lazy" className="w-full h-full object-cover" />
                <span className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center ${picked ? "bg-[#d4af37] text-[#0a0a0d]" : "bg-black/60 text-white"}`}>
                  {picked ? <Check size={13} /> : <Plus size={13} />}
                </span>
              </div>
              <div className="p-2 text-[11px] text-white/85 line-clamp-2 leading-snug">{p.name}</div>
            </button>
          );
        })}
        {!loading && items.length === 0 && <p className="col-span-full text-xs text-gray-500 py-6 text-center">No products found.</p>}
      </div>
    </div>
  );
};

export default ProductPicker;
