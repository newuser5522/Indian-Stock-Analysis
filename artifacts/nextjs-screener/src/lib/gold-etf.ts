export function calculateOneMonthReturn(
  closes: readonly (number | null)[],
  currentPrice: number,
): number | null {
  const firstClose = closes.find(
    (close): close is number =>
      close != null && Number.isFinite(close) && close > 0,
  );
  if (firstClose == null || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return null;
  }
  return ((currentPrice - firstClose) / firstClose) * 100;
}
