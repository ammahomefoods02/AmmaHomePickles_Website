import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, CheckCircle2, CircleAlert, Clipboard, LoaderCircle,
  MessageCircle, RefreshCw, Save, Send, Settings2, CalendarDays,
  IndianRupee, Phone, PackageCheck, Link2, Clock3,
} from "lucide-react";
import "./WhatsAppAutomation.css";

type Props = { api: (path: string, options?: any) => Promise<any> };

const EVENT_STATUSES = [
  ["new", "New enquiry"],
  ["contacted", "Contacted"],
  ["quoted", "Quote sent"],
  ["awaiting_advance", "Awaiting advance"],
  ["confirmed", "Confirmed"],
  ["preparing", "Preparing"],
  ["ready", "Ready"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
];

const money = (value: any) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function WhatsAppAutomationPanel({ api }: Props) {
  const [tab, setTab] = useState<"setup" | "events" | "messages">("setup");
  const [settings, setSettings] = useState<any>({
    enabled: false, auto_order_enabled: false, event_inquiry_enabled: true,
    cod_enabled: true, online_enabled: true, greeting: "Welcome to Amma Home Foods!",
  });
  const [provider, setProvider] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [bulk, setBulk] = useState({ enabled: true, minimum_quantity: 10 });
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMessage, setTestMessage] = useState("Amma Home Foods WhatsApp connection test.");
  const [eventForm, setEventForm] = useState<any>({
    customer_name: "", phone: "", email: "", event_type: "Catering / Function",
    event_date: "", guest_count: 30, event_address: "", notes: "",
    quoted_total: 0, advance_required: 0, advance_paid: 0,
  });

  const flash = (type: "ok" | "error", text: string) => setNotice({ type, text });

  const load = useCallback(async () => {
    setBusy("load");
    try {
      const [s, e, m, b] = await Promise.all([
        api("/admin/whatsapp/settings"),
        api("/admin/event-orders"),
        api("/admin/whatsapp/messages"),
        api("/bulk-orders/settings"),
      ]);
      setSettings((prev: any) => ({ ...prev, ...(s || {}) }));
      setProvider(s || {});
      setEvents(Array.isArray(e) ? e : []);
      setMessages(Array.isArray(m) ? m : []);
      setBulk({ enabled: Boolean(b?.enabled), minimum_quantity: Number(b?.minimum_quantity || 10) });
    } catch (error: any) {
      flash("error", error?.message || "Could not load WhatsApp and event settings.");
    } finally {
      setBusy("");
    }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  const saveSettings = async () => {
    setBusy("save-settings");
    try {
      const saved = await api("/admin/whatsapp/settings", {
        method: "PUT",
        body: JSON.stringify({
          enabled: Boolean(settings.enabled),
          auto_order_enabled: Boolean(settings.auto_order_enabled),
          event_inquiry_enabled: Boolean(settings.event_inquiry_enabled),
          cod_enabled: Boolean(settings.cod_enabled),
          online_enabled: Boolean(settings.online_enabled),
          greeting: String(settings.greeting || "").trim(),
        }),
      });
      setSettings((prev: any) => ({ ...prev, ...saved }));
      flash("ok", "WhatsApp automation settings saved.");
    } catch (error: any) {
      flash("error", error?.message || "Settings could not be saved.");
    } finally {
      setBusy("");
    }
  };

  const testConnection = async () => {
    setBusy("connection");
    try {
      const result = await api("/admin/whatsapp/test-connection", { method: "POST", body: JSON.stringify({}) });
      setProvider((prev: any) => ({ ...prev, connection: result }));
      flash(result?.connected ? "ok" : "error", `Evolution Go status: ${result?.status || "unknown"}`);
    } catch (error: any) {
      flash("error", error?.message || "Connection test failed.");
    } finally {
      setBusy("");
    }
  };

  const configureWebhook = async () => {
    setBusy("webhook");
    try {
      const result = await api("/admin/whatsapp/configure-webhook", { method: "POST", body: JSON.stringify({}) });
      setProvider((prev: any) => ({ ...prev, last_webhook_configured_at: result?.configured_at }));
      flash("ok", "Evolution Go webhook configured. Send a WhatsApp message to test the incoming flow.");
    } catch (error: any) {
      flash("error", error?.message || "Webhook configuration failed. Check backend environment and Evolution Go.");
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    setBusy("test-message");
    try {
      const result = await api("/admin/whatsapp/test-message", {
        method: "POST",
        body: JSON.stringify({ phone: testPhone, message: testMessage }),
      });
      flash("ok", result?.message || "Test message accepted.");
      await load();
    } catch (error: any) {
      flash("error", error?.message || "Test message failed.");
    } finally {
      setBusy("");
    }
  };

  const saveBulkSettings = async () => {
    setBusy("bulk-settings");
    try {
      await api("/admin/bulk-orders/settings", {
        method: "PUT",
        body: JSON.stringify(bulk),
      });
      flash("ok", "Bulk / function enquiry settings saved.");
    } catch (error: any) {
      flash("error", error?.message || "Could not save bulk settings.");
    } finally {
      setBusy("");
    }
  };

  const createEvent = async (event: any) => {
    setBusy("create-event");
    try {
      const created = await api("/admin/event-orders", { method: "POST", body: JSON.stringify({ ...event, email: event.email || null }) });
      setEvents((prev) => [created, ...prev]);
      setEventForm({
        customer_name: "", phone: "", email: "", event_type: "Catering / Function",
        event_date: "", guest_count: 30, event_address: "", notes: "",
        quoted_total: 0, advance_required: 0, advance_paid: 0,
      });
      flash("ok", `Event enquiry ${created?.event_number || ""} created.`);
    } catch (error: any) {
      flash("error", error?.message || "Could not create event enquiry.");
    } finally {
      setBusy("");
    }
  };

  const updateEvent = async (event: any) => {
    setBusy(`event-${event._id}`);
    try {
      const updated = await api(`/admin/event-orders/${event._id}`, {
        method: "PUT",
        body: JSON.stringify({
          status: event.status,
          quoted_total: Number(event.quoted_total || 0),
          advance_required: Number(event.advance_required || 0),
          advance_paid: Number(event.advance_paid || 0),
          notes: event.notes || "",
        }),
      });
      setEvents((prev) => prev.map((x) => x._id === event._id ? updated : x));
      flash("ok", `Event ${event.event_number} updated.`);
    } catch (error: any) {
      flash("error", error?.message || "Event update failed.");
    } finally {
      setBusy("");
    }
  };

  const createEventPaymentLink = async (event: any) => {
    setBusy(`payment-${event._id}`);
    try {
      const result = await api(`/admin/event-orders/${event._id}/payment-link`, {
        method: "POST", body: JSON.stringify({}),
      });
      flash("ok", result?.sent ? "Advance payment link created and sent through WhatsApp." : "Payment link created, but WhatsApp delivery failed. Open the link below and share it manually.");
      if (result?.payment_link_url) {
        setEvents((prev) => prev.map((x) => x._id === event._id ? { ...x, advance_payment_link_url: result.payment_link_url } : x));
      }
    } catch (error: any) {
      flash("error", error?.message || "Could not create payment link.");
    } finally {
      setBusy("");
    }
  };

  const providerReady = Boolean(provider?.provider_configured);
  const webhookReady = Boolean(provider?.webhook_url && provider?.webhook_secret_configured);
  const pendingEvents = useMemo(() => events.filter((e) => !["completed", "cancelled"].includes(e.status)).length, [events]);

  const updateEventField = (id: string, key: string, value: any) =>
    setEvents((prev) => prev.map((e) => e._id === id ? { ...e, [key]: value } : e));

  return (
    <section className="wa-admin">
      <div className="wa-admin-head">
        <div>
          <div className="wa-eyebrow">COMMUNICATION AUTOMATION</div>
          <h2>WhatsApp & Event Manager</h2>
          <p>Live menu, WhatsApp order flow, event enquiries, payment advances and status updates—all synchronized with your existing orders and products.</p>
        </div>
        <button className="wa-secondary" type="button" onClick={load} disabled={busy === "load"}>
          <RefreshCw size={16} className={busy === "load" ? "wa-spin" : ""} /> Refresh
        </button>
      </div>

      {notice && <div className={`wa-notice ${notice.type}`} role="status">{notice.type === "ok" ? <CheckCircle2 size={17}/> : <CircleAlert size={17}/>}<span>{notice.text}</span><button type="button" onClick={() => setNotice(null)}>×</button></div>}

      <div className="wa-tabs">
        <button className={tab === "setup" ? "active" : ""} onClick={() => setTab("setup")}><Settings2 size={16}/> WhatsApp setup</button>
        <button className={tab === "events" ? "active" : ""} onClick={() => setTab("events")}><CalendarDays size={16}/> Event manager <span>{pendingEvents}</span></button>
        <button className={tab === "messages" ? "active" : ""} onClick={() => setTab("messages")}><MessageCircle size={16}/> Message activity</button>
      </div>

      {tab === "setup" && (
        <div className="wa-grid">
          <div className="wa-card wa-wide">
            <div className="wa-card-head"><div><h3>Connection & webhook</h3><p>Connect the existing Evolution Go instance. API credentials remain backend-only.</p></div><span className={`wa-status ${providerReady ? "good" : "warn"}`}>{providerReady ? "Configured" : "Missing backend settings"}</span></div>
            <div className="wa-status-grid">
              <div><small>Evolution Go API</small><strong>{providerReady ? "Credentials detected" : "Not configured"}</strong></div>
              <div><small>Webhook token</small><strong>{provider?.webhook_secret_configured ? "Ready" : "Not ready"}</strong></div>
              <div><small>Webhook URL</small><strong>{provider?.public_backend_configured ? "Backend URL detected" : "BACKEND_URL missing"}</strong></div>
              <div><small>Razorpay links</small><strong>{provider?.razorpay_configured ? "Configured" : "Not configured"}</strong></div>
              <div><small>Inbound pending</small><strong>{Number(provider?.pending_inbound_count || 0)}</strong></div>
              <div><small>Inbound failed</small><strong>{Number(provider?.failed_inbound_count || 0)}</strong></div>
              <div><small>Active sessions / events</small><strong>{Number(provider?.active_sessions || 0)} / {Number(provider?.event_orders_count || 0)}</strong></div>
            </div>
            {provider?.webhook_url && <div className="wa-webhook-url"><span>{provider.webhook_url}</span><button type="button" onClick={() => navigator.clipboard?.writeText(provider.webhook_url)} title="Copy webhook URL"><Clipboard size={15}/></button></div>}
            <div className="wa-actions">
              <button type="button" className="wa-primary" onClick={testConnection} disabled={!!busy}><Activity size={16}/>{busy === "connection" ? "Testing…" : "Test connection"}</button>
              <button type="button" className="wa-secondary" onClick={configureWebhook} disabled={!!busy || !providerReady || !webhookReady}><Link2 size={16}/>{busy === "webhook" ? "Configuring…" : "Auto-configure webhook"}</button>
              <button type="button" className="wa-secondary" onClick={async () => { setBusy("retry"); try { const r = await api("/admin/whatsapp/retry-failed", { method: "POST", body: JSON.stringify({}) }); flash("ok", `Queued ${Number(r?.queued || 0)} failed incoming message(s) for retry.`); await load(); } catch (e: any) { flash("error", e?.message || "Retry failed."); } finally { setBusy(""); } }} disabled={!!busy || Number(provider?.failed_inbound_count || 0) === 0}><RefreshCw size={15}/>{busy === "retry" ? "Retrying…" : "Retry failed inbound"}</button>
            </div>
            <div className="wa-help">Backend environment: <code>EVOLUTION_GO_API_URL</code>, <code>EVOLUTION_GO_API_KEY</code> (instance token), <code>BACKEND_URL</code>, and <code>EVOLUTION_GO_WEBHOOK_SECRET</code>. Keep all secrets on the backend, never in Vite.</div>
          </div>

          <div className="wa-card">
            <div className="wa-card-head"><div><h3>Automation controls</h3><p>Enable only after the provider connection and webhook are tested.</p></div></div>
            {[
              ["enabled", "Enable WhatsApp automation", "Respond to incoming customer messages."],
              ["auto_order_enabled", "Accept WhatsApp orders", "Use live products and saved prices to build orders."],
              ["event_inquiry_enabled", "Accept event enquiries", "Collect catering/function enquiries into Event Manager."],
              ["cod_enabled", "Allow Cash on Delivery", "Create pending COD orders."],
              ["online_enabled", "Allow online payment", "Create Razorpay payment links for WhatsApp orders."],
            ].map(([key, title, desc]) => (
              <label className="wa-toggle" key={key}>
                <span><strong>{title}</strong><small>{desc}</small></span>
                <input type="checkbox" checked={Boolean(settings[key])} onChange={(e) => setSettings((s: any) => ({ ...s, [key]: e.target.checked }))}/>
              </label>
            ))}
            <label className="wa-field"><span>Welcome message</span><textarea rows={3} value={settings.greeting || ""} onChange={(e) => setSettings((s: any) => ({ ...s, greeting: e.target.value }))}/></label>
            <button className="wa-primary" type="button" onClick={saveSettings} disabled={!!busy}><Save size={16}/>{busy === "save-settings" ? "Saving…" : "Save automation settings"}</button>
          </div>

          <div className="wa-card">
            <div className="wa-card-head"><div><h3>Send a test message</h3><p>Only sends to the number you enter here.</p></div></div>
            <label className="wa-field"><span>WhatsApp mobile number</span><input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="10-digit mobile / +91…" /></label>
            <label className="wa-field"><span>Test message</span><textarea rows={3} value={testMessage} onChange={(e) => setTestMessage(e.target.value)}/></label>
            <button className="wa-primary" type="button" onClick={sendTest} disabled={!!busy || !testPhone.trim() || !testMessage.trim()}><Send size={16}/>{busy === "test-message" ? "Sending…" : "Send test message"}</button>
          </div>

          <div className="wa-card wa-wide">
            <div className="wa-card-head"><div><h3>Live ordering menu</h3><p>WhatsApp menu is generated from the same active products and variant prices used by the website.</p></div><span className="wa-status good"><PackageCheck size={14}/> Shared catalogue</span></div>
            <div className="wa-sync-list"><div><CheckCircle2 size={16}/> Product name, category and active status</div><div><CheckCircle2 size={16}/> Pack sizes and server-authoritative prices</div><div><CheckCircle2 size={16}/> Current offer pricing and delivery charge</div><div><CheckCircle2 size={16}/> Order number, payment status and website tracking URL</div></div>
            <p className="wa-help">Edit products and prices in the existing Products section. WhatsApp does not maintain a separate price list.</p>
          </div>

          <div className="wa-card">
            <div className="wa-card-head"><div><h3>Bulk / function enquiries</h3><p>Settings for the existing website bulk-order form.</p></div></div>
            <label className="wa-toggle"><span><strong>Accept bulk enquiries</strong><small>Show the form as available.</small></span><input type="checkbox" checked={bulk.enabled} onChange={(e) => setBulk((b) => ({ ...b, enabled: e.target.checked }))}/></label>
            <label className="wa-field"><span>Minimum quantity (packs)</span><input type="number" min={1} max={100000} value={bulk.minimum_quantity} onChange={(e) => setBulk((b) => ({ ...b, minimum_quantity: Math.max(1, Number(e.target.value) || 1) }))}/></label>
            <button className="wa-primary" type="button" onClick={saveBulkSettings} disabled={!!busy}><Save size={16}/>{busy === "bulk-settings" ? "Saving…" : "Save bulk settings"}</button>
          </div>
        </div>
      )}

      {tab === "events" && (
        <div className="wa-events">
          <div className="wa-card">
            <div className="wa-card-head"><div><h3>Create event / catering order</h3><p>Manually add a function enquiry or record received by WhatsApp/website.</p></div></div>
            <form className="wa-event-form" onSubmit={(e) => { e.preventDefault(); createEvent(eventForm); }}>
              <label><span>Customer name</span><input required minLength={2} value={eventForm.customer_name} onChange={(e) => setEventForm((x: any) => ({ ...x, customer_name: e.target.value }))}/></label>
              <label><span>Phone</span><input required value={eventForm.phone} onChange={(e) => setEventForm((x: any) => ({ ...x, phone: e.target.value }))}/></label>
              <label><span>Email (optional)</span><input type="email" value={eventForm.email} onChange={(e) => setEventForm((x: any) => ({ ...x, email: e.target.value }))}/></label>
              <label><span>Event type</span><input required value={eventForm.event_type} onChange={(e) => setEventForm((x: any) => ({ ...x, event_type: e.target.value }))}/></label>
              <label><span>Event date</span><input value={eventForm.event_date} onChange={(e) => setEventForm((x: any) => ({ ...x, event_date: e.target.value }))} placeholder="15 Dec 2026"/></label>
              <label><span>Guest / pack count</span><input type="number" min={1} value={eventForm.guest_count} onChange={(e) => setEventForm((x: any) => ({ ...x, guest_count: Math.max(1, Number(e.target.value) || 1) }))}/></label>
              <label className="wide"><span>Event / delivery address</span><input value={eventForm.event_address} onChange={(e) => setEventForm((x: any) => ({ ...x, event_address: e.target.value }))}/></label>
              <label className="wide"><span>Notes / products / requirements</span><textarea rows={3} value={eventForm.notes} onChange={(e) => setEventForm((x: any) => ({ ...x, notes: e.target.value }))}/></label>
              <button className="wa-primary wide" type="submit" disabled={!!busy}><CalendarDays size={16}/>{busy === "create-event" ? "Creating…" : "Create event enquiry"}</button>
            </form>
          </div>

          <div className="wa-event-list">
            <div className="wa-list-head"><div><h3>Event orders & enquiries</h3><p>{events.length} records · {pendingEvents} active</p></div><button className="wa-secondary" type="button" onClick={load}><RefreshCw size={15}/> Refresh</button></div>
            {events.length === 0 && <div className="wa-empty">No event enquiries yet. Website bulk forms and WhatsApp EVENT enquiries will appear here.</div>}
            {events.map((event) => (
              <article className="wa-event-card" key={event._id}>
                <div className="wa-event-title"><div><strong>{event.event_number}</strong><span>{event.customer_name} · {event.phone}</span></div><span className="wa-event-source">{String(event.source || "admin").replaceAll("_", " ")}</span></div>
                <div className="wa-event-meta"><span><CalendarDays size={14}/> {event.event_date || "Date not set"}</span><span><PackageCheck size={14}/> {event.event_type} · {event.guest_count || 1} guests/packs</span></div>
                <p className="wa-event-address">{event.event_address || "Location not provided"}{event.notes ? ` · ${event.notes}` : ""}</p>
                <div className="wa-event-edit-grid">
                  <label><span>Status</span><select value={event.status || "new"} onChange={(e) => updateEventField(event._id, "status", e.target.value)}>{EVENT_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <label><span>Quote total (₹)</span><input type="number" min={0} value={event.quoted_total ?? 0} onChange={(e) => updateEventField(event._id, "quoted_total", Number(e.target.value) || 0)}/></label>
                  <label><span>Advance required (₹)</span><input type="number" min={0} value={event.advance_required ?? 0} onChange={(e) => updateEventField(event._id, "advance_required", Number(e.target.value) || 0)}/></label>
                  <label><span>Advance paid (₹)</span><input type="number" min={0} value={event.advance_paid ?? 0} onChange={(e) => updateEventField(event._id, "advance_paid", Number(e.target.value) || 0)}/></label>
                </div>
                <div className="wa-event-finance"><span>Paid: {money(event.advance_paid)} </span><strong>Balance: {money(Math.max(0, Number(event.quoted_total || 0) - Number(event.advance_paid || 0)))}</strong></div>
                <div className="wa-actions">
                  <button className="wa-primary" type="button" onClick={() => updateEvent(event)} disabled={!!busy}><Save size={15}/>{busy === `event-${event._id}` ? "Saving…" : "Save event"}</button>
                  {Number(event.advance_required || 0) > Number(event.advance_paid || 0) && <button className="wa-secondary" type="button" onClick={() => createEventPaymentLink(event)} disabled={!!busy}><IndianRupee size={15}/>{busy === `payment-${event._id}` ? "Creating…" : "Send advance payment link"}</button>}
                  {event.advance_payment_link_url && <a className="wa-link" href={event.advance_payment_link_url} target="_blank" rel="noreferrer">Open payment link <Link2 size={14}/></a>}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === "messages" && (
        <div className="wa-card">
          <div className="wa-card-head"><div><h3>WhatsApp message activity</h3><p>Recent automation and test-message activity.</p></div><span className="wa-status">{messages.length} messages</span></div>
          {messages.length === 0 && <div className="wa-empty">No WhatsApp message activity recorded yet.</div>}
          {messages.map((m) => (
            <div className="wa-message-row" key={m._id}>
              <div><strong>{m.direction === "outbound" ? "Sent" : "Received"} · {m.phone}</strong><p>{m.message}</p><small>{m.created_at ? new Date(m.created_at).toLocaleString("en-IN") : ""}</small></div>
              <span className={`wa-status ${m.sent === false ? "warn" : "good"}`}>{m.sent === false ? "Failed" : "Accepted"}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
