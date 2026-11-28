import { useEffect, useRef, useState } from "react";
import { api, resolveMedia } from "../../lib/api";
import { toast } from "sonner";
import { ShieldCheck, Loader2, RefreshCw, Power, AlertTriangle } from "lucide-react";
import { loadImage } from "../../lib/customization";
import { colourHistogram } from "../../lib/colourHist";

const inputCls = "w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-4 py-2.5 text-white text-sm font-light";
const Stat = ({ label, value, sub }) => (
  <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 rounded-xl p-5">
    <div className="text-[9px] uppercase tracking-[0.28em] text-neutral-500 font-semibold mb-1.5">{label}</div>
    <div className="font-display text-3xl text-white leading-none">{value}</div>
    {sub && <div className="text-[10px] text-neutral-500 mt-1.5">{sub}</div>}
  </div>
);
const fmt = (iso) => { try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return "—"; } };

const Toggle = ({ on, onChange, label, disabled }) => (
  <label className={`flex items-center justify-between gap-3 py-2.5 border-b border-[#D4AF37]/8 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
    <span className="text-sm text-neutral-300">{label}</span>
    <button type="button" disabled={disabled} onClick={() => onChange(!on)} role="switch" aria-checked={on}
      className={`w-10 h-5 rounded-full relative transition-colors ${on ? "bg-[#D4AF37]" : "bg-neutral-700"}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  </label>
);

const ColourIndexBuilder = () => {
  const [status, setStatus] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, failed: 0 });
  const stop = useRef(false);

  const load = () => api.get("/admin/ai/colour-index").then((r) => setStatus(r.data)).catch(() => {});
  useEffect(() => { load(); return () => { stop.current = true; }; }, []);

  const run = async () => {
    if (!status?.missing?.length) return;
    setRunning(true); stop.current = false;
    let done = 0, failed = 0, batch = [];
    for (const p of status.missing) {
      if (stop.current) break;
      const img = await loadImage(resolveMedia(p.image_url, 96));
      try {
        if (!img) throw new Error("load");
        batch.push({ product_id: p.id, hist: colourHistogram(img) });
        done++;
      } catch { failed++; }
      if (batch.length >= 50) { await api.post("/admin/ai/colour-index", { items: batch }).catch(() => {}); batch = []; }
      setProgress({ done, failed });
    }
    if (batch.length) await api.post("/admin/ai/colour-index", { items: batch }).catch(() => {});
    setRunning(false);
    toast.success(`Indexed ${done} product images${failed ? `, ${failed} could not be read` : ""}`);
    load();
  };

  return (
    <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-6">
      <div className="eyebrow mb-2">Visual search index</div>
      <p className="text-xs text-neutral-500 mb-4">Reads small thumbnails of product photos in <b>this browser</b> to record their colours — no server load and no AI service. Run it again after adding products.</p>
      {!status ? <Loader2 className="animate-spin text-[#D4AF37]" size={16} /> : (
        <>
          <div className="text-sm text-neutral-300 mb-3">{status.indexed} indexed · {status.missing.length} remaining of {status.total} active products</div>
          {running && <div className="h-1.5 bg-neutral-800 mb-3"><div className="h-full bg-[#D4AF37]" style={{ width: `${(100 * (progress.done + progress.failed)) / status.missing.length}%` }} /></div>}
          <div className="flex gap-2">
            <button onClick={run} disabled={running || !status.missing.length} className="btn-gold !py-2 !px-4 !text-[10px] disabled:opacity-40">{running ? `Indexing… ${progress.done + progress.failed}/${status.missing.length}` : "Index remaining products"}</button>
            {running && <button onClick={() => { stop.current = true; }} className="btn-ghost-gold !py-2 !px-4 !text-[10px]">Stop</button>}
          </div>
        </>
      )}
    </div>
  );
};

