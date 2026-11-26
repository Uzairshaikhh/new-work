import { useEffect, useState, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, Search, X, ArrowUpDown } from "lucide-react";
import { api } from "../lib/api";
import useSEO from "../hooks/useSEO";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import ProductCard from "../components/ProductCard";
import ScrollablePills from "../components/ScrollablePills";

const PAGE_SIZE = 24;

// Only the first, unfiltered page is cached so repeat visits render instantly.
const CACHE_KEY = "ag_products_v2";
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; } };
const writeCache = (data) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch {} };

const AllProducts = () => {
  const cache = readCache();
  const [products, setProducts] = useState(cache?.items || []);
  const [total, setTotal] = useState(cache?.total || 0);
  const [categories, setCategories] = useState(cache?.categories || []);
  const [loading, setLoading] = useState(!cache);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [searchParams, setSearchParams] = useSearchParams();
  const reqId = useRef(0);

  const activeCat = searchParams.get("category") || "";

  useSEO({
    title: "All Products",
    description:
      "Browse all premium corporate gifts from Amazing Groups — custom wallets, bottles, diaries & more. Bulk orders, pan-India delivery.",
  });

  useEffect(() => {
    api.get("/categories").then((c) => setCategories(c.data)).catch(() => {});
  }, []);

  // Debounce typing so we don't hit the server on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchPage = (skip) =>
    api.get("/products/page", {
      params: { skip, limit: PAGE_SIZE, sort: sortBy, q: debounced || undefined, category_id: activeCat || undefined },
    });

  // First page whenever filters change
  useEffect(() => {
    const id = ++reqId.current;
    const isDefault = !debounced && !activeCat && sortBy === "default";
    if (!(isDefault && cache)) setLoading(true);
    fetchPage(0)
      .then((r) => {
        if (id !== reqId.current) return; // a newer request superseded this one
        setProducts(r.data.items);
        setTotal(r.data.total);
        if (isDefault) writeCache({ items: r.data.items, total: r.data.total, categories });
      })
      .catch(() => {})
      .finally(() => id === reqId.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, activeCat, sortBy]);

  const loadMore = () => {
    if (loadingMore) return;
    setLoadingMore(true);
    const id = reqId.current;
    fetchPage(products.length)
      .then((r) => {
        if (id !== reqId.current) return;
        setProducts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...r.data.items.filter((p) => !seen.has(p.id))];
        });
        setTotal(r.data.total);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  };

  const filtered = products;
  const visible = products;
  const hasMore = products.length < total;

  const setCategory = (id) => {
    if (id) setSearchParams({ category: id });
    else setSearchParams({});
  };

  return (
    <div className="min-h-screen bg-[#0a0a0d]" data-testid="all-products-page">
      <Navbar />

      {/* Page header */}
      <section className="hero-gradient border-b border-[#d4af37]/15 py-10 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-white/70 hover:text-amber-brand mb-5 transition-colors"
          >
            <ChevronLeft size={15} /> Back to Home
          </Link>
          <h1 className="font-display text-3xl md:text-4xl text-white leading-tight">
            All Products
          </h1>
          <p className="text-gray-400 text-sm mt-2">
            Premium corporate gifts — custom branded for your business.
          </p>
        </div>
      </section>

      {/* Filters bar */}
      <section className="border-b border-[#d4af37]/10 bg-[#0a0a0d] px-6 lg:px-10 py-3">
        <div className="max-w-[1280px] mx-auto flex items-center gap-2.5">
          {/* Search — fixed, doesn't scroll */}
          <div className="relative flex-shrink-0">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            <input
              type="text"
              placeholder="Search..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="bg-[#15151a] border border-[#d4af37]/20 rounded-full pl-8 pr-8 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-amber-brand w-40 transition-colors"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Sort By */}
          <div className="relative flex-shrink-0 flex items-center gap-1.5">
            <ArrowUpDown size={12} className="text-gray-500" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-[#15151a] border border-[#d4af37]/20 rounded-full pl-2 pr-6 py-1.5 text-xs text-white focus:outline-none focus:border-amber-brand appearance-none cursor-pointer"
            >
              <option value="default">Default</option>
              <option value="az">Name A–Z</option>
              <option value="za">Name Z–A</option>
              <option value="newest">Newest</option>
            </select>
          </div>

          {/* Divider */}
          <div className="h-5 w-px bg-[#d4af37]/15 flex-shrink-0" />

          {/* Scrollable category pills */}
          <div className="flex-1 min-w-0">
            <ScrollablePills>
              <button
                onClick={() => setCategory("")}
                className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                  !activeCat
                    ? "bg-amber-brand text-[#0a0a0d] border-amber-brand"
                    : "bg-transparent text-white/70 border-[#d4af37]/25 hover:border-amber-brand hover:text-white"
                }`}
              >
                All
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                    activeCat === c.id
                      ? "bg-amber-brand text-[#0a0a0d] border-amber-brand"
                      : "bg-transparent text-white/70 border-[#d4af37]/25 hover:border-amber-brand hover:text-white"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </ScrollablePills>
          </div>
        </div>
      </section>

      {/* Products grid */}
      <section className="py-8 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto">
          {loading ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="aspect-[3/4] bg-[#15151a] rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 border border-dashed border-[#d4af37]/20 rounded-lg">
              <p className="text-gray-400 text-xs uppercase tracking-wider">No products found</p>
              {(query || activeCat) && (
                <button
                  onClick={() => { setQuery(""); setCategory(""); }}
                  className="mt-4 text-xs text-amber-brand hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="text-[11px] text-gray-600 mb-4 uppercase tracking-wider">
                {total} product{total !== 1 ? "s" : ""}
              </p>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {visible.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              {hasMore && (
                <div className="text-center mt-10">
                  <button
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="btn-amber !py-2.5 !px-8 !text-sm disabled:opacity-60"
                  >
                    {loadingMore ? "Loading…" : `Load More (${total - visible.length} remaining)`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default AllProducts;
