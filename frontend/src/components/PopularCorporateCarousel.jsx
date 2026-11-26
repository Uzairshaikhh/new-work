import { useRef, useState, useEffect, useCallback } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ProductCard from "./ProductCard";

// Horizontal, touch-friendly carousel using native scroll-snap (no extra JS
// library, so it adds almost nothing to page weight). Reuses ProductCard.
const PopularCorporateCarousel = ({ data }) => {
  const trackRef = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    updateEdges();
    window.addEventListener("resize", updateEdges);
    return () => window.removeEventListener("resize", updateEdges);
  }, [updateEdges, data]);

  const scrollBy = (dir) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <section className="py-14 px-6 lg:px-10" data-testid="popular-corporate-section">
      <div className="max-w-[1280px] mx-auto">
        <div className="flex items-end justify-between mb-8 gap-4">
          <div>
            <div className="eyebrow mb-2">Corporate Favourites</div>
            <h2 className="font-display text-2xl md:text-3xl lg:text-4xl text-white leading-tight">
              {data.heading || "Popular Corporate Products"}
            </h2>
            {data.subtitle && <p className="text-white/50 text-sm mt-2 max-w-2xl">{data.subtitle}</p>}
          </div>
          <div className="hidden sm:flex gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => scrollBy(-1)}
              disabled={edges.start}
              aria-label="Previous products"
              className="w-9 h-9 rounded-full border border-[#d4af37]/30 text-[#d4af37] flex items-center justify-center hover:bg-[#d4af37]/10 disabled:opacity-30 transition-all"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() => scrollBy(1)}
              disabled={edges.end}
              aria-label="Next products"
              className="w-9 h-9 rounded-full border border-[#d4af37]/30 text-[#d4af37] flex items-center justify-center hover:bg-[#d4af37]/10 disabled:opacity-30 transition-all"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        <div
          ref={trackRef}
          onScroll={updateEdges}
          className="flex gap-3 md:gap-4 overflow-x-auto snap-x snap-mandatory pb-2 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {data.products.map((p) => (
            <div key={p.id} className="snap-start flex-shrink-0 w-[46%] sm:w-[31%] md:w-[23%] lg:w-[19%]">
              <ProductCard product={p} showMeta />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default PopularCorporateCarousel;