const AdminAIControl = () => {
  const [s, setS] = useState(null);
  const [usage, setUsage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const load = () => Promise.all([api.get("/admin/ai/settings"), api.get("/admin/ai/usage")])
    .then(([a, b]) => { setS(a.data); setUsage(b.data); }).catch(() => toast.error("Could not load AI settings"));
  useEffect(() => { load(); }, []);

  const save = async (next) => {
    setSaving(true);
    try {
      const { data } = await api.patch("/admin/ai/settings", { global_enabled: next.global_enabled, features: next.features, gemini: next.gemini });
      setS(data); toast.success("AI settings saved");
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not save"); load(); }
    finally { setSaving(false); }
  };

  if (!s || !usage) return <div className="p-14 flex justify-center"><Loader2 className="animate-spin text-[#D4AF37]" /></div>;
  const g = s.gemini;
  const setG = (k, v) => setS({ ...s, gemini: { ...g, [k]: v } });
  const state = s.provider_state || {};

  return (
    <div className="p-10 lg:p-14" data-testid="admin-ai-control">
      <div className="flex items-center justify-between mb-8 gap-4 flex-wrap">
        <div>
          <div className="eyebrow mb-3">AI</div>
          <h1 className="font-display text-4xl md:text-5xl text-white">AI Control Centre</h1>
        </div>
        <button onClick={load} className="btn-ghost-gold !py-2 !px-4 !text-xs"><RefreshCw size={12} /> Refresh</button>
      </div>

      <div className="mb-8 p-5 border border-emerald-600/30 bg-emerald-900/10 flex gap-3 items-start">
        <ShieldCheck className="text-emerald-400 flex-shrink-0" size={20} />
        <div className="text-sm text-neutral-300">
          <b className="text-emerald-300">₹0 policy active.</b> Estimated additional AI spend: <b className="text-white">₹{usage.estimated_additional_spend_inr}</b>.
          Features run on local rules, your database and visitors' browsers. Gemini is optional, free-tier only, capped daily, and stops on any quota error — there is no paid fallback and no switch here can enable billing.
        </div>
      </div>

      <section className="mb-10">
        <div className="text-[9px] uppercase tracking-[0.28em] text-neutral-500 font-semibold mb-4">Usage (last 90 days)</div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Stat label="Total requests" value={usage.total} />
          <Stat label="Successful" value={usage.successful} />
          <Stat label="Failed" value={usage.failed} />
          <Stat label="Rate-limit errors" value={usage.rate_limit_errors} />
          <Stat label="Quota / cap hits" value={usage.quota_errors} />
          <Stat label="Gemini today" value={`${usage.gemini_requests_today}/${g.daily_cap}`} sub="daily cap" />
        </div>
        <div className="grid lg:grid-cols-2 gap-6 mt-6">
          <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="eyebrow mb-3">Requests by feature</div>
            {usage.by_feature.length === 0 ? <p className="text-xs text-neutral-500">No usage yet.</p> : usage.by_feature.map((f) => (
              <div key={f.feature} className="flex justify-between text-sm py-1.5 border-b border-[#D4AF37]/8"><span className="text-neutral-300">{f.feature}</span><span className="text-neutral-400">{f.ok}/{f.total} ok</span></div>
            ))}
            <div className="text-[11px] text-neutral-500 mt-3">By provider: {Object.entries(usage.by_provider).map(([k, v]) => `${k} ${v}`).join(" · ") || "—"}</div>
          </div>
          <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5 text-sm">
            <div className="eyebrow mb-3">Recent activity</div>
            <div className="text-xs text-neutral-400 mb-2">Last success: {usage.last_success ? `${usage.last_success.feature} (${usage.last_success.provider}) · ${fmt(usage.last_success.created_at)}` : "—"}</div>
            <div className="text-xs text-neutral-400 mb-3">Last failure: {usage.last_failure ? `${usage.last_failure.feature} · ${usage.last_failure.error_type} · ${fmt(usage.last_failure.created_at)}` : "—"}</div>
            <div className="max-h-48 overflow-y-auto space-y-1">
              {usage.recent.map((r, i) => (
                <div key={i} className="flex justify-between text-[11px]"><span className={r.ok ? "text-neutral-300" : "text-red-400"}>{r.feature} · {r.provider}{r.error_type ? ` · ${r.error_type}` : ""}</span><span className="text-neutral-600">{fmt(r.created_at)}</span></div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="eyebrow">Feature switches</div>
            <button onClick={() => save({ ...s, global_enabled: !s.global_enabled })} disabled={saving}
              className={`flex items-center gap-2 text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-full border ${s.global_enabled ? "border-emerald-600 text-emerald-300" : "border-red-800 text-red-400"}`}>
              <Power size={12} /> All AI features {s.global_enabled ? "ON" : "OFF"}
            </button>
          </div>
          {Object.entries(s.feature_labels).map(([k, label]) => (
            <Toggle key={k} label={label} on={!!s.features[k]} disabled={!s.global_enabled || saving}
              onChange={(v) => save({ ...s, features: { ...s.features, [k]: v } })} />
          ))}
          <p className="text-[11px] text-neutral-500 mt-3">With features off, the website keeps working normally; the tools show a friendly “temporarily unavailable” message.</p>
        </div>

        <div className="space-y-6">
          <div className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-6 space-y-4">
            <div className="eyebrow">Gemini (optional, free tier only)</div>
            <div className="text-xs space-y-1">
              <div className="text-neutral-400">API key on server: <b className={s.gemini_key_present ? "text-emerald-300" : "text-neutral-300"}>{s.gemini_key_present ? "present" : "not set (GEMINI_API_KEY)"}</b></div>
              <div className="text-neutral-400">Status: <b className={s.gemini_block_reason ? "text-amber-400" : "text-emerald-300"}>{s.gemini_block_reason || "active"}</b></div>
              {state.gemini_blocked_until && state.gemini_blocked_until > new Date().toISOString() && (
                <div className="text-amber-400 flex gap-1.5"><AlertTriangle size={12} className="mt-0.5" /> Paused after “{state.gemini_last_error}” until {fmt(state.gemini_blocked_until)}</div>
              )}
              {state.gemini_last_success && <div className="text-neutral-500">Last success {fmt(state.gemini_last_success)}</div>}
            </div>
            <div>
              <label className="eyebrow block mb-2">Model name (check it is free in AI Studio first)</label>
              <input value={g.model} onChange={(e) => setG("model", e.target.value)} placeholder="e.g. a current Flash / Flash-Lite model" className={inputCls} />
              <p className="text-[10px] text-neutral-600 mt-1">Blocked words: {s.blocked_model_words.join(", ")} (no free tier).</p>
            </div>
            <div>
              <label className="eyebrow block mb-2">Daily request cap</label>
              <input type="number" min={1} max={500} value={g.daily_cap} onChange={(e) => setG("daily_cap", Number(e.target.value))} className={inputCls} />
            </div>
            <label className="flex gap-3 items-start text-xs text-neutral-300 cursor-pointer">
              <input type="checkbox" checked={g.free_tier_confirmed} onChange={(e) => setG("free_tier_confirmed", e.target.checked)} className="mt-0.5 accent-[#D4AF37]" />
              I confirm this API key belongs to a Google project with <b>no billing account</b> attached, so requests beyond the free quota fail instead of being charged.
            </label>
            <label className="flex gap-3 items-center text-sm text-neutral-300 cursor-pointer">
              <input type="checkbox" checked={g.enabled} onChange={(e) => setG("enabled", e.target.checked)} className="accent-[#D4AF37]" /> Use Gemini to phrase answers
            </label>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => save(s)} disabled={saving} className="btn-gold !py-2 !px-5 !text-[10px]">{saving ? "Saving…" : "Save Gemini settings"}</button>
              <button disabled={testing} onClick={async () => {
                  setTesting(true); setTestResult(null);
                  try { const { data } = await api.post("/admin/ai/test-gemini"); setTestResult(data); load(); }
                  catch { setTestResult({ ok: false, message: "Could not run the test." }); }
                  finally { setTesting(false); }
                }} className="btn-ghost-gold !py-2 !px-4 !text-[10px]" data-testid="test-gemini-btn">
                {testing ? <Loader2 size={12} className="animate-spin" /> : null} Test connection
              </button>
            </div>
            <p className="text-[10px] text-neutral-600">Save first, then test. The test uses 1 request from today's cap.</p>
            {testResult && (
              <div className={`text-xs p-3 border ${testResult.ok ? "border-emerald-700 text-emerald-300 bg-emerald-900/10" : "border-red-900 text-red-300 bg-red-900/10"}`}>
                {testResult.ok ? "✓ " : "✗ "}{testResult.message}
              </div>
            )}
            <p className="text-[11px] text-neutral-500">Privacy: only anonymised requirement text and product names are sent (no names, phone numbers, emails or images). On Google's free tier, inputs may be used to improve Google products.</p>
          </div>
          <ColourIndexBuilder />
        </div>
      </div>
    </div>
  );
};

export default AdminAIControl;
