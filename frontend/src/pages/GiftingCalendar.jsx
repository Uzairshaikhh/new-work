import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Trash2, Download, Loader2 } from "lucide-react";
import ToolShell, { Panel, fieldCls } from "../components/ToolShell";
import ProductCard from "../components/ProductCard";
import RequestSubmitForm from "../components/RequestSubmitForm";
import { api } from "../lib/api";

// Fixed-date occasions get exact dates. Lunar festivals vary each year, so we
// show their usual months instead of guessing a date.
const FIXED = [
  { name: "New Year", m: 1, d: 1, q: "diary calendar planner gift set" },
  { name: "Republic Day", m: 1, d: 26, q: "pen keychain badge" },
  { name: "Women's Day", m: 3, d: 8, q: "gift set mug bottle" },
  { name: "Independence Day", m: 8, d: 15, q: "pen keychain badge" },
  { name: "Teachers' Day", m: 9, d: 5, q: "pen diary gift set" },
  { name: "Christmas", m: 12, d: 25, q: "gift set mug hamper" },
];
const LUNAR = [
  { name: "Diwali", window: "usually October – November", q: "gift set hamper diary" },
  { name: "Holi", window: "usually March", q: "gift set" },
  { name: "Eid", window: "date varies by moon sighting", q: "gift set hamper" },
  { name: "Raksha Bandhan", window: "usually August", q: "gift set" },
  { name: "Navratri / Dussehra", window: "usually September – October", q: "gift set" },
];
const EVENT_TYPES = ["Employee Birthday", "Work Anniversary", "Conference", "Company Event", "Client Appreciation", "Annual Celebration", "Employee Onboarding", "Other"];
const TYPE_QUERY = {
  "Employee Birthday": "mug bottle gift set", "Work Anniversary": "gift set pen wallet trophy", Conference: "pen bag notebook keychain",
  "Company Event": "bag bottle t-shirt", "Client Appreciation": "gift set pen wallet", "Annual Celebration": "trophy gift set",
  "Employee Onboarding": "diary pen bottle bag", Other: "gift set",
};
const STORE = "ag_gifting_calendar_v1";
const DAY = 86400000;

const nextDate = (m, d) => {
  const now = new Date();
  let y = now.getFullYear();
  if (new Date(y, m - 1, d) < new Date(now.getFullYear(), now.getMonth(), now.getDate())) y += 1;
  return new Date(y, m - 1, d);
};
const fmt = (dt) => dt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const ymd = (dt) => `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, "0")}${String(dt.getDate()).padStart(2, "0")}`;

