import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE_URL = "https://ammahomepickles.in";

const DEFAULT_TITLE =
  "Amma Home Foods | Authentic Homemade Pickles & Pindi Vantalu";

const DEFAULT_DESCRIPTION =
  "Amma Home Foods brings authentic homemade Indian pickles and traditional Pindi Vantalu from Telangana to your home. Fresh, traditional and made with love.";

type SEOData = {
  title: string;
  description: string;
  type?: "website" | "product";
  index?: boolean;
};

const ROUTE_SEO: Record<string, SEOData> = {
  "/": {
    title:
      "Amma Home Foods | Authentic Homemade Pickles & Pindi Vantalu",
    description:
      "Amma Home Foods brings authentic homemade Indian pickles and traditional Pindi Vantalu from Telangana to your home. Fresh, traditional and made with love.",
    type: "website",
    index: true,
  },

  "/pickles": {
    title:
      "Homemade Pickles | Authentic Telangana Pickles | Amma Home Foods",
    description:
      "Shop authentic homemade Telangana pickles from Amma Home Foods. Traditional flavours, carefully prepared and hygienically packed.",
    type: "website",
    index: true,
  },

  "/pindi-vantalu": {
    title:
      "Pindi Vantalu | Traditional Telangana Snacks | Amma Home Foods",
    description:
      "Explore traditional homemade Pindi Vantalu from Amma Home Foods. Authentic Telangana snacks prepared using traditional recipes.",
    type: "website",
    index: true,
  },

  "/track": {
    title:
      "Track Your Order | Amma Home Foods",
    description:
      "Track your Amma Home Foods order and check your latest delivery status.",
    type: "website",
    index: false,
  },

  "/cart": {
    title:
      "Shopping Cart | Amma Home Foods",
    description:
      "Review your selected Amma Home Foods products before checkout.",
    type: "website",
    index: false,
  },

  "/login": {
    title:
      "Login | Amma Home Foods",
    description:
      "Login to your Amma Home Foods customer account.",
    type: "website",
    index: false,
  },

  "/account": {
    title:
      "My Account | Amma Home Foods",
    description:
      "Manage your Amma Home Foods account, addresses and orders.",
    type: "website",
    index: false,
  },

  "/checkout": {
    title:
      "Checkout | Amma Home Foods",
    description:
      "Complete your Amma Home Foods order securely.",
    type: "website",
    index: false,
  },

  "/order-success": {
    title:
      "Order Confirmed | Amma Home Foods",
    description:
      "Your Amma Home Foods order has been successfully placed.",
    type: "website",
    index: false,
  },

  "/admin": {
    title:
      "Admin | Amma Home Foods",
    description:
      "Amma Home Foods administration.",
    type: "website",
    index: false,
  },
};

function setMeta(
  selector: string,
  attribute: string,
  value: string
) {
  let element = document.head.querySelector(
    selector
  ) as HTMLMetaElement | null;

  if (!element) {
    element = document.createElement("meta");

    if (selector.includes("property=")) {
      const match = selector.match(
        /property="([^"]+)"/
      );

      if (match?.[1]) {
        element.setAttribute(
          "property",
          match[1]
        );
      }
    } else {
      const match = selector.match(
        /name="([^"]+)"/
      );

      if (match?.[1]) {
        element.setAttribute(
          "name",
          match[1]
        );
      }
    }

    document.head.appendChild(element);
  }

  element.setAttribute(
    attribute,
    value
  );
}

function setCanonical(url: string) {
  let canonical = document.head.querySelector(
    'link[rel="canonical"]'
  ) as HTMLLinkElement | null;

  if (!canonical) {
    canonical = document.createElement("link");
    canonical.setAttribute(
      "rel",
      "canonical"
    );
    document.head.appendChild(canonical);
  }

  canonical.setAttribute(
    "href",
    url
  );
}

function setStructuredData(
  data: Record<string, unknown>
) {
  const ID =
    "ahf-dynamic-structured-data";

  let script = document.getElementById(
    ID
  ) as HTMLScriptElement | null;

  if (!script) {
    script = document.createElement(
      "script"
    );

    script.id = ID;
    script.type =
      "application/ld+json";

    document.head.appendChild(script);
  }

  script.textContent =
    JSON.stringify(data);
}

