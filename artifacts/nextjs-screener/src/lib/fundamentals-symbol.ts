export type FundamentalsExchange = "NSE" | "BSE";

export function getFundamentalsExchange(symbol: string): FundamentalsExchange {
  return /\.BO$/i.test(symbol.trim()) ? "BSE" : "NSE";
}

export function resolveFundamentalsSymbol(
  symbol: string,
  searchResults: readonly { symbol: string }[],
): string {
  const trimmedSymbol = symbol.trim().toUpperCase();
  const exchange = getFundamentalsExchange(trimmedSymbol);
  const baseSymbol = trimmedSymbol.replace(/\.(NS|BO)$/i, "");
  const suffix = exchange === "BSE" ? ".BO" : ".NS";
  const matchingResult = searchResults.find(
    (result) => result.symbol.trim().toUpperCase() === `${baseSymbol}${suffix}`,
  );
  return matchingResult?.symbol ?? `${baseSymbol}${suffix}`;
}
