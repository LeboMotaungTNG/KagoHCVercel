/**
 * The languages the app can show. The settings pages store the display name
 * ("Afrikaans"); the translator works with the code ("af").
 */
export const LANGUAGE_CODES: Record<string, string> = {
  English: "en",
  Afrikaans: "af",
  isiZulu: "zu",
  isiXhosa: "xh",
  Sepedi: "nso",
  Setswana: "tn",
  Sesotho: "st",
  Xitsonga: "ts",
};

/** Personal-settings choice meaning "use whatever the company has set". */
export const COMPANY_DEFAULT = "Company default";

export const languageCode = (name?: string | null): string =>
  LANGUAGE_CODES[String(name || "").trim()] || "en";
