import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { CalendarDays, Sparkles, Megaphone, Image as ImageIcon, Tag, BarChart3, Send, CheckCircle2, Clock3, Trash2, Save, Wand2, Upload, ChevronUp, ChevronDown, GripVertical } from "lucide-react";

const API=(import.meta.env.VITE_API_URL||"http://localhost:8000/api").replace(/\/$/,"");
async function req(path:string, opts:any={}) {
  const token=localStorage.getItem("token");
  const r=await fetch(`${API}${path}`,{...opts,headers:{"Content-Type":"application/json",...(opts.headers||{}),...(token?{Authorization:`Bearer ${token}`}:{})}});
  const d=await r.json().catch(()=>null);
  if(!r.ok) throw new Error(d?.detail||"Request failed");
  return d;
}

export function CampaignExperience({
  onAddToCart,
}: {
  onAddToCart?: (product: any, weight: string) => void;
}) {
  const [campaign, setCampaign] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [remaining, setRemaining] = useState("");

  useEffect(() => {
    let alive = true;

    const loadCampaign = async () => {
      try {
        const c = await req("/campaigns/active");

        if (!alive) return;

        setCampaign(c);

        if (c?.featured_category) {
          const result = await req(
            `/products?category=${encodeURIComponent(
              c.featured_category,
            )}`,
          );

          if (alive) {
            setProducts(
              Array.isArray(result)
                ? result
                    .filter(
                      (p: any) =>
                        p.is_active !== false,
                    )
                    .slice(0, 6)
                : [],
            );
          }
        } else {
          setProducts([]);
        }
      } catch (error) {
        console.error(
          "Campaign loading failed:",
          error,
        );
      }
    };

    loadCampaign();

    const refresh = window.setInterval(
      loadCampaign,
      60_000,
    );

    return () => {
      alive = false;
      window.clearInterval(refresh);
    };
  }, []);

  /* ---------------------------------------------
     COUNTDOWN
  --------------------------------------------- */

  useEffect(() => {
    if (!campaign?.end_at) return;

    const updateCountdown = () => {
      const end =
        new Date(campaign.end_at).getTime();

      const difference =
        end - Date.now();

      if (difference <= 0) {
        setRemaining("Campaign ended");
        return;
      }

      const days = Math.floor(
        difference / 86400000,
      );

      const hours = Math.floor(
        (difference % 86400000) /
          3600000,
      );

      const minutes = Math.floor(
        (difference % 3600000) /
          60000,
      );

      const seconds = Math.floor(
        (difference % 60000) /
          1000,
      );

      setRemaining(
        `${String(days).padStart(2, "0")} : ` +
          `${String(hours).padStart(2, "0")} : ` +
          `${String(minutes).padStart(2, "0")} : ` +
          `${String(seconds).padStart(2, "0")}`,
      );
    };

    updateCountdown();

    const timer = window.setInterval(
      updateCountdown,
      1000,
    );

    return () =>
      window.clearInterval(timer);
  }, [campaign?.end_at]);

  if (!campaign) return null;

  const theme =
    campaign.theme ||
    campaign.event_slug ||
    "festival";

  const track = (type: string) => {
    req(
      `/campaigns/${campaign._id}/event`,
      {
        method: "POST",
        body: JSON.stringify({
          type,
        }),
      },
    ).catch(() => {});
  };

  const getProductImage = (
    product: any,
  ) => {
    return (
      product?.images?.[0] ||
      product?.image ||
      product?.image_url ||
      "/placeholder.jpg"
    );
  };

  const getVariant = (
    product: any,
  ) => {
    if (
      Array.isArray(product?.variants) &&
      product.variants.length
    ) {
      return product.variants[0];
    }

    return null;
  };

  return (
    <section
      className={`premium-campaign campaign-${theme}`}
    >

      {/* ==========================================
          FESTIVAL TOP BAR
      ========================================== */}

      {campaign.show_announcement !== false && (
        <div className="premium-campaign-marquee">

          <div className="premium-marquee-track">

            <span>
              🪔{" "}
              {campaign.announcement ||
                `${campaign.event} Specials Live Now`}
            </span>

            <b>✦</b>

            <span>
              {campaign.offer_text ||
                "Traditional Homemade Favourites"}
            </span>

            <b>✦</b>

            <span>
              ✨ Celebrate with Amma Home Foods
            </span>

            <b>✦</b>

            <span>
              🛍️ Shop Festival Specials
            </span>

            <b>✦</b>

          </div>

        </div>
      )}

      {/* ==========================================
          PREMIUM HERO
      ========================================== */}

      <section
        className="premium-festival-hero"
        style={
          campaign.hero_image
            ? {
                backgroundImage: `
                  linear-gradient(
                    90deg,
                    rgba(7,34,19,.96) 0%,
                    rgba(7,34,19,.78) 34%,
                    rgba(7,34,19,.38) 70%,
                    rgba(7,34,19,.18) 100%
                  ),
                  url("${campaign.hero_image}")
                `,
              }
            : undefined
        }
      >

        <div className="festival-glow glow-one" />
        <div className="festival-glow glow-two" />

        <div className="festival-hero-inner">

          <div className="festival-hero-copy">

            <span className="festival-kicker">
              ✦ SHUBH {campaign.event?.toUpperCase()} ✦
            </span>

            <h1>
              {campaign.hero_title ||
                `${campaign.event} Specials`}
            </h1>

            <p className="festival-hero-subtitle">
              {campaign.hero_subtitle ||
                "Bring home authentic homemade flavours, crafted with love for every celebration."}
            </p>

            {/* BENEFITS */}

            <div className="festival-benefits">

              <div>
                <span>🌿</span>
                <strong>
                  100% Homemade
                </strong>
              </div>

              <div>
                <span>🥣</span>
                <strong>
                  No Preservatives
                </strong>
              </div>

              <div>
                <span>✨</span>
                <strong>
                  Pure Ingredients
                </strong>
              </div>

              <div>
                <span>🚚</span>
                <strong>
                  Hygienically Packed
                </strong>
              </div>

            </div>

            {/* ACTIONS */}

            <div className="festival-actions">

              <Link
                to={
                  campaign.cta_link ||
                  "/pindi-vantalu"
                }
                className="festival-shop-button"
                onClick={() =>
                  track("cta_click")
                }
              >
                🛒{" "}
                {campaign.cta_text ||
                  "Shop Festival Specials"}
                <span>→</span>
              </Link>

              <a
                href={`https://wa.me/${(
                  import.meta.env
                    .VITE_WHATSAPP_ORDER_NUMBER ||
                  ""
                ).replace(/\D/g, "")}`}
                className="festival-whatsapp-button"
                onClick={() =>
                  track("contact_click")
                }
              >
                ◉ Order on WhatsApp
              </a>

            </div>

            {/* COUNTDOWN */}

            {campaign.show_countdown !== false && (
              <div className="festival-countdown">

                <div className="countdown-heading">
                  ⏱ OFFER ENDS IN
                </div>

                <div className="countdown-numbers">
                  {remaining}
                </div>

              </div>
            )}

          </div>

          {/* OFFER CARD */}

          <div className="festival-offer-card">

            <div className="offer-ribbon">
              SPECIAL OFFER
            </div>

            <div className="offer-card-content">

              <span>
                🎁 FESTIVE SPECIAL
              </span>

              <h3>
                Laddu
                <br />
                Celebration Pack
              </h3>

              <p>
                Traditional taste.
                <br />
                Divine celebrations.
              </p>

              {campaign.offer_text && (
                <strong className="offer-highlight">
                  {campaign.offer_text}
                </strong>
              )}

              <Link
                to="/pindi-vantalu"
                onClick={() =>
                  track("cta_click")
                }
              >
                Shop Now →
              </Link>

            </div>

          </div>

        </div>

      </section>

      {/* ==========================================
          TRUST / BENEFIT STRIP
      ========================================== */}

      <section className="festival-trust-strip">

        <div>
          <span>🌾</span>
          <section>
            <strong>
              Traditional Recipes
            </strong>
            <small>
              From our home to yours
            </small>
          </section>
        </div>

        <div>
          <span>🚚</span>
          <section>
            <strong>
              Fresh & Safe Delivery
            </strong>
            <small>
              Across Hyderabad
            </small>
          </section>
        </div>

        <div>
          <span>♡</span>
          <section>
            <strong>
              Made in Small Batches
            </strong>
            <small>
              With love
            </small>
          </section>
        </div>

        <div>
          <span>★</span>
          <section>
            <strong>
              Trusted Homemade Taste
            </strong>
            <small>
              Premium quality
            </small>
          </section>
        </div>

      </section>

      {/* ==========================================
          REAL MONGODB PRODUCTS
      ========================================== */}

      {products.length > 0 && (
        <section className="festival-products-section">

          <div className="festival-products-heading">

            <div>
              <span>
                ✦ {campaign.event?.toUpperCase()} SPECIALS ✦
              </span>

              <h2>
                {campaign.featured_category ===
                "Pindi Vantalu"
                  ? "Ganesh Chavithi Collection"
                  : `${campaign.event} Collection`}
              </h2>

              <p>
                Traditional sweets & snacks
                specially selected for your
                celebration.
              </p>
            </div>

            <Link
              to={
                campaign.featured_category ===
                "Pindi Vantalu"
                  ? "/pindi-vantalu"
                  : "/pickles"
              }
            >
              View All →
            </Link>

          </div>

          <div className="festival-product-grid">

            {products.map(
              (product: any) => {

                const variant =
                  getVariant(product);

                const price =
                  variant?.price ??
                  product?.price ??
                  0;

                const weight =
                  variant?.weight || "";

                return (
                  <article
                    key={product._id}
                    className="festival-product-card"
                  >

                    <Link
                      to={`/product/${product._id}`}
                      className="festival-product-image"
                      onClick={() =>
                        track("product_click")
                      }
                    >

                      <img
                        src={getProductImage(
                          product,
                        )}
                        alt={product.name}
                        loading="lazy"
                      />

                      {product.featured && (
                        <span>
                          BEST SELLER
                        </span>
                      )}

                    </Link>

                    <div className="festival-product-info">

                      <div className="festival-stars">
                        ★★★★★
                      </div>

                      <Link
                        to={`/product/${product._id}`}
                        onClick={() =>
                          track(
                            "product_click",
                          )
                        }
                      >
                        <h3>
                          {product.name}
                        </h3>
                      </Link>

                      <p>
                        {product.subtitle ||
                          product.description ||
                          "Traditional homemade favourite"}
                      </p>

                      <div className="festival-price">
                        ₹
                        {Number(
                          price,
                        ).toLocaleString(
                          "en-IN",
                        )}

                        {weight && (
                          <small>
                            {" "}
                            / {weight}
                          </small>
                        )}
                      </div>

                      <button
                        type="button"
                        className="festival-add-cart"
                        disabled={!variant}
                        onClick={() => {

                          if (!variant)
                            return;

                          onAddToCart?.(
                            product,
                            weight,
                          );

                          track(
                            "add_to_cart",
                          );

                        }}
                      >
                        🛒 Add to Cart
                      </button>

                    </div>

                  </article>
                );
              },
            )}

          </div>

        </section>
      )}

      {/* ==========================================
          BOTTOM PROMOTION STRIP
      ========================================== */}

      <section className="festival-promo-strip">

        <div>
          <span>🎁</span>

          <section>
            <strong>
              Festive Gift Offers
            </strong>
            <small>
              Make every celebration special
            </small>
          </section>
        </div>

        <div>
          <span>✨</span>

          <section>
            <strong>
              Exclusive Festival Combos
            </strong>
            <small>
              Special packs for your family
            </small>
          </section>
        </div>

        <div>
          <span>🚚</span>

          <section>
            <strong>
              Fresh & Fast Delivery
            </strong>
            <small>
              Packed fresh for every order
            </small>
          </section>
        </div>

      </section>

    </section>
  );
}

