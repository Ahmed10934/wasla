/* Help assistant: common questions are answered on the device, everything else streams from the proxy. */
import { t, has } from "../i18n.js";
import { esc, icon, refresh } from "../ui.js";
import { state, pushAI } from "../store.js";
import { CONFIG } from "../config.js";

const INTENTS = [
  { key: "aiAnsPosting", words: ["publish", "posting", "posts", "post", "composer", "بوست", "منشور", "أنشر", "انشر", "نشر", "أنزّل بوست"] },
  { key: "aiAnsProfile", words: ["profile", "username", "handle", "display name", "بروفايل", "اسمي", "اليوزر", "يوزر", "الاسم"] },
  { key: "aiAnsAccount", words: ["delete my account", "reset", "clear data", "log out", "logout", "حذف", "امسح", "مسح", "خروج", "أسجل خروج"] },
  { key: "aiAnsApp", words: ["install", "apk", "update the app", "download", "تثبيت", "أنزّل", "تحميل", "تحديث" ] },
  { key: "aiAnsLanguage", words: ["language", "arabic", "english", "لغة", "عربي", "انجليزي", "إنجليزي"] },
  { key: "aiAnsPrivacy", words: ["privacy", "private", "خصوص", "privat", "gizli", "privacidad", "गोपनीय", "privasi", "gizlilik"] },
  { key: "aiAnsSafety", words: ["rules", "rule", "report", "قواعد", "بلاغ", "règle", "regla", "kural", "नियम", "शिकायत", "aturan"] },
  { key: "aiAnsVerification", words: ["verif", "تحقق", "vérif", "doğrula", "सत्यापन", "verifikasi", "voice", "صوت", "ses", "आवाज़"] },
  { key: "aiAnsHelp", words: ["help", "مساعدة", "aide", "ayuda", "yardım", "मदद", "bantuan"] },
  { key: "aiAnsGreeting", words: ["hi", "hello", "سلام", "اهلا", "أهلا", "bonjour", "hola", "merhaba", "नमस्ते", "hai"] }
];

// Latin words match whole words only, so "hi" cannot fire inside "this". Other scripts match as substrings.
function wordHit(low, word) {
  if (/^[a-z ]+$/.test(word)) return new RegExp("(^|[^a-z])" + word + "([^a-z]|$)").test(low);
  return low.includes(word);
}

function localAnswer(text) {
  const low = String(text || "").toLowerCase();
  for (const intent of INTENTS) {
    if (!has(intent.key)) continue;
    if (intent.words.some((w) => wordHit(low, w))) return t(intent.key);
  }
  return null;
}

export function html() {
  const msgs = state.ai.length ? state.ai : [{ who: "bot", text: t("aiGreeting"), at: Date.now() }];
  return `<div class="card ai-wrap" style="gap:0;">
      <div class="ai-head">
        <div class="ai-orb">${icon("spark")}</div>
        <div class="grow">
          <h2 style="font-size:16px;">${esc(t("aiTitle"))}</h2>
          <span class="tiny">${esc(t("aiBadge"))}</span>
        </div>
      </div>
      <div class="ai-thread" id="aiThread" role="log" aria-live="polite">
        ${msgs.map((m) => `<div class="ai-msg ${m.who === "me" ? "me" : "bot"}" dir="auto">${esc(m.text)}</div>`).join("")}
      </div>
      <div class="chips">
        ${["sug1", "sug2", "sug3"].map((k) => `<button class="chip" type="button" data-sug="${k}">${esc(t(k))}</button>`).join("")}
      </div>
      <form class="msg-form" id="aiForm">
        <input class="input" id="aiInput" type="text" autocomplete="off" placeholder="${esc(t("aiPlaceholder"))}" aria-label="${esc(t("aiPlaceholder"))}" />
        <button class="icon-btn" type="submit" aria-label="${esc(t("send"))}">${icon("send")}</button>
      </form>
    </div>
    <p class="tiny" style="margin-top:10px;display:flex;gap:7px;align-items:flex-start;">
      ${icon("info", "ic-sm")}<span>${esc(t("aiDisclaimer"))}</span>
    </p>`;
}

function endpoint() {
  return CONFIG.aiEndpoint || "";
}

// Streams the answer as it is written. Calls onDelta for each piece, resolves with
// { text } for a finished answer, { blocked: true }, or null when the proxy is unavailable.
async function streamAnswer(val, onDelta) {
  const url = endpoint();
  if (!url || typeof fetch !== "function") return null;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        apikey: CONFIG.supabaseAnonKey,
        authorization: "Bearer " + CONFIG.supabaseAnonKey
      },
      body: JSON.stringify({ message: val, lang: state.lang, stream: true })
    });
  } catch (e) {
    return null;
  }
  if (!res || !res.ok) return null;

  const type = String(res.headers.get("content-type") || "").toLowerCase();
  if (!type.includes("event-stream") || !res.body || !res.body.getReader) {
    const data = await res.json().catch(() => null);
    if (data && data.blocked) return { blocked: true };
    return data && data.reply ? { text: String(data.reply) } : null;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      for (const line of frame.split("\n")) {
        if (line.indexOf("data:") !== 0) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let event;
        try { event = JSON.parse(payload); } catch (e) { continue; }
        if (event.blocked) return { blocked: true };
        if (event.error) return null;
        if (event.delta) {
          full += event.delta;
          onDelta(event.delta);
        }
      }
    }
  }
  return full.trim() ? { text: full.trim() } : null;
}

function ask(text) {
  const val = String(text || "").trim();
  if (!val) return;
  pushAI({ who: "me", text: val, at: Date.now() });
  refresh();

  const local = localAnswer(val);
  if (local) {
    pushAI({ who: "bot", text: local, at: Date.now() });
    refresh();
    return;
  }

  const host = document.getElementById("aiThread");
  const bubble = document.createElement("div");
  bubble.className = "ai-msg bot";
  bubble.innerHTML = `<span class="typing"><i></i><i></i><i></i></span>`;
  if (host) {
    host.appendChild(bubble);
    host.scrollTop = host.scrollHeight;
  }

  let written = false;
  let shown = "";
  const onDelta = (piece) => {
    if (!written) {
      written = true;
      bubble.textContent = "";
    }
    shown += piece;
    bubble.textContent = shown;
    if (host) host.scrollTop = host.scrollHeight;
  };

  const finish = (reply) => {
    bubble.remove();
    pushAI({ who: "bot", text: reply, at: Date.now() });
    refresh();
  };

  streamAnswer(val, onDelta)
    .then((out) => {
      if (out && out.blocked) return finish(t("aiRefusal"));
      if (out && out.text) return finish(out.text);
      return finish(t("aiAnsFallback"));
    })
    .catch(() => finish(t("aiAnsFallback")));
}

export function bind(root) {
  root.querySelector("#aiForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = root.querySelector("#aiInput");
    const val = input.value;
    input.value = "";
    ask(val);
  });
  root.querySelectorAll("[data-sug]").forEach((b) => b.addEventListener("click", () => ask(t(b.getAttribute("data-sug")))));
  const host = root.querySelector("#aiThread");
  if (host) host.scrollTop = host.scrollHeight;
}
