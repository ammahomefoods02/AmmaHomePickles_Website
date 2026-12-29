import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";

type Variant = { weight: string; price: number };
type Product = { _id: string; name: string; category: string; images?: string[]; prices?: Variant[]; variants?: Variant[]; is_active?: boolean };
type Line = { product_id: string; weight: string; quantity: number };

export default function BulkOrder({ onAdd }: { onAdd: (product: any, weight: string, quantity?: number) => void }) {
  const nav = useNavigate();
  const [products, setProducts] = useState<Product[]>([]);
  const [lines, setLines] = useState<Line[]>([{ product_id: "", weight: "", quantity: 10 }]);
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [email, setEmail] = useState("");
  const [city, setCity] = useState(""); const [pincode, setPincode] = useState(""); const [requiredDate, setRequiredDate] = useState("");
  const [notes, setNotes] = useState(""); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  useEffect(() => { api("/bulk-orders/catalogue").then((rows) => { const list = Array.isArray(rows) ? rows : []; setProducts(list); if (list[0]) setLines([{ product_id: list[0]._id, weight: (list[0].prices?.length ? list[0].prices : list[0].variants || [])[0]?.weight || "", quantity: 10 }]); }).catch((e) => setMessage(e.message || "Unable to load catalogue.")); }, []);
  const getVariants = (p?: Product) => p ? (p.prices?.length ? p.prices : p.variants || []) : [];
  const totalPacks = useMemo(() => lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0), [lines]);
  const updateLine = (index: number, patch: Partial<Line>) => setLines((old) => old.map((line, i) => i === index ? { ...line, ...patch } : line));
  const addLine = () => { const p = products[0]; if (p) setLines((old) => [...old, { product_id: p._id, weight: getVariants(p)[0]?.weight || "", quantity: 10 }]); };
  const submitEnquiry = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMessage("");
    try {
      const result = await api("/bulk-orders", { method: "POST", body: JSON.stringify({ name, phone, email: email || null, city, pincode, required_date: requiredDate || null, occasion: "Sankranti 2027", notes, products: lines }) });
      setMessage(result.message || "Bulk enquiry submitted successfully.");
      setLines([{ product_id: products[0]?._id || "", weight: getVariants(products[0])[0]?.weight || "", quantity: 10 }]);
    } catch (error: any) { setMessage(error.message || "Unable to submit enquiry."); }
    finally { setBusy(false); }
  };
  const directCheckout = () => {
    if (!lines.length || lines.some((x) => !x.product_id || !x.weight || x.quantity < 10)) { setMessage("Select valid products and at least 10 packs per product."); return; }
    for (const line of lines) { const p = products.find((x) => x._id === line.product_id); if (p) onAdd(p, line.weight, line.quantity); }
    sessionStorage.setItem("ahf:bulk-checkout", "1");
    nav("/cart");
  };
  return <main className="bulk-order-page"><section className="bulk-order-card">
    <span className="eyebrow">AMMA HOME FOODS · SANKRANTI 2027</span><h1>Festival Bulk Orders</h1>
    <p>Order our complete catalogue for family celebrations, schools, offices, retailers and events. Choose direct online ordering or request a customised quotation.</p>
    <div className="bulk-form-grid">
      {lines.map((line, index) => { const p = products.find((x) => x._id === line.product_id); const variants = getVariants(p); return <div key={index} className="bulk-line" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,gridColumn:"1 / -1",padding:12,border:"1px solid #dfe8df",borderRadius:12}}>
        <label>Product<select value={line.product_id} onChange={(e) => { const selected = products.find((x) => x._id === e.target.value); updateLine(index,{product_id:e.target.value,weight:getVariants(selected)[0]?.weight || ""}); }}>{products.map((x) => <option key={x._id} value={x._id}>{x.category} · {x.name}</option>)}</select></label>
        <label>Pack size<select value={line.weight} onChange={(e) => updateLine(index,{weight:e.target.value})}>{variants.map((v) => <option key={v.weight} value={v.weight}>{v.weight} · ₹{v.price}</option>)}</select></label>
        <label>Quantity (packs)<input type="number" min={10} max={100000} value={line.quantity} onChange={(e) => updateLine(index,{quantity:Math.max(10,Number(e.target.value)||10)})}/><small>Minimum 10 packs</small></label>
        {lines.length > 1 && <button type="button" onClick={() => setLines((old) => old.filter((_,i) => i !== index))}>Remove product</button>}
      </div>; })}
    </div>
    <button type="button" className="btn" onClick={addLine} disabled={!products.length}>+ Add another product</button>
    <p><strong>{totalPacks} packs selected</strong> · Prices are validated again by the server at checkout.</p>
    <button type="button" className="btn primary" onClick={directCheckout} disabled={!products.length}>Direct bulk order · Pay online</button>
    <hr/>
    <h2>Request a quotation</h2>
    <form onSubmit={submitEnquiry}><div className="bulk-form-grid">
      <label>Full name<input required minLength={2} value={name} onChange={(e)=>setName(e.target.value)}/></label>
      <label>Mobile number<input required minLength={10} maxLength={15} value={phone} onChange={(e)=>setPhone(e.target.value)}/></label>
      <label>Email (optional)<input type="email" value={email} onChange={(e)=>setEmail(e.target.value)}/></label>
      <label>City / delivery location<input required value={city} onChange={(e)=>setCity(e.target.value)}/></label>
      <label>PIN code<input value={pincode} onChange={(e)=>setPincode(e.target.value)} maxLength={10}/></label>
      <label>Required delivery date<input type="date" value={requiredDate} onChange={(e)=>setRequiredDate(e.target.value)}/></label>
      <label style={{gridColumn:"1 / -1"}}>Notes / event requirements<textarea value={notes} onChange={(e)=>setNotes(e.target.value)} maxLength={2000}/></label>
    </div><button type="submit" disabled={busy || !products.length}>{busy ? "Submitting…" : "Submit bulk enquiry"}</button></form>
    {message && <p className="bulk-message" role="status">{message}</p>}
    <small>Direct bulk orders require full online payment before production. Enquiry orders are subject to an admin quotation and confirmation.</small>
  </section></main>;
}
