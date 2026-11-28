import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X, Send, Mic, MicOff, Volume2, VolumeX, Loader2, Sparkles, ClipboardList } from "lucide-react";
import { api, resolveMedia } from "../lib/api";
import { getAIConfig, errorMessage } from "../lib/customization";
import RequestSubmitForm from "./RequestSubmitForm";

// Predefined UI text (not machine translated).
const UI = {
  en: {
    title: "Gift Concierge", hello: "Hi! Tell me what you need — occasion, number of people, budget and any products you have in mind.",
    example: "e.g. Diwali gifts for 150 employees within ₹500 each, diary and bottle with logo",
    placeholder: "Describe your gifting requirement…", enquire: "Get a quote for these", source: "Send this requirement to our team", consent: "Include this chat summary with my request",
    rule: "Suggestions from our catalogue rules", ai: "Suggestions phrased by AI (Gemini free tier)", noVoice: "Voice input isn't supported in this browser — please type instead.",
    listening: "Listening…", view: "View", off: "The gift assistant is currently unavailable. You can still browse products or contact us.",
    tools: "More tools:", box: "Gift Box Designer", brand: "Branding Studio", visual: "Visual Search", cal: "Gifting Calendar",
  },
  hi: {
    title: "गिफ्ट सहायक", hello: "नमस्ते! बताइए आपको क्या चाहिए — अवसर, कितने लोग, बजट और कौन से प्रोडक्ट।",
    example: "जैसे: दिवाली के लिए 150 कर्मचारियों के लिए ₹500 तक, डायरी और बोतल लोगो के साथ",
    placeholder: "अपनी गिफ्टिंग ज़रूरत लिखें…", enquire: "इनका कोटेशन पाएं", source: "यह ज़रूरत हमारी टीम को भेजें", consent: "इस चैट का सारांश मेरी रिक्वेस्ट में जोड़ें",
    rule: "हमारे कैटलॉग नियमों से सुझाव", ai: "AI (Gemini फ्री टियर) द्वारा सुझाव", noVoice: "इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है — कृपया टाइप करें।",
    listening: "सुन रहे हैं…", view: "देखें", off: "गिफ्ट सहायक अभी उपलब्ध नहीं है। आप प्रोडक्ट देख सकते हैं या हमसे संपर्क कर सकते हैं।",
    tools: "और टूल:", box: "गिफ्ट बॉक्स डिज़ाइनर", brand: "ब्रांडिंग स्टूडियो", visual: "विज़ुअल सर्च", cal: "गिफ्टिंग कैलेंडर",
  },
  mr: {
    title: "गिफ्ट सहाय्यक", hello: "नमस्कार! तुम्हाला काय हवे ते सांगा — प्रसंग, किती लोक, बजेट आणि कोणती उत्पादने.",
    example: "उदा. दिवाळीसाठी 150 कर्मचाऱ्यांसाठी ₹500 पर्यंत, डायरी आणि बाटली लोगोसह",
    placeholder: "तुमची गिफ्टिंगची गरज लिहा…", enquire: "यांचे कोटेशन मिळवा", source: "ही गरज आमच्या टीमला पाठवा", consent: "या चॅटचा सारांश माझ्या विनंतीत जोडा",
    rule: "आमच्या कॅटलॉग नियमांवरून सूचना", ai: "AI (Gemini फ्री टियर) कडून सूचना", noVoice: "या ब्राउझरमध्ये व्हॉइस इनपुट उपलब्ध नाही — कृपया टाइप करा.",
    listening: "ऐकत आहे…", view: "पहा", off: "गिफ्ट सहाय्यक सध्या उपलब्ध नाही. तुम्ही उत्पादने पाहू शकता किंवा आमच्याशी संपर्क साधू शकता.",
    tools: "इतर टूल्स:", box: "गिफ्ट बॉक्स डिझायनर", brand: "ब्रँडिंग स्टुडिओ", visual: "व्हिज्युअल सर्च", cal: "गिफ्टिंग कॅलेंडर",
  },
};
const SPEECH_LANG = { en: "en-IN", hi: "hi-IN", mr: "mr-IN" };

const SpeechRecognition = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

