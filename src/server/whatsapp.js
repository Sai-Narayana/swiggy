// WhatsApp sender.
//   With WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID: sends via WhatsApp Cloud API
//     POST https://graph.facebook.com/<version>/<PHONE_NUMBER_ID>/messages
//   Business-initiated messages outside a 24h customer-service window must use a pre-approved
//   template, and the recipient must have opted in. Template expected:
//     surprise_reveal  (body {{1}} recipient, {{2}} organiser, {{3}} ", with X and Y chipping in",
//                       {{4}} drop point, {{5}} arrival time, {{6}} card message)
//   Without credentials: simulated (returned as "simulated"), and the UI offers a wa.me link.
import { revealTemplateParams } from "../core/messages.js";

const VERSION = process.env.WHATSAPP_API_VERSION || "v23.0";

export function makeWhatsAppSender({ token = process.env.WHATSAPP_TOKEN, phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID, lang = process.env.WHATSAPP_TEMPLATE_LANG || "en" } = {}) {
  if (!token || !phoneNumberId) return null;
  return async function send({ to, booking }) {
    const params = revealTemplateParams(booking);
    const body = {
      messaging_product: "whatsapp",
      to: String(to).replace(/\D/g, ""),
      type: "template",
      template: { name: "surprise_reveal", language: { code: lang },
        components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] },
    };
    const r = await fetch(`https://graph.facebook.com/${VERSION}/${phoneNumberId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error?.message || `WhatsApp API ${r.status}`);
    return { status: "sent", id: d.messages?.[0]?.id };
  };
}
