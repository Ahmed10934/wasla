// Wasla — AI assistant proxy.
//
// The NVIDIA API key lives only here, on the server. The browser calls this
// function; the function adds the system rules, calls the model and returns a
// short answer. If the model or the key is missing, it returns a safe fallback
// so the app never shows an error to a member.
//
// The answer is streamed back as server-sent events so the member sees words as
// they are written instead of waiting for the whole completion:
//   data: {"delta":"..."}   one piece of the answer
//   data: {"done":true}     the answer is complete
//   data: {"blocked":true}  the guard stopped it; the app shows its refusal line
// A client that does not ask for streaming still gets the old JSON shape.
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

// Cheap output guard: stop the answer if it slips past the system rules.
const BLOCKED = [
  /\b(porn|nudes?|explicit sex|sexting)\b/i,
  /(إباحي|عاهرة|شرموطة|مخدرات|كحول|خمور)/
];

const MODEL_URL = "https://integrate.api.nvidia.com/v1/chat/completions";

function upstreamBody(model: string, text: string, lang: string, stream: boolean) {
  return JSON.stringify({
    model,
    messages: [
      { role: "system", content: RULES },
      { role: "user", content: `language hint: ${lang ?? "auto"}\n\n${text}` }
    ],
    temperature: 0.3,
    top_p: 0.9,
    // Answers are capped at four sentences, so a long ceiling only made people wait.
    max_tokens: 220,
    stream,
    // The newer NVIDIA-hosted models think before answering; switch that off
    // so the member gets a short reply instead of a reasoning dump.
    chat_template_kwargs: { enable_thinking: false }
  });
}

function sse(body: ReadableStream<Uint8Array>) {
  return new Response(body, {
    headers: {
      ...CORS,
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  try {
    const payload = await req.json().catch(() => ({ message: null }));
    const text = String(payload.message ?? "").slice(0, 800).trim();
    const lang = String(payload.lang ?? "auto").slice(0, 12);
    const wantsStream = payload.stream !== false;
    if (!text) return json({ ok: false, error: "empty message" }, 400);

    const key = Deno.env.get("NVIDIA_API_KEY");
    if (!key) return json({ ok: true, reply: null, reason: "model not configured" });

    const model = Deno.env.get("NVIDIA_MODEL") ?? "z-ai/glm-5.3-flash";
    const upstream = await fetch(MODEL_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        accept: wantsStream ? "text/event-stream" : "application/json"
      },
      body: upstreamBody(model, text, lang, wantsStream)
    });

    if (!upstream.ok) {
      const detail = await upstream.text();
      return json({ ok: false, error: "model error", status: upstream.status, detail: detail.slice(0, 200) }, 200);
    }

    if (!wantsStream || !upstream.body) {
      const data = await upstream.json();
      let reply = String(data?.choices?.[0]?.message?.content ?? "").trim();
      if (BLOCKED.some((re) => re.test(reply))) return json({ ok: true, blocked: true, reply: null });
      return json({ ok: true, reply: reply || null });
    }

    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        const reader = upstream.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let full = "";
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch (_) {
            /* already closed */
          }
        };
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let cut: number;
            while ((cut = buffer.indexOf("\n")) >= 0) {
              const line = buffer.slice(0, cut).trim();
              buffer = buffer.slice(cut + 1);
              if (!line.startsWith("data:")) continue;
              const chunk = line.slice(5).trim();
              if (!chunk || chunk === "[DONE]") continue;
              let event: any;
              try {
                event = JSON.parse(chunk);
              } catch (_) {
                continue;
              }
              const delta = event?.choices?.[0]?.delta?.content ?? "";
              if (!delta) continue;
              full += delta;
              if (BLOCKED.some((re) => re.test(full))) {
                send({ blocked: true });
                close();
                return;
              }
              send({ delta });
            }
          }
          if (!full.trim()) send({ blocked: true });
          else send({ done: true });
          close();
        } catch (e) {
          send({ error: String(e) });
          close();
        } finally {
          try {
            reader.releaseLock();
          } catch (_) {
            /* ignore */
          }
        }
      }
    });

    return sse(body);
  } catch (e) {
    return json({ ok: false, error: String(e) }, 200);
  }
});
