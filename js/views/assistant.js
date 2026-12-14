/* Local help assistant. Rules only: replace answerFor() with a backend call. */
import { t } from "../i18n.js";
import { esc, icon, refresh } from "../ui.js";
import { state, pushAI } from "../store.js";
import { CONFIG } from "../config.js";

const INTENTS = [
  { key: "aiAnsPrivacy", words: ["privacy", "private", "خصوص", "privat", "gizli", "privacidad", "गोपनीय", "privasi", "gizlilik"] },
  { key: "aiAnsSafety", words: ["rule", "rules", "report", "قواعد", "بلاغ", "règle", "regla", "kural", "नियम", "शिकायत", "aturan"] },
  { key: "aiAnsVerification", words: ["verif", "تحقق", "vérif", "doğrula", "सत्यापन", "verifikasi", "voice", "صوت", "ses", "आवाज़"] },
  { key: "aiAnsHelp", words: ["help", "مساعدة", "aide", "ayuda", "yardım", "मदद", "bantuan"] },
  { key: "aiAnsGreeting", words: ["hi", "hello", "سلام", "اهلا", "أهلا", "bonjour", "hola", "merhaba", "नमस्ते", "hai"] }
];

function answerFor(text) {
  const low = String(text).toLowerCase();
  for (const intent of INTENTS) {
    if (intent.words.some((w) => low.includes(w))) return t(intent.key);
  }
  return t("aiAnsFallback");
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

async function remoteAnswer(val) {
  if (!CONFIG.aiEndpoint) return null;
  try {
    const res = await fetch(CONFIG.aiEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: CONFIG.supabaseAnonKey, authorization: "Bearer " + CONFIG.supabaseAnonKey },
      body: JSON.stringify({ message: val, lang: state.lang })
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.blocked) return t("aiRefusal");
    return data && data.reply ? String(data.reply) : null;
  } catch (e) {
    return null;
  }
}

function ask(text) {
  const val = String(text || "").trim();
  if (!val) return;
  pushAI({ who: "me", text: val, at: Date.now() });
  refresh();
  const host = document.getElementById("aiThread");
  if (host) {
    const typing = document.createElement("div");
    typing.className = "ai-msg bot";
    typing.innerHTML = `<span class="typing"><i></i><i></i><i></i></span>`;
    host.appendChild(typing);
    host.scrollTop = host.scrollHeight;
  }
  const finish = (reply) => {
    pushAI({ who: "bot", text: reply, at: Date.now() });
    refresh();
  };
  remoteAnswer(val)
    .then((remote) => finish(remote || answerFor(val)))
    .catch(() => finish(answerFor(val)));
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
