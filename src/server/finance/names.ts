/**
 * Name comparison for verification (Stage 5B). Pure, no I/O.
 *
 * Providers return names in different orders and cases ("ADEBAYO JOHN OLUWASEUN" vs "John
 * Adebayo"). A match needs at least two of the declared name's words in the returned name (or
 * the only word, when the declared name has one). Anything weaker is not a match: it goes to
 * manual review, never to automatic approval.
 */
export function nameTokens(value: string) {
  return value
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z\s'-]/g, " ").replace(/['-]/g, "")
    .split(/\s+/).filter((token) => token.length >= 2);
}

export function namesMatch(declared: string, returned: string) {
  const want = [...new Set(nameTokens(declared))];
  const have = new Set(nameTokens(returned));
  if (want.length === 0 || have.size === 0) return false;
  const hits = want.filter((token) => have.has(token)).length;
  return want.length === 1 ? hits === 1 : hits >= 2;
}

const COMPANY_SUFFIXES = new Set(["limited", "ltd", "plc", "llc", "llp", "lp", "inc", "incorporated", "company", "co", "nigeria", "nig", "ng", "enterprise", "enterprises", "ventures", "global", "the"]);

/**
 * Company names: legal suffixes are ignored ("Acme Ltd" = "ACME LIMITED"), then every remaining
 * word of the declared name must appear in the registry name. Weaker matches go to review.
 */
export function companyNamesMatch(declared: string, registered: string) {
  const core = (value: string) => nameTokens(value).filter((token) => !COMPANY_SUFFIXES.has(token));
  const want = [...new Set(core(declared))];
  const have = new Set(core(registered));
  return want.length > 0 && want.every((token) => have.has(token));
}
