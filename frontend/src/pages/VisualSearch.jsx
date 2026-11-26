import { useEffect, useState } from "react";
import { Upload, Loader2, Info } from "lucide-react";
import ToolShell, { Panel, fieldCls } from "../components/ToolShell";
import ProductCard from "../components/ProductCard";
import RequestSubmitForm from "../components/RequestSubmitForm";
import { api } from "../lib/api";
import { validateImageFile, loadImage, errorMessage } from "../lib/customization";
import { colourHistogram, dominantColour } from "../lib/colourHist";

const VisualSearch = () => {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [hint, setHint] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [colour, setColour] = useState("");
  const [askQuote, setAskQuote] = useState(false);

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const onFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const err = validateImageFile(f);
    setError(err);
    if (err) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setResult(null);
  };

  const search = async () => {
    if (!file) return;
    setLoading(true);
    setError("");
    try {
      const img = await loadImage(preview);
      if (!img) throw new Error("Could not read that image.");
      const hist = colourHistogram(img); // computed on your device - the photo itself is not uploaded
      setColour(dominantColour(hist));
      const { data } = await api.post("/ai/visual-search", { hist, q: hint });
      setResult(data);
    } catch (e) {
      setError(e.message && !e.response ? e.message : errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ToolShell feature="visual_search" badge="Visual Search" title="Find Products From a Photo"
      subtitle="Upload a reference picture and we'll show catalogue products with similar colours and tones. Add a keyword for better matches.">
      <div className="grid lg:grid-cols-[360px_1fr] gap-6">
        <div className="space-y-6">
          <Panel title="Reference image">
            <label className="block border border-dashed border-[#d4af37]/30 rounded-lg p-4 text-center cursor-pointer hover:border-[#d4af37]/60 transition-colors">
              {preview ? (
                <img src={preview} alt="Reference" className="max-h-56 mx-auto rounded" />
              ) : (
                <div className="py-8 text-gray-400 text-sm"><Upload className="mx-auto mb-2 text-amber-brand" size={22} />Choose an image (PNG/JPG/WEBP, max 5 MB)</div>
              )}
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} className="hidden" />
            </label>
            <div className="mt-4">
              <label className="eyebrow block mb-1.5">Keyword (optional)</label>
              <input value={hint} maxLength={100} onChange={(e) => setHint(e.target.value)} className={fieldCls} placeholder="e.g. bottle, diary, bag" />
            </div>
            <button type="button" onClick={search} disabled={!file || loading} className="btn-amber w-full !py-2.5 mt-4 disabled:opacity-50">
              {loading ? <Loader2 size={15} className="animate-spin" /> : null} Find similar products
            </button>
            {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
            <p className="text-[11px] text-gray-500 mt-3 flex gap-1.5"><Info size={12} className="flex-shrink-0 mt-0.5" />This matches colours and tones, not exact objects. Your photo is analysed on your device and isn't uploaded unless you send it with a request.</p>
          </Panel>
          {result?.products?.length > 0 && (
            <Panel title="Want something like this?">
              {askQuote ? (
                <RequestSubmitForm
                  buildPayload={() => ({ request_type: "visual_search", product_ids: result.products.slice(0, 6).map((p) => p.id), notes: hint ? `Keyword: ${hint}` : "" })}
                  getFiles={async () => (file ? { reference: file } : {})}
                  submitLabel="Send Reference & Request Quote"
                />
              ) : (
                <button type="button" onClick={() => setAskQuote(true)} className="btn-primary w-full !py-2.5 !text-sm">Send my reference image to the team</button>
              )}
            </Panel>
          )}
        </div>
        <div>
          {!result ? (
            <div className="text-center py-20 border border-dashed border-[#d4af37]/20 rounded-lg text-gray-500 text-sm">Results will appear here.</div>
          ) : result.products.length === 0 ? (
            <div className="text-center py-20 border border-dashed border-[#d4af37]/20 rounded-lg">
              <p className="text-gray-400 text-sm">{result.message || "No similar products found."}</p>
              <p className="text-gray-500 text-xs mt-2">Try our search or the Gift Assistant instead.</p>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-gray-500 mb-4 uppercase tracking-wider flex items-center gap-2">
                Colour match {colour && <span className="inline-block w-3 h-3 rounded-full border border-white/20" style={{ background: colour }} />} · {result.products.length} results
              </p>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                {result.products.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            </>
          )}
        </div>
      </div>
    </ToolShell>
  );
};

export default VisualSearch;
