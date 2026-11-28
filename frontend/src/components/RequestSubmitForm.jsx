import { useRef, useState } from "react";
import { CheckCircle, Loader2, Send, AlertTriangle } from "lucide-react";
import { api } from "../lib/api";
import { newClientToken, uploadCustomerFile, errorMessage } from "../lib/customization";

const inputCls =
  "w-full bg-[#0a0a0a] border border-[#d4af37]/20 focus:border-[#d4af37] outline-none px-4 py-3 text-white text-sm font-light";

/**
 * Shared contact + submit block for every customisation workflow.
 *  - buildPayload(): returns the request-specific fields (request_type, product_ids, ...)
 *  - getFiles(): optional async fn returning { logo?, reference?, mockup?, artwork?: Blob, mockups?: Blob[] }
 * Success is shown ONLY after the backend confirms the save, with its reference ID.
 */
const RequestSubmitForm = ({ buildPayload, getFiles, submitLabel = "Submit Request", extraFields = null, disabled = false, onSubmitted }) => {
  const [form, setForm] = useState({ customer_name: "", company: "", phone: "", email: "", notes: "", website: "" });
  const [state, setState] = useState({ loading: false, error: "", warning: "", ref: "" });
  const tokenRef = useRef(newClientToken());
  const uploadedRef = useRef({}); // keep upload ids across retries

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (state.loading) return;
    setState({ loading: true, error: "", warning: "", ref: "" });
    let warning = "";
    try {
      const specific = (await buildPayload?.()) || {};
      if (getFiles) {
        const files = (await getFiles()) || {};
        for (const [key, value] of Object.entries(files)) {
          // `mockups` is a list (one finished preview per product view); everything else is one file
          const list = Array.isArray(value) ? value : [value];
          const kind = key === "mockups" ? "mockup" : key;
          for (let i = 0; i < list.length; i++) {
            const slot = Array.isArray(value) ? `${key}:${i}` : key;
            if (!list[i] || uploadedRef.current[slot]) continue;
            try {
              uploadedRef.current[slot] = await uploadCustomerFile(list[i], kind);
            } catch (err) {
              warning = `Your ${kind} image could not be uploaded (${err.message}) — the request was still sent; our team may ask you to share it on WhatsApp.`;
            }
          }
        }
      }
      const payload = {
        ...form,
        ...specific,
        logo_upload_id: uploadedRef.current.logo || "",
        reference_upload_id: uploadedRef.current.reference || "",
        mockup_upload_id: uploadedRef.current.mockup || "",
        mockup_upload_ids: Object.keys(uploadedRef.current).filter((k) => k.startsWith("mockups:")).sort().map((k) => uploadedRef.current[k]),
        artwork_upload_id: uploadedRef.current.artwork || "",
        client_token: tokenRef.current,
      };
      const { data } = await api.post("/customization/submit", payload);
      setState({ loading: false, error: "", warning, ref: data.reference_id });
      onSubmitted?.(data);
    } catch (err) {
      // Same token is kept, so pressing submit again cannot create a duplicate.
      setState({ loading: false, error: errorMessage(err, "Could not submit your request. Please try again."), warning, ref: "" });
    }
  };

  if (state.ref) {
    return (
      <div className="text-center py-8 border border-[#d4af37]/20 rounded-xl bg-[#15151a]/60" data-testid="request-success">
        <CheckCircle size={40} className="text-emerald-400 mx-auto mb-3" />
        <h3 className="font-display text-xl text-white mb-2">Request submitted successfully</h3>
        <p className="text-gray-400 text-sm">
          Your reference ID is <span className="text-amber-brand font-bold tracking-wider">{state.ref}</span>
        </p>
        <p className="text-gray-500 text-xs mt-2">Our team will contact you shortly. Please quote this ID in any follow-up.</p>
        {state.warning && <p className="text-amber-400 text-xs mt-3 max-w-md mx-auto">{state.warning}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="request-submit-form">
      {extraFields}
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="eyebrow block mb-1.5">Your Name *</label>
          <input required minLength={2} maxLength={120} value={form.customer_name} onChange={set("customer_name")} className={inputCls} placeholder="e.g. Rahul Mehta" />
        </div>
        <div>
          <label className="eyebrow block mb-1.5">Company</label>
          <input maxLength={160} value={form.company} onChange={set("company")} className={inputCls} placeholder="Company name" />
        </div>
        <div>
          <label className="eyebrow block mb-1.5">Phone / WhatsApp *</label>
          <input required type="tel" minLength={7} maxLength={20} value={form.phone} onChange={set("phone")} className={inputCls} placeholder="+91 98XXX XXXXX" />
        </div>
        <div>
          <label className="eyebrow block mb-1.5">Email</label>
          <input type="email" maxLength={160} value={form.email} onChange={set("email")} className={inputCls} placeholder="you@company.com" />
        </div>
      </div>
      <div>
        <label className="eyebrow block mb-1.5">Anything else we should know?</label>
        <textarea rows={2} maxLength={3000} value={form.notes} onChange={set("notes")} className={`${inputCls} resize-none`} placeholder="Delivery city, deadline, colours, special instructions…" />
      </div>
      {/* Honeypot: hidden from people, bots fill it */}
      <input type="text" name="website" value={form.website} onChange={set("website")} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      {state.error && (
        <div className="flex items-start gap-2 text-sm text-red-400" role="alert">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> {state.error}
        </div>
      )}
      <button type="submit" disabled={state.loading || disabled} className="btn-amber w-full !py-3 disabled:opacity-60">
        {state.loading ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
        {state.loading ? "Submitting…" : state.error ? "Try Again" : submitLabel}
      </button>
      <p className="text-[11px] text-gray-500 text-center">We only use your details to respond to this request.</p>
    </form>
  );
};

export default RequestSubmitForm;
