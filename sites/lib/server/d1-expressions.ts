// SQLite folds a long chain to the left. D1 has a depth limit of 100,
// including the CTEs embedded in pre-commit checks. These expressions are
// associative predicates or sums of bounded integer byte counts.
export function combine(terms: readonly string[], operator: ' AND ' | ' + '): string {
  if (!terms.length) throw new Error('Empty SQL expression');
  if (terms.length === 1) return terms[0];
  const half = Math.floor(terms.length / 2);
  return '(' + combine(terms.slice(0, half), operator) + operator + combine(terms.slice(half), operator) + ')';
}
