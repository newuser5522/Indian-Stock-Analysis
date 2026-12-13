export interface MarketBreadthQuote {
  symbol: string;
}

function baseSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
}

export function filterNifty100Quotes<T extends MarketBreadthQuote>(
  quotes: readonly T[],
  constituents: readonly string[],
): T[] {
  const members = new Set(constituents.map(baseSymbol).filter(Boolean));
  return quotes.filter((quote) => members.has(baseSymbol(quote.symbol)));
}