const GiftingCalendar = () => {
  const [custom, setCustom] = useState(() => { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } });
  const [draft, setDraft] = useState({ type: EVENT_TYPES[0], title: "", date: "" });
  const [lead, setLead] = useState(21);
  const [selected, setSelected] = useState(null); // {name, date?, q}
  const [recipients, setRecipients] = useState(100);
  const [budget, setBudget] = useState(500);
  const [products, setProducts] = useState([]);
  const [loadingP, setLoadingP] = useState(false);

  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify(custom)); } catch {} }, [custom]);

  const events = useMemo(() => {
    const fixed = FIXED.map((f) => ({ ...f, date: nextDate(f.m, f.d), kind: "festival" }));
    const mine = custom.map((c) => ({ name: c.title || c.type, date: new Date(c.date), q: TYPE_QUERY[c.type], kind: c.type, id: c.id }))
      .filter((c) => !isNaN(c.date));
    return [...fixed, ...mine].sort((a, b) => a.date - b.date);
  }, [custom]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    setLoadingP(true);
    api.get("/ai/recommendations", { params: { q: selected.q, limit: 8 } })
      .then((r) => live && setProducts(r.data.products))
      .catch(() => live && setProducts([]))
      .finally(() => live && setLoadingP(false));
    return () => { live = false; };
  }, [selected]);

  const addEvent = (e) => {
    e.preventDefault();
    if (!draft.date) return;
    setCustom((c) => [...c, { ...draft, id: Date.now().toString(36) }]);
    setDraft({ ...draft, title: "", date: "" });
  };

  const downloadIcs = () => {
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Amazing Groups//Gifting Calendar//EN"];
    events.forEach((ev, i) => {
      const remind = new Date(ev.date.getTime() - lead * DAY);
      lines.push("BEGIN:VEVENT", `UID:ag-${i}-${ymd(ev.date)}@amazinggroups.in`, `DTSTAMP:${ymd(new Date())}T000000Z`,
        `DTSTART;VALUE=DATE:${ymd(remind)}`, `SUMMARY:Order gifts for ${ev.name} (${fmt(ev.date)})`,
        "DESCRIPTION:Reminder from your Amazing Groups gifting calendar. Contact us for a quote.", "END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
    a.download = "gifting-reminders.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const total = (Number(recipients) || 0) * (Number(budget) || 0);

  return (
    <ToolShell feature="calendar" badge="Gifting Calendar" title="Corporate Gifting Calendar"
      subtitle="Plan festivals, birthdays, anniversaries and events ahead of time. We suggest when to order, what to gift and help you budget.">
      <div className="grid lg:grid-cols-[1.2fr_1fr] gap-6">
        <div className="space-y-6">
          <Panel title="Upcoming occasions">
            <div className="flex flex-wrap items-center gap-3 mb-4 text-xs text-gray-400">
              Remind me
              <select value={lead} onChange={(e) => setLead(Number(e.target.value))} className="bg-[#0a0a0a] border border-[#d4af37]/20 rounded px-2 py-1 text-white">
                {[7, 14, 21, 30, 45].map((d) => <option key={d} value={d}>{d} days</option>)}
              </select>
              before (production + delivery time)
              <button type="button" onClick={downloadIcs} className="btn-ghost-gold !py-1.5 !px-3 !text-[11px] ml-auto"><Download size={12} /> Add reminders to my calendar (.ics)</button>
            </div>
            <ul className="divide-y divide-[#d4af37]/10">
              {events.map((ev, i) => {
                const orderBy = new Date(ev.date.getTime() - lead * DAY);
                const late = orderBy < new Date();
                return (
                  <li key={`${ev.name}-${i}`} className="py-3 flex items-center gap-3">
                    <div className="w-14 text-center flex-shrink-0">
                      <div className="text-[10px] uppercase text-amber-brand">{ev.date.toLocaleDateString("en-IN", { month: "short" })}</div>
                      <div className="font-display text-xl text-white leading-none">{ev.date.getDate()}</div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white">{ev.name}</div>
                      <div className={`text-[11px] ${late ? "text-amber-400" : "text-gray-500"}`}>
                        {late ? "Order as soon as possible" : `Order by ${fmt(orderBy)}`} · {ev.kind === "festival" ? "Festival" : ev.kind}
                      </div>
                    </div>
                    <button type="button" onClick={() => setSelected({ name: ev.name, date: ev.date, q: ev.q })} className="btn-ghost-gold !py-1.5 !px-3 !text-[10px]">Plan</button>
                    {ev.id && <button type="button" onClick={() => setCustom((c) => c.filter((x) => x.id !== ev.id))} className="text-gray-500 hover:text-red-400" aria-label="Remove"><Trash2 size={14} /></button>}
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 pt-4 border-t border-[#d4af37]/10">
              <div className="eyebrow mb-2">Festivals with changing dates</div>
              <div className="flex flex-wrap gap-2">
                {LUNAR.map((l) => (
                  <button key={l.name} type="button" onClick={() => setSelected({ name: l.name, q: l.q, window: l.window })}
                    className="px-3 py-1.5 rounded-full border border-[#d4af37]/25 text-xs text-white/80 hover:border-amber-brand" title={l.window}>
                    {l.name} <span className="text-gray-500">· {l.window}</span>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-500 mt-2">Please confirm exact festival dates for the year when planning.</p>
            </div>
          </Panel>
          <Panel title="Add your company dates (saved on this device only)">
            <form onSubmit={addEvent} className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
              <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })} className={fieldCls}>
                {EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
              <input required type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className={fieldCls} />
              <button type="submit" className="btn-amber !py-2.5 !px-4 !text-xs"><CalendarPlus size={13} /> Add</button>
              <input value={draft.title} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={`${fieldCls} sm:col-span-3`} placeholder="Label (optional) e.g. Sales Kick-off 2027" />
            </form>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title={selected ? `Plan: ${selected.name}${selected.date ? ` (${fmt(selected.date)})` : selected.window ? ` (${selected.window})` : ""}` : "Plan an occasion"}>
            {!selected ? (
              <p className="text-sm text-gray-500">Choose “Plan” next to an occasion to see suggestions and budget.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="eyebrow block mb-1.5">Recipients</label>
                    <input type="number" min={1} value={recipients} onChange={(e) => setRecipients(e.target.value)} className={fieldCls} />
                  </div>
                  <div>
                    <label className="eyebrow block mb-1.5">Budget / person (₹)</label>
                    <input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} className={fieldCls} />
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#0e0e13] border border-[#d4af37]/10 text-sm flex justify-between mb-4">
                  <span className="text-gray-400">Planned total budget</span>
                  <span className="text-amber-brand font-semibold">₹{total.toLocaleString("en-IN")}</span>
                </div>
                <div className="eyebrow mb-2">Suggested from our catalogue</div>
                {loadingP ? <Loader2 className="animate-spin text-amber-brand" size={16} /> : (
                  <div className="grid grid-cols-2 gap-3 mb-5">
                    {products.slice(0, 4).map((p) => <ProductCard key={p.id} product={p} compact />)}
                  </div>
                )}
                <RequestSubmitForm
                  key={selected.name}
                  submitLabel="Request a Quote for this Occasion"
                  buildPayload={() => ({
                    request_type: "corporate_gifting", source: "calendar", occasion: selected.name,
                    event_date: selected.date ? selected.date.toISOString().slice(0, 10) : selected.window || "",
                    recipients: Number(recipients) || null, quantity: Number(recipients) || null,
                    budget_per_person: Number(budget) || null, total_budget: total || null,
                    product_ids: products.slice(0, 4).map((p) => p.id),
                  })}
                />
              </>
            )}
          </Panel>
        </div>
      </div>
    </ToolShell>
  );
};

export default GiftingCalendar;
