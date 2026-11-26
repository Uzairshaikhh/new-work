import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Gift, Stamp, ScanSearch, CalendarDays, Sparkles, ArrowRight } from "lucide-react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import useSEO from "../hooks/useSEO";
import { getAIConfig } from "../lib/customization";

const TOOLS = [
  { key: "giftbox", to: "/gift-box-designer", icon: Gift, title: "Gift Box Designer", desc: "Combine real products, packaging, your logo and a message into a custom gift box." },
  { key: "branding", to: "/branding-studio", icon: Stamp, title: "Branding Studio", desc: "Preview your logo on any product — position, size and colour — then request a proof." },
  { key: "visual_search", to: "/visual-search", icon: ScanSearch, title: "Visual Search", desc: "Upload a reference photo and find products with similar colours and tones." },
  { key: "calendar", to: "/gifting-calendar", icon: CalendarDays, title: "Gifting Calendar", desc: "Plan festivals, birthdays and events with order-by reminders and budgets." },
];

const GiftingTools = () => {
  const [cfg, setCfg] = useState(null);
  useSEO({ title: "Gifting Tools", description: "Design gift boxes, preview your logo on products, and plan corporate gifting with Amazing Groups' free tools." });
  useEffect(() => { getAIConfig().then(setCfg); }, []);
  const on = (k) => !cfg || cfg.features?.[k];

  return (
    <div className="min-h-screen bg-[#0a0a0d]">
      <Navbar />
      <section className="hero-gradient border-b border-[#d4af37]/15 py-10 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto">
          <div className="eyebrow mb-2">Plan · Design · Brand</div>
          <h1 className="font-display text-3xl md:text-4xl text-white leading-tight">Gifting Tools</h1>
          <p className="text-gray-400 text-sm mt-2 max-w-2xl">Free tools to plan and customise your corporate gifts. Every request you send reaches our team directly, with a reference ID.</p>
        </div>
      </section>
      <section className="py-10 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {TOOLS.filter((t) => on(t.key)).map(({ key, to, icon: Icon, title, desc }) => (
            <Link key={key} to={to} className="group block bg-[#15151a] border border-[#d4af37]/15 rounded-xl p-6 hover:border-[#d4af37]/40 transition-all hover:-translate-y-0.5">
              <div className="w-11 h-11 rounded-lg bg-[#d4af37]/10 flex items-center justify-center mb-4 group-hover:bg-[#d4af37]/20 transition-colors">
                <Icon size={20} className="text-amber-brand" />
              </div>
              <h2 className="font-display text-lg text-white mb-2 flex items-center justify-between">{title}<ArrowRight size={15} className="text-amber-brand group-hover:translate-x-1 transition-transform" /></h2>
              <p className="text-sm text-gray-400 leading-relaxed">{desc}</p>
            </Link>
          ))}
        </div>
        {on("concierge") && (
          <div className="max-w-[1280px] mx-auto mt-6 text-sm text-gray-400 flex items-center gap-2">
            <Sparkles size={14} className="text-amber-brand" /> Not sure what to choose? Tap <span className="text-amber-brand">Gift Assistant</span> at the bottom-right and describe your requirement.
          </div>
        )}
      </section>
      <Footer />
    </div>
  );
};

export default GiftingTools;
