/**
 * Quebec postal codes: letter number letter, space, number letter number
 * ("H3G 1M8"). Quebec codes start with G, H or J, and Canada Post never uses
 * D, F, I, O, Q or U because they are easily misread.
 */
const LETTER = /[ABCEGHJKLMNPRSTVWXYZ]/;
const SLOTS = [/[GHJ]/, /\d/, LETTER, /\d/, LETTER, /\d/];

/** Keeps only characters that fit the next position, in capitals, spaced as "H3G 1M8". */
export function formatPostalCode(text: string): string {
  let code = '';
  for (const char of text.toUpperCase()) {
    if (code.length === SLOTS.length) break;
    if (SLOTS[code.length].test(char)) code += char;
  }
  return code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

export function isPostalCode(text: string): boolean {
  return text.length === 7 && formatPostalCode(text) === text;
}

/** What to type next, or null when the code is complete. */
export function postalCodeHint(text: string): string | null {
  const next = formatPostalCode(text).replace(' ', '').length;
  if (next === SLOTS.length) return null;
  if (next === 0) return 'Quebec postal codes start with G, H or J, like H3G 1M8.';
  return next % 2 ? 'Next is a number.' : 'Next is a letter.';
}
