import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useParams, Link } from "react-router-dom";
import {
  Upload, Download, X, Info, Undo2, Redo2, RefreshCw, Eye, Type, ImagePlus, Trash2, ZoomIn, ZoomOut,
  RotateCcw, RotateCw, Bold, Italic, AlignLeft, AlignCenter, AlignRight, CheckCircle2, Loader2, Move,
} from "lucide-react";
import ToolShell, { Panel, fieldCls } from "../components/ToolShell";
import ProductPicker from "../components/ProductPicker";
import RequestSubmitForm from "../components/RequestSubmitForm";
import MockupCanvas from "../components/MockupCanvas";
import { api, resolveMedia } from "../lib/api";
import { validateImageFile, loadImage, canvasToBlob, readLogoFile } from "../lib/customization";
import {
  EFFECTS, FONTS, SIZE, defaultCorners, fitInZone, transformQuad, quadArea, centroid, pointInQuad,
  renderLayers, textToCanvas, stampWatermark,
} from "../lib/mockup";

const LOGO_COLOURS = [["", "Logo's own colours"], ["#ffffff", "White"], ["#111111", "Black"], ["#d4af37", "Gold"], ["custom", "Custom colour…"]];
const TEXT_COLOURS = ["#111111", "#ffffff", "#d4af37", "#c8102e", "#1d4ed8", "#15803d"];
const uid = () => Math.random().toString(36).slice(2, 9);
const productImages = (p) => (p ? Array.from(new Set([p.image_url, ...(p.images || [])].filter(Boolean))) : []);
const iconBtn = "w-9 h-9 rounded-lg border border-[#d4af37]/25 text-[#d4af37] flex items-center justify-center hover:bg-[#d4af37]/10 disabled:opacity-30 disabled:hover:bg-transparent";

/** Product views + print areas: admin settings first, then the saved/AI logo area, then plain photos. */
const buildViews = (p, aiArea) => {
  const cz = p?.customization;
  if (cz?.views?.length) return cz.views.map((v, i) => ({ ...v, label: v.label || `View ${i + 1}` }));
  const area = p?.branding_area || aiArea;
  const imgs = productImages(p);
  return imgs.map((image, i) => {
    const hasArea = area?.corners && (area.image === image || (i === 0 && !imgs.includes(area.image)));
    return { image, label: i ? `Photo ${i + 1}` : "Main photo", colour: "",
      logo_zone: hasArea ? { corners: area.corners, effect: area.effect || "print" } : null, text_zone: null };
  });
};