const ConciergeWidget = ({ onClose }) => {
  const [cfg, setCfg] = useState(null);
  const [lang, setLang] = useState(() => localStorage.getItem("ag_concierge_lang") || "en");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const [enquiry, setEnquiry] = useState(null); // last result being turned into an enquiry
  const [consent, setConsent] = useState(true);
  const recRef = useRef(null);
  const endRef = useRef(null);
  const t = UI[lang] || UI.en;

  useEffect(() => { getAIConfig().then(setCfg); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, enquiry]);
  useEffect(() => () => { recRef.current?.abort?.(); window.speechSynthesis?.cancel?.(); }, []);

  const features = cfg?.features || {};
  const available = cfg && features.concierge;
  const voiceOn = features.voice && !!SpeechRecognition;
  const langs = features.multilingual ? ["en", "hi", "mr"] : ["en"];

  const chooseLang = (l) => { setLang(l); localStorage.setItem("ag_concierge_lang", l); };

  const say = (text) => {
    if (!speak || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = SPEECH_LANG[lang];
    window.speechSynthesis.speak(u);
  };

  const send = async (text, viaVoice = false) => {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setInput("");
    setEnquiry(null);
    setMessages((m) => [...m, { role: "user", text: msg }]);
    setBusy(true);
    try {
      // earlier customer messages give context ("make it 200", "with logo")
      const history = messages.filter((m) => m.role === "user").slice(-3).map((m) => m.text);
      const { data } = await api.post("/ai/concierge", { message: msg, language: lang, voice: viaVoice, history });
      setMessages((m) => [...m, { role: "bot", ...data, query: msg }]);
      say(data.reply);
    } catch (e) {
      setMessages((m) => [...m, { role: "bot", reply: e?.response?.status === 503 ? t.off : errorMessage(e), products: [], error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    if (!SpeechRecognition) {
      setMessages((m) => [...m, { role: "bot", reply: t.noVoice, products: [] }]);
      return;
    }
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SpeechRecognition();
    rec.lang = SPEECH_LANG[lang];
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const said = e.results?.[0]?.[0]?.transcript || "";
      if (said) { setUsedVoice(true); send(said, true); }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const lastBot = [...messages].reverse().find((m) => m.role === "bot" && !m.error && (m.products?.length || m.can_request));

  const buildPayload = () => {
    const r = enquiry?.requirements || {};
    const summary = messages
      .filter((m) => m.role === "user")
      .map((m) => `Customer: ${m.text}`)
      .concat(enquiry?.products?.length ? [`Assistant suggested: ${enquiry.products.map((p) => p.name).join(", ")}`] : [])
      .concat(enquiry?.unavailable?.length ? [`Not in online catalogue: ${enquiry.unavailable.join(", ")}`] : [])
      .join("\n")
      .slice(0, 2900);
    return {
      request_type: enquiry?.products?.length ? "concierge" : "custom_product",
      source: usedVoice ? "voice" : "chat",
      product_ids: (enquiry?.products || []).map((p) => p.id),
      quantity: r.quantity || null,
      recipients: r.quantity || null,
      budget_per_person: r.budget_per_person || null,
      total_budget: r.total_budget || null,
      occasion: r.occasion || "",
      delivery_city: r.delivery_city || "",
      colours: (r.colours || []).join(", "),
      branding_instructions: r.branding ? "Logo branding requested" : "",
      ai_summary: summary,
      ai_summary_consent: consent,
      language: lang,
    };
  };

  return (
    <div
      className="fixed bottom-2 right-2 left-2 sm:left-auto sm:bottom-6 sm:right-24 sm:w-[400px] z-[70] max-h-[78vh] sm:max-h-[85vh] flex flex-col bg-[#0e0e13] border border-[#d4af37]/30 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.6)] overflow-hidden animate-fade-in"
      role="dialog"
      aria-label={t.title}
      data-testid="concierge-widget"
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[#d4af37]/15 bg-[#15151a]">
        <Sparkles size={16} className="text-amber-brand" />
        <div className="font-display text-base text-white flex-1">{t.title}</div>
        {langs.length > 1 && (
          <div className="flex rounded-full border border-[#d4af37]/25 overflow-hidden text-[10px] font-semibold">
            {langs.map((l) => (
              <button key={l} onClick={() => chooseLang(l)} className={`px-2 py-1 ${lang === l ? "bg-[#d4af37] text-[#0a0a0d]" : "text-white/60 hover:text-white"}`}>
                {l === "en" ? "EN" : l === "hi" ? "हिं" : "मरा"}
              </button>
            ))}
          </div>
        )}
        {window.speechSynthesis && (
          <button onClick={() => setSpeak((s) => !s)} aria-label="Read replies aloud" className="text-white/60 hover:text-amber-brand p-1">
            {speak ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        )}
        <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white p-1"><X size={18} /></button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm">
        {!cfg && <div className="flex justify-center py-6"><Loader2 className="animate-spin text-amber-brand" size={18} /></div>}
        {cfg && !available && <p className="text-gray-400 text-sm">{t.off}</p>}
        {available && (
          <div className="text-gray-300">
            <p>{t.hello}</p>
            <button onClick={() => send(t.example.replace(/^(e\.g\.|जैसे:|उदा\.)\s*/, ""))} className="mt-2 text-left text-xs text-amber-brand/80 hover:text-amber-brand italic">{t.example}</button>
          </div>
        )}

        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <div className="bg-[#d4af37] text-[#0a0a0d] rounded-2xl rounded-br-sm px-3 py-2 max-w-[85%]">{m.text}</div>
            </div>
          ) : (
            <div key={i} className="space-y-2">
              <div className={`bg-[#15151a] border border-[#d4af37]/12 rounded-2xl rounded-bl-sm px-3 py-2 ${m.error ? "text-red-300" : "text-gray-200"}`}>
                {m.reply}
                {m.method && (
                  <div className="mt-1.5 text-[10px] uppercase tracking-wider text-gray-500">{m.method === "gemini" ? t.ai : t.rule}</div>
                )}
                {m.ai_note && <div className="mt-1 text-[11px] text-amber-400/80">{m.ai_note}</div>}
              </div>
              {m.products?.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {m.products.map((p) => (
                    <Link key={p.id} to={`/product/${p.id}`} onClick={onClose} className="block bg-[#15151a] border border-[#d4af37]/12 hover:border-[#d4af37]/40 rounded-lg overflow-hidden transition-colors">
                      <img src={resolveMedia(p.image_url, 300)} alt={p.name} loading="lazy" className="w-full aspect-square object-cover" />
                      <div className="p-2">
                        <div className="text-[11px] text-white line-clamp-2 leading-snug">{p.name}</div>
                        <div className="text-[10px] text-gray-500 mt-0.5">MOQ {p.moq || 1}{p.price ? ` · ${p.price}` : ""}</div>
                        {p.reason && <div className="text-[10px] text-amber-brand/70 mt-0.5 line-clamp-2">{p.reason}</div>}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
              {m.combos?.length > 0 && (
                <div className="text-[11px] text-gray-400">💡 {m.combos[0].items.map((x) => x.name).join(" + ")}</div>
              )}
              {m === lastBot && !enquiry && (
                <button onClick={() => setEnquiry(m)} className="btn-amber w-full !py-2 !text-xs">
                  <ClipboardList size={13} /> {m.products?.length ? t.enquire : t.source}
                </button>
              )}
            </div>
          )
        )}
        {busy && <Loader2 className="animate-spin text-amber-brand" size={16} />}

        {enquiry && (
          <div className="pt-2 border-t border-[#d4af37]/15">
            <RequestSubmitForm
              buildPayload={buildPayload}
              submitLabel={enquiry.products?.length ? t.enquire : t.source}
              extraFields={
                <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="accent-[#d4af37]" />
                  {t.consent}
                </label>
              }
            />
          </div>
        )}

        {available && (
          <div className="text-[11px] text-gray-500 pt-1">
            {t.tools}{" "}
            {features.giftbox && <Link onClick={onClose} to="/gift-box-designer" className="text-amber-brand/80 hover:text-amber-brand mr-2">{t.box}</Link>}
            {features.branding && <Link onClick={onClose} to="/branding-studio" className="text-amber-brand/80 hover:text-amber-brand mr-2">{t.brand}</Link>}
            {features.visual_search && <Link onClick={onClose} to="/visual-search" className="text-amber-brand/80 hover:text-amber-brand mr-2">{t.visual}</Link>}
            {features.calendar && <Link onClick={onClose} to="/gifting-calendar" className="text-amber-brand/80 hover:text-amber-brand">{t.cal}</Link>}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      {available && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-center gap-2 p-3 border-t border-[#d4af37]/15 bg-[#15151a]">
          {voiceOn && (
            <button type="button" onClick={toggleMic} aria-label="Speak your requirement"
              className={`w-9 h-9 flex-shrink-0 rounded-full border flex items-center justify-center transition-colors ${listening ? "bg-red-500/20 border-red-500 text-red-400" : "border-[#d4af37]/30 text-amber-brand hover:bg-[#d4af37]/10"}`}>
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
          )}
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={listening ? t.listening : t.placeholder}
            maxLength={1000}
            className="flex-1 min-w-0 bg-[#0a0a0a] border border-[#d4af37]/20 focus:border-[#d4af37] outline-none rounded-full px-4 py-2 text-sm text-white placeholder:text-gray-500"
          />
          <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="w-9 h-9 flex-shrink-0 rounded-full bg-[#d4af37] text-[#0a0a0d] flex items-center justify-center disabled:opacity-40">
            <Send size={14} />
          </button>
        </form>
      )}
    </div>
  );
};

export default ConciergeWidget;
