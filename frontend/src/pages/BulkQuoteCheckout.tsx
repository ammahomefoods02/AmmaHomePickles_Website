import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { setLastOrder } from "../lib/storage";

type Quote = { enquiry_number:string; name:string; phone:string; city:string; pincode:string; products:any[]; quoted_total:number; quote_expires_at?:string; payment_policy:string };
type Address = { _id:string; label?:string; name:string; phone:string; address:string; city:string; state?:string; pincode:string };

export default function BulkQuoteCheckout() {
 const { token="" } = useParams(); const nav=useNavigate();
 const [quote,setQuote]=useState<Quote|null>(null); const [addresses,setAddresses]=useState<Address[]>([]);
 const [selected,setSelected]=useState(""); const [user,setUser]=useState<any>(null);
 const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false); const [error,setError]=useState("");
 useEffect(()=>{let live=true;Promise.all([api("/bulk-orders/quote/"+encodeURIComponent(token)),api("/auth/me"),api("/addresses")]).then(([q,u,a])=>{if(!live)return;setQuote(q);setUser(u);setAddresses(Array.isArray(a)?a:[]);if(a?.[0])setSelected(a[0]._id);}).catch((e:any)=>{if(!live)return;setError(e.message||"Unable to open this quotation. Sign in with the same customer account used for the enquiry, then reopen this link.");}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[token]);
 const pay=async()=>{if(!selected){setError("Add a delivery address to your account before paying.");return;}setBusy(true);setError("");try{
   const order=await api("/bulk-orders/quote/"+encodeURIComponent(token)+"/checkout",{method:"POST",body:JSON.stringify({address_id:selected})});
   const Razorpay=(window as any).Razorpay;if(!Razorpay)throw new Error("Online payment is unavailable. Please retry.");
   new Razorpay({key:order.key_id,amount:order.amount,currency:order.currency||"INR",name:"Amma Home Foods",description:"Sankranti festival bulk quotation",order_id:order.razorpay_order_id,prefill:{name:user?.name||"",email:user?.email||"",contact:user?.phone||""},theme:{color:"#315b3f"},handler:async(response:any)=>{try{await api("/orders/"+order.id+"/verify-payment",{method:"POST",body:JSON.stringify(response)});setLastOrder(order.order_number);nav("/success/"+order.id);}catch(e:any){setError(e.message||"Payment verification is pending. Do not pay again; contact support with your quotation number.");}finally{setBusy(false);}},modal:{ondismiss:()=>setBusy(false)}}).open();
 }catch(e:any){setError(e.message||"Unable to start payment.");setBusy(false);}};
 if(loading)return <main className="premium-page-center"><p>Loading secure quotation…</p></main>;
 return <main className="premium-checkout-page"><section className="premium-checkout-shell" style={{maxWidth:850,margin:"40px auto"}}>
  <header className="premium-checkout-header"><div><span className="eyebrow">AMMA HOME FOODS · SANKRANTI 2027</span><h1>Bulk order quotation</h1><p>Review your confirmed quotation and pay securely online.</p></div></header>
  {error&&<div className="premium-error" role="alert">{error}</div>}
  {!quote ? <section className="premium-card"><h2>Quotation unavailable</h2><p>This secure link may have expired, already been used, or you may need to sign in with the account matching your enquiry details.</p><button className="btn primary" onClick={()=>nav("/login")}>Sign in / Create account</button></section> : <>
   <section className="premium-card"><p><strong>Quotation:</strong> {quote.enquiry_number}</p><p><strong>Prepared for:</strong> {quote.name}</p><p><strong>Delivery city:</strong> {quote.city} {quote.pincode}</p><div style={{display:"grid",gap:12,marginTop:18}}>{quote.products.map((p:any,i:number)=><div key={i} style={{display:"flex",justifyContent:"space-between",gap:16,borderBottom:"1px solid #e5e5e5",paddingBottom:10}}><span>{p.name} · {p.weight} × {p.quantity}</span><strong>₹{(Number(p.catalogue_price||0)*Number(p.quantity||0)).toLocaleString("en-IN")}</strong></div>)}</div><div style={{display:"flex",justifyContent:"space-between",fontSize:20,marginTop:20}}><strong>Final quoted amount</strong><strong>₹{Number(quote.quoted_total).toLocaleString("en-IN")}</strong></div><p>{quote.payment_policy}</p>{quote.quote_expires_at&&<small>Quote expiry: {new Date(quote.quote_expires_at).toLocaleString("en-IN")}</small>}</section>
   <section className="premium-card"><h2>Delivery address</h2>{addresses.length? <><select value={selected} onChange={e=>setSelected(e.target.value)} style={{width:"100%",padding:12,margin:"12px 0"}}>{addresses.map(a=><option key={a._id} value={a._id}>{a.label||"Address"} · {a.address}, {a.city} - {a.pincode}</option>)}</select><button className="change-address" onClick={()=>nav("/delivery")}>Manage saved addresses</button></>:<><p>Add a delivery address to your account before continuing.</p><button className="btn" onClick={()=>nav("/delivery")}>Add delivery address</button></>}
   <button className="btn primary" style={{width:"100%",marginTop:20}} disabled={busy||!addresses.length} onClick={pay}>{busy?"Preparing secure payment…":"Accept quotation & pay 100%"}</button><small>Production begins only after Razorpay confirms full payment. Your payment is verified by the server before the order is released.</small></section>
  </>}
 </section></main>;
}
