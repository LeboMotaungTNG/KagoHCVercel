/**
 * Which language the app shows, and when it changes.
 *
 *   Personal choice (Settings ▸ System Language), unless it's "Company default"
 *   → otherwise the company's System Language (Organisation settings)
 *   → otherwise English.
 *
 * The answer is remembered on the device, so the next visit (and the sign-in page)
 * starts in the right language straight away.
 */
import { startTranslator, translatorActive } from "./translator";
import { COMPANY_DEFAULT, languageCode } from "./languages";
import { loadEmployeeSettings } from "../utils/employeeSettings";

export { translateString } from "./translator";
export { COMPANY_DEFAULT, LANGUAGE_CODES, languageCode } from "./languages";

const API_URL = import.meta.env.VITE_API_URL || "https://employee-evaluation-kago-e63baae4d822.herokuapp.com/api/v1";
const CACHE_KEY = "kago.language";
/** Fire this (window.dispatchEvent(new Event(LANGUAGE_CHANGED))) after saving a language. */
export const LANGUAGE_CHANGED = "kago:language-changed";

// One dictionary file per language, loaded only when that language is used.
const loaders = import.meta.glob("./locales/*.json");

let shown = "English";

async function show(name: string) {
  const code = languageCode(name);
  if (code === "en") { document.documentElement.lang = "en"; shown = "English"; return; }
  const load = loaders[`./locales/${code}.json`];
  if (!load) { shown = "English"; return; }
  const mod: any = await load();
  startTranslator(code, mod.default || mod);
  shown = name;
}

const storedUserEmail = (): string | undefined => {
  try { return JSON.parse(localStorage.getItem("user") || "{}")?.email || undefined; } catch { return undefined; }
};

async function companyLanguage(): Promise<string | null> {
  const token = localStorage.getItem("token");
  if (!token) return null;
  try {
    const res = await fetch(`${API_URL}/owner/company/location-tracking-status`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.data?.language === "string" ? data.data.language : null;
  } catch {
    return null;
  }
}

/** Works out the language again (after sign-in or a settings change) and switches if needed. */
export async function refreshLanguage(): Promise<void> {
  const personal = loadEmployeeSettings(storedUserEmail()).language;
  let wanted = personal && personal !== COMPANY_DEFAULT ? personal : null;
  if (!wanted) wanted = (await companyLanguage()) ?? localStorage.getItem(CACHE_KEY) ?? "English";
  if (languageCode(wanted) === languageCode(shown)) return;
  try { localStorage.setItem(CACHE_KEY, wanted); } catch { /* private mode */ }
  // Going from one translation to another (or back to English) needs a fresh page,
  // so no text is left in the old language.
  if (translatorActive()) window.location.reload();
  else await show(wanted);
}

/** Call once before the app first renders. */
export async function initLanguage(): Promise<void> {
  let cached = "English";
  try { cached = localStorage.getItem(CACHE_KEY) || "English"; } catch { /* ignore */ }
  // Don't hold the first screen up for long if the dictionary is slow to load.
  await Promise.race([show(cached).catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]);

  let lastToken = localStorage.getItem("token");
  if (lastToken) refreshLanguage();
  // Sign-in / sign-out / switching company changes the token.
  setInterval(() => {
    const token = localStorage.getItem("token");
    if (token !== lastToken) { lastToken = token; if (token) refreshLanguage(); }
  }, 2000);
  window.addEventListener(LANGUAGE_CHANGED, () => { refreshLanguage(); });
  let lastFocus = Date.now();
  window.addEventListener("focus", () => {
    if (Date.now() - lastFocus > 60_000) { lastFocus = Date.now(); refreshLanguage(); }
  });
}
