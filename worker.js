import { createHandler } from "./handler.js";

export async function sendSmtpEmail(content, env, transportFactory) {
  if (!env.SMTP_USER || !env.SMTP_PASSWORD || !env.EMAIL_FROM) throw new Error("Email service not configured");
  const createTransport = transportFactory || (await import("nodemailer")).default.createTransport;
  const transport = createTransport({
    host: "smtp-relay.brevo.com", port: 465, secure: true,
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
    if (!result.accepted?.some(address => String(address).toLowerCase() === "info@se7ti.com.br") || !result.messageId) throw new Error("Email not accepted");
    return result.messageId;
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
