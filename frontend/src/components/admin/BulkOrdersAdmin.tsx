import { useEffect, useState } from "react";
import { api } from "../../lib/api";

const enquiryStatuses = ["new","reviewing","quoted","accepted","converted","rejected","closed"];
const productionStatuses = ["scheduled","in_preparation","quality_check","packed","ready_to_dispatch","dispatched","delivered","on_hold"];
const money = (v:any) => Number(v || 0).toLocaleString("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0});

export default function BulkOrdersAdmin() {
 const [enquiries,setEnquiries]=useState<any[]>([]); const [orders,setOrders]=useState<any[]>([]);
 const [busy,setBusy]=useState(false); const [error,setError]=useState(""); const [tab,setTab]=useState<"enquiries"|"orders">("enquiries");
 const load=async()=>{setBusy(true);setError("");try{const [e,o]=await Promise.all([api("/admin/bulk-orders/enquiries"),api("/admin/bulk-orders/orders")]);setEnquiries(Array.isArray(e)?e:[]);setOrders(Array.isArray(o)?o:[]);}catch(x:any){setError(x.message||"Unable to load bulk orders.");}finally{setBusy(false);}};
 useEffect(()=>{load();},[]);
 const saveQuote=async(e:any)=>{const amount=window.prompt("Enter final quotation amount in INR");if(amount===null)return;const total=Number(amount);if(!Number.isFinite(total)||total<=0){setError("Enter a valid quotation amount.");return;}const note=window.prompt("Admin note / quotation details","Full payment is required before production.")||"";try{const result=await api("/admin/bulk-orders/enquiries/"+e._id,{method:"PATCH",body:JSON.stringify({status:"quoted",quoted_total:total,admin_note:note})});if(result.quote_url){window.prompt("Copy this secure customer quotation link. It is shown only once; send it to the customer.",result.quote_url);}await load();}catch(x:any){setError(x.message||"Unable to save quotation.");}};
 const changeEnquiry=async(e:any,status:string)=>{try{await api("/admin/bulk-orders/enquiries/"+e._id,{method:"PATCH",body:JSON.stringify({status,quoted_total:e.quoted_total||null,admin_note:e.admin_note||""})});await load();}catch(x:any){setError(x.message||"Unable to update enquiry.");}};
 const changeProduction=async(o:any,status:string)=>{try{await api("/admin/bulk-orders/orders/"+o._id+"/production",{method:"PATCH",body:JSON.stringify({production_status:status})});await load();}catch(x:any){setError(x.message||"Unable to update production status.");}};
 return <section className="accountcard" style={{padding:24}}>
  <div className="sectionbar"><div><span className="admin-eyebrow">SANKRANTI 2027 · WHOLESALE OPERATIONS</span><h2>Festival Bulk Orders</h2><small>Manage enquiries, quotations, paid orders and production.</small></div><button type="button" onClick={load} disabled={busy}>{busy?"Refreshing…":"Refresh"}</button></div>
  {error&&<p role="alert" style={{color:"#a33"}}>{error}</p>}
  <div style={{display:"flex",gap:10,margin:"18px 0"}}><button type="button" onClick={()=>setTab("enquiries")}>Enquiries ({enquiries.length})</button><button type="button" onClick={()=>setTab("orders")}>Paid / Direct Orders ({orders.length})</button></div>
  {tab==="enquiries" ? <div style={{display:"grid",gap:14}}>{enquiries.length===0?<p>No bulk enquiries yet.</p>:enquiries.map(e=><article key={e._id} style={{border:"1px solid #dfe8df",borderRadius:14,padding:16}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><strong>{e.enquiry_number}</strong><b>{String(e.status||"new").replaceAll("_"," ").toUpperCase()}</b></div>
   <p>{e.name} · {e.phone} · {e.email||"No email"} · {e.city} {e.pincode}</p><p>Required: {e.required_date||"Not specified"} · {e.occasion}</p>
   <ul>{(e.products||[]).map((p:any,i:number)=><li key={i}>{p.name} · {p.weight} × {p.quantity} · catalogue {money(p.catalogue_price)}</li>)}</ul>
   {e.quoted_total ? <p><strong>Quoted: {money(e.quoted_total)}</strong></p>:null}{e.notes&&<p>Notes: {e.notes}</p>}{e.admin_note&&<p>Admin note: {e.admin_note}</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" onClick={()=>saveQuote(e)}>Create / Update Quote</button><select value={e.status} onChange={ev=>changeEnquiry(e,ev.target.value)}>{enquiryStatuses.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
  </article>)}</div> : <div style={{display:"grid",gap:14}}>{orders.length===0?<p>No direct bulk orders yet.</p>:orders.map(o=><article key={o._id} style={{border:"1px solid #dfe8df",borderRadius:14,padding:16}}>
   <strong>{o.order_number}</strong><p>{o.customer_name} · {o.phone} · {money(o.total)}</p><p>Payment: <b>{o.payment_status||"pending"}</b> · Order: {o.status}</p>
   <ul>{(o.items||[]).map((p:any,i:number)=><li key={i}>{p.name} · {p.weight} × {p.quantity}</li>)}</ul>
   <label>Production status <select disabled={o.payment_status!=="paid"} value={o.production_status||"blocked_pending_payment"} onChange={ev=>changeProduction(o,ev.target.value)}>{o.payment_status!=="paid"&&<option value="blocked_pending_payment">Blocked — awaiting full payment</option>}{productionStatuses.map(s=><option key={s} value={s}>{s.replaceAll("_"," ")}</option>)}</select></label>
   {o.payment_status!=="paid"&&<p>Production controls unlock only after Razorpay payment verification.</p>}
  </article>)}</div>}
 </section>;
}