export function CampaignStudio(){
 const [campaigns,setCampaigns]=useState<any[]>([]); const [tab,setTab]=useState("campaigns"); const [selected,setSelected]=useState<any>(null); const [ai,setAi]=useState({event:"Deepavali",offer:"10% OFF",products:"Pindi Vantalu",tone:"premium, warm, festive"}); const [aiResult,setAiResult]=useState<any>(null); const [calendarMonth,setCalendarMonth]=useState(new Date(2026,8,1)); const [busy,setBusy]=useState(false);
 const load=async()=>setCampaigns(await req("/admin/campaigns"));
 useEffect(()=>{load().catch(e=>alert(e.message))},[]);
 const create=(c:any)=>{setSelected(c);setTab("editor")};
 const save=async()=>{if(!selected)return;setBusy(true);try{if(selected._id)await req(`/admin/campaigns/${selected._id}`,{method:"PUT",body:JSON.stringify(selected)});else await req("/admin/campaigns",{method:"POST",body:JSON.stringify(selected)});await load();setTab("campaigns");setSelected(null)}catch(e:any){alert(e.message)}finally{setBusy(false)}};
 const aiGenerate=async()=>{setBusy(true);try{setAiResult(await req("/admin/marketing/ai-generate",{method:"POST",body:JSON.stringify(ai)}))}catch(e:any){alert(e.message)}finally{setBusy(false)}};
 const useAI=()=>{if(aiResult)setSelected({...selected,...aiResult,approval_status:"draft"})};
 const approve=async(id:string)=>{await req(`/admin/campaigns/${id}/approve`,{method:"POST"});await load()};
 const remove=async(id:string)=>{if(confirm("Delete this campaign?")){await req(`/admin/campaigns/${id}`,{method:"DELETE"});await load()}};
 const upcoming=useMemo(()=>campaigns.filter(c=>c.start_at).sort((a,b)=>new Date(a.start_at).getTime()-new Date(b.start_at).getTime()),[campaigns]);
 const monthDays=()=>{const y=calendarMonth.getFullYear(),m=calendarMonth.getMonth(),first=new Date(y,m,1).getDay(),days=new Date(y,m+1,0).getDate();return [...Array(first).fill(null),...Array.from({length:days},(_,i)=>new Date(y,m,i+1))]};
 return <div className="campaign-studio">
   <div className="studio-tabs">{[["campaigns","Campaigns",Megaphone],["calendar","Calendar",CalendarDays],["ai","AI Studio",Sparkles],["media","Media",ImageIcon],["offers","Offers",Tag],["analytics","Analytics",BarChart3],["channels","Channels",Send]].map(([v,l,I]:any)=><button className={tab===v?"active":""} onClick={()=>setTab(v)} key={v}><I size={16}/>{l}</button>)}</div>
   {tab==="campaigns"&&<><div className="studio-head"><div><span>MARKETING CONTROL CENTER</span><h2>Festival Campaigns</h2><p>Schedule once. Publish automatically. Revert automatically.</p></div><button className="studio-primary" onClick={()=>create({name:"New Festival Campaign",event:"",event_slug:"festival",start_at:"",end_at:"",priority:50,approval_status:"draft",show_countdown:true,show_announcement:true,featured_category:"Pindi Vantalu",sections:["announcement","hero","countdown","offer","products","contact"]})}><Sparkles size={16}/> Create Campaign</button></div>
   <div className="campaign-list">{upcoming.map(c=><div className="campaign-row" key={c._id}><div className="campaign-status"><span className={`dot ${c.approval_status}`}/><b>{c.name}</b><small>{c.event} · {c.start_at?new Date(c.start_at).toLocaleString("en-IN"):"No start"} → {c.end_at?new Date(c.end_at).toLocaleString("en-IN"):"No end"}</small></div><span className="campaign-state">{c.approval_status||"draft"}</span><button onClick={()=>{setSelected(c);setTab("editor")}}>Edit</button>{c.approval_status!=="approved"&&<button onClick={()=>approve(c._id)}>Approve</button>}<button className="danger" onClick={()=>remove(c._id)}><Trash2 size={15}/></button></div>)}</div></>}
   {tab==="editor"&&selected&&<CampaignEditor value={selected} setValue={setSelected} save={save} busy={busy} />}
   {tab==="calendar"&&<div className="marketing-calendar"><div className="calendar-head"><button onClick={()=>setCalendarMonth(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()-1,1))}>←</button><h2>{calendarMonth.toLocaleString("en-IN",{month:"long",year:"numeric"})}</h2><button onClick={()=>setCalendarMonth(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,1))}>→</button></div><div className="calendar-grid">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(x=><b key={x}>{x}</b>)}{monthDays().map((d,i)=>d?<div key={i} className="calendar-day"><strong>{d.getDate()}</strong>{campaigns.filter(c=>{const s=new Date(c.start_at),e=new Date(c.end_at);return d>=new Date(s.getFullYear(),s.getMonth(),s.getDate())&&d<=new Date(e.getFullYear(),e.getMonth(),e.getDate())}).slice(0,2).map(c=><span key={c._id}>{c.event||c.name}</span>)}</div>:<div key={i}/>)}</div></div>}
   {tab==="ai"&&<div className="ai-studio"><div><span>AI CAMPAIGN COPILOT</span><h2>Generate a complete campaign</h2><p>AI drafts commercial copy and structure. Nothing is published until an admin approves it.</p></div><div className="ai-form">{Object.entries(ai).map(([k,v]:any)=><label key={k}>{k.replaceAll("_"," ").toUpperCase()}<input value={v} onChange={e=>setAi({...ai,[k]:e.target.value})}/></label>)}<button className="studio-primary" onClick={aiGenerate} disabled={busy}><Wand2 size={16}/> Generate with AI</button><button type="button" className="studio-primary" onClick={async()=>{try{const prompt=`Premium editorial ecommerce hero image for Amma Home Foods, Telangana homemade pickles and Pindi Vantalu, ${ai.event}, elegant Indian festive styling, authentic food photography, no text, no logos`;const d=await req(`/admin/marketing/ai-image?prompt=${encodeURIComponent(prompt)}`,{method:"POST"});setAiResult((r:any)=>({...r,hero_image:d.url}))}catch(e:any){alert(e.message)}}}><ImageIcon size={16}/> Generate Festival Image</button></div>{aiResult&&<div className="ai-result"><pre>{JSON.stringify(aiResult,null,2)}</pre><button className="studio-primary" onClick={()=>{setSelected(aiResult);setTab("editor")}}>Open in Editor</button></div>}</div>}
   {tab==="media"&&<MediaManager/>}
   {tab==="offers"&&<OfferManager/>}
   {tab==="analytics"&&<Analytics campaigns={campaigns}/>}
   {tab==="channels"&&<ChannelManager/>}
 </div>
}

