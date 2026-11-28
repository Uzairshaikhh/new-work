import { useMemo, useState } from "react";
import { toast } from "sonner";
import { X, ExternalLink } from "lucide-react";
import { api, resolveMedia } from "../../lib/api";
import LogoMockupEditor from "../../components/LogoMockupEditor";
import { EFFECTS, FONTS, defaultCorners, textToCanvas } from "../../lib/mockup";

const VIEW_LABELS = ["Front", "Back", "Left", "Right", "Side", "Top", "Detail", "Lid", "Inside"];
const DEFAULTS = { enabled: true, allow_logo: true, allow_text: true, max_text_items: 3, max_logo_scale: 1.3, methods: [], fonts: [], text_colours: [], views: [], notes: "" };
const inputCls = "w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-3 py-2 text-white text-sm";
const chip = (on) => `px-2.5 py-1 text-[11px] border ${on ? "border-[#D4AF37] text-white bg-[#D4AF37]/10" : "border-[#D4AF37]/15 text-neutral-500 hover:text-neutral-300"}`;

/**
 * Per-product Personalisation Studio settings, edited inside the product form.
 * value/onChange: the product's `customization` object (saved with the product).
 */
const ProductCustomizationSettings = ({ value, onChange, images, productId }) => {
  const cz = { ...DEFAULTS, ...(value || {}) };
  const set = (patch) => onChange({ ...cz, ...patch });
  const [zoneEdit, setZoneEdit] = useState(null); // { viewIdx, kind, image, corners, effect }
  const [detecting, setDetecting] = useState(false);
  const [newColour, setNewColour] = useState("#111111");
  const sampleText = useMemo(() => textToCanvas({ text: "Employee Name", bold: true }), []);

  const photos = Array.from(new Set(images.filter(Boolean)));
  const viewFor = (img) => cz.views.findIndex((v) => v.image === img);
  const toggleList = (key, k) => set({ [key]: cz[key].includes(k) ? cz[key].filter((x) => x !== k) : [...cz[key], k] });
  const toggleView = (img) => {
    const i = viewFor(img);
    if (i >= 0) set({ views: cz.views.filter((_, j) => j !== i) });
    else set({ views: [...cz.views, { image: img, label: VIEW_LABELS[Math.min(cz.views.length, VIEW_LABELS.length - 1)], colour: "", logo_zone: null, text_zone: null }] });
  };
  const patchView = (i, patch) => set({ views: cz.views.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const moveView = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= cz.views.length) return;
    const vs = [...cz.views];
    [vs[i], vs[j]] = [vs[j], vs[i]];
    set({ views: vs });
  };

  const openZone = (i, kind) => {
    const v = cz.views[i];
    const z = v[`${kind}_zone`];
    setZoneEdit({ viewIdx: i, kind, image: v.image, corners: z?.corners || (kind === "text" ? defaultCorners(5, 0.5) : defaultCorners(2.6)), effect: z?.effect || "print", opacity: 1 });
  };
  const detect = async () => {
    setDetecting(true);
    try {
      const { data } = await api.post("/admin/ai/detect-logo-area", { image: zoneEdit.image });
      setZoneEdit({ ...zoneEdit, corners: data.corners, effect: data.effect || zoneEdit.effect });
      toast.success(data.surface ? `AI found: ${data.surface}` : "AI suggested a print area");
    } catch (e) { toast.error(e?.response?.data?.detail || "AI could not find a print area — set it by hand."); }
    finally { setDetecting(false); }
  };

  return (
    <div className="border border-[#D4AF37]/15 p-4 space-y-4" data-testid="customization-settings">
      <div className="flex items-center justify-between gap-3">
        <label className="eyebrow">Personalisation Studio</label>
        {productId && (
          <a href={`/customise/${productId}`} target="_blank" rel="noopener noreferrer" className="text-[11px] text-[#D4AF37] hover:text-white flex items-center gap-1">
            Preview as customer <ExternalLink size={11} />
          </a>
        )}
      </div>
      <label className="flex items-center gap-3 cursor-pointer">
        <input type="checkbox" checked={cz.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="w-4 h-4 accent-[#D4AF37]" data-testid="cz-enabled" />
        <span className="text-sm text-neutral-300">Customers can customise this product online</span>
      </label>

      {cz.enabled && (
        <>
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm text-neutral-300 cursor-pointer"><input type="checkbox" checked={cz.allow_logo} onChange={(e) => set({ allow_logo: e.target.checked })} className="accent-[#D4AF37]" /> Logo / artwork</label>
            <label className="flex items-center gap-2 text-sm text-neutral-300 cursor-pointer"><input type="checkbox" checked={cz.allow_text} onChange={(e) => set({ allow_text: e.target.checked })} className="accent-[#D4AF37]" /> Names / text</label>
            {cz.allow_text && (
              <label className="flex items-center gap-2 text-xs text-neutral-400">Max texts per view
                <input type="number" min={1} max={6} value={cz.max_text_items} onChange={(e) => set({ max_text_items: Number(e.target.value) || 1 })} className={`${inputCls} !w-16 !py-1`} />
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-neutral-400">Logo may be up to
              <input type="number" min={100} max={300} step={10} value={Math.round(cz.max_logo_scale * 100)} onChange={(e) => set({ max_logo_scale: (Number(e.target.value) || 130) / 100 })} className={`${inputCls} !w-20 !py-1`} />
              % of the print area
            </label>
          </div>

          <div>
            <div className="text-[11px] text-neutral-400 mb-2">Printing methods offered <span className="text-neutral-600">(none ticked = all)</span></div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(EFFECTS).map(([k, l]) => <button key={k} type="button" onClick={() => toggleList("methods", k)} className={chip(cz.methods.includes(k))}>{l.split(" (")[0]}</button>)}
            </div>
          </div>
          {cz.allow_text && (
            <>
              <div>
                <div className="text-[11px] text-neutral-400 mb-2">Fonts offered <span className="text-neutral-600">(none ticked = all)</span></div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(FONTS).map(([k, [l, fam]]) => <button key={k} type="button" onClick={() => toggleList("fonts", k)} className={chip(cz.fonts.includes(k))} style={{ fontFamily: fam }}>{l}</button>)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-400 mb-2">Text colours offered <span className="text-neutral-600">(none = standard colours + any colour)</span></div>
                <div className="flex flex-wrap items-center gap-2">
                  {cz.text_colours.map((c) => (
                    <button key={c} type="button" onClick={() => set({ text_colours: cz.text_colours.filter((x) => x !== c) })} title="Remove" className="w-7 h-7 rounded-full border border-white/30 relative group" style={{ background: c }}>
                      <X size={10} className="absolute -top-1 -right-1 bg-black text-white rounded-full opacity-0 group-hover:opacity-100" />
                    </button>
                  ))}
                  <input type="color" value={newColour} onChange={(e) => setNewColour(e.target.value)} className="w-8 h-8 bg-transparent" aria-label="Pick colour" />
                  <button type="button" onClick={() => !cz.text_colours.includes(newColour) && set({ text_colours: [...cz.text_colours, newColour] })} className="text-[11px] text-[#D4AF37] hover:text-white">+ Add colour</button>
                </div>
              </div>
            </>
          )}

          <div>
            <div className="text-[11px] text-neutral-400 mb-2">
              Product views — tick the photos customers can design on. Add more photos (back, side, other colours) in the gallery above first.
              {!cz.views.length && <span className="text-neutral-500"> None ticked: every photo is offered, using the logo position below.</span>}
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              {photos.map((img) => (
                <button key={img} type="button" onClick={() => toggleView(img)} className={`relative w-16 h-16 border-2 ${viewFor(img) >= 0 ? "border-[#D4AF37]" : "border-transparent opacity-50 hover:opacity-100"}`} data-testid="cz-photo">
                  <img src={resolveMedia(img, 160)} alt="" className="w-full h-full object-cover" />
                  {viewFor(img) >= 0 && <span className="absolute top-0 left-0 bg-[#D4AF37] text-black text-[9px] px-1 font-bold">{viewFor(img) + 1}</span>}
                </button>
              ))}
            </div>
            <div className="space-y-2">
              {cz.views.map((v, i) => (
                <div key={v.image} className="flex flex-wrap items-center gap-2 bg-[#0a0a0a] border border-[#D4AF37]/10 p-2">
                  <img src={resolveMedia(v.image, 120)} alt="" className="w-10 h-10 object-cover" />
                  <input list="cz-view-labels" value={v.label} maxLength={40} onChange={(e) => patchView(i, { label: e.target.value })} className={`${inputCls} !w-28 !py-1`} placeholder="Front" aria-label="View name" />
                  <input value={v.colour} maxLength={40} onChange={(e) => patchView(i, { colour: e.target.value })} className={`${inputCls} !w-28 !py-1`} placeholder="Colour (optional)" aria-label="Product colour in this photo" />
                  {cz.allow_logo && (
                    <button type="button" onClick={() => openZone(i, "logo")} className={`text-[10px] px-2 py-1 border ${v.logo_zone ? "border-emerald-700 text-emerald-300" : "border-[#D4AF37]/30 text-[#D4AF37]"}`} data-testid="cz-logo-zone">
                      {v.logo_zone ? "Logo area ✓" : "Set logo area"}
                    </button>
                  )}
                  {cz.allow_text && (
                    <button type="button" onClick={() => openZone(i, "text")} className={`text-[10px] px-2 py-1 border ${v.text_zone ? "border-emerald-700 text-emerald-300" : "border-[#D4AF37]/30 text-[#D4AF37]"}`} data-testid="cz-text-zone">
                      {v.text_zone ? "Text area ✓" : "Set text area"}
                    </button>
                  )}
                  <span className="ml-auto flex gap-1 text-neutral-500">
                    <button type="button" onClick={() => moveView(i, -1)} className="hover:text-white px-1" aria-label="Move up">↑</button>
                    <button type="button" onClick={() => moveView(i, 1)} className="hover:text-white px-1" aria-label="Move down">↓</button>
                    <button type="button" onClick={() => toggleView(v.image)} className="hover:text-red-400 px-1" aria-label="Remove view"><X size={13} /></button>
                  </span>
                </div>
              ))}
            </div>
            <datalist id="cz-view-labels">{VIEW_LABELS.map((l) => <option key={l} value={l} />)}</datalist>
            {cz.views.filter((v) => v.colour).length > 0 && <p className="text-[11px] text-neutral-500 mt-2">Customers can switch between colours that have their own photo. Only list colours you actually stock.</p>}
          </div>
          <div>
            <div className="text-[11px] text-neutral-400 mb-1">Note shown to the team with each request (optional)</div>
            <input value={cz.notes} maxLength={300} onChange={(e) => set({ notes: e.target.value })} className={inputCls} placeholder="e.g. Max print 60×40 mm, engraving only on steel colours" />
          </div>
        </>
      )}
      <p className="text-[11px] text-neutral-600">Changes are saved when you click Save Changes.</p>

      {zoneEdit && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-6 overflow-y-auto" data-testid="zone-modal">
          <div className="bg-[#0a0a0a] border border-[#D4AF37]/25 max-w-xl w-full p-8 my-auto">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-2xl text-white">{zoneEdit.kind === "logo" ? "Logo" : "Text"} print area · {cz.views[zoneEdit.viewIdx]?.label}</h2>
              <button type="button" onClick={() => setZoneEdit(null)} className="text-neutral-400 hover:text-white" aria-label="Close"><X size={20} /></button>
            </div>
            <p className="text-xs text-neutral-500 mb-4">Drag the 4 gold corners onto the exact surface where {zoneEdit.kind === "logo" ? "a logo" : "names or text"} can be printed. Customers' designs start inside this area.</p>
            {zoneEdit.kind === "logo" && (
              <button type="button" onClick={detect} disabled={detecting} className="btn-ghost-gold !py-2 !px-4 !text-[10px] mb-4">{detecting ? "Detecting…" : "✨ Detect with AI"}</button>
            )}
            <LogoMockupEditor admin images={[zoneEdit.image]} logo={zoneEdit.kind === "text" ? sampleText : null} value={zoneEdit} onChange={setZoneEdit} />
            <div className="flex gap-3 pt-6">
              <button type="button" className="btn-gold flex-1" data-testid="save-zone"
                onClick={() => { patchView(zoneEdit.viewIdx, { [`${zoneEdit.kind}_zone`]: { corners: zoneEdit.corners, effect: zoneEdit.effect } }); setZoneEdit(null); }}>
                Use this area
              </button>
              {cz.views[zoneEdit.viewIdx]?.[`${zoneEdit.kind}_zone`] && (
                <button type="button" className="btn-ghost-gold !text-red-400 !border-red-900" onClick={() => { patchView(zoneEdit.viewIdx, { [`${zoneEdit.kind}_zone`]: null }); setZoneEdit(null); }}>Clear</button>
              )}
              <button type="button" className="btn-ghost-gold" onClick={() => setZoneEdit(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductCustomizationSettings;