function removeProductStructuredData() {
  document
    .getElementById(
      "ahf-product-structured-data"
    )
    ?.remove();
}

function SEO() {
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;

    const pathname =
      location.pathname.replace(
        /\/+$/,
        ""
      ) || "/";

    const canonicalPath =
      pathname === "/"
        ? "/"
        : pathname;

    const canonicalUrl =
      `${SITE_URL}${canonicalPath}`;

    const baseSeo =
      ROUTE_SEO[pathname] || {
        title: DEFAULT_TITLE,
        description:
          DEFAULT_DESCRIPTION,
        type: "website",
        index: false,
      };

    const isProductPage =
      pathname.startsWith(
        "/product/"
      );

    const seo: SEOData = isProductPage
      ? {
          title: DEFAULT_TITLE,
          description:
            DEFAULT_DESCRIPTION,
          type: "product",
          index: true,
        }
      : baseSeo;

    /*
     * ============================================================
     * BASIC SEO
     * ============================================================
     */

    document.title = seo.title;

    setMeta(
      'meta[name="description"]',
      "content",
      seo.description
    );

    /*
     * ============================================================
     * ROBOTS
     * ============================================================
     */

    const robotsContent =
      seo.index
        ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
        : "noindex, nofollow, noarchive";

    setMeta(
      'meta[name="robots"]',
      "content",
      robotsContent
    );

    /*
     * ============================================================
     * CANONICAL
     * ============================================================
     */

    setCanonical(
      canonicalUrl
    );

    /*
     * ============================================================
     * OPEN GRAPH
     * ============================================================
     */

    setMeta(
      'meta[property="og:title"]',
      "content",
      seo.title
    );

    setMeta(
      'meta[property="og:description"]',
      "content",
      seo.description
    );

    setMeta(
      'meta[property="og:url"]',
      "content",
      canonicalUrl
    );

    setMeta(
      'meta[property="og:type"]',
      "content",
      seo.type === "product"
        ? "product"
        : "website"
    );

    setMeta(
      'meta[property="og:site_name"]',
      "content",
      "Amma Home Foods"
    );

    setMeta(
      'meta[property="og:image"]',
      "content",
      `${SITE_URL}/logo.jpg`
    );

    setMeta(
      'meta[property="og:image:alt"]',
      "content",
      "Amma Home Foods logo"
    );

    /*
     * ============================================================
     * TWITTER
     * ============================================================
     */

    setMeta(
      'meta[name="twitter:card"]',
      "content",
      "summary_large_image"
    );

    setMeta(
      'meta[name="twitter:title"]',
      "content",
      seo.title
    );

    setMeta(
      'meta[name="twitter:description"]',
      "content",
      seo.description
    );

    setMeta(
      'meta[name="twitter:image"]',
      "content",
      `${SITE_URL}/logo.jpg`
    );

    setMeta(
      'meta[name="twitter:image:alt"]',
      "content",
      "Amma Home Foods logo"
    );

    /*
     * ============================================================
     * DEFAULT WEBSITE STRUCTURED DATA
     * ============================================================
     */

    if (!isProductPage) {
      removeProductStructuredData();

      setStructuredData({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id":
              `${SITE_URL}/#organization`,
            name: "Amma Home Foods",
            url: SITE_URL,
            logo: {
              "@type":
                "ImageObject",
              url:
                `${SITE_URL}/logo.jpg`,
            },
          },

          {
            "@type": "WebSite",
            "@id":
              `${SITE_URL}/#website`,
            name: "Amma Home Foods",
            url: SITE_URL,
            publisher: {
              "@id":
                `${SITE_URL}/#organization`,
            },
            inLanguage: "en-IN",
          },
        ],
      });

      return () => {
        cancelled = true;
      };
    }

    /*
     * ============================================================
     * PRODUCT PAGE SEO
     *
     * URL:
     * /product/:id
     * ============================================================
     */

    const productId =
      pathname.split("/")[2];

    if (!productId) {
      return () => {
        cancelled = true;
      };
    }

    async function loadProductSEO() {
      try {
        const apiBase = (
          import.meta.env
            .VITE_API_URL ||
          "http://localhost:8000/api"
        ).replace(/\/$/, "");

        const response =
          await fetch(
            `${apiBase}/products/${encodeURIComponent(
              productId
            )}`
          );

        if (!response.ok) {
          return;
        }

        const product =
          await response.json();

        if (
          cancelled ||
          !product
        ) {
          return;
        }

        const productName =
          String(
            product.name ||
              "Homemade Product"
          );

        const category =
          String(
            product.category ||
              "Homemade Foods"
          );

        const description =
          String(
            product.description ||
              product.subtitle ||
              `Buy ${productName} from Amma Home Foods. Authentic homemade ${category} prepared with traditional recipes and carefully selected ingredients.`
          ).slice(0, 160);

        const productTitle =
          `${productName} | Homemade ${category} | Amma Home Foods`;

        document.title =
          productTitle;

        setMeta(
          'meta[name="description"]',
          "content",
          description
        );

        setMeta(
          'meta[property="og:title"]',
          "content",
          productTitle
        );

        setMeta(
          'meta[property="og:description"]',
          "content",
          description
        );

        setMeta(
          'meta[property="og:url"]',
          "content",
          canonicalUrl
        );

        const image =
          product.images?.[0] ||
          `${SITE_URL}/logo.jpg`;

        setMeta(
          'meta[property="og:image"]',
          "content",
          image
        );

        setMeta(
          'meta[property="og:type"]',
          "content",
          "product"
        );

        setMeta(
          'meta[name="twitter:title"]',
          "content",
          productTitle
        );

        setMeta(
          'meta[name="twitter:description"]',
          "content",
          description
        );

        setMeta(
          'meta[name="twitter:image"]',
          "content",
          image
        );

        /*
         * Product structured data
         */

        let productScript =
          document.getElementById(
            "ahf-product-structured-data"
          ) as HTMLScriptElement | null;

        if (!productScript) {
          productScript =
            document.createElement(
              "script"
            );

          productScript.id =
            "ahf-product-structured-data";

          productScript.type =
            "application/ld+json";

          document.head.appendChild(
            productScript
          );
        }

        const variants =
          Array.isArray(
            product.variants
          )
            ? product.variants
            : [];

        const offers =
          variants
            .map(
              (variant: any) => {
                const price =
                  Number(
                    variant?.price
                  );

                if (
                  !Number.isFinite(
                    price
                  )
                ) {
                  return null;
                }

                return {
                  "@type":
                    "Offer",
                  price:
                    price.toFixed(
                      2
                    ),
                  priceCurrency:
                    "INR",
                  availability:
                    product.stock ===
                      0
                      ? "https://schema.org/OutOfStock"
                      : "https://schema.org/InStock",
                  url:
                    canonicalUrl,
                };
              }
            )
            .filter(Boolean);

        const structuredData: Record<
          string,
          unknown
        > = {
          "@context":
            "https://schema.org",

          "@type":
            "Product",

          name:
            productName,

          description:
            description,

          url:
            canonicalUrl,

          brand: {
            "@type":
              "Brand",
            name:
              "Amma Home Foods",
          },

          image: [
            image,
          ],
        };

        if (offers.length) {
          structuredData.offers =
            offers.length === 1
              ? offers[0]
              : {
                  "@type":
                    "AggregateOffer",
                  priceCurrency:
                    "INR",
                  lowPrice:
                    Math.min(
                      ...offers.map(
                        (x: any) =>
                          Number(
                            x.price
                          )
                      )
                    ).toFixed(2),
                  highPrice:
                    Math.max(
                      ...offers.map(
                        (x: any) =>
                          Number(
                            x.price
                          )
                      )
                    ).toFixed(2),
                  offerCount:
                    offers.length,
                };
        }

        productScript.textContent =
          JSON.stringify(
            structuredData
          );
      } catch {
        /*
         * Product SEO failure must never
         * break the actual product page.
         */
      }
    }

    loadProductSEO();

    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  return null;
}

export default SEO;