import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Plus, RefreshCw, Save, Trash2, Upload, Eye } from "lucide-react";

type HomeSlide = {
  id: string;
  type: "banner" | "offer";
  enabled: boolean;
  image_url: string;
  badge: string;
  title: string;
  subtitle: string;
  cta_text: string;
  target_path: string;
};

type HomeContent = {
  enabled: boolean;
  carousel_enabled: boolean;
  offers_enabled: boolean;
  new_arrivals_enabled: boolean;
  new_arrivals_title: string;
  slides: HomeSlide[];
};

type Props = { api: (path: string, options?: any) => Promise<any> };

const defaults: HomeContent = {
  enabled: true,
  carousel_enabled: true,
  offers_enabled: true,
  new_arrivals_enabled: true,
  new_arrivals_title: "Just Arrived",
  slides: [{
    id: "welcome-banner",
    type: "banner",
    enabled: true,
    image_url: "https://www.ammahomepickles.in/logo.jpg",
    badge: "Loved by home-food lovers",
    title: "Homemade taste, beautifully packed.",
    subtitle: "Authentic Telangana flavours prepared with care.",
    cta_text: "Explore Pickles",
    target_path: "/pickles",
  }],
};

const field: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "11px 12px",
  border: "1px solid #dfe5de", borderRadius: 10, background: "#fff",
  color: "#26372d", fontSize: 13,
};
const label: React.CSSProperties = {
  display: "grid", gap: 6, color: "#425248", fontSize: 12, fontWeight: 700,
};
const primary: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  gap: 8, border: 0, borderRadius: 10, padding: "11px 15px",
  background: "#245b3b", color: "#fff", fontWeight: 700, cursor: "pointer",
};
const secondary: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  gap: 8, border: "1px solid #dfe5de", borderRadius: 10, padding: "10px 13px",
  background: "#fff", color: "#405047", fontWeight: 650, cursor: "pointer",
};

export default function HomeContentManager({ api }: Props) {
  const [content, setContent] = useState<HomeContent>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const previewUrls = useRef<Record<string, string>>({});
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    setNotice(null);
    try {
      const data = await api("/admin/home-content");
      setContent({ ...defaults, ...(data || {}), slides: Array.isArray(data?.slides) ? data.slides : defaults.slides });
    } catch (error: any) {
      setNotice({ ok: false, text: error?.message || "Unable to load Home page settings." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => () => { Object.values(previewUrls.current).forEach((url) => URL.revokeObjectURL(url)); }, []);

  const update = <K extends keyof HomeContent,>(key: K, value: HomeContent[K]) =>
    setContent((current) => ({ ...current, [key]: value }));
  const updateSlide = <K extends keyof HomeSlide>(id: string, key: K, value: HomeSlide[K]) =>
    setContent((current) => ({ ...current, slides: current.slides.map((slide) => slide.id === id ? { ...slide, [key]: value } : slide) }));

  const addSlide = () => {
    if (content.slides.length >= 12) {
      setNotice({ ok: false, text: "You can add a maximum of 12 slides." });
      return;
    }
    setContent((current) => ({ ...current, slides: [...current.slides, {
      id: `home-slide-${Date.now()}`, type: "offer", enabled: true, image_url: "",
      badge: "Special offer", title: "Add your offer title", subtitle: "Add offer details here.",
      cta_text: "Shop now", target_path: "/pickles",
    }] }));
  };

  const uploadImage = async (slide: HomeSlide, file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setNotice({ ok: false, text: "Choose a JPG, PNG or WEBP image." });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setNotice({ ok: false, text: "Image must be 5 MB or smaller." });
      return;
    }
    const localPreview = URL.createObjectURL(file);
    if (previewUrls.current[slide.id]) URL.revokeObjectURL(previewUrls.current[slide.id]);
    previewUrls.current[slide.id] = localPreview;
    setPreviews((current) => ({ ...current, [slide.id]: localPreview }));
    setUploading(slide.id);
    setNotice(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await api("/admin/home-content/image", { method: "POST", body });
      if (!result?.url || !String(result.url).startsWith("https://")) throw new Error("Image storage did not return a secure URL.");
      updateSlide(slide.id, "image_url", result.url);
      if (previewUrls.current[slide.id]) URL.revokeObjectURL(previewUrls.current[slide.id]);
      delete previewUrls.current[slide.id];
      setPreviews((current) => { const next = { ...current }; delete next[slide.id]; return next; });
      setNotice({ ok: true, text: "Banner image uploaded securely. Save Home Content to publish it." });
    } catch (error: any) {
      setNotice({ ok: false, text: error?.message || "Image upload failed." });
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const saved = await api("/admin/home-content", { method: "PUT", body: JSON.stringify(content) });
      setContent({ ...defaults, ...saved, slides: Array.isArray(saved?.slides) ? saved.slides : [] });
      setNotice({ ok: true, text: "Home page content saved. Website and app banners update after their next refresh." });
    } catch (error: any) {
      setNotice({ ok: false, text: error?.message || "Unable to save Home page content." });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <section className="accountcard" style={{ padding: 24 }}>Loading Home Page Manager…</section>;

  return (
    <section className="accountcard">
      <div className="sectionbar">
        <div>
          <span className="admin-eyebrow">HOMEPAGE CONTROL</span>
          <h2>Home Page Manager</h2>
          <small>Manage promotional slides shown on the website and the Android app.</small>
        </div>
        <button type="button" style={secondary} onClick={() => void load()} disabled={saving || !!uploading}><RefreshCw size={15}/> Reload</button>
      </div>

      <div style={{ padding: 20, display: "grid", gap: 18 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
          {([
            ["enabled", "Enable homepage promotions", "Master switch for promotional content."],
            ["carousel_enabled", "Enable rotating banner", "Show the slide carousel on Home."],
            ["offers_enabled", "Show offer slides", "Allow slides marked as Special Offer."],
            ["new_arrivals_enabled", "Show New Arrivals", "Show latest active products on Home."],
          ] as const).map(([key, title, hint]) => (
            <label key={key} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 13, border: "1px solid #e3e9e1", borderRadius: 12, background: "#fff" }}>
              <input type="checkbox" checked={content[key]} onChange={(event) => update(key, event.target.checked)} style={{ marginTop: 3 }}/>
              <span><strong style={{ display: "block", color: "#26372d", fontSize: 13 }}>{title}</strong><small style={{ color: "#748078" }}>{hint}</small></span>
            </label>
          ))}
        </div>

        <label style={label}>New Arrivals heading
          <input style={field} maxLength={60} value={content.new_arrivals_title} onChange={(event) => update("new_arrivals_title", event.target.value)} />
        </label>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div><h3 style={{ margin: 0, color: "#26372d" }}>Promotional slides</h3><small style={{ color: "#748078" }}>Upload an image, edit the copy and preview before saving. Maximum 12 slides.</small></div>
          <button type="button" style={primary} onClick={addSlide} disabled={content.slides.length >= 12}><Plus size={16}/> Add slide</button>
        </div>

        {content.slides.map((slide, index) => (
          <article key={slide.id} style={{ border: "1px solid #e2e8df", borderRadius: 16, padding: 15, background: "#fbfcfa", display: "grid", gap: 13 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <strong style={{ color: "#26372d" }}>Slide {index + 1}</strong>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}><input type="checkbox" checked={slide.enabled} onChange={(event) => updateSlide(slide.id, "enabled", event.target.checked)}/> Active</label>
                <button type="button" aria-label={`Remove slide ${index + 1}`} onClick={() => setContent((current) => ({ ...current, slides: current.slides.filter((item) => item.id !== slide.id) }))} style={{ ...secondary, color: "#a23c2e", borderColor: "#f0d7d2" }}><Trash2 size={15}/> Remove</button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
              <label style={label}>Slide type
                <select style={field} value={slide.type} onChange={(event) => updateSlide(slide.id, "type", event.target.value as HomeSlide["type"])}><option value="banner">Brand banner</option><option value="offer">Special offer</option></select>
              </label>
              <label style={label}>Badge
                <input style={field} maxLength={60} value={slide.badge} onChange={(event) => updateSlide(slide.id, "badge", event.target.value)} placeholder="Festival special"/>
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(220px,320px)", gap: 14, alignItems: "start" }}>
              <div style={{ display: "grid", gap: 8 }}>
                <label style={label}>Banner image
                  <input style={field} type="file" accept="image/jpeg,image/png,image/webp" disabled={!!uploading} onChange={(event) => { void uploadImage(slide, event.target.files?.[0]); event.currentTarget.value = ""; }}/>
                </label>
                <small style={{ color: "#748078" }}>JPG, PNG or WEBP · up to 5 MB. Uploaded images are stored in Cloudinary.</small>
                {uploading === slide.id && <small role="status" style={{ color: "#28633b" }}>Uploading image…</small>}
                <label style={label}>Image URL (HTTPS)
                  <input style={field} value={slide.image_url} onChange={(event) => updateSlide(slide.id, "image_url", event.target.value)} placeholder="Upload an image or paste an HTTPS URL"/>
                </label>
                <label style={label}>Main heading
                  <input style={field} maxLength={90} value={slide.title} onChange={(event) => updateSlide(slide.id, "title", event.target.value)}/>
                </label>
                <label style={label}>Subtitle
                  <textarea style={{ ...field, minHeight: 72, resize: "vertical" }} maxLength={180} value={slide.subtitle} onChange={(event) => updateSlide(slide.id, "subtitle", event.target.value)}/>
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 10 }}>
                  <label style={label}>Button text
                    <input style={field} maxLength={32} value={slide.cta_text} onChange={(event) => updateSlide(slide.id, "cta_text", event.target.value)}/>
                  </label>
                  <label style={label}>Button destination
                    <select style={field} value={slide.target_path} onChange={(event) => updateSlide(slide.id, "target_path", event.target.value)}>
                      <option value="/pickles">Pickles</option><option value="/pindi-vantalu">Pindi Vantalu</option><option value="/home">Home</option><option value="/search">Search</option>
                    </select>
                  </label>
                </div>
              </div>

              <div style={{ display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#526158", fontSize: 12, fontWeight: 700 }}><Eye size={15}/> Live preview</div>
                <div style={{ position: "relative", overflow: "hidden", minHeight: 190, borderRadius: 15, background: "#33483a", color: "#fff" }}>
                  <img src={previews[slide.id] || slide.image_url || "/logo.jpg"} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
                  <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg,rgba(0,0,0,.78),rgba(0,0,0,.18))" }}/>
                  <div style={{ position: "relative", padding: 15, maxWidth: "90%" }}>
                    {slide.badge && <span style={{ display: "inline-block", padding: "4px 8px", borderRadius: 20, background: "rgba(0,0,0,.35)", color: "#f2d57d", fontSize: 10 }}>{slide.badge}</span>}
                    <h3 style={{ margin: "12px 0 6px", fontSize: 21, lineHeight: 1.08 }}>{slide.title || "Your banner title"}</h3>
                    <p style={{ margin: 0, fontSize: 11, lineHeight: 1.45, color: "rgba(255,255,255,.8)" }}>{slide.subtitle}</p>
                    {slide.cta_text && <span style={{ display: "inline-block", marginTop: 12, padding: "7px 11px", borderRadius: 8, background: "#efd47e", color: "#26372d", fontSize: 11, fontWeight: 700 }}>{slide.cta_text}</span>}
                  </div>
                </div>
                <small style={{ color: slide.enabled ? "#28633b" : "#9a5a26" }}>{slide.enabled ? "This slide is active" : "This slide is hidden"}</small>
              </div>
            </div>
          </article>
        ))}

        {content.slides.length === 0 && <div style={{ padding: 24, textAlign: "center", border: "1px dashed #ccd7cd", borderRadius: 12, color: "#748078" }}><ImageIcon size={24}/><p>No slides yet. Add a slide to start building the homepage carousel.</p></div>}

        {notice && <p role="status" style={{ margin: 0, padding: 12, borderRadius: 10, background: notice.ok ? "#edf6ed" : "#fff4e8", color: notice.ok ? "#28633b" : "#8a5421", fontSize: 13 }}>{notice.text}</p>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" style={{ ...primary, opacity: saving || !!uploading ? .6 : 1 }} disabled={saving || !!uploading} onClick={() => void save()}><Save size={16}/>{saving ? "Saving…" : "Save Home Content"}</button>
          <button type="button" style={secondary} disabled={saving || !!uploading} onClick={() => void load()}><RefreshCw size={15}/> Reload from server</button>
          <span style={{ alignSelf: "center", color: "#748078", fontSize: 12 }}>Changes are published only after saving.</span>
        </div>
      </div>
    </section>
  );
}
