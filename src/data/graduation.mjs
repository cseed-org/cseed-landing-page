/** The graduation dates offered on the join form. Plain JS so node --test can import it. */

// When each UW term ends, roughly: [term, month, day].
const TERMS = [
  ['Winter', 3, 20],
  ['Spring', 6, 15],
  ['Summer', 8, 25],
  ['Autumn', 12, 20],
];

/** Terms that haven't ended yet, through the last year the API accepts (appropriateness.js). */
export function graduationTerms(now = new Date()) {
  const year = now.getUTCFullYear();
  return Array.from({ length: 6 }, (_, i) => year + i).flatMap((y) =>
    TERMS.filter(([, month, day]) => now.getTime() < Date.UTC(y, month - 1, day + 1)).map(
      ([term]) => `${term} ${y}`,
    ),
  );
}
