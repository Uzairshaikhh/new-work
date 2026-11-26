import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, Loader2 } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import useSEO from "../hooks/useSEO";
import { getAIConfig } from "../lib/customization";
import { waLink } from "../lib/brand";

// Common page frame for the gifting tools - same header/hero/footer styling
// as the existing storefront pages (e.g. All Products).
const ToolShell = ({ feature, title, subtitle, badge, children, seoTitle, seoDescription }) => {
  const [cfg, setCfg] = useState(null);
  useSEO({ title: seoTitle || title, description: seoDescription || subtitle });
  useEffect(() => { getAIConfig().then(setCfg); }, []);
  const enabled = cfg && (cfg.features?.[feature] ?? false);

  return (
    <div className="min-h-screen bg-[#0a0a0d]">
      <Navbar />
      <section className="hero-gradient border-b border-[#d4af37]/15 py-10 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto">
          <Link to="/gifting-tools" className="inline-flex items-center gap-1.5 text-sm font-medium text-white/70 hover:text-amber-brand mb-5 transition-colors">
            <ChevronLeft size={15} /> Gifting Tools
          </Link>
          {badge && <div className="eyebrow mb-2">{badge}</div>}
          <h1 className="font-display text-3xl md:text-4xl text-white leading-tight">{title}</h1>
          {subtitle && <p className="text-gray-400 text-sm mt-2 max-w-2xl">{subtitle}</p>}
        </div>
      </section>
      <section className="py-8 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto">
          {!cfg ? (
            <div className="flex justify-center py-20"><Loader2 className="animate-spin text-amber-brand" /></div>
          ) : !enabled ? (
            <div className="text-center py-16 border border-dashed border-[#d4af37]/20 rounded-lg">
              <p className="text-gray-300 text-sm">This tool is temporarily unavailable.</p>
              <p className="text-gray-500 text-xs mt-2">You can still browse our products or send your requirement directly.</p>
              <div className="flex gap-3 justify-center mt-6">
                <Link to="/products" className="btn-primary !py-2.5 !px-6 !text-sm">Browse Products</Link>
                <a href={waLink("Hi Amazing Groups, I'd like a customised gifting quote.")} target="_blank" rel="noopener noreferrer" className="btn-amber !py-2.5 !px-6 !text-sm">WhatsApp Us</a>
              </div>
            </div>
          ) : (
            children
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
};

export const Panel = ({ title, children, className = "" }) => (
  <div className={`bg-[#15151a]/80 border border-[#d4af37]/12 rounded-xl p-5 ${className}`}>
    {title && <div className="eyebrow mb-4">{title}</div>}
    {children}
  </div>
);

export const fieldCls =
  "w-full bg-[#0a0a0a] border border-[#d4af37]/20 focus:border-[#d4af37] outline-none px-4 py-2.5 text-white text-sm font-light rounded-lg";

export default ToolShell;
