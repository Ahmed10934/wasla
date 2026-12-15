/* Translation access. Add a language by dropping a file in ./locales and listing it here. */
import ar from "./locales/ar.js";
import en from "./locales/en.js";
import fr from "./locales/fr.js";
import es from "./locales/es.js";
import tr from "./locales/tr.js";
import hi from "./locales/hi.js";
import id from "./locales/id.js";

const DICTS = { ar, en, fr, es, tr, hi, id };

export const LANGS = Object.keys(DICTS);
export const INTL = { ar: "ar-EG", en: "en-GB", fr: "fr-FR", es: "es-ES", tr: "tr-TR", hi: "hi-IN", id: "id-ID" };

let lang = "ar";

export function setLang(code) {
  lang = DICTS[code] ? code : "en";
  const html = document.documentElement;
  html.lang = lang;
  html.dir = DICTS[lang].dir;
  return lang;
}

export function getLang() { return lang; }
export function langName(code) { return (DICTS[code] || DICTS.en).name; }
export function dirOf(code) { return (DICTS[code] || DICTS.en).dir; }
export function intlLocale() { return INTL[lang] || "en-GB"; }

export function has(key) {
  const dict = (DICTS[lang] || DICTS.en).t;
  return dict[key] != null;
}

export function t(key, vars) {
  const dict = (DICTS[lang] || DICTS.en).t;
  let s = dict[key];
  if (s == null) s = DICTS.en.t[key];
  if (s == null) s = key;
  if (vars) for (const k in vars) s = s.split("{" + k + "}").join(String(vars[k]));
  return s;
}

export function applyI18n(root) {
  const scope = root || document;
  scope.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.getAttribute("data-i18n")); });
  scope.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.setAttribute("placeholder", t(el.getAttribute("data-i18n-ph"))); });
  scope.querySelectorAll("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria"))); });
  scope.querySelectorAll("[data-i18n-title]").forEach((el) => { el.setAttribute("title", t(el.getAttribute("data-i18n-title"))); });
}
