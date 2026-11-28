import { useEffect, useRef, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Upload, Download, X, Info } from "lucide-react";
import ToolShell, { Panel, fieldCls } from "../components/ToolShell";
import ProductPicker from "../components/ProductPicker";
import RequestSubmitForm from "../components/RequestSubmitForm";
import LogoMockupEditor from "../components/LogoMockupEditor";
import { api, resolveMedia } from "../lib/api";
import { validateImageFile, loadImage, canvasToBlob } from "../lib/customization";
import { EFFECTS, SIZE, defaultCorners, stampWatermark } from "../lib/mockup";

const productImages = (p) => (p ? Array.from(new Set([p.image_url, ...(p.images || [])].filter(Boolean))) : []);

const initialValue = (p, aspect = 2.5) => {
  const area = p?.branding_area;
  const imgs = productImages(p);
  if (area?.corners?.length === 4) {
    return { image: imgs.includes(area.image) ? area.image : imgs[0], corners: area.corners, effect: area.effect || "print",
      color: "", opacity: 1, removeWhite: true, fromAdmin: true };
  }
  return { image: imgs[0], corners: defaultCorners(aspect), effect: "print", color: "", opacity: 1, removeWhite: true, fromAdmin: false };
};

const BrandingStudio = () => {
  const [params] = useSearchParams();
  const [product, setProduct] = useState(null);
  const [logo, setLogo] = useState(null); // { file, img }
  const [logoErr, setLogoErr] = useState("");
  const [mock, setMock] = useState(null);
  const [qty, setQty] = useState(100);
  const [instructions, setInstructions] = useState("");
  const exportRef = useRef(null);

  useEffect(() => {
    const id = params.get("product");
    if (id) api.get(`/products/${id}`).then((r) => setProduct(r.data)).catch(() => {});
  }, [params]);

  const [locating, setLocating] = useState(false);
  const [areaSource, setAreaSource] = useState("");

  // new product -> start from its saved logo area; if none is saved, ask the server (AI finds it once)
  useEffect(() => {
    if (!product) return;
    setMock(initialValue(product, logo ? logo.img.width / logo.img.height : 2.5));
    setAreaSource(product.branding_area ? (product.branding_area.ai_suggested ? "ai" : "saved") : "");
    if (product.branding_area) return;
    let live = true;
    setLocating(true);
    api.get(`/ai/logo-area/${product.id}`)
      .then((r) => {
        if (!live || !r.data.area) return;
        const a = r.data.area;
        setMock((m) => ({ ...m, image: a.image || m.image, corners: a.corners, effect: a.effect || m.effect, fromAdmin: true }));
        setAreaSource(r.data.source);
      })
      .catch(() => {})
      .finally(() => live && setLocating(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product]);

  const onLogo = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const err = validateImageFile(f);
    setLogoErr(err);
    if (err) return;
    const url = URL.createObjectURL(f);
    const img = await loadImage(url);
    if (!img) { setLogoErr("Could not read this image."); return; }
    setLogo({ file: f, img });
    // fit the default area to the logo's shape unless the admin defined the area
    setMock((m) => (m && !m.fromAdmin ? { ...m, corners: defaultCorners(img.width / img.height) } : m));
  };

  const exportCanvas = async (type = "image/png", quality) => {
    const src = exportRef.current;
    if (!src) return null;
    const c = document.createElement("canvas");
    c.width = SIZE; c.height = SIZE;
    c.getContext("2d").drawImage(src, 0, 0);
    stampWatermark(c);
    return canvasToBlob(c, type, quality);
  };

  const download = async () => {
    const blob = await exportCanvas();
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
    branding_instructions: `${EFFECTS[mock?.effect] || ""}${mock?.color ? ` (${mock.color === "custom" ? mock.customColor : mock.color})` : ""}. ${instructions}`.trim(),
    branding: {
      finish: mock?.effect || "", colour: mock?.color === "custom" ? mock?.customColor : mock?.color || "original",
      corners: JSON.stringify(mock?.corners || []).slice(0, 60), photo: product && mock?.image !== product.image_url ? "alternate photo" : "main photo",
    },
  });
  const getFiles = async () => {
    const out = {};
    if (logo?.file) out.logo = logo.file;
    if (product && logo) out.mockup = await exportCanvas("image/jpeg", 0.88);
    return out;
  };

  return (
    <ToolShell feature="branding" badge="Branding Studio" title="See Your Logo on Our Products"
      subtitle="Upload your logo, choose a finish (print, engraving, embossing or foil) and fit it onto the product. The preview follows the product's real lighting so you can judge placement and look before ordering.">
      <div className="grid lg:grid-cols-[1.15fr_1fr] gap-6">
        <div className="space-y-6">
          <Panel title="Live preview">
            {product && mock ? (
              <>
                <LogoMockupEditor images={productImages(product)} logo={logo?.img || null} value={mock} onChange={setMock} exportRef={exportRef} />
                {locating && <p className="text-xs text-gray-400 mt-3 flex items-center gap-2"><span className="w-3 h-3 rounded-full border-2 border-[#d4af37]/30 border-t-[#d4af37] animate-spin" /> Finding the best spot for your logo on this product…</p>}
                {!locating && areaSource === "ai" && <p className="text-xs text-gray-400 mt-3">✨ Logo position suggested by AI — drag the corners if you'd like it elsewhere.</p>}
                {!locating && areaSource === "saved" && <p className="text-xs text-gray-400 mt-3">Logo position set by our team — you can still adjust it.</p>}
                {!logo && <p className="text-xs text-amber-brand mt-2">Showing a sample logo — upload yours on the right to see it on this product.</p>}
                <div className="flex flex-wrap items-center gap-3 mt-4">
                  <button type="button" onClick={download} disabled={!logo} className="btn-ghost-gold !py-2 !px-4 !text-xs disabled:opacity-40">
                    <Download size={13} /> Download mockup
                  </button>
                  <span className="text-[11px] text-gray-500 flex items-center gap-1"><Info size={12} /> Mockup for discussion — our team sends a production proof before printing.</span>
                </div>
              </>
            ) : (
              <div className="aspect-square rounded-lg border border-dashed border-[#d4af37]/20 flex items-center justify-center text-sm text-gray-500 text-center px-6">
                Choose a product on the right to start.
              </div>
            )}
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
                <button type="button" onClick={() => { setProduct(null); setMock(null); }} className="text-gray-500 hover:text-white" aria-label="Change product"><X size={16} /></button>
              </div>
            ) : (
              <ProductPicker selectedIds={[]} onPick={setProduct} max={1} />
            )}
          </Panel>
          <Panel title="2. Your logo">
            <label className="btn-amber !py-2.5 !px-5 !text-sm cursor-pointer inline-flex">
              <Upload size={14} /> {logo ? "Change logo" : "Upload logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onLogo} className="hidden" data-testid="logo-input" />
            </label>
            {logo && <button type="button" onClick={() => setLogo(null)} className="ml-3 text-xs text-gray-500 hover:text-red-400">Remove</button>}
            <p className="text-[11px] text-gray-500 mt-2">PNG with transparent background works best (JPG/WEBP fine too — white backgrounds are removed automatically). Max 5 MB.</p>
            {logoErr && <p className="text-xs text-red-400 mt-1">{logoErr}</p>}
          </Panel>
          <Panel title="3. Order details">
            <div className="space-y-3">
              <div>
                <label className="eyebrow block mb-1.5">Quantity</label>
                <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className={fieldCls} />
                {product && Number(qty) < (product.moq || 1) && <p className="text-[11px] text-amber-400 mt-1">Minimum order for this product is {product.moq} pieces.</p>}
              </div>
              <div>
                <label className="eyebrow block mb-1.5">Branding instructions (optional)</label>
                <textarea rows={2} maxLength={1500} value={instructions} onChange={(e) => setInstructions(e.target.value)} className={`${fieldCls} resize-none`} placeholder="e.g. logo on both sides, Pantone 286C, add employee names" />
              </div>
            </div>
          </Panel>
          <Panel title="4. Send to our team">
            <RequestSubmitForm buildPayload={buildPayload} getFiles={getFiles} disabled={!product || !logo} submitLabel="Submit Branding Request" />
            {(!product || !logo) && <p className="text-xs text-gray-500 mt-2 text-center">Choose a product and upload your logo first.</p>}
          </Panel>
        </div>
      </div>
    </ToolShell>
  );
};

export default BrandingStudio;
