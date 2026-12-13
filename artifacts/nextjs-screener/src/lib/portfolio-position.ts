export type PortfolioPositionBuy = {
  id: number;
  portfolioId: number;
  portfolioName: string;
  quantity: number;
  avgPrice: number;
  purchaseDate: string | null;
  notes: string | null;
};

export type PortfolioPosition = {
  symbol: string;
  exchange: "NSE" | "BSE";
  quantity: number;
  averagePrice: number;
  buys: PortfolioPositionBuy[];
};

export function normalizePositionExchange(
  value: string | null,
): "NSE" | "BSE" | null {
  const normalized = value?.trim().toUpperCase();
  return normalized === "NSE" || normalized === "BSE" ? normalized : null;
}

export function inferStockExchange(symbol: string): "NSE" | "BSE" {
  return /\.BO$/i.test(symbol.trim()) ? "BSE" : "NSE";
}

export function normalizePositionSymbol(
  value: string | null,
  exchange: "NSE" | "BSE",
): string | null {
  if (!value) return null;
  const ticker = value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/\.(NS|BO)$/i, "");
  if (!/^[A-Z0-9.^&=_-]{1,50}$/.test(ticker)) return null;
  return exchange === "NSE" ? `${ticker}.NS` : `${ticker}.BO`;
}

export function combinePortfolioPosition(
  symbol: string,
  exchange: "NSE" | "BSE",
  rows: PortfolioPositionBuy[],
): PortfolioPosition | null {
  if (rows.length === 0) return null;

  let quantity = 0;
  let cost = 0;
  for (const row of rows) {
    if (
      !Number.isFinite(row.quantity) ||
      !Number.isFinite(row.avgPrice) ||
      row.quantity <= 0 ||
      row.avgPrice <= 0
    ) {
      continue;
    }
    quantity += row.quantity;
    cost += row.quantity * row.avgPrice;
  }
  if (quantity <= 0 || cost <= 0) return null;

  return {
    symbol,
    exchange,
    quantity,
    averagePrice: cost / quantity,
    buys: rows,
  };
}

export function positionHoldingMatches(
  chartSymbol: string,
  chartExchange: "NSE" | "BSE",
  holdingSymbol: string,
  holdingExchange: string,
): boolean {
  const exchange = holdingExchange.trim().toUpperCase();
  if (exchange === "MF" || exchange !== chartExchange) return false;
  const chartBase = normalizePositionSymbol(chartSymbol, chartExchange)?.replace(/\.(NS|BO)$/i, "");
  const holdingBase = holdingSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
  return chartBase != null && chartBase === holdingBase;
}

export function calculatePositionMetrics(
  position: PortfolioPosition,
  lastPrice: number | null,
): { pnl: number | null; pnlPct: number | null } {
  if (lastPrice == null || !Number.isFinite(lastPrice)) {
    return { pnl: null, pnlPct: null };
  }
  const pnl = (lastPrice - position.averagePrice) * position.quantity;
  const pnlPct = (lastPrice / position.averagePrice - 1) * 100;
  return { pnl, pnlPct };
}

export function findPurchaseMarkerIndex(
  timestamps: number[],
  purchaseDate: string | null,
  visibleStart: number,
  visibleEnd: number,
): number | null {
  if (!purchaseDate) return null;
  const purchaseTimestamp =
    new Date(`${purchaseDate}T00:00:00.000Z`).getTime() / 1000;
  if (!Number.isFinite(purchaseTimestamp)) return null;
  if (
    timestamps.length === 0 ||
    purchaseTimestamp < timestamps[0]! ||
    purchaseTimestamp > timestamps[timestamps.length - 1]!
  ) {
    return null;
  }
  const markerIndex = timestamps.findIndex((timestamp) => timestamp >= purchaseTimestamp);
  if (
    markerIndex < visibleStart ||
    markerIndex > visibleEnd ||
    markerIndex < 0 ||
    markerIndex >= timestamps.length
  ) {
    return null;
  }
  return markerIndex;
}
