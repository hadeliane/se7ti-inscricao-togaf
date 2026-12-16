const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = value => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function normalizeWhatsapp(value) {
  const input = String(value ?? "").trim();
  if (!/^(?:\+|00)[\d\s().-]+$/.test(input)) return null;
  const normalized = `+${input.replace(/^00/, "+").replace(/\D/g, "")}`;
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

export function validate(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const name = clean(payload.name), email = clean(payload.email).toLowerCase();
  const whatsapp = normalizeWhatsapp(payload.whatsapp), company = clean(payload.company);
  if (name.length < 2 || name.length > 120 || /[\u0000-\u001f\u007f]/.test(String(payload.name))) return null;
  if (!EMAIL.test(email) || email.length > 254 || !whatsapp || company.length > 160) return null;
  return { name, email, whatsapp, company: company || null };
}

export function buildEmail(interest) {
  return {
    subject: "[Hotsite TOGAF] Nova solicitação de inscrição",
    replyTo: { email: interest.email, name: interest.name },
    html: `<h1>Nova solicitação de inscrição no curso TOGAF®</h1><p>Origem: Hotsite do curso TOGAF®</p>${Object.entries({ Nome: interest.name, "E-mail": interest.email, WhatsApp: interest.whatsapp, Empresa: interest.company || "Não informada" }).map(([label, value]) => `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`).join("")}`
  };
}

// Transient request data is used only to compose and send the email.
export function createHandler({ allowedOrigins, notify }) {
  return async request => {
    const origin = request.headers.get("origin") || "";
    const allowed = allowedOrigins.includes(origin);
    const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "Origin", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" };
    if (allowed) headers["access-control-allow-origin"] = origin;
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (!allowed) return json({ success: false, code: "ORIGIN_NOT_ALLOWED" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ success: false, code: "METHOD_NOT_ALLOWED" }, 405);
    try {
      const reader = request.body?.getReader();
      if (!reader) return json({ success: false, code: "INVALID_PAYLOAD" }, 400);
      const chunks = [];
      let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 10000) { await reader.cancel(); return json({ success: false, code: "INVALID_PAYLOAD" }, 413); }
        chunks.push(value);
      }
      const body = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      let payload;
      try { payload = JSON.parse(new TextDecoder().decode(body)); }
      catch { return json({ success: false, code: "INVALID_PAYLOAD" }, 400); }
      if (clean(payload?.website)) return json({ success: true });
      const interest = validate(payload);
      if (!interest) return json({ success: false, code: "INVALID_PAYLOAD" }, 400);
      try {
        const messageId = await notify(buildEmail(interest));
        if (typeof messageId !== "string" || !messageId) throw new Error("Email not accepted");
      } catch (error) {
        const reason = /^[A-Z][A-Z0-9_]{0,39}$/.test(error?.code || "") ? error.code : null;
        const smtpStatus = Number.isInteger(error?.responseCode) ? error.responseCode : null;
        return json({ success: false, code: "EMAIL_SEND_FAILED", ...(reason ? { reason } : {}), ...(smtpStatus ? { smtpStatus } : {}), ...(["ESOCKET", "ECONNECTION", "ETLS"].includes(reason) && error.socketReason ? { socketReason: error.socketReason } : {}) }, 502);
      }
      return json({ success: true });
    } catch { return json({ success: false, code: "SERVICE_UNAVAILABLE" }, 503); }
  };
}
