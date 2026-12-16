import { createHandler } from "./handler.js";

export function createEmailWorker(fetchEmail = fetch) {
  return {
    async fetch(request, env) {
      const allowedOrigins = (env.ALLOWED_ORIGINS || "https://curso-togaf.se7ti.com.br").split(",").map(value => value.trim());
      const handler = createHandler({
        allowedOrigins,
        notify: async content => {
          if (!env.BREVO_API_KEY || !env.EMAIL_FROM) throw new Error("Email service not configured");
          const sender = env.EMAIL_FROM.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
          const response = await fetchEmail("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({
              sender: sender ? { name: sender[1].trim(), email: sender[2].trim() } : { email: env.EMAIL_FROM },
              to: [{ email: "info@se7ti.com.br" }],
              replyTo: content.replyTo,
              subject: content.subject,
              htmlContent: content.html,
              tags: ["hotsite_curso_togaf"]
            }),
            signal: AbortSignal.timeout(10000)
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || typeof result.messageId !== "string" || !result.messageId) throw new Error("Email rejected");
          return result.messageId;
        }
      });
      if (new URL(request.url).pathname !== "/solicitar-inscricao") return new Response(null, { status: 404 });
      return handler(request);
    }
  };
}

export default createEmailWorker();
