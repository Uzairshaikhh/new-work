import { useEffect, useState, useMemo } from "react";
import { api, resolveMedia } from "../../lib/api";
import { Plus, Pencil, Trash2, X, Search, Copy } from "lucide-react";
import { toast } from "sonner";
import FileUploader from "../../components/FileUploader";
import LogoMockupEditor from "../../components/LogoMockupEditor";
import ProductCustomizationSettings from "./ProductCustomizationSettings";
import { defaultCorners } from "../../lib/mockup";


const empty = {
  category_id: "",
  subcategory_id: "",
  name: "",
  description: "",
  price: "",
  moq: 1,
  bulk_pricing: [{ qty: "100", price: "₹120" }],
  status: "active",
  image_url: "",
  video_url: "",
  images: [],
  featured: false,
  badge: "",
};

const AdminProducts = () => {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subcategories, setSubcategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [query, setQuery] = useState("");
  const [areaEdit, setAreaEdit] = useState(null); // logo-area editor state while open
  const [detecting, setDetecting] = useState(false);
  const detectArea = async () => {
    setDetecting(true);
    try {
      const { data } = await api.post("/admin/ai/detect-logo-area", { image: areaEdit.image });
      setAreaEdit({ ...areaEdit, corners: data.corners, effect: data.effect || areaEdit.effect, ai_suggested: true, surface: data.surface });
      toast.success(`AI placed the logo${data.surface ? ` on: ${data.surface}` : ""}. Adjust if needed.`);
    } catch (e) { toast.error(e?.response?.data?.detail || "AI detection failed"); }
    finally { setDetecting(false); }
  };

 const load = () =>
  Promise.all([
    api.get("/products?limit=5000&include_inactive=true"),
    api.get("/categories?include_inactive=true"),
    api.get("/subcategories?include_inactive=true")
  ])
  .then(([p, c, s]) => {
    setItems(p.data);
    setCategories(c.data);
    setSubcategories(s.data);
  })
  .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const open = (item) => {
    if (item) { setEditing(item); setForm({ ...empty, ...item, images: item.images || [] }); }
    else { setEditing(null); setForm({ ...empty, category_id: categories[0]?.id || "" }); }
    setShowForm(true);
  };
  const close = () => { setShowForm(false); setEditing(null); setForm(empty); };

  const submit = async (e) => {
    e.preventDefault();
    const payload = { ...form };
    try {
      if (editing) {
        await api.put(`/admin/products/${editing.id}`, payload);
        toast.success("Product updated");
      } else {
        await api.post("/admin/products", payload);
        toast.success("Product created");
      }
      close(); load();
    } catch {
      toast.error("Could not save product");
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this product?")) return;
    try {
      await api.delete(`/admin/products/${id}`);
      toast.success("Product deleted");
      load();
    } catch {
      toast.error("Could not delete product");
    }
  };

  const duplicate = async (id) => {
    try {
      await api.post(`/admin/products/${id}/duplicate`);
      toast.success("Product duplicated");
      load();
    } catch {
      toast.error("Could not duplicate");
    }
  };

  const addGalleryImg = (urls) => {
  if (!urls) return;

  const arr = Array.isArray(urls) ? urls : [urls];

  setForm({
    ...form,
    images: [...form.images, ...arr]
  });
};

const removeGalleryImg = (i) => {
  setForm({ ...form, images: form.images.filter((_, idx) => idx !== i) });
};

const addPriceTier = () => {
  setForm({
    ...form,
    bulk_pricing: [
      ...(form.bulk_pricing || []),
      {
        qty: "",
        price: "",
      },
    ],
  });
};

const removePriceTier = (index) => {
  setForm({
    ...form,
    bulk_pricing: form.bulk_pricing.filter((_, i) => i !== index),
  });
};

const catName = (id) => categories.find((c) => c.id === id)?.name || "—";

  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const q = query.trim().toLowerCase();
    return items.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q) ||
        (categories.find((c) => c.id === p.category_id)?.name || "").toLowerCase().includes(q)
    );
  }, [items, query, categories]);

  return (
    <div className="p-10 lg:p-14" data-testid="admin-products-page">
      <div className="flex items-center justify-between mb-8">
        <div>
          <div className="eyebrow mb-3">Catalogue</div>
          <h1 className="font-display text-4xl md:text-5xl text-white">Products</h1>
        </div>
        <button
          onClick={() => open(null)}
          className="btn-gold disabled:opacity-50"
          disabled={categories.length === 0}
          data-testid="add-product-btn"
        >
          <Plus size={14} /> Add Product
        </button>
      </div>

      <div className="flex items-center gap-3 mb-8">
        <div className="relative flex-1 max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none" />
          <input
            type="text"
            placeholder="Search products by name, category..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-[#0e0e0e] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none pl-9 pr-9 py-2.5 text-sm text-white placeholder:text-neutral-600"
          />
          {query && (
            <button onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white">
              <X size={13} />
            </button>
          )}
        </div>
        {!loading && (
          <span className="text-xs text-neutral-500">
            {filtered.length} of {items.length} product{items.length !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {categories.length === 0 && !loading && (
        <div className="mb-8 p-5 border border-[#D4AF37]/30 bg-[#D4AF37]/5 text-sm text-neutral-300">
          Create a collection first before adding products.
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-72 bg-[#141414] animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 border border-dashed border-[#D4AF37]/20">
          <p className="text-neutral-400 text-sm uppercase tracking-[0.3em]">
            {query ? "No products match your search" : "No products yet"}
          </p>
          {query && (
            <button onClick={() => setQuery("")} className="mt-4 text-xs text-[#D4AF37] hover:underline">
              Clear search
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="products-list">
          {filtered.map((p) => (
            <div key={p.id} className="bg-[#0e0e0e] border border-[#D4AF37]/15 flex" data-testid={`product-row-${p.id}`}>
              <div className="w-32 h-full min-h-[10rem] flex-shrink-0 bg-[#080808]">
                {p.image_url && <img src={resolveMedia(p.image_url)} alt={p.name} className="w-full h-full object-cover" />}
              </div>
              <div className="flex-1 p-5 flex flex-col">
                <div className="eyebrow text-[9px]">{catName(p.category_id)}{p.featured && " · Featured"}{p.status === "inactive" && <span className="text-red-400"> · Hidden</span>}</div>
                <h3 className="font-display text-lg text-white mt-2 line-clamp-2">{p.name}</h3>
                <p className="text-xs text-neutral-400 mt-2 line-clamp-2">{p.description}</p>
                <div className="mt-auto pt-3 flex gap-2">
                  <button onClick={() => open(p)} className="btn-ghost-gold !py-2 !px-3 !text-[10px]" data-testid={`edit-product-${p.id}`}>
                    <Pencil size={12} /> Edit
                  </button>
                  <button onClick={() => duplicate(p.id)} className="btn-ghost-gold !py-2 !px-3 !text-[10px]" title="Duplicate product">
                    <Copy size={12} /> Copy
                  </button>
                  <button onClick={() => remove(p.id)} className="btn-ghost-gold !py-2 !px-3 !text-[10px] !text-red-400 !border-red-900" data-testid={`delete-product-${p.id}`}>
                    <Trash2 size={12} /> Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6 overflow-y-auto" data-testid="product-form-modal">
          <div className="bg-[#0a0a0a] border border-[#D4AF37]/25 max-w-2xl w-full p-10 gold-glow my-auto">
            <div className="flex items-center justify-between mb-8">
              <h2 className="font-display text-3xl text-white">{editing ? "Edit Product" : "New Product"}</h2>
              <button onClick={close} className="text-neutral-400 hover:text-white"><X size={20} /></button>
            </div>
            <form onSubmit={submit} className="space-y-5">
              <div>
                <label className="eyebrow block mb-3">Collection</label>
                <select required value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
                  data-testid="product-category-select">
                  <option value="" disabled>Select a collection</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
</div>

<div>
  <label className="eyebrow block mb-3">Subcategory</label>

  <select
    value={form.subcategory_id || ""}
    onChange={(e) =>
      setForm({
        ...form,
        subcategory_id: e.target.value,
      })
    }
    className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
  >
    <option value="">Select Subcategory</option>

    {subcategories
      .filter((s) => s.category_id === form.category_id)
      .map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
                  </select>
              </div>
              
               <div>
                <label className="eyebrow block mb-3">Name</label>
                <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
                  data-testid="product-name-input" />
              </div>
              <div>
                <label className="eyebrow block mb-3">Description</label>
                <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
                  data-testid="product-desc-input" />
              </div>
              <div>
                <label className="eyebrow block mb-3">Price (display only)</label>
                <input type="text" placeholder="₹ On Request" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light" />
              </div>
              <div>
  <label className="eyebrow block mb-3">
    MOQ (Minimum Order Quantity)
  </label>

  <input
    type="number"
    min="1"
    value={form.moq || 1}
    onChange={(e) =>
      setForm({
        ...form,
        moq: Number(e.target.value),
      })
    }
    className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
  />
</div>

<div>
  <label className="eyebrow block mb-3">
    Bulk Pricing
  </label>

  {(form.bulk_pricing || []).map((tier, index) => (
    <div key={index} className="grid grid-cols-2 gap-3 mb-3">
      <input
        type="number"
        placeholder="Quantity"
        value={tier.qty}
        onChange={(e) => {
          const updated = [...form.bulk_pricing];
          updated[index].qty = e.target.value; // kept as text; backend also accepts numbers

          setForm({
            ...form,
            bulk_pricing: updated,
          });
        }}
        className="bg-[#0a0a0a] border border-[#D4AF37]/20 px-4 py-3 text-white"
      />

      <div className="flex gap-2">
        <input
          type="text"
          placeholder="₹ Price"
          value={tier.price}
          onChange={(e) => {
            const updated = [...form.bulk_pricing];
            updated[index].price = e.target.value;

            setForm({
              ...form,
              bulk_pricing: updated,
            });
          }}
          className="flex-1 bg-[#0a0a0a] border border-[#D4AF37]/20 px-4 py-3 text-white"
        />

        <button
          type="button"
          onClick={() => removePriceTier(index)}
          className="px-3 border border-red-500 text-red-500"
        >
          ×
        </button>
      </div>
    </div>
  ))}

  <button
    type="button"
    onClick={addPriceTier}
    className="btn-ghost-gold"
  >
    + Add Pricing Tier
  </button>
</div>
              <FileUploader value={form.image_url} onChange={(v) => setForm({ ...form, image_url: v })} label="Main Image" testid="product-image" />

              <div data-testid="product-gallery-section">
                <label className="eyebrow block mb-3">Additional Gallery Images</label>
                <div className="flex gap-3 flex-wrap mb-3">
                  {form.images.map((img, i) => (
                    <div key={i} className="relative w-20 h-20">
                      <img src={resolveMedia(img)} alt="" className="w-full h-full object-cover border border-[#D4AF37]/20" />
                      <button type="button" onClick={() => removeGalleryImg(i)} className="absolute -top-2 -right-2 bg-red-600 text-white w-5 h-5 flex items-center justify-center text-xs">×</button>
                    </div>
                  ))}
                </div>
                <FileUploader value="" onChange={addGalleryImg} label="Add another gallery image" testid="product-gallery-add" />
              </div>

              <FileUploader value={form.video_url} onChange={(v) => setForm({ ...form, video_url: v })} label="Video (optional)" accept="video/*" testid="product-video" />

              <div className="border border-[#D4AF37]/15 p-4">
                <label className="eyebrow block mb-2">Quick logo position <span className="normal-case tracking-normal text-neutral-600">(used when no views are set in Personalisation Studio below)</span></label>
                <p className="text-xs text-neutral-500 mb-3">
                  {form.branding_area
                    ? (form.branding_area.ai_suggested ? "Set by AI ✨ — please check it looks right." : "Set ✓ — customers' logos appear in this area automatically.")
                    : "Not set — AI will suggest a position the first time a customer opens this product (if Gemini is on), otherwise it starts in the centre."}
                </p>
                <div className="flex gap-2">
                  <button type="button" disabled={!form.image_url}
                    onClick={() => setAreaEdit(form.branding_area
                      ? { ...form.branding_area, opacity: 1 }
                      : { image: form.image_url, corners: defaultCorners(2.6), effect: "print", opacity: 1 })}
                    className="btn-ghost-gold !py-2 !px-3 !text-[10px] disabled:opacity-40" data-testid="set-logo-area-btn">
                    {form.branding_area ? "Edit logo position" : "Set logo position"}
                  </button>
                  {form.branding_area && (
                    <button type="button" onClick={() => setForm({ ...form, branding_area: null })} className="btn-ghost-gold !py-2 !px-3 !text-[10px] !text-red-400 !border-red-900">Clear</button>
                  )}
                </div>
              </div>

              <ProductCustomizationSettings value={form.customization} onChange={(c) => setForm((f) => ({ ...f, customization: c }))}
                images={[form.image_url, ...(form.images || [])]} productId={editing?.id} />

              <div>
                <label className="eyebrow block mb-3">Product Badge</label>
                <select
                  value={form.badge || ""}
                  onChange={(e) => setForm({ ...form, badge: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
                >
                  <option value="">No Badge</option>
                  <option value="new">🟢 New</option>
                  <option value="bestseller">🟡 Bestseller</option>
                  <option value="trending">🟠 Trending</option>
                  <option value="premium">🟣 Premium</option>
                </select>
              </div>

              <div>
                <label className="eyebrow block mb-3">Visibility</label>
                <select
                  value={form.status || "active"}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-3 text-white font-light"
                  data-testid="product-status-select"
                >
                  <option value="active">Active — shown on website</option>
                  <option value="inactive">Inactive — hidden from website</option>
                </select>
              </div>

              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                  className="w-4 h-4 accent-[#D4AF37]" data-testid="product-featured-checkbox" />
                <span className="text-sm text-neutral-300 font-light">Show on homepage as featured</span>
              </label>

              <div className="flex gap-3 pt-4">
                <button type="submit" className="btn-gold flex-1" data-testid="product-form-submit">
                  {editing ? "Save Changes" : "Create Product"}
                </button>
                <button type="button" onClick={close} className="btn-ghost-gold">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {areaEdit && (
        <div className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-6 overflow-y-auto" data-testid="logo-area-modal">
          <div className="bg-[#0a0a0a] border border-[#D4AF37]/25 max-w-xl w-full p-8 my-auto">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-2xl text-white">Logo position</h2>
              <button onClick={() => setAreaEdit(null)} className="text-neutral-400 hover:text-white"><X size={20} /></button>
            </div>
            <p className="text-xs text-neutral-500 mb-5">Pick the clearest photo, then drag the 4 gold corners onto the exact surface where a logo is printed (e.g. the diary cover or the front of one bottle). Choose the usual finish for this product.</p>
            <button type="button" onClick={detectArea} disabled={detecting} className="btn-ghost-gold !py-2 !px-4 !text-[10px] mb-4" data-testid="detect-logo-area-btn">
              {detecting ? "Detecting…" : "✨ Detect with AI"}
            </button>
            <LogoMockupEditor admin images={[form.image_url, ...(form.images || [])]} value={areaEdit} onChange={setAreaEdit} />
            <div className="flex gap-3 pt-6">
              <button type="button" className="btn-gold flex-1" data-testid="save-logo-area"
                onClick={() => { setForm({ ...form, branding_area: { image: areaEdit.image, corners: areaEdit.corners, effect: areaEdit.effect, ai_suggested: false } }); setAreaEdit(null); toast.info("Logo position set — click Save Changes to keep it"); }}>
                Use this position
              </button>
              <button type="button" onClick={() => setAreaEdit(null)} className="btn-ghost-gold">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminProducts;
