import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  X,
  ShieldCheck,
  Truck,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";

type Variant = {
  weight: string;
  price: number;
  regular_price?: number;
};

type Product = {
  _id: string;
  name: string;
  subtitle?: string;
  description?: string;
  category: string;

  // MongoDB compatibility
  image?: string;
  image_url?: string;
  imageUrl?: string;
  images?: string[];

  variants?: Variant[];

  // Some existing products may use prices
  prices?: Variant[];
  offer_active?: boolean;
  offer_start_at?: string;
  offer_end_at?: string;
  offer_label?: string;

  tags?: string[];
  rating?: number;
  reviews?: number;
  featured?: boolean;
  isVeg?: boolean;
  is_active?: boolean;
};

type CatalogProps = {
  category: string;
  addToCart: (product: Product, weight: string) => void;
};

function formatPrice(value: number) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}
function offerIsLive(product: Product, at = new Date()) {
  if (!product.offer_active) return false;
  const start = product.offer_start_at ? new Date(product.offer_start_at).getTime() : 0;
  const end = product.offer_end_at ? new Date(product.offer_end_at).getTime() : Number.POSITIVE_INFINITY;
  return (!start || at.getTime() >= start) && at.getTime() <= end;
}
function getVariantPricing(product: Product, variant?: Variant) {
  const sale = Number(variant?.price || 0);
  const regular = Number(variant?.regular_price || 0);
  const live = offerIsLive(product) && regular > sale;
  if (product.offer_active && regular > sale && !live) return { price: regular, regular, saved: 0, percent: 0, live: false };
  return { price: sale, regular: live ? regular : sale, saved: live ? regular - sale : 0, percent: live && regular ? Math.round((regular - sale) * 100 / regular) : 0, live };
}