/** Undo / redo with coalescing: a drag or a burst of typing becomes one step. */
const useHistory = (initial) => {
  const [h, setH] = useState({ past: [], present: initial, future: [] });
  const last = useRef(0);
  const set = useCallback((fn) => setH((s) => {
    const next = typeof fn === "function" ? fn(s.present) : fn;
    if (next === s.present) return s;
    const now = Date.now();
    const merge = now - last.current < 600 && s.past.length > 0;
    last.current = now;
    return { past: merge ? s.past : [...s.past.slice(-59), s.present], present: next, future: [] };
  }), []);
  const undo = useCallback(() => { last.current = 0; setH((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s)); }, []);
  const redo = useCallback(() => { last.current = 0; setH((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s)); }, []);
  const reset = useCallback((v) => { last.current = 0; setH({ past: [], present: v, future: [] }); }, []);
  return { value: h.present, set, undo, redo, reset, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
};

const EMPTY = { layers: {} }; // layers keyed by view image
const NO_LAYERS = [];

const BrandingStudio = () => {
  const [params] = useSearchParams();
  const { productId } = useParams();
  const [product, setProduct] = useState(null);
  const [aiArea, setAiArea] = useState(null);
  const [areaSource, setAreaSource] = useState("");
  const [locating, setLocating] = useState(false);
  const [logo, setLogo] = useState(null); // { img, png, original, isSvg, name }
  const [logoErr, setLogoErr] = useState("");
  const [viewIdx, setViewIdx] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [realistic, setRealistic] = useState(true);
  const [qty, setQty] = useState(100);
  const [instructions, setInstructions] = useState("");
  const [review, setReview] = useState(null); // { design, items: [{label, url, blob}] }
  const [reviewing, setReviewing] = useState(false);
  const [approved, setApproved] = useState(false);
  const exportRef = useRef(null);
  const textCache = useRef(new Map());
  const hist = useHistory(EMPTY);
  const design = hist.value;

  // ----- product -----
  useEffect(() => {
    const id = productId || params.get("product");
    if (id) api.get(`/products/${id}`).then((r) => setProduct(r.data)).catch(() => {});
  }, [params, productId]);

  useEffect(() => {
    hist.reset(EMPTY); setViewIdx(0); setSelectedId(null); setAiArea(null); setReview(null); setApproved(false);
    if (!product) return;
    const configured = product.customization?.views?.length;
    setAreaSource(configured ? "saved" : product.branding_area ? (product.branding_area.ai_suggested ? "ai" : "saved") : "");
    if (configured || product.branding_area) return;
    let live = true;
    setLocating(true);
    api.get(`/ai/logo-area/${product.id}`)
      .then((r) => { if (live && r.data.area) { setAiArea(r.data.area); setAreaSource(r.data.source); } })
      .catch(() => {})
      .finally(() => live && setLocating(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product]);

  const cz = product?.customization || {};
  const enabled = cz.enabled !== false;
  const allowLogo = cz.allow_logo !== false;
  const allowText = cz.allow_text !== false;
  const maxTexts = cz.max_text_items || 3;
  const methods = cz.methods?.length ? cz.methods : Object.keys(EFFECTS);
  const fonts = cz.fonts?.length ? cz.fonts : Object.keys(FONTS);
  const textColours = cz.text_colours?.length ? cz.text_colours : TEXT_COLOURS;
  const customTextColour = !cz.text_colours?.length;

  const views = useMemo(() => (product ? buildViews(product, aiArea) : []), [product, aiArea]);
  const colours = useMemo(() => Array.from(new Set(views.map((v) => v.colour).filter(Boolean))), [views]);
  const view = views[Math.min(viewIdx, views.length - 1)] || null;
  const layers = (view && design.layers[view.image]) || NO_LAYERS;
  const selected = layers.find((l) => l.id === selectedId) || null;
  const designedViews = views.filter((v) => (design.layers[v.image] || []).length);
  const hasDesign = designedViews.length > 0;

  // invalidate the approval whenever the design changes
  useEffect(() => { setApproved(false); }, [design]);

  // auto-select a layer of the current view
  useEffect(() => {
    if (!layers.find((l) => l.id === selectedId)) setSelectedId(layers[layers.length - 1]?.id || null);
  }, [layers, selectedId]);

  // ----- layer helpers -----
  const setViewLayers = (image, fn) => hist.set((d) => ({ ...d, layers: { ...d.layers, [image]: fn(d.layers[image] || []) } }));
  const updateLayer = (id, patch) => view && setViewLayers(view.image, (ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const removeLayer = (id) => view && setViewLayers(view.image, (ls) => ls.filter((l) => l.id !== id));

  const logoAspect = logo ? logo.img.width / logo.img.height : 2.5;
  const logoCorners = (v, aspect = logoAspect) => (v?.logo_zone?.corners ? fitInZone(v.logo_zone.corners, aspect, 0.9) : defaultCorners(aspect));
  const firstMethod = (pref) => (methods.includes(pref) ? pref : methods[0]);

  const newLogoLayer = (v) => ({ id: uid(), type: "logo", corners: logoCorners(v), effect: firstMethod(v?.logo_zone?.effect || "print"), color: "", customColor: "#c8102e", opacity: 1, removeWhite: true });
  const newTextLayer = (v, existing) => {
    const t = { text: "Your Company Name", font: fonts[0], bold: true, italic: false, align: "center" };
    const aspect = (() => { const c = textToCanvas(t); return c.width / c.height; })();
    const texts = existing.filter((l) => l.type === "text");
    let corners;
    if (texts.length) {
      const prev = texts[texts.length - 1].corners;
      const h = Math.abs(prev[3][1] - prev[0][1]);
      corners = transformQuad(prev, { dy: h * 1.25 });
    } else if (v?.text_zone?.corners) corners = fitInZone(v.text_zone.corners, aspect, 0.9, "center");
    else if (v?.logo_zone?.corners) {
      const z = v.logo_zone.corners, h = Math.max(...z.map((p) => p[1])) - Math.min(...z.map((p) => p[1]));
      corners = fitInZone(transformQuad(z, { dy: h * 0.95, scale: 0.85 }), aspect, 0.9);
    } else corners = transformQuad(defaultCorners(aspect, 0.42), { dy: 0.22 });
    const zEffect = v?.text_zone?.effect || v?.logo_zone?.effect || "print";
    return { id: uid(), type: "text", ...t, color: zEffect === "print" ? textColours[0] : "#111111", corners, effect: firstMethod(zEffect), opacity: 1 };
  };

  const addLogoHere = () => {
    if (!view || !logo) return;
    const l = newLogoLayer(view);
    setViewLayers(view.image, (ls) => [...ls.filter((x) => x.type !== "logo"), l]);
    setSelectedId(l.id);
  };
  const addText = () => {
    if (!view) return;
    const l = newTextLayer(view, layers);
    setViewLayers(view.image, (ls) => [...ls, l]);
    setSelectedId(l.id);
  };

  const onLogo = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const err = validateImageFile(f, { allowSvg: true });
    setLogoErr(err);
    if (err) return;
    const r = await readLogoFile(f);
    if (r.error) { setLogoErr(r.error); return; }
    const first = !logo;
    setLogo({ ...r, name: f.name });
    // first upload: place the logo on the current view (in its print area) automatically
    if (first && view && !layers.some((l) => l.type === "logo")) {
      const aspect = r.img.width / r.img.height;
      const l = { ...newLogoLayer(view), corners: logoCorners(view, aspect) };
      setViewLayers(view.image, (ls) => [...ls, l]);
      setSelectedId(l.id);
    }
  };
  const removeLogo = () => {
    setLogo(null);
    hist.set((d) => ({ ...d, layers: Object.fromEntries(Object.entries(d.layers).map(([k, ls]) => [k, ls.filter((l) => l.type !== "logo")])) }));
  };

  // switching product colour: show the same design on that colour's photo
  const chooseColour = (c) => {
    const target = views.findIndex((v) => v.colour === c && (!view || v.label === view.label));
    const idx = target >= 0 ? target : views.findIndex((v) => v.colour === c);
    if (idx < 0) return;
    const to = views[idx];
    if (view && layers.length && !(design.layers[to.image] || []).length) {
      const carried = layers.map((l) => {
        if (l.type === "logo" && to.logo_zone && view.logo_zone) return { ...l, id: uid(), corners: logoCorners(to) };
        return { ...l, id: uid() };
      });
      setViewLayers(to.image, () => carried);
    }
    setViewIdx(idx);
  };

  // ----- rendering -----
  const resolve = useCallback((ls) => ls.map((l) => {
    if (l.type === "logo") {
      return { ...l, img: logo?.img || null, color: l.effect === "print" ? (l.color === "custom" ? l.customColor : l.color) || null : null };
    }
    const key = [l.text, l.font, l.bold, l.italic, l.align, l.color].join("|");
    let img = textCache.current.get(key);
    if (!img) {
      img = l.text.trim() ? textToCanvas(l) : null;
      if (textCache.current.size > 60) textCache.current.clear();
      textCache.current.set(key, img);
    }
    return { ...l, img, color: null, removeWhite: false };
  }), [logo]);

  const canvasLayers = useMemo(() => (showOriginal ? [] : resolve(layers)), [layers, resolve, showOriginal]);
  const zones = useMemo(() => [view?.logo_zone, view?.text_zone].filter(Boolean), [view]);

  const renderViewBlob = async (v, type = "image/jpeg", quality = 0.9) => {
    const base = await loadImage(resolveMedia(v.image, 1200));
    const c = document.createElement("canvas");
    renderLayers(c, base, resolve(design.layers[v.image] || []));
    stampWatermark(c);
    return canvasToBlob(c, type, quality);
  };

  const download = async () => {
    const src = exportRef.current;
    if (!src) return;
    const c = document.createElement("canvas");
    c.width = SIZE; c.height = SIZE;
    c.getContext("2d").drawImage(src, 0, 0);
    stampWatermark(c);
    const blob = await canvasToBlob(c, "image/png");
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mockup-${(product?.name || "product").replace(/\W+/g, "-").toLowerCase()}-${(view?.label || "view").replace(/\W+/g, "-").toLowerCase()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const makeReview = async () => {
    setReviewing(true);
    try {
      const items = [];
      for (const v of designedViews.slice(0, 6)) {
        const blob = await renderViewBlob(v);
        if (blob) items.push({ label: v.label + (v.colour ? ` · ${v.colour}` : ""), blob, url: URL.createObjectURL(blob) });
      }
      review?.items.forEach((i) => URL.revokeObjectURL(i.url));
      setReview({ design, items });
      setApproved(false);
    } finally { setReviewing(false); }
  };
  const reviewFresh = review && review.design === design;

  // ----- warnings about the print area -----
  const areaWarning = (() => {
    if (!selected || !view) return "";
    const z = selected.type === "logo" ? view.logo_zone : view.text_zone || view.logo_zone;
    if (!z?.corners) return "";
    const max = cz.max_logo_scale || 1.3;
    if (selected.type === "logo" && quadArea(selected.corners) > quadArea(z.corners) * max * max) return "This is larger than this product's usual print area — our team will confirm what's possible.";
    if (!pointInQuad(centroid(selected.corners), z.corners) && selected.type === "logo") return "This is outside the usual print area (dotted outline) — our team will confirm it can be printed there.";
    return "";
  })();

  // ----- submission -----
  const summary = () => designedViews.map((v) => {
    const parts = (design.layers[v.image] || []).map((l) => (l.type === "logo"
      ? `logo – ${EFFECTS[l.effect]}${l.effect === "print" && l.color ? ` (${l.color === "custom" ? l.customColor : l.color})` : ""}`
      : `text "${l.text.replace(/\n/g, " / ")}" – ${FONTS[l.font]?.[0] || l.font}${l.bold ? " bold" : ""}${l.italic ? " italic" : ""}, ${l.effect === "print" ? l.color : EFFECTS[l.effect]}`));
    return `${v.label}${v.colour ? ` (${v.colour})` : ""}: ${parts.join("; ")}`;
  }).join("\n");

  const buildPayload = () => ({
    request_type: "personalisation",
    source: "personalisation_studio",
    product_ids: product ? [product.id] : [],
    quantity: Number(qty) || null,
    colours: Array.from(new Set(designedViews.map((v) => v.colour).filter(Boolean))).join(", "),
    branding_instructions: [summary(), instructions].filter(Boolean).join("\n").slice(0, 2000),
    branding: { finish: Array.from(new Set(designedViews.flatMap((v) => (design.layers[v.image] || []).map((l) => l.effect)))).join(", "), views: String(designedViews.length) },
    design: {
      product_colour: colours.length ? Array.from(new Set(designedViews.map((v) => v.colour))).join(", ") : "",
      views: designedViews.map((v) => ({ label: v.label, image: v.image, colour: v.colour || "",
        layers: (design.layers[v.image] || []).map(({ id, img, customColor, ...l }) => ({ ...l, color: l.color === "custom" ? customColor : l.color, text: l.text || "" })) })),
    },
    design_approved: approved,
  });
  const getFiles = async () => {
    const out = {};
    if (logo?.png) out.logo = logo.png;
    if (logo?.isSvg && logo.original) out.artwork = logo.original;
    out.mockups = reviewFresh ? review.items.map((i) => i.blob) : await Promise.all(designedViews.slice(0, 6).map((v) => renderViewBlob(v)));
    return out;
  };

  const nudge = (t) => selected && updateLayer(selected.id, { corners: transformQuad(selected.corners, t) });
  const resetSelected = () => {
    if (!selected || !view) return;
    if (selected.type === "logo") updateLayer(selected.id, { corners: logoCorners(view) });
    else updateLayer(selected.id, { corners: newTextLayer(view, layers.filter((l) => l.type === "text" && l.id !== selected.id && layers.indexOf(l) < layers.indexOf(selected))).corners });
  };

  const textCount = layers.filter((l) => l.type === "text").length;

  return (
    <ToolShell feature="branding" badge="Personalisation Studio" title="Customise This Product"
      subtitle="Add your logo, names or a message, choose the finish and see it on the actual product before you request a quotation.">
      <div className="grid lg:grid-cols-[1.15fr_1fr] gap-6">
        {/* ---------------- preview ---------------- */}
        <div className="space-y-6 lg:sticky lg:top-24 self-start min-w-0">
          <Panel title="Live preview">
            {product && view ? (
              <div className="space-y-4">
                {colours.length > 1 && (
                  <div>
                    <div className="eyebrow mb-2">Product colour</div>
                    <div className="flex flex-wrap gap-2">
                      {colours.map((c) => (
                        <button key={c} type="button" onClick={() => chooseColour(c)}
                          className={`px-3 py-1.5 rounded-full text-xs border ${view.colour === c ? "border-[#d4af37] text-white bg-[#d4af37]/10" : "border-[#d4af37]/20 text-gray-400 hover:text-white"}`}>{c}</button>
                      ))}
                    </div>
                  </div>
                )}
                {views.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1" data-testid="view-tabs">
                    {views.map((v, i) => (colours.length > 1 && v.colour !== view.colour ? null : (
                      <button key={v.image} type="button" onClick={() => setViewIdx(i)} title={v.label}
                        className={`relative w-16 flex-shrink-0 text-center ${i === viewIdx ? "" : "opacity-70 hover:opacity-100"}`}>
                        <span className={`block w-16 h-16 rounded-md overflow-hidden border-2 ${i === viewIdx ? "border-[#d4af37]" : "border-transparent"}`}>
                          <img src={resolveMedia(v.image, 160)} alt="" className="w-full h-full object-cover" />
                        </span>
                        <span className="block text-[10px] text-gray-400 mt-1 truncate">{v.label}</span>
                        {(design.layers[v.image] || []).length > 0 && <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#d4af37] border border-black" title="Designed" />}
                      </button>
                    )))}
                  </div>
                )}

                <MockupCanvas image={view.image} layers={canvasLayers} selectedId={showOriginal ? null : selectedId}
                  onSelect={setSelectedId} onCorners={(id, corners) => updateLayer(id, { corners })}
                  zones={showOriginal ? [] : zones} exportRef={exportRef} onRealistic={setRealistic} />

                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={hist.undo} disabled={!hist.canUndo} className={iconBtn} title="Undo" aria-label="Undo" data-testid="undo-btn"><Undo2 size={15} /></button>
                  <button type="button" onClick={hist.redo} disabled={!hist.canRedo} className={iconBtn} title="Redo" aria-label="Redo" data-testid="redo-btn"><Redo2 size={15} /></button>
                  <button type="button" onClick={() => setShowOriginal((s) => !s)} aria-pressed={showOriginal}
                    className={`h-9 px-3 rounded-lg border text-xs flex items-center gap-1.5 ${showOriginal ? "border-[#d4af37] text-white bg-[#d4af37]/10" : "border-[#d4af37]/25 text-white/70 hover:text-white"}`}>
                    <Eye size={13} /> {showOriginal ? "Showing original" : "Original photo"}
                  </button>
                  <button type="button" onClick={() => { if (window.confirm("Remove your design from all views?")) hist.set(EMPTY); }} disabled={!hasDesign}
                    className="h-9 px-3 rounded-lg border border-[#d4af37]/25 text-xs text-white/70 hover:text-white flex items-center gap-1.5 disabled:opacity-30"><RefreshCw size={13} /> Reset design</button>
                  <button type="button" onClick={download} disabled={!layers.length || showOriginal} className="btn-ghost-gold !py-2 !px-4 !text-xs disabled:opacity-40 ml-auto"><Download size={13} /> Download</button>
                </div>

                <p className="text-[11px] text-gray-500 flex items-start gap-1.5">
                  <Move size={12} className="mt-0.5 flex-shrink-0 text-[#d4af37]" />
                  Tap a logo or text to select it, drag to move it, drag the gold corners to fit it to the surface.
                  {zones.length > 0 && " The grey dotted outline is this product's usual print area."}
                  {!realistic && " This photo can't be shaded realistically, so a flat preview is shown."}
                </p>
                {locating && <p className="text-xs text-gray-400 flex items-center gap-2"><Loader2 size={12} className="animate-spin text-[#d4af37]" /> Finding the best spot for your logo on this product…</p>}
                {!locating && areaSource === "ai" && <p className="text-xs text-gray-400">✨ Print area suggested by AI — you can place your design anywhere.</p>}
                {!locating && areaSource === "saved" && <p className="text-xs text-gray-400">Print areas set by our team for this product.</p>}
                {areaWarning && <p className="text-xs text-amber-400">{areaWarning}</p>}

                {/* ----- selected layer controls ----- */}
                {selected && !showOriginal && (
                  <div className="border border-[#d4af37]/15 rounded-lg p-4 space-y-3 bg-[#0a0a0d]/60" data-testid="layer-controls">
                    <div className="flex items-center justify-between gap-2">
                      <div className="eyebrow">{selected.type === "logo" ? "Your logo" : "Text"}</div>
                      <div className="flex gap-1.5">
                        {[[ZoomIn, "Bigger", { scale: 1.08 }], [ZoomOut, "Smaller", { scale: 1 / 1.08 }], [RotateCcw, "Rotate left", { angle: -Math.PI / 36 }], [RotateCw, "Rotate right", { angle: Math.PI / 36 }]].map(([I, label, t]) => (
                          <button key={label} type="button" onClick={() => nudge(t)} title={label} aria-label={label} className={iconBtn}><I size={15} /></button>
                        ))}
                        <button type="button" onClick={resetSelected} title="Reset position" aria-label="Reset position" className={iconBtn}><RefreshCw size={14} /></button>
                        <button type="button" onClick={() => removeLayer(selected.id)} title="Remove" aria-label="Remove" className={`${iconBtn} !text-red-400 !border-red-900`}><Trash2 size={14} /></button>
                      </div>
                    </div>
                    {selected.type === "text" && (
                      <>
                        <textarea rows={2} maxLength={120} value={selected.text} onChange={(e) => updateLayer(selected.id, { text: e.target.value.split("\n").slice(0, 3).join("\n") })}
                          className={`${fieldCls} resize-none`} placeholder="Name, company or message (up to 3 lines)" data-testid="text-input" />
                        <div className="grid sm:grid-cols-2 gap-3">
                          <select value={selected.font} onChange={(e) => updateLayer(selected.id, { font: e.target.value })} className={fieldCls} aria-label="Font" data-testid="font-select">
                            {fonts.map((f) => <option key={f} value={f}>{FONTS[f]?.[0] || f}</option>)}
                          </select>
                          <div className="flex gap-1.5">
                            <button type="button" onClick={() => updateLayer(selected.id, { bold: !selected.bold })} aria-pressed={selected.bold} className={`${iconBtn} ${selected.bold ? "bg-[#d4af37]/15" : ""}`} aria-label="Bold"><Bold size={14} /></button>
                            <button type="button" onClick={() => updateLayer(selected.id, { italic: !selected.italic })} aria-pressed={selected.italic} className={`${iconBtn} ${selected.italic ? "bg-[#d4af37]/15" : ""}`} aria-label="Italic"><Italic size={14} /></button>
                            {[["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]].map(([a, I]) => (
                              <button key={a} type="button" onClick={() => updateLayer(selected.id, { align: a })} aria-pressed={selected.align === a} className={`${iconBtn} ${selected.align === a ? "bg-[#d4af37]/15" : ""}`} aria-label={`Align ${a}`}><I size={14} /></button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="eyebrow block mb-1.5">Finish</label>
                        <select value={selected.effect} onChange={(e) => updateLayer(selected.id, { effect: e.target.value })} className={fieldCls} data-testid="finish-select">
                          {methods.map((k) => <option key={k} value={k}>{EFFECTS[k]}</option>)}
                        </select>
                      </div>
                      {selected.effect === "print" && selected.type === "logo" && (
                        <div>
                          <label className="eyebrow block mb-1.5">Print colour</label>
                          <div className="flex gap-2">
                            <select value={selected.color || ""} onChange={(e) => updateLayer(selected.id, { color: e.target.value })} className={fieldCls}>
                              {LOGO_COLOURS.map(([k, l]) => <option key={l} value={k}>{l}</option>)}
                            </select>
                            {selected.color === "custom" && <input type="color" value={selected.customColor || "#c8102e"} onChange={(e) => updateLayer(selected.id, { customColor: e.target.value })} className="w-11 h-10 bg-transparent flex-shrink-0" aria-label="Custom colour" />}
                          </div>
                        </div>
                      )}
                      {selected.effect === "print" && selected.type === "text" && (
                        <div>
                          <label className="eyebrow block mb-1.5">Text colour</label>
                          <div className="flex flex-wrap gap-1.5 items-center">
                            {textColours.map((c) => (
                              <button key={c} type="button" onClick={() => updateLayer(selected.id, { color: c })} aria-label={`Colour ${c}`}
                                className={`w-7 h-7 rounded-full border-2 ${selected.color === c ? "border-[#d4af37]" : "border-white/20"}`} style={{ background: c }} />
                            ))}
                            {customTextColour && <input type="color" value={selected.color || "#111111"} onChange={(e) => updateLayer(selected.id, { color: e.target.value })} className="w-8 h-8 bg-transparent" aria-label="Custom text colour" />}
                          </div>
                        </div>
                      )}
                      <div>
                        <label className="eyebrow block mb-1.5">Strength</label>
                        <input type="range" min={0.4} max={1} step={0.05} value={selected.opacity ?? 1} onChange={(e) => updateLayer(selected.id, { opacity: Number(e.target.value) })} className="w-full accent-[#d4af37] mt-2" />
                      </div>
                      {selected.type === "logo" && (
                        <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer self-end pb-2">
                          <input type="checkbox" checked={selected.removeWhite !== false} onChange={(e) => updateLayer(selected.id, { removeWhite: e.target.checked })} className="accent-[#d4af37]" />
                          Remove white background
                        </label>
                      )}
                    </div>
                  </div>
                )}
                {layers.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {layers.map((l) => (
                      <button key={l.id} type="button" onClick={() => setSelectedId(l.id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] border max-w-[180px] truncate ${l.id === selectedId ? "border-[#d4af37] text-white" : "border-[#d4af37]/20 text-gray-400"}`}>
                        {l.type === "logo" ? "Logo" : `“${l.text.split("\n")[0] || "Text"}”`}
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-gray-500 flex items-start gap-1.5"><Info size={12} className="mt-0.5 flex-shrink-0" /> This is a visual mockup. The final product can vary with material, printing method and production limits — our team sends a proof before production.</p>
              </div>
            ) : (
              <div className="aspect-square rounded-lg border border-dashed border-[#d4af37]/20 flex items-center justify-center text-sm text-gray-500 text-center px-6">
                Choose a product on the right to start.
              </div>
            )}
          </Panel>
        </div>

        {/* ---------------- steps ---------------- */}
        <div className="space-y-6 min-w-0">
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
            {product && !enabled && <p className="text-xs text-amber-400 mt-3">Online personalisation isn't set up for this product yet. Describe what you need below and our team will send you a mockup.</p>}
          </Panel>

          {product && enabled && (
            <>
              {allowLogo && (
                <Panel title="2. Your logo or artwork">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="btn-amber !py-2.5 !px-5 !text-sm cursor-pointer inline-flex">
                      <Upload size={14} /> {logo ? "Replace logo" : "Upload logo"}
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={onLogo} className="hidden" data-testid="logo-input" />
                    </label>
                    {logo && !layers.some((l) => l.type === "logo") && (
                      <button type="button" onClick={addLogoHere} className="btn-ghost-gold !py-2 !px-4 !text-xs" data-testid="add-logo-here"><ImagePlus size={13} /> Add logo to {view?.label || "this view"}</button>
                    )}
                    {logo && <button type="button" onClick={removeLogo} className="text-xs text-gray-500 hover:text-red-400">Remove logo</button>}
                  </div>
                  {logo && <p className="text-[11px] text-gray-400 mt-2 truncate">{logo.name}{logo.isSvg ? " (SVG — original file is kept for production)" : ""}</p>}
                  <p className="text-[11px] text-gray-500 mt-2">PNG with a transparent background works best. JPG, WEBP and SVG are fine too — white backgrounds are removed automatically. Max 5 MB.</p>
                  {logoErr && <p className="text-xs text-red-400 mt-1" role="alert">{logoErr}</p>}
                </Panel>
              )}

              {allowText && (
                <Panel title={`${allowLogo ? "3" : "2"}. Names, company or message`}>
                  <button type="button" onClick={addText} disabled={textCount >= maxTexts} className="btn-ghost-gold !py-2 !px-4 !text-xs disabled:opacity-40" data-testid="add-text-btn">
                    <Type size={13} /> Add text to {view?.label || "this view"}
                  </button>
                  <p className="text-[11px] text-gray-500 mt-2">
                    {textCount >= maxTexts ? `Up to ${maxTexts} text items per view.` : "Add an employee name, your company name, a slogan or a short message. Edit it in the preview panel."}
                  </p>
                </Panel>
              )}
            </>
          )}

          <Panel title="Order details">
            <div className="space-y-3">
              <div>
                <label className="eyebrow block mb-1.5">Quantity</label>
                <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className={fieldCls} />
                {product && Number(qty) < (product.moq || 1) && <p className="text-[11px] text-amber-400 mt-1">Minimum order for this product is {product.moq} pieces.</p>}
              </div>
              <div>
                <label className="eyebrow block mb-1.5">Instructions (optional)</label>
                <textarea rows={2} maxLength={1500} value={instructions} onChange={(e) => setInstructions(e.target.value)} className={`${fieldCls} resize-none`} placeholder="e.g. Pantone 286C, a different name on each piece (we'll share a sheet), deadline" />
              </div>
            </div>
          </Panel>

          <Panel title="Review & approve your design">
            {!hasDesign ? (
              <p className="text-xs text-gray-500">Add your logo or text to the product first.</p>
            ) : (
              <div className="space-y-3" data-testid="review-panel">
                <button type="button" onClick={makeReview} disabled={reviewing} className="btn-ghost-gold !py-2 !px-4 !text-xs" data-testid="review-btn">
                  {reviewing ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />} {reviewFresh ? "Refresh previews" : "Review my design"}
                </button>
                {review && !reviewFresh && <p className="text-[11px] text-amber-400">You changed the design — review it again before approving.</p>}
                {reviewFresh && (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {review.items.map((i) => (
                        <figure key={i.url} className="border border-[#d4af37]/15 rounded-md overflow-hidden">
                          <img src={i.url} alt={i.label} className="w-full aspect-square object-contain bg-white" />
                          <figcaption className="text-[10px] text-gray-400 px-2 py-1 truncate">{i.label}</figcaption>
                        </figure>
                      ))}
                    </div>
                    <label className="flex items-start gap-2 text-xs text-gray-300 cursor-pointer">
                      <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} className="accent-[#d4af37] mt-0.5" data-testid="approve-checkbox" />
                      I approve this design for quotation. I understand it is a visual mockup and the final product may vary slightly.
                    </label>
                    {approved && <p className="text-[11px] text-emerald-400 flex items-center gap-1"><CheckCircle2 size={12} /> Design approved — these previews are sent with your request.</p>}
                  </>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Request a quotation">
            {product && !enabled ? (
              <RequestSubmitForm buildPayload={() => ({ request_type: "branding", product_ids: [product.id], quantity: Number(qty) || null, branding_instructions: instructions })}
                submitLabel="Send Branding Request" />
            ) : (
              <>
                <RequestSubmitForm buildPayload={buildPayload} getFiles={getFiles} disabled={!product || !hasDesign || !approved || !reviewFresh} submitLabel="Request Quotation" />
                {(!product || !hasDesign || !approved || !reviewFresh) && <p className="text-xs text-gray-500 mt-2 text-center">{!product ? "Choose a product first." : !hasDesign ? "Add your logo or text to the product first." : "Review and approve your design above to continue."}</p>}
              </>
            )}
          </Panel>
        </div>
      </div>
    </ToolShell>
  );
};

export default BrandingStudio;
