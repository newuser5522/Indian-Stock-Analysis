export interface MarketCapQuote {
  symbol: string;
  marketCap?: number;
}

export type MarketCapCategory =
  | "Large Cap"
  | "Mid Cap"
  | "Small Cap"
  | "Unclassified";

export interface PortfolioAllocationPosition {
  currentValue: number | null;
  invested: number;
}

export interface PortfolioAllocationValues {
  basis: "market-value" | "invested-cost";
  values: number[];
}

export function getPortfolioAllocationValues(
  positions: readonly PortfolioAllocationPosition[],
): PortfolioAllocationValues {
  const hasCompleteMarketValues = positions.every(
    (position) =>
      position.currentValue != null &&
      Number.isFinite(position.currentValue) &&
      position.currentValue >= 0,
  );
  return hasCompleteMarketValues
    ? {
        basis: "market-value",
        values: positions.map((position) => {
          if (position.currentValue == null) {
            throw new Error("Complete market-value allocation contains a missing value");
          }
          return position.currentValue;
        }),
      }
    : {
        basis: "invested-cost",
        values: positions.map((position) => position.invested),
      };
}

export interface PortfolioPnlPosition {
  name: string;
  pnlPct: number | null;
}

export function buildPortfolioPnlChartData(
  positions: readonly PortfolioPnlPosition[],
): { name: string; pnlPct: number | null }[] {
  return positions
    .map((position) => ({
      name: position.name,
      pnlPct:
        position.pnlPct != null && Number.isFinite(position.pnlPct)
          ? position.pnlPct
          : null,
    }))
    .sort((left, right) => {
      if (left.pnlPct == null) return right.pnlPct == null ? 0 : 1;
      if (right.pnlPct == null) return -1;
      return right.pnlPct - left.pnlPct;
    });
}

export function normalizePortfolioSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
}

export function rankMarketCapCategories(
  quotes: readonly MarketCapQuote[],
): Map<string, MarketCapCategory> {
  const uniqueQuotes = new Map<string, MarketCapQuote>();
  for (const quote of quotes) {
    const symbol = normalizePortfolioSymbol(quote.symbol);
    if (!symbol || !Number.isFinite(quote.marketCap) || (quote.marketCap ?? 0) <= 0) {
      continue;
    }
    const current = uniqueQuotes.get(symbol);
    if (!current || (quote.marketCap ?? 0) > (current.marketCap ?? 0)) {
      uniqueQuotes.set(symbol, quote);
    }
  }

  const rankedQuotes = [...uniqueQuotes.entries()].sort(
    ([, a], [, b]) => (b.marketCap ?? 0) - (a.marketCap ?? 0),
  );
  const categories = new Map<string, MarketCapCategory>();
  rankedQuotes.forEach(([symbol], index) => {
    const rank = index + 1;
    categories.set(
      symbol,
      rank <= 100 ? "Large Cap" : rank <= 250 ? "Mid Cap" : "Small Cap",
    );
  });
  return categories;
}
