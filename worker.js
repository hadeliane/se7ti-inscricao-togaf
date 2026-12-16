import { createHandler } from "./handler.js";

export async function openSmtpTlsSocket(done, connectTls) {
  try {
    const connect = connectTls || (await import("node:tls")).connect;
    // Preserve the hostname for Cloudflare's connection proxy and TLS SNI.
    const socket = connect({ host: "smtp-relay.brevo.com", port: 465, servername: "smtp-relay.brevo.com", rejectUnauthorized: true });
    let finished = false;
    const finish = error => {
      if (finished) return;
      finished = true;
      if (error) socket.destroy();
      else socket.setTimeout(0);
      done(error || null, error ? undefined : { connection: socket, secured: true });
    };
    socket.setTimeout(10000, () => finish(Object.assign(new Error("SMTP TLS connection timed out"), { code: "ETIMEDOUT" })));
    socket.once("secureConnect", () => finish());
    socket.once("error", finish);
  } catch (error) { done(error); }
}

export async function sendSmtpEmail(content, env, transportFactory) {
  if (!env.SMTP_USER || !env.SMTP_PASSWORD || !env.EMAIL_FROM) throw Object.assign(new Error("Email service not configured"), { code: "SMTP_NOT_CONFIGURED" });
  let createTransport = transportFactory;
  if (!createTransport) {
    try { createTransport = (await import("nodemailer")).default.createTransport; }
    catch { throw Object.assign(new Error("SMTP library unavailable"), { code: "SMTP_LIBRARY_UNAVAILABLE" }); }
  }
  const transport = createTransport({
    host: "smtp-relay.brevo.com", port: 465, secure: true, requireTLS: true,
    getSocket: (_options, done) => { void openSmtpTlsSocket(done); },
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    logger: false, debug: false,
    disableFileAccess: true, disableUrlAccess: true
  });
  try {
    const result = await transport.sendMail({
      from: env.EMAIL_FROM,
      to: "info@se7ti.com.br",
      replyTo: content.replyTo,
      subject: content.subject,
      html: content.html,
      headers: { "X-Mailin-Tag": "hotsite_curso_togaf" }
    });
    if (!result.accepted?.some(address => String(address).toLowerCase() === "info@se7ti.com.br") || !result.messageId) throw Object.assign(new Error("Email not accepted"), { code: "SMTP_NOT_ACCEPTED" });
    return result.messageId;
  } catch (error) {
    if (["ESOCKET", "ECONNECTION", "ETLS"].includes(error?.code)) {
      error.socketReason = String(error.message || "").replaceAll(env.SMTP_PASSWORD, "[redacted]").replaceAll(env.SMTP_USER, "[redacted]").replace(/[^\s<>]+@[^\s<>]+/g, "[redacted]").slice(0, 240);
    }
    throw error;
  } finally { transport.close(); }
}

export function createEmailWorker(transportFactory) {
  return {
    async fetch(request, env) {
      const allowedOrigins = (env.ALLOWED_ORIGINS || "https://curso-togaf.se7ti.com.br").split(",").map(value => value.trim());
      const handler = createHandler({
        allowedOrigins,
        notify: content => sendSmtpEmail(content, env, transportFactory)
      });
      if (new URL(request.url).pathname !== "/solicitar-inscricao") return new Response(null, { status: 404 });
      return handler(request);
    }
  };
}

export default createEmailWorker();
