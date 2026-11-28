import { useCallback, useEffect, useRef, useState } from "react";
import { api, resolveMedia } from "../../lib/api";
import { toast } from "sonner";
import {
  RefreshCw, Search, X, Download, Phone, Mail, MessageCircle, Archive, Ban, Wand2, Printer, Plus, Trash2, Loader2, ChevronLeft, ChevronRight,
} from "lucide-react";

const VIEWS = [
  ["all", "All Requests"], ["new", "New Requests"], ["personalisation", "Product Personalisation"], ["gift_box", "AI Gift Box"], ["branding", "Branding"],
  ["product_customization", "Product Customization"], ["visual_search", "Visual Search"], ["concierge", "AI Concierge"],
  ["custom_product", "Custom Product"], ["corporate_gifting", "Corporate Gifting"], ["completed", "Completed"], ["archived", "Archived"],
];
const STATUSES = ["NEW", "UNDER_REVIEW", "QUOTATION_SENT", "APPROVED", "IN_PRODUCTION", "COMPLETED", "REJECTED", "CANCELLED"];
const TYPE_LABEL = Object.fromEntries(VIEWS);
const STATUS_STYLE = {
  NEW: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  UNDER_REVIEW: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  QUOTATION_SENT: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  APPROVED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  IN_PRODUCTION: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  COMPLETED: "bg-emerald-600/20 text-emerald-200 border-emerald-500/40",
  REJECTED: "bg-red-500/15 text-red-300 border-red-500/30",
  CANCELLED: "bg-neutral-500/15 text-neutral-400 border-neutral-500/30",
};
const PAGE = 20;
const inputCls = "w-full bg-[#0a0a0a] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none px-3 py-2 text-sm text-white";
const money = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString("en-IN")}` : "—");
const fmtDate = (iso) => { try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

const Badge = ({ status }) => (
  <span className={`text-[9px] uppercase tracking-wider px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap ${STATUS_STYLE[status] || STATUS_STYLE.NEW}`}>{(status || "").replace(/_/g, " ")}</span>
);

// Customer files are private: fetched with the admin token and shown as blob URLs.
const SecureImage = ({ uploadId, label }) => {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    let u = "";
    api.get(`/admin/customization/files/${uploadId}`, { responseType: "blob" })
      .then((r) => { u = URL.createObjectURL(r.data); setUrl(u); })
      .catch((e) => setErr(e?.response?.status === 503 ? "Storage not configured" : "Could not load file"));
    return () => u && URL.revokeObjectURL(u);
  }, [uploadId]);
  return (
    <div>
      <div className="eyebrow text-[9px] mb-1.5">{label}</div>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" download={`${label.toLowerCase()}-${uploadId.slice(0, 8)}`}>
          <img src={url} alt={label} className="w-full max-h-64 object-contain bg-[#080808] border border-[#D4AF37]/15" />
        </a>
      ) : err ? <p className="text-xs text-red-400">{err}</p> : <div className="h-32 bg-[#141414] animate-pulse" />}
    </div>
  );
};

const Row = ({ k, v }) => (v || v === 0 ? (
  <div className="flex gap-3 py-1.5 border-b border-[#D4AF37]/8 text-sm"><span className="w-40 flex-shrink-0 text-neutral-500">{k}</span><span className="text-neutral-200 whitespace-pre-line break-words min-w-0">{v}</span></div>
) : null);

const QuotationEditor = ({ req, onSaved }) => {
  const initial = req.quotation || {
    items: (req.products || []).map((p) => ({ name: p.name, qty: req.quantity || req.recipients || p.moq || 1, unit_price: "" })),
    gst_percent: 18, terms: "Prices exclusive of shipping unless stated. Artwork approval required before production.", valid_days: 15,
  };
  const [q, setQ] = useState(initial);
  const [saving, setSaving] = useState(false);
  const setItem = (i, k, v) => setQ({ ...q, items: q.items.map((it, j) => (j === i ? { ...it, [k]: v } : it)) });
  const subtotal = q.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
  const gst = subtotal * (Number(q.gst_percent) || 0) / 100;

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/admin/customization/requests/${req.id}`, { quotation: q });
      toast.success("Quotation draft saved (not sent)");
      onSaved(data);
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not save quotation"); }
    finally { setSaving(false); }
  };

  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return toast.error("Allow pop-ups to print / save as PDF");
    const rows = q.items.map((it) => `<tr><td>${String(it.name).replace(/</g, "&lt;")}</td><td>${it.qty}</td><td>₹${Number(it.unit_price || 0).toLocaleString("en-IN")}</td><td>₹${((Number(it.qty) || 0) * (Number(it.unit_price) || 0)).toLocaleString("en-IN")}</td></tr>`).join("");
    w.document.write(`<html><head><title>Quotation ${req.reference_id}</title><style>body{font-family:Arial,sans-serif;padding:32px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border:1px solid #ccc;padding:8px;text-align:left}h1{margin:0}.r{text-align:right}</style></head><body>
      <h1>Amazing Groups</h1><p>Quotation for request <b>${req.reference_id}</b> · ${new Date().toLocaleDateString("en-IN")}</p>
      <p><b>${String(req.customer_name).replace(/</g, "&lt;")}</b>${req.company ? `, ${String(req.company).replace(/</g, "&lt;")}` : ""}</p>
      <table><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr>${rows}
      <tr><td colspan=3 class=r>Subtotal</td><td>₹${subtotal.toLocaleString("en-IN")}</td></tr>
      <tr><td colspan=3 class=r>GST ${q.gst_percent}%</td><td>₹${gst.toLocaleString("en-IN")}</td></tr>
      <tr><td colspan=3 class=r><b>Total</b></td><td><b>₹${(subtotal + gst).toLocaleString("en-IN")}</b></td></tr></table>
      <p style="margin-top:16px;white-space:pre-line">${String(q.terms || "").replace(/</g, "&lt;")}</p><p>Valid for ${q.valid_days} days.</p></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div className="space-y-3">
      {q.items.map((it, i) => (
        <div key={i} className="grid grid-cols-[1fr_70px_90px_auto] gap-2">
          <input value={it.name} onChange={(e) => setItem(i, "name", e.target.value)} className={inputCls} placeholder="Item" />
          <input type="number" min={0} value={it.qty} onChange={(e) => setItem(i, "qty", e.target.value)} className={inputCls} placeholder="Qty" />
          <input type="number" min={0} value={it.unit_price} onChange={(e) => setItem(i, "unit_price", e.target.value)} className={inputCls} placeholder="₹ Unit" />
          <button type="button" onClick={() => setQ({ ...q, items: q.items.filter((_, j) => j !== i) })} className="text-neutral-500 hover:text-red-400 px-1"><Trash2 size={14} /></button>
        </div>
      ))}
      <button type="button" onClick={() => setQ({ ...q, items: [...q.items, { name: "", qty: 1, unit_price: "" }] })} className="btn-ghost-gold !py-1.5 !px-3 !text-[10px]"><Plus size={12} /> Line</button>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-neutral-500">GST %<input type="number" min={0} max={28} value={q.gst_percent} onChange={(e) => setQ({ ...q, gst_percent: e.target.value })} className={inputCls} /></label>
        <label className="text-xs text-neutral-500">Valid (days)<input type="number" min={1} value={q.valid_days} onChange={(e) => setQ({ ...q, valid_days: e.target.value })} className={inputCls} /></label>
      </div>
      <textarea rows={2} value={q.terms} onChange={(e) => setQ({ ...q, terms: e.target.value })} className={inputCls} placeholder="Terms" />
      <div className="text-sm text-neutral-300">Subtotal {money(subtotal)} · GST {money(gst)} · <span className="text-[#D4AF37]">Total {money(subtotal + gst)}</span></div>
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={saving} className="btn-gold !py-2 !px-4 !text-[10px]">{saving ? "Saving…" : "Save draft"}</button>
        <button type="button" onClick={print} className="btn-ghost-gold !py-2 !px-4 !text-[10px]"><Printer size={12} /> Print / Save PDF</button>
      </div>
      <p className="text-[11px] text-neutral-500">Saving does not send anything to the customer. After you send it yourself, set the status to “Quotation Sent”.</p>
    </div>
  );
};

const RequestDetail = ({ id, onClose, onChanged }) => {
  const [req, setReq] = useState(null);
  const [note, setNote] = useState("");
  const [assist, setAssist] = useState(null);
  const [assisting, setAssisting] = useState(false);
  const [statusNote, setStatusNote] = useState("");

  useEffect(() => {
    api.get(`/admin/customization/requests/${id}`).then((r) => { setReq(r.data); onChanged(); }).catch(() => toast.error("Could not load request"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const patch = async (body, msg) => {
    try {
      const { data } = await api.patch(`/admin/customization/requests/${id}`, body);
      setReq(data); onChanged(); toast.success(msg);
    } catch (e) { toast.error(e?.response?.data?.detail || "Update failed"); }
  };
  const addNote = async () => {
    if (!note.trim()) return;
    try {
      const { data } = await api.post(`/admin/customization/requests/${id}/notes`, { text: note });
      setReq({ ...req, admin_notes: [...(req.admin_notes || []), data] }); setNote(""); toast.success("Note added");
    } catch { toast.error("Could not add note"); }
  };
  const runAssist = async () => {
    setAssisting(true);
    try { const { data } = await api.post(`/admin/customization/requests/${id}/assist`); setAssist(data); }
    catch { toast.error("Assistant unavailable"); }
    finally { setAssisting(false); }
  };
  const logContact = (channel) => api.post(`/admin/customization/requests/${id}/contact-log`, { text: channel }).catch(() => {});

  if (!req) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#D4AF37]" /></div>;
  const digits = (req.phone || "").replace(/\D/g, "");
  const wa = `https://wa.me/${digits.length === 10 ? "91" + digits : digits}?text=${encodeURIComponent(assist?.draft_reply || `Hi ${req.customer_name}, regarding your Amazing Groups request ${req.reference_id}…`)}`;
  const mail = `mailto:${req.email}?subject=${encodeURIComponent(`Your Amazing Groups request ${req.reference_id}`)}&body=${encodeURIComponent(assist?.draft_reply || "")}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <button onClick={onClose} className="text-xs text-neutral-500 hover:text-white flex items-center gap-1 mb-2"><ChevronLeft size={13} /> Back to list</button>
          <div className="eyebrow mb-1">{TYPE_LABEL[req.request_type] || req.request_type}{req.source ? ` · via ${req.source}` : ""}</div>
          <h2 className="font-display text-3xl text-white">{req.reference_id}</h2>
          <div className="text-xs text-neutral-500 mt-1">Submitted {fmtDate(req.created_at)} · Updated {fmtDate(req.updated_at)}</div>
        </div>
        <Badge status={req.status} />
      </div>

      <div className="grid xl:grid-cols-[1.3fr_1fr] gap-6">
        <div className="space-y-6">
          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="eyebrow mb-3">Customer</div>
            <Row k="Name" v={req.customer_name} /><Row k="Company" v={req.company} /><Row k="Phone" v={req.phone} /><Row k="Email" v={req.email} />
            <div className="flex flex-wrap gap-2 mt-4">
              <a href={wa} target="_blank" rel="noopener noreferrer" onClick={() => logContact("whatsapp")} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><MessageCircle size={12} /> WhatsApp</a>
              <a href={`tel:${req.phone}`} onClick={() => logContact("call")} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><Phone size={12} /> Call</a>
              {req.email && <a href={mail} onClick={() => logContact("email")} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><Mail size={12} /> Email</a>}
            </div>
            <p className="text-[11px] text-neutral-600 mt-2">These open your WhatsApp / phone / email app. Nothing is sent automatically.</p>
          </section>

          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="eyebrow mb-3">Requirement</div>
            {req.products?.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                {req.products.map((p) => {
                  const box = req.gift_box_items?.find((g) => g.product_id === p.id);
                  return (
                    <a key={p.id} href={`/product/${p.id}`} target="_blank" rel="noopener noreferrer" className="bg-[#080808] border border-[#D4AF37]/10">
                      <img src={resolveMedia(p.image_url, 300)} alt={p.name} className="w-full aspect-square object-cover" />
                      <div className="p-2 text-[11px] text-neutral-300 line-clamp-2">{p.name}</div>
                      <div className="px-2 pb-2 text-[10px] text-neutral-500">MOQ {p.moq}{p.price ? ` · ${p.price}` : ""}{box ? ` · ×${box.qty} per box` : ""}</div>
                    </a>
                  );
                })}
              </div>
            )}
            <Row k="Quantity" v={req.quantity} /><Row k="Recipients" v={req.recipients} />
            <Row k="Budget / person" v={req.budget_per_person ? money(req.budget_per_person) : null} /><Row k="Total budget" v={req.total_budget ? money(req.total_budget) : null} />
            <Row k="Occasion" v={req.occasion} /><Row k="Event / delivery date" v={req.event_date} /><Row k="Delivery city" v={req.delivery_city} />
            <Row k="Delivery requirements" v={req.delivery_requirements} /><Row k="Colours" v={req.colours} /><Row k="Variations" v={req.variations} />
            <Row k="Packaging" v={req.packaging} /><Row k="Gift message" v={req.gift_message} />
            <Row k="Branding" v={[req.branding_instructions, Object.entries(req.branding || {}).map(([a, b]) => `${a}: ${b}`).join(", ")].filter(Boolean).join("\n")} />
            <Row k="Customer notes" v={req.notes} />
            <Row k="MOQ warnings" v={req.moq_warnings?.join("\n")} />
            <Row k="Estimate" v={req.estimate ? `${money(req.estimate.per_unit)} per unit · ${money(req.estimate.total)} total (${req.estimate.note})` : "Not available — products have no listed price"} />
            {req.ai_summary && <Row k="Chat summary (consented)" v={req.ai_summary} />}
          </section>

          {req.files && Object.keys(req.files).length > 0 && (
            <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
              <div className="eyebrow mb-3">Uploaded files (private)</div>
              <div className="grid sm:grid-cols-3 gap-4">
                {(req.files.mockups || []).map((u, i) => (
                  <SecureImage key={u} uploadId={u} label={`Final preview – ${req.design?.views?.[i]?.label || `view ${i + 1}`}`} />
                ))}
                {req.files.logo && <SecureImage uploadId={req.files.logo} label="Logo" />}
                {req.files.artwork && <SecureImage uploadId={req.files.artwork} label="Original artwork (SVG)" />}
                {req.files.reference && <SecureImage uploadId={req.files.reference} label="Reference" />}
                {req.files.mockup && <SecureImage uploadId={req.files.mockup} label="Mockup" />}
              </div>
              <p className="text-[11px] text-neutral-500 mt-3">Click an image to open or download it.</p>
            </section>
          )}

          {req.design?.views?.length > 0 && (
            <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5" data-testid="design-details">
              <div className="eyebrow mb-3">Customer design {req.design_approved && <span className="text-emerald-400 normal-case tracking-normal">· approved by customer</span>}</div>
              {req.design.views.map((v, i) => (
                <div key={i} className="mb-4 last:mb-0">
                  <div className="flex items-center gap-3 mb-2">
                    {v.image && <img src={resolveMedia(v.image, 120)} alt="" className="w-10 h-10 object-cover border border-[#D4AF37]/15" />}
                    <span className="text-sm text-white">{v.label}{v.colour ? ` · ${v.colour}` : ""}</span>
                    {v.image && <a href={resolveMedia(v.image)} target="_blank" rel="noopener noreferrer" className="text-[10px] text-[#D4AF37] ml-auto">Original product photo</a>}
                  </div>
                  <ul className="space-y-1 text-xs text-neutral-300">
                    {v.layers.map((l, j) => {
                      const xs = l.corners.map((p) => p[0]), ys = l.corners.map((p) => p[1]);
                      const box = l.corners.length ? `at ${Math.round(Math.min(...xs) * 100)}%,${Math.round(Math.min(...ys) * 100)}% · ${Math.round((Math.max(...xs) - Math.min(...xs)) * 100)}×${Math.round((Math.max(...ys) - Math.min(...ys)) * 100)}% of photo` : "";
                      return (
                        <li key={j} className="flex flex-wrap gap-x-3 border-b border-[#D4AF37]/8 pb-1">
                          <span className="text-[#D4AF37] w-10">{l.type === "logo" ? "Logo" : "Text"}</span>
                          {l.type === "text" && <span className="text-white">“{l.text}”</span>}
                          {l.type === "text" && <span>{l.font}{l.bold ? " bold" : ""}{l.italic ? " italic" : ""} · {l.align}</span>}
                          <span>{l.effect?.replace(/_/g, " ")}{l.color ? ` · ${l.color}` : ""}</span>
                          <span className="text-neutral-500">{box}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          )}

          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="eyebrow mb-3">Quotation draft</div>
            <QuotationEditor req={req} onSaved={(d) => { setReq(d); onChanged(); }} />
          </section>
        </div>

        <div className="space-y-6">
          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5 space-y-3">
            <div className="eyebrow">Status</div>
            <div className="flex flex-wrap gap-1.5">
              {STATUSES.map((s) => (
                <button key={s} type="button" disabled={s === req.status} onClick={() => patch({ status: s, note: statusNote }, `Status: ${s.replace(/_/g, " ")}`)}
                  className={`text-[9px] uppercase tracking-wider px-2 py-1 rounded-full border transition-all ${s === req.status ? STATUS_STYLE[s] : "border-[#D4AF37]/20 text-neutral-400 hover:text-white"}`}>
                  {s.replace(/_/g, " ")}
                </button>
              ))}
            </div>
            <input value={statusNote} onChange={(e) => setStatusNote(e.target.value)} maxLength={500} className={inputCls} placeholder="Optional note for the status change" />
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => patch({ archived: !req.archived }, req.archived ? "Unarchived" : "Archived")} className="btn-ghost-gold !py-2 !px-3 !text-[10px]"><Archive size={12} /> {req.archived ? "Unarchive" : "Archive"}</button>
              {req.status !== "CANCELLED" && (
                <button type="button" onClick={() => window.confirm("Mark this request as cancelled?") && patch({ status: "CANCELLED", note: statusNote }, "Cancelled")} className="btn-ghost-gold !py-2 !px-3 !text-[10px] !text-red-400 !border-red-900"><Ban size={12} /> Cancel</button>
              )}
            </div>
          </section>

          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="eyebrow">Enquiry assistant</div>
              <button type="button" onClick={runAssist} disabled={assisting} className="btn-ghost-gold !py-1.5 !px-3 !text-[10px]">{assisting ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />} Analyse</button>
            </div>
            {!assist ? <p className="text-xs text-neutral-500">Summarises the request, finds missing information and drafts a reply for you to review.</p> : (
              <div className="space-y-3 text-sm">
                <p className="text-neutral-300">{assist.summary}</p>
                {assist.missing.length > 0 && <div className="text-xs text-amber-400">Missing: {assist.missing.join(", ")}</div>}
                {assist.suggested_products?.length > 0 && <div className="text-xs text-neutral-400">Could also suggest: {assist.suggested_products.map((p) => p.name).join(", ")}</div>}
                <textarea rows={8} value={assist.draft_reply} onChange={(e) => setAssist({ ...assist, draft_reply: e.target.value })} className={inputCls} />
                <div className="flex gap-2 items-center">
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(assist.draft_reply); toast.success("Copied"); }} className="btn-ghost-gold !py-1.5 !px-3 !text-[10px]">Copy</button>
                  <span className="text-[10px] text-neutral-500">{assist.method === "gemini" ? "Polished by Gemini (free tier)" : "Rule-based draft"} · {assist.warning}</span>
                </div>
              </div>
            )}
          </section>

          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="eyebrow mb-3">Internal notes</div>
            <div className="space-y-2 mb-3 max-h-60 overflow-y-auto">
              {(req.admin_notes || []).length === 0 && <p className="text-xs text-neutral-500">No notes yet.</p>}
              {(req.admin_notes || []).map((n) => (
                <div key={n.id} className="text-sm border-l-2 border-[#D4AF37]/40 pl-3">
                  <div className="text-neutral-200 whitespace-pre-line">{n.text}</div>
                  <div className="text-[10px] text-neutral-600">{n.by} · {fmtDate(n.at)}</div>
                </div>
              ))}
            </div>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={3000} className={inputCls} placeholder="Add an internal note (not visible to customer)" />
            <button type="button" onClick={addNote} disabled={!note.trim()} className="btn-gold !py-2 !px-4 !text-[10px] mt-2 disabled:opacity-40">Add note</button>
          </section>

          <section className="bg-[#0e0e0e] border border-[#D4AF37]/15 p-5">
            <div className="eyebrow mb-3">History</div>
            <ol className="space-y-2 text-xs">
              {[...(req.history || [])].reverse().map((h, i) => (
                <li key={i} className="text-neutral-400">
                  <span className="text-neutral-200">{h.action.replace(/_/g, " ")}</span>
                  {h.status && <> → {h.status.replace(/_/g, " ")}</>}{h.channel && <> ({h.channel})</>}
                  {h.note && <span className="text-neutral-500"> — {h.note}</span>}
                  <div className="text-[10px] text-neutral-600">{h.by} · {fmtDate(h.at)}</div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
};

const AdminCustomization = () => {
  const [view, setView] = useState("all");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ items: [], total: 0 });
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(() => new URLSearchParams(window.location.search).get("id"));
  const lastUnread = useRef(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [view, status, debounced, sort]);

  const loadSummary = useCallback(() =>
    api.get("/admin/customization/summary").then((r) => {
      if (lastUnread.current !== null && r.data.unread > lastUnread.current) toast.success("New customisation request received");
      lastUnread.current = r.data.unread;
      setSummary(r.data);
    }).catch(() => {}), []);

  const load = useCallback(() => {
    setLoading(true);
    return api.get("/admin/customization/requests", { params: { view, status: status || undefined, q: debounced || undefined, sort, skip: page * PAGE, limit: PAGE } })
      .then((r) => setData(r.data)).catch(() => toast.error("Could not load requests")).finally(() => setLoading(false));
  }, [view, status, debounced, sort, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadSummary(); }, [loadSummary]);

  // Light polling (only while the tab is visible) so new requests appear without reloading.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible" || openId) return;
      loadSummary(); load();
    }, 30000);
    return () => clearInterval(t);
  }, [loadSummary, load, openId]);

  const exportCsv = async () => {
    try {
      const r = await api.get("/admin/customization/export", { params: { view, status: status || undefined, q: debounced || undefined }, responseType: "blob" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(r.data); a.download = `customization-requests-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { toast.error("Export failed"); }
  };

  const countFor = (key) => {
    if (!summary) return "";
    if (key === "all") return summary.total;
    if (key === "new") return summary.new;
    if (key === "completed") return summary.by_status?.COMPLETED || 0;
    if (key === "archived") return summary.archived;
    return summary.by_type?.[key] || 0;
  };

  if (openId) {
    return (
      <div className="p-10 lg:p-14">
        <RequestDetail id={openId} onClose={() => { setOpenId(null); load(); }} onChanged={loadSummary} />
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(data.total / PAGE));

  return (
    <div className="p-10 lg:p-14" data-testid="admin-customization-page">
      <div className="flex items-center justify-between mb-8 gap-4 flex-wrap">
        <div>
          <div className="eyebrow mb-3">Leads</div>
          <h1 className="font-display text-4xl md:text-5xl text-white">Customer Customization Requests</h1>
          {summary && <p className="text-xs text-neutral-500 mt-2">{summary.unread} unread · {summary.new} new</p>}
        </div>
        <div className="flex gap-2">
          <button onClick={exportCsv} className="btn-ghost-gold !py-2 !px-4 !text-xs"><Download size={12} /> Export CSV</button>
          <button onClick={() => { loadSummary(); load(); }} className="btn-ghost-gold !py-2 !px-4 !text-xs"><RefreshCw size={12} /> Refresh</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        {VIEWS.map(([key, label]) => (
          <button key={key} onClick={() => setView(key)} className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${view === key ? "bg-[#D4AF37] text-[#0a0a0d] border-[#D4AF37]" : "text-neutral-400 border-[#D4AF37]/25 hover:text-white"}`}>
            {label} {summary && <span className="opacity-70">({countFor(key)})</span>}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ID, name, company, phone, product…" className="w-full bg-[#0e0e0e] border border-[#D4AF37]/20 focus:border-[#D4AF37] outline-none pl-9 pr-8 py-2.5 text-sm text-white placeholder:text-neutral-600" />
          {q && <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500"><X size={13} /></button>}
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="bg-[#0e0e0e] border border-[#D4AF37]/20 px-3 py-2.5 text-sm text-white">
          <option value="">Any status</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="bg-[#0e0e0e] border border-[#D4AF37]/20 px-3 py-2.5 text-sm text-white">
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          <option value="updated">Recently updated</option><option value="name">Customer A–Z</option>
        </select>
        <span className="text-xs text-neutral-500">{data.total} request{data.total !== 1 ? "s" : ""}</span>
      </div>

      {loading && data.items.length === 0 ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-14 bg-[#141414] animate-pulse" />)}</div>
      ) : data.items.length === 0 ? (
        <div className="text-center py-20 border border-dashed border-[#D4AF37]/20"><p className="text-neutral-400 text-sm">No requests here yet.</p></div>
      ) : (
        <div className="overflow-x-auto border border-[#D4AF37]/15">
          <table className="w-full text-sm">
            <thead className="bg-[#0e0e0e] text-[9px] uppercase tracking-[0.2em] text-neutral-500">
              <tr>{["Request ID", "Customer", "Company", "Type", "Product", "Qty", "Budget", "Submitted", "Status", ""].map((h) => <th key={h} className="text-left px-4 py-3 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id} onClick={() => setOpenId(r.id)} className={`border-t border-[#D4AF37]/10 hover:bg-[#D4AF37]/5 cursor-pointer ${!r.is_read ? "bg-[#D4AF37]/[0.04]" : ""}`}>
                  <td className="px-4 py-3 whitespace-nowrap text-[#D4AF37] font-semibold">{!r.is_read && <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#D4AF37] mr-2 align-middle" />}{r.reference_id}</td>
                  <td className="px-4 py-3 text-white">{r.customer_name}</td>
                  <td className="px-4 py-3 text-neutral-400">{r.company || "—"}</td>
                  <td className="px-4 py-3 text-neutral-400 whitespace-nowrap">{TYPE_LABEL[r.request_type] || r.request_type}</td>
                  <td className="px-4 py-3 text-neutral-400 max-w-[220px] truncate">{r.product_names || "—"}</td>
                  <td className="px-4 py-3 text-neutral-300">{r.quantity || r.recipients || "—"}</td>
                  <td className="px-4 py-3 text-neutral-300 whitespace-nowrap">{r.budget_per_person ? `${money(r.budget_per_person)}/pp` : r.total_budget ? money(r.total_budget) : "—"}</td>
                  <td className="px-4 py-3 text-neutral-500 whitespace-nowrap">{fmtDate(r.created_at)}</td>
                  <td className="px-4 py-3"><Badge status={r.status} /></td>
                  <td className="px-4 py-3 text-[#D4AF37] text-xs whitespace-nowrap">Open →</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6 text-sm text-neutral-400">
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className="btn-ghost-gold !py-1.5 !px-3 disabled:opacity-30"><ChevronLeft size={13} /></button>
          Page {page + 1} of {pages}
          <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="btn-ghost-gold !py-1.5 !px-3 disabled:opacity-30"><ChevronRight size={13} /></button>
        </div>
      )}
    </div>
  );
};

export default AdminCustomization;