export default function PremiumCatalog({
  category,
  addToCart,
}: CatalogProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("featured");
  const [loading, setLoading] = useState(true);
  const [mobileFilters, setMobileFilters] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  const isPickles = category === "Pickles";

  useEffect(() => {
    let cancelled = false;

    setLoading(true);

    api(`/products?category=${encodeURIComponent(category)}`)
      .then((data) => {
        if (!cancelled) {
          const rows = Array.isArray(data) ? data : [];
          setProducts(rows.map((p: Product) => Array.isArray(p.prices) && p.prices.length ? {
            ...p,
            variants: p.prices.map((priceEntry) => {
              const existing = (p.variants || []).find((v) => String(v.weight) === String(priceEntry.weight));
              return { weight: priceEntry.weight, price: Number(priceEntry.price || 0), regular_price: Number(existing?.regular_price || 0) };
            }),
          } : p));
        }
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [category]);

  const filteredProducts = useMemo(() => {
    let result = [...products];

    if (query.trim()) {
      const q = query.trim().toLowerCase();

      result = result.filter((p) =>
        [
          p.name,
          p.subtitle,
          p.description,
          ...(p.tags || []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q)
      );
    }

    if (sort === "price-low") {
      result.sort(
        (a, b) =>
          (a.variants?.[0]?.price || 0) -
          (b.variants?.[0]?.price || 0)
      );
    }

    if (sort === "price-high") {
      result.sort(
        (a, b) =>
          (b.variants?.[0]?.price || 0) -
          (a.variants?.[0]?.price || 0)
      );
    }

    if (sort === "name") {
      result.sort((a, b) => a.name.localeCompare(b.name));
    }

    if (sort === "featured") {
      result.sort(
        (a, b) =>
          Number(Boolean(b.featured)) -
          Number(Boolean(a.featured))
      );
    }

    return result;
  }, [products, query, sort]);

  return (
    <div className="premium-catalog">
      <CatalogHero isPickles={isPickles} />

      <div className="catalog-shell">
        <div className="catalog-mobile-top">
          <button
            className="catalog-filter-trigger"
            onClick={() => setMobileFilters(true)}
          >
            <SlidersHorizontal size={17} />
            Filters
          </button>

          <span>
            {filteredProducts.length} products
          </span>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="featured">Featured</option>
            <option value="price-low">Price: Low</option>
            <option value="price-high">Price: High</option>
            <option value="name">Name</option>
          </select>
        </div>

        <aside className="catalog-sidebar">
          <CatalogFilters
            isPickles={isPickles}
            query={query}
            setQuery={setQuery}
          />
        </aside>

        <main className="catalog-content">
          <div className="catalog-toolbar">
            <div>
              <span className="catalog-count">
                {loading
                  ? "Loading..."
                  : `SHOWING ${filteredProducts.length} OF ${products.length}`}
              </span>
              <h2>
                {isPickles
                  ? "Traditional Pickles"
                  : "Homemade Pindi Vantalu"}
              </h2>
            </div>

            <div className="catalog-toolbar-actions">
              <span>Sort by</span>
              <div className="premium-select">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="featured">Featured</option>
                  <option value="price-low">Price: Low to High</option>
                  <option value="price-high">Price: High to Low</option>
                  <option value="name">Name</option>
                </select>
                <ChevronDown size={16} />
              </div>
            </div>
          </div>

          {loading ? (
            <ProductSkeletons />
          ) : filteredProducts.length ? (
            <div className="premium-product-list">
              {filteredProducts.map((product, index) => (
                <PremiumProductRow
                  key={product._id}
                  product={product}
                  index={index}
                  onOpen={() => setSelectedProduct(product)}
                  onAdd={addToCart}
                />
              ))}
            </div>
          ) : (
            <div className="catalog-empty">
              <Sparkles size={32} />
              <h3>No products found</h3>
              <p>
                Try another search or explore our complete collection.
              </p>
              <button onClick={() => setQuery("")}>
                Show all products
              </button>
            </div>
          )}
        </main>
      </div>

      <PremiumBenefits isPickles={isPickles} />

      <AnimatePresence>
        {selectedProduct && (
          <ProductDrawer
            product={selectedProduct}
            onClose={() => setSelectedProduct(null)}
            onAdd={addToCart}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {mobileFilters && (
          <motion.div
            className="mobile-filter-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileFilters(false)}
          >
            <motion.div
              className="mobile-filter-sheet"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sheet-head">
                <div>
                  <span>REFINE</span>
                  <h3>Find your favourite</h3>
                </div>

                <button
                  onClick={() => setMobileFilters(false)}
                >
                  <X />
                </button>
              </div>

              <CatalogFilters
                isPickles={isPickles}
                query={query}
                setQuery={setQuery}
              />

              <button
                className="sheet-done"
                onClick={() => setMobileFilters(false)}
              >
                Show {filteredProducts.length} products
                <ArrowRight size={18} />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CatalogHero({
  isPickles,
}: {
  isPickles: boolean;
}) {
  return (
    <section
      className={`premium-catalog-hero ${
        isPickles ? "hero-pickles" : "hero-pindi"
      }`}
    >
      <div className="hero-noise" />

      <div className="hero-inner">
        <motion.div
          className="hero-copy"
          initial={{ opacity: 0, y: 35 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
        >
          <span className="hero-kicker">
            AMMA HOME FOODS
          </span>

          <h1>
            {isPickles ? (
              <>
                Pickles made
                <br />
                <em>with tradition.</em>
              </>
            ) : (
              <>
                Pindi Vantalu
                <br />
                <em>made with love.</em>
              </>
            )}
          </h1>

          <p>
            {isPickles
              ? "Bold, traditional flavours prepared in the Amma Home Foods kitchen."
              : "Crispy, authentic homemade favourites prepared fresh for every occasion."}
          </p>

          <div className="hero-pills">
            <span>
              <Check size={14} />
              100% Homemade
            </span>
            <span>
              <Check size={14} />
              Freshly Packed
            </span>
            <span>
              <Check size={14} />
              Premium Quality
            </span>
          </div>
        </motion.div>

        <motion.div
          className="hero-art"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.15 }}
        >
          <div className="hero-orbit hero-orbit-one" />
          <div className="hero-orbit hero-orbit-two" />

          <div className="hero-art-card">
            <div className="hero-art-inner">
              <span>
                {isPickles ? "AUTHENTIC" : "HOMEMADE"}
              </span>
              <strong>
                {isPickles ? "FLAVOUR" : "GOODNESS"}
              </strong>
              <small>
                AMMA HOME FOODS
              </small>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function CatalogFilters({
  isPickles,
  query,
  setQuery,
}: {
  isPickles: boolean;
  query: string;
  setQuery: (value: string) => void;
}) {
  return (
    <div className="filters-inner">
      <div className="filter-heading">
        <span>EXPLORE</span>
        <h3>Find your favourite</h3>
      </div>

      <div className="filter-search">
        <Search size={17} />
        <input
          placeholder={
            isPickles
              ? "Search pickles..."
              : "Search snacks..."
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {query && (
          <button onClick={() => setQuery("")}>
            <X size={15} />
          </button>
        )}
      </div>

      <FilterSection title="COLLECTION">
        <FilterLink active>
          All {isPickles ? "Pickles" : "Pindi Vantalu"}
        </FilterLink>
        <FilterLink>
          Best Sellers
        </FilterLink>
        <FilterLink>
          New Arrivals
        </FilterLink>
        <FilterLink>
          Family Favourites
        </FilterLink>
      </FilterSection>

      <FilterSection title="PERFECT WITH">
        <label className="filter-check">
          <input type="checkbox" defaultChecked />
          <span />
          Breakfast
        </label>
        <label className="filter-check">
          <input type="checkbox" defaultChecked />
          <span />
          Lunch / Dinner
        </label>
        <label className="filter-check">
          <input type="checkbox" defaultChecked />
          <span />
          Snacks
        </label>
      </FilterSection>

      <FilterSection title="WHY AMMA?">
        <div className="filter-feature">
          <ShieldCheck size={18} />
          <div>
            <b>Made at home</b>
            <small>Traditional recipes</small>
          </div>
        </div>

        <div className="filter-feature">
          <Sparkles size={18} />
          <div>
            <b>Premium ingredients</b>
            <small>Carefully selected</small>
          </div>
        </div>

        <div className="filter-feature">
          <Truck size={18} />
          <div>
            <b>Fresh delivery</b>
            <small>Securely packed</small>
          </div>
        </div>
      </FilterSection>
    </div>
  );
}

function FilterSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="filter-section">
      <div className="filter-section-title">
        {title}
        <ChevronDown size={14} />
      </div>
      <div className="filter-section-body">
        {children}
      </div>
    </div>
  );
}

function FilterLink({
  children,
  active = false,
}: {
  children: React.ReactNode;
  active?: boolean;
}) {
  return (
    <button
      className={`filter-link ${active ? "active" : ""}`}
    >
      <span>{children}</span>
      <ArrowRight size={14} />
    </button>
  );
}

function PremiumProductRow({
  product,
  index,
  onOpen,
  onAdd,
}: {
  product: Product;
  index: number;
  onOpen: () => void;
  onAdd: (product: Product, weight: string) => void;
}) {
  const variants = product.variants || [];
  const [weight, setWeight] = useState(
    variants[0]?.weight || ""
  );
  const [quantity, setQuantity] = useState(1);
  const [liked, setLiked] = useState(false);

  const variant =
    variants.find((v) => v.weight === weight) ||
    variants[0];

  const add = () => {
    if (!variant) return;

    for (let i = 0; i < quantity; i++) {
      onAdd(product, variant.weight);
    }
  };

  return (
    <motion.article
      className="premium-product-row"
      initial={{ opacity: 0, y: 25 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{
        duration: 0.5,
        delay: Math.min(index * 0.035, 0.25),
      }}
      whileHover={{
        y: -3,
        boxShadow:
          "0 28px 70px rgba(32,53,42,.12)",
      }}
    >
      <div
        className="product-photo-wrap"
        onClick={onOpen}
      >
        <div className="product-photo">
          <img
  src={
    product.images?.[0] ||
    product.image ||
    product.image_url ||
    product.imageUrl ||
    "/placeholder.jpg"
  }
  alt={product.name}
  loading="lazy"
  onError={(e) => {
    const img = e.currentTarget;

    if (
      img.dataset.fallback !== "1"
    ) {
      img.dataset.fallback = "1";
      img.src = "/placeholder.jpg";
    }
  }}
/>
        </div>

        <div className="photo-badges">
          {product.featured && (
            <span className="badge-new">
              <Sparkles size={11} />
              FEATURED
            </span>
          )}

          {product.isVeg !== false && (
            <span className="badge-veg">
              <i />
              VEG
            </span>
          )}
        </div>

        <button
          className={`product-heart ${
            liked ? "liked" : ""
          }`}
          onClick={(e) => {
            e.stopPropagation();
            setLiked(!liked);
          }}
          aria-label="Wishlist"
        >
          <Heart
            size={18}
            fill={liked ? "currentColor" : "none"}
          />
        </button>

        <div className="view-product">
          View product
          <ArrowRight size={14} />
        </div>
      </div>

      <div className="product-information">
        <div className="product-meta">
          <span>
            {product.category}
          </span>

          <div className="product-rating">
            <Star size={13} fill="currentColor" />
            <b>{product.rating || 4.8}</b>
            <small>
              ({product.reviews || 0})
            </small>
          </div>
        </div>

        {variant && getVariantPricing(product, variant).live && (
          <div className="catalog-festive-offer">
            <span>{product.offer_label || "FESTIVE OFFER"}</span>
            <b>{getVariantPricing(product, variant).percent}% OFF</b>
            <small>Save {formatPrice(getVariantPricing(product, variant).saved)} per pack</small>
          </div>
        )}
        <h3 onClick={onOpen}>
          {product.name}
        </h3>

        <p className="product-subtitle">
          {product.subtitle ||
            product.description ||
            "Traditional homemade goodness prepared with care."}
        </p>

        <div className="ideal-row">
          <span>IDEAL WITH</span>
          <div className="ideal-icons">
            <i title="Breakfast">◉</i>
            <i title="Lunch">◒</i>
            <i title="Snack">◌</i>
          </div>
        </div>

        <div className="product-footer">
          <div className="product-options">
            <span>PACK SIZE</span>

            <div className="pack-buttons">
              {variants.map((v) => (
                <button
                  key={v.weight}
                  className={
                    v.weight === weight
                      ? "active"
                      : ""
                  }
                  onClick={() =>
                    setWeight(v.weight)
                  }
                >
                  <b>{formatPrice(getVariantPricing(product, v).price)}</b>
                  {getVariantPricing(product, v).live && <small className="catalog-offer-save">{getVariantPricing(product, v).percent}% OFF</small>}
                  <small>{v.weight}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="product-buy">
            <span>QUANTITY</span>

            <div className="quantity-control">
              <button
                onClick={() =>
                  setQuantity(
                    Math.max(1, quantity - 1)
                  )
                }
              >
                <Minus size={14} />
              </button>

              <b>{quantity}</b>

              <button
                onClick={() =>
                  setQuantity(quantity + 1)
                }
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="row-price">
              <strong>
                {formatPrice(getVariantPricing(product, variant).price * quantity)}
              </strong>
              {getVariantPricing(product, variant).live && <><del>{formatPrice(getVariantPricing(product, variant).regular * quantity)}</del><small className="catalog-saving-line">You save {formatPrice(getVariantPricing(product, variant).saved * quantity)}</small></>}
            </div>

            <button
              className="premium-add"
              onClick={add}
            >
              <ShoppingBag size={17} />
              Add to cart
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );
}

function ProductDrawer({
  product,
  onClose,
  onAdd,
}: {
  product: Product;
  onClose: () => void;
  onAdd: (product: Product, weight: string) => void;
}) {
  const variants = product.variants || [];

  const [weight, setWeight] = useState(
    variants[0]?.weight || ""
  );
  const [quantity, setQuantity] = useState(1);
  const [imageIndex, setImageIndex] = useState(0);
  const [added, setAdded] = useState(false);

  const images =
    product.images?.length
      ? product.images
      : ["/placeholder.jpg"];

  const variant =
    variants.find((v) => v.weight === weight) ||
    variants[0];

  useEffect(() => {
    document.body.style.overflow = "hidden";

    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    window.addEventListener("keydown", key);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const add = () => {
    if (!variant) return;

    for (let i = 0; i < quantity; i++) {
      onAdd(product, variant.weight);
    }

    setAdded(true);

    window.setTimeout(
      () => setAdded(false),
      1800
    );
  };

  return (
    <motion.div
      className="drawer-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.aside
        className="product-drawer"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{
          type: "spring",
          damping: 28,
          stiffness: 260,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="drawer-close"
          onClick={onClose}
        >
          <X size={20} />
        </button>

        <div className="drawer-gallery">
          <div className="drawer-main-image">
            <img
              src={images[imageIndex]}
              alt={product.name}
            />

            {images.length > 1 && (
              <>
                <button
                  className="gallery-arrow gallery-prev"
                  onClick={() =>
                    setImageIndex(
                      imageIndex === 0
                        ? images.length - 1
                        : imageIndex - 1
                    )
                  }
                >
                  <ChevronLeft />
                </button>

                <button
                  className="gallery-arrow gallery-next"
                  onClick={() =>
                    setImageIndex(
                      (imageIndex + 1) %
                        images.length
                    )
                  }
                >
                  <ChevronRight />
                </button>
              </>
            )}

            <span className="drawer-photo-label">
              AMMA HOME FOODS
            </span>
          </div>

          {images.length > 1 && (
            <div className="drawer-thumbnails">
              {images.map((image, i) => (
                <button
                  key={`${image}-${i}`}
                  className={
                    i === imageIndex
                      ? "active"
                      : ""
                  }
                  onClick={() =>
                    setImageIndex(i)
                  }
                >
                  <img
                    src={image}
                    alt=""
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="drawer-content">
          <div className="drawer-eyebrow">
            {product.category}
          </div>

          <h2>{product.name}</h2>

          <div className="drawer-rating">
            <span>
              {"★★★★★"}
            </span>
            <b>
              {product.rating || 4.8}
            </b>
            <small>
              {product.reviews || 0} reviews
            </small>
          </div>

          <p className="drawer-description">
            {product.description ||
              product.subtitle ||
              "Traditional homemade goodness prepared with carefully selected ingredients and Amma Home Foods' signature touch."}
          </p>

          <div className="drawer-divider" />

          <div className="drawer-section">
            <div className="drawer-section-title">
              <span>Select pack size</span>
              <small>
                {variants.length} options
              </small>
            </div>

            <div className="drawer-weights">
              {variants.map((v) => (
                <button
                  key={v.weight}
                  className={
                    v.weight === weight
                      ? "active"
                      : ""
                  }
                  onClick={() =>
                    setWeight(v.weight)
                  }
                >
                  <b>{v.weight}</b>
                  <span>
                    {formatPrice(getVariantPricing(product, v).price)}
                    {getVariantPricing(product, v).live && <small className="catalog-saving-line"> {getVariantPricing(product, v).percent}% OFF</small>}
                  </span>

                  {v.weight === weight && (
                    <Check size={14} />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="drawer-section">
            <div className="drawer-section-title">
              <span>Quantity</span>
            </div>

            <div className="drawer-quantity">
              <button
                onClick={() =>
                  setQuantity(
                    Math.max(
                      1,
                      quantity - 1
                    )
                  )
                }
              >
                <Minus size={17} />
              </button>

              <b>{quantity}</b>

              <button
                onClick={() =>
                  setQuantity(quantity + 1)
                }
              >
                <Plus size={17} />
              </button>
            </div>
          </div>

          <div className="drawer-total">
            <div>
              <span>Total</span>
              <small>
                {quantity} ×{" "}
                {weight}
              </small>
            </div>

            <strong>
              {formatPrice(getVariantPricing(product, variant).price * quantity)}
              {getVariantPricing(product, variant).live && <small className="catalog-saving-line">You save {formatPrice(getVariantPricing(product, variant).saved * quantity)}</small>}
            </strong>
          </div>

          <button
            className={`drawer-add ${
              added ? "added" : ""
            }`}
            onClick={add}
          >
            {added ? (
              <>
                <Check size={19} />
                Added to cart
              </>
            ) : (
              <>
                <ShoppingBag size={19} />
                Add to cart
                <ArrowRight size={18} />
              </>
            )}
          </button>

          <div className="drawer-benefits">
            <div>
              <ShieldCheck size={19} />
              <span>
                <b>Quality assured</b>
                <small>Made with care</small>
              </span>
            </div>

            <div>
              <Truck size={19} />
              <span>
                <b>Secure delivery</b>
                <small>Freshly packed</small>
              </span>
            </div>

            <div>
              <RotateCcw size={19} />
              <span>
                <b>Customer first</b>
                <small>Support when needed</small>
              </span>
            </div>
          </div>
        </div>
      </motion.aside>
    </motion.div>
  );
}

function ProductSkeletons() {
  return (
    <div className="premium-product-list">
      {[1, 2, 3].map((item) => (
        <div
          className="premium-product-skeleton"
          key={item}
        >
          <div className="skeleton-photo" />
          <div className="skeleton-content">
            <i />
            <i />
            <i />
            <div className="skeleton-bottom">
              <i />
              <i />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function PremiumBenefits({
  isPickles,
}: {
  isPickles: boolean;
}) {
  return (
    <section className="premium-benefits">
      <div className="benefits-intro">
        <span>THE AMMA PROMISE</span>
        <h2>
          {isPickles
            ? "A jar full of tradition."
            : "Homemade goodness, delivered."}
        </h2>
      </div>

      <div className="benefit-item">
        <div className="benefit-icon">
          <Sparkles />
        </div>
        <div>
          <b>Traditional recipes</b>
          <span>Authentic family flavours</span>
        </div>
      </div>

      <div className="benefit-item">
        <div className="benefit-icon">
          <ShieldCheck />
        </div>
        <div>
          <b>Premium quality</b>
          <span>Ingredients you can trust</span>
        </div>
      </div>

      <div className="benefit-item">
        <div className="benefit-icon">
          <Truck />
        </div>
        <div>
          <b>Freshly packed</b>
          <span>Safe & secure delivery</span>
        </div>
      </div>
    </section>
  );
}