function CampaignEditor({value,setValue,save,busy}:{value:any,setValue:(v:any)=>void,save:()=>void,busy:boolean}){
 const [drag,setDrag]=useState<number|null>(null); const sections=value.sections||[];
 const move=(from:number,to:number)=>{const a=[...sections];const [x]=a.splice(from,1);a.splice(to,0,x);setValue({...value,sections:a})};
 const field=(key:string,label:string,type="text")=><label>{label}<input type={type} value={value[key]??""} onChange={e=>setValue({...value,[key]:e.target.value})}/></label>;
 return <div className="campaign-editor"><div className="studio-head"><div><span>CAMPAIGN BUILDER</span><h2>{value.name||"New Campaign"}</h2></div><button className="studio-primary" onClick={save} disabled={busy}><Save size={16}/> {busy?"Saving…":"Save Campaign"}</button></div><div className="editor-grid"><section className="editor-card"><h3>Schedule & Approval</h3>{field("name","Campaign name")}{field("event","Festival / event")}{field("start_at","Start (ISO date/time)","datetime-local")}{field("end_at","End (ISO date/time)","datetime-local")}{field("priority","Priority","number")}<label>Featured category<select value={value.featured_category||""} onChange={e=>setValue({...value,featured_category:e.target.value})}><option>Pickles</option><option>Pindi Vantalu</option></select></label><label>Approval<select value={value.approval_status||"draft"} onChange={e=>setValue({...value,approval_status:e.target.value})}><option value="draft">Draft</option><option value="pending_approval">Pending approval</option><option value="approved">Approved</option></select></label></section><section className="editor-card"><h3>Premium Content</h3>{field("eyebrow","Eyebrow")}{field("hero_title","Hero title")}{field("hero_subtitle","Hero subtitle")}{field("offer_text","Offer text")}{field("announcement","Scrolling announcement")}{field("hero_image","Hero image URL")}{field("cta_text","CTA text")}{field("cta_link","CTA link")}</section><section className="editor-card full"><h3>Homepage section order</h3>{sections.map((s:string,i:number)=><div draggable onDragStart={()=>setDrag(i)} onDragOver={e=>e.preventDefault()} onDrop={()=>{if(drag!==null&&drag!==i)move(drag,i);setDrag(null)}} className="section-builder-row" key={`${s}-${i}`}><GripVertical size={16}/><span>{s}</span><button onClick={()=>i>0&&move(i,i-1)}><ChevronUp size={15}/></button><button onClick={()=>i<sections.length-1&&move(i,i+1)}><ChevronDown size={15}/></button></div>)}</section></div></div>
}
function MediaManager(){const [file,setFile]=useState<File|null>(null);const [url,setUrl]=useState("");const [busy,setBusy]=useState(false);const upload=async()=>{if(!file)return;setBusy(true);try{const fd=new FormData();fd.append("file",file);const token=localStorage.getItem("token");const r=await fetch(`${API}/admin/campaigns/media`,{method:"POST",headers:token?{Authorization:`Bearer ${token}`}:{},body:fd});const d=await r.json();if(!r.ok)throw Error(d.detail||"Upload failed");setUrl(d.url)}catch(e:any){alert(e.message)}finally{setBusy(false)}};return <div className="tool-card"><span>CAMPAIGN MEDIA</span><h2>Upload premium creative</h2><input type="file" accept="image/*" onChange={e=>setFile(e.target.files?.[0]||null)}/><button className="studio-primary" onClick={upload} disabled={busy}><Upload size={16}/> Upload to Cloudinary</button>{url&&<><img className="media-preview" src={url}/><code>{url}</code></>}</div>}
function OfferManager(){const [code,setCode]=useState("");const [percent,setPercent]=useState(10);const [min,setMin]=useState(0);const [max,setMax]=useState(1);const [message,setMessage]=useState("");const create=async()=>{try{await req("/admin/coupons",{method:"POST",body:JSON.stringify({code,discount_type:"percent",discount_value:Number(percent),min_subtotal:Number(min),max_uses:Number(max),active:true})});setMessage("Coupon created successfully.")}catch(e:any){setMessage(e.message)}};return <div className="tool-card"><span>SERVER-AUTHORITATIVE OFFERS</span><h2>Coupons & discounts</h2><p>Checkout discounts are calculated on the backend; campaign copy alone can never change order totals.</p><input placeholder="DIWALI10" value={code} onChange={e=>setCode(e.target.value.toUpperCase())}/><input type="number" value={percent} onChange={e=>setPercent(Number(e.target.value))}/><input type="number" placeholder="Minimum subtotal" value={min} onChange={e=>setMin(Number(e.target.value))}/><input type="number" placeholder="Max uses" value={max} onChange={e=>setMax(Number(e.target.value))}/><button className="studio-primary" onClick={create}>Create coupon</button><b>{message}</b></div>}
function Analytics({campaigns}:{campaigns:any[]}){const [stats,setStats]=useState<any[]>([]);useEffect(()=>{req("/admin/campaign-analytics").then(setStats).catch(()=>{})},[]);return <div className="tool-card"><span>CAMPAIGN ANALYTICS</span><h2>Performance</h2><div className="analytics-grid">{campaigns.map(c=>{const s=stats.find(x=>x._id===c._id)||{};return <div key={c._id}><b>{c.name}</b><span>Views {s.views||0}</span><span>CTA clicks {s.cta_clicks||0}</span><span>Product clicks {s.product_clicks||0}</span></div>})}</div></div>}
function ChannelManager(){const [campaign,setCampaign]=useState("");const [message,setMessage]=useState("");const send=async(channel:string)=>{try{const d=await req("/admin/campaigns/broadcast",{method:"POST",body:JSON.stringify({campaign_id:campaign,channel})});setMessage(d.message||"Broadcast queued")}catch(e:any){setMessage(e.message)}};return <div className="tool-card"><span>OMNICHANNEL</span><h2>Publish beyond the website</h2><p>Uses configured customer opt-ins and the corresponding provider credentials. Sending is explicit and admin-triggered.</p><input placeholder="Campaign ID" value={campaign} onChange={e=>setCampaign(e.target.value)}/><div className="channel-buttons"><button onClick={()=>send("whatsapp")}><Send size={15}/> WhatsApp</button><button onClick={()=>send("email")}><Send size={15}/> Email</button><button onClick={()=>send("instagram")}><Send size={15}/> Instagram</button><button onClick={()=>send("push")}><Send size={15}/> Push</button></div><b>{message}</b></div>}

export function PushOptIn(){
 const [state,setState]=useState("");
 const subscribe=async()=>{
  try{
   if(!("Notification" in window)||!("serviceWorker" in navigator)) throw Error("Push notifications are not supported by this browser.");
   const key=import.meta.env.VITE_VAPID_PUBLIC_KEY; if(!key) throw Error("Push notifications are not configured yet.");
   const permission=await Notification.requestPermission(); if(permission!=="granted") throw Error("Notification permission was not granted.");
   const reg=await navigator.serviceWorker.register("/sw.js");
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(key.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))});
   await req("/push/subscribe",{method:"POST",body:JSON.stringify(sub.toJSON())}); setState("✓ Notifications enabled");
  }catch(e:any){setState(e.message)}
 };
 return <section className="accountcard" style={{marginBottom:22,padding:22}}><span className="account-eyebrow">AMMA HOME FOODS UPDATES</span><h3>Get festival offers & order updates</h3><p>Enable browser notifications. You can turn them off anytime in browser settings.</p><button className="studio-primary" onClick={subscribe}><Send size={15}/> Enable Notifications</button>{state&&<small>{state}</small>}</section>
}
