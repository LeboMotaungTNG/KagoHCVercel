/**
 * Shows the app in the chosen language without changing any page's code.
 *
 * Pages are written in English. This watches what React puts on screen and swaps
 * each piece of text (and placeholders, tooltips, button labels) for its
 * translation from the language's dictionary. Anything without a translation —
 * and anything typed in by people, like names — simply stays as it is.
 *
 * Dictionary keys are the English text, whitespace-collapsed. A key may hold
 * placeholders like "{n} days left" to match text with numbers or names in it.
 *
 * Mark an element with data-no-translate to leave it (and everything inside it) alone.
 */

type Dict = Record<string, string>;
interface Pattern { re: RegExp; names: string[]; out: string }

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "CODE", "PRE", "INPUT"]);
// (Dropdown options are translated: only their label changes, never the value saved.)
const ATTRS = ["placeholder", "title", "aria-label", "alt"];

let dict: Dict = {};
let patterns: Pattern[] = [];
let active = false;
let observer: MutationObserver | null = null;

// What we showed for each text node / attribute, so React's own later changes
// (new English text) are noticed and translated, but our changes are not re-processed.
const textSeen = new WeakMap<Node, string>();
const attrSeen = new WeakMap<Element, Record<string, string>>();

// Small English words that show a slot has caught part of a sentence, not a value.
const ENGLISH_GLUE = /\b(to|the|your|you|of|and|in|for|a|an|is|are|with|on|at|by|this|that|from|be|or|it|will|can|not|no|have|has)\b/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compile(entries: Dict): { exact: Dict; pats: Pattern[] } {
  const exact: Dict = {};
  const pats: Pattern[] = [];
  for (const [en, out] of Object.entries(entries)) {
    if (!out || out === en) continue;
    const key = en.replace(/\s+/g, " ").trim();
    if (/\{[a-zA-Z0-9_]+\}/.test(key)) {
      const names: string[] = [];
      const src = key.split(/(\{[a-zA-Z0-9_]+\})/).map((part) => {
        const m = /^\{([a-zA-Z0-9_]+)\}$/.exec(part);
        if (m) { names.push(m[1]); return "(.+?)"; }
        return escapeRe(part);
      }).join("");
      pats.push({ re: new RegExp(`^${src}$`), names, out });
    } else {
      exact[key] = out;
    }
  }
  // Longer patterns first, so the most specific wins.
  pats.sort((a, b) => b.re.source.length - a.re.source.length);
  return { exact, pats };
}

/** The translation of one piece of text, or null if there is none. */
export function translateString(text: string): string | null {
  if (!active || !text) return null;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  const [, lead, core, trail] = m;
  const key = core.replace(/\s+/g, " ");
  if (!key || !/[A-Za-z]/.test(key)) return null;

  let out: string | undefined = dict[key];
  // "Name *", "Name:", "Name…" — translate the label, keep the mark.
  if (out === undefined) {
    const suffix = /^(.*?)(\s*[:*…?!.]+)$/.exec(key);
    if (suffix && dict[suffix[1]] !== undefined) out = dict[suffix[1]] + suffix[2];
  }
  if (out === undefined) {
    for (const p of patterns) {
      const hit = p.re.exec(key);
      if (!hit) continue;
      // A slot holds a value (a number, date, name, file name), never more English:
      // "Sign {0}" must not turn "Sign in to your account" into half-translated text.
      if (hit.slice(1).some((v) => dict[v] === undefined && ENGLISH_GLUE.test(v))) continue;
      const values: Record<string, string> = {};
      p.names.forEach((n, i) => { values[n] = hit[i + 1]; });
      // A value that is itself translatable (e.g. a status word) is translated too.
      out = p.out.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, n) => {
        const v = values[n] ?? "";
        return dict[v] ?? v;
      });
      break;
    }
  }
  return out === undefined ? null : lead + out + trail;
}

const skipped = (el: Element | null): boolean => {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP_TAGS.has(e.tagName) || e.hasAttribute("data-no-translate") || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
};

function doText(node: Text) {
  const current = node.nodeValue || "";
  if (textSeen.get(node) === current) return;
  if (skipped(node.parentElement)) { textSeen.set(node, current); return; }
  const out = translateString(current);
  const shown = out ?? current;
  textSeen.set(node, shown);
  if (out !== null && out !== current) node.nodeValue = out;
}

function doAttrs(el: Element) {
  const isButtonInput = el.tagName === "INPUT" && /^(button|submit|reset)$/i.test((el as HTMLInputElement).type);
  if (SKIP_TAGS.has(el.tagName) && el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") return;
  if (el.closest("[data-no-translate]")) return;
  const seen = attrSeen.get(el) || {};
  const names = isButtonInput ? [...ATTRS, "value"] : ATTRS;
  for (const name of names) {
    const current = el.getAttribute(name);
    if (current == null || seen[name] === current) continue;
    const out = translateString(current);
    seen[name] = out ?? current;
    if (out !== null && out !== current) el.setAttribute(name, out);
  }
  attrSeen.set(el, seen);
}

function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { doText(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as Element;
    if (el.hasAttribute("data-no-translate")) return;
    doAttrs(el);
    if (SKIP_TAGS.has(el.tagName)) return;
  }
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n: Node | null = tw.nextNode();
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
    else doAttrs(n as Element);
    n = tw.nextNode();
  }
}

function patchDialogs() {
  const w = window as any;
  if (w.__kagoDialogsPatched) return;
  w.__kagoDialogsPatched = true;
  const tr = (m: any) => (typeof m === "string" ? translateString(m) ?? m : m);
  const { alert, confirm, prompt } = window;
  window.alert = (m?: any) => alert.call(window, tr(m));
  window.confirm = (m?: string) => confirm.call(window, tr(m));
  window.prompt = (m?: string, d?: string) => prompt.call(window, tr(m), d);
}

/**
 * Start showing `code` ("af", "zu"...). "en" (or no dictionary) shows the app as written.
 * Switching between two non-English languages reloads the page, so nothing is left
 * in the previous language.
 */
export function startTranslator(code: string, entries: Dict | null) {
  document.documentElement.lang = code || "en";
  if (!entries || code === "en") return;
  const compiled = compile(entries);
  dict = compiled.exact;
  patterns = compiled.pats;
  active = true;
  patchDialogs();
  walk(document.documentElement);
  observer?.disconnect();
  observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "characterData") doText(m.target as Text);
      else if (m.type === "attributes") doAttrs(m.target as Element);
      else m.addedNodes.forEach((n) => walk(n));
    }
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, "value"],
  });
}

export const translatorActive = () => active;
