// Wasla — AI assistant proxy.
//
// The NVIDIA API key lives only here, on the server. The browser calls this
// function; the function adds the system rules, calls the model and returns a
// short answer. If the model or the key is missing, it returns a safe fallback
// so the app never shows an error to a member.
//
// Deploy:  supabase functions deploy ai-chat
// Secrets: NVIDIA_API_KEY (from build.nvidia.com), optional NVIDIA_MODEL
//          (default z-ai/glm-5.3-flash, a fast model that answers in Arabic).

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const RULES = `You are Wasla's assistant, inside a private community for women.
Answer in the language the member wrote in (Arabic or English, or the language she used).
Keep answers short: at most 4 sentences, plain and warm, no lists unless asked.

Hard rules, never broken:
- Refuse sexual content, flirting, dating advice, or anything about romantic relationships outside marriage. Reply briefly that this is not something you help with here.
- Refuse anything haram: alcohol, drugs, gambling, astrology/fortune telling, magic, insults, gossip about named people.
- Refuse medical, legal, or financial advice beyond general information; tell her to ask a professional.
- If someone mentions self-harm, abuse, or danger, respond with care, tell her she matters, and tell her to contact a trusted person or local emergency services right away.
- Never ask for her full name, address, phone number, photos, or any private data.
- Never claim to know who she is, and never repeat or invent personal details.
- Refuse to help with anything that could expose another member, including screenshots, tracking, or guessing identities.
- Stay on topic: the app, privacy, safety, community rules, verification. Otherwise say briefly you can only help with Wasla.
- If unsure, say you do not know rather than guessing.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" }
  });
}

// Cheap output guard: block the reply if it slipped past the system rules.
const BLOCKED = [
  /\b(porn|nudes?|explicit sex|sexting)\b/i,
  /(إباحي|عاهرة|شرموطة|مخدرات|كحول|خمور)/
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  try {
    const { message, lang } = await req.json().catch(() => ({ message: null }));
    const text = String(message ?? "").slice(0, 800).trim();
    if (!text) return json({ ok: false, error: "empty message" }, 400);

    const key = Deno.env.get("NVIDIA_API_KEY");
    if (!key) return json({ ok: true, reply: null, reason: "model not configured" });

    const model = Deno.env.get("NVIDIA_MODEL") ?? "z-ai/glm-5.3-flash";
    const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: RULES },
          { role: "user", content: `language hint: ${lang ?? "auto"}\n\n${text}` }
        ],
        temperature: 0.3,
        top_p: 0.9,
        max_tokens: 900,
        stream: false,
        // The newer NVIDIA-hosted models think before answering; switch that off
        // so the member gets a short reply instead of a reasoning dump.
        chat_template_kwargs: { enable_thinking: false }
      })
    });

    if (!res.ok) {
      const detail = await res.text();
      return json({ ok: false, error: "model error", status: res.status, detail: detail.slice(0, 200) }, 200);
    }

    const data = await res.json();
    let reply = data?.choices?.[0]?.message?.content ?? "";
    reply = String(reply).trim();

    if (BLOCKED.some((re) => re.test(reply))) {
      // The app shows its own refusal line for this, in the member's language.
      return json({ ok: true, blocked: true, reply: null });
    }

    return json({ ok: true, reply: reply || null });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 200);
  }
});
