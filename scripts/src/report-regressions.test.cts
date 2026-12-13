import assert from "node:assert/strict";
import test from "node:test";
import { applyQuery, PRESETS, type StockRow } from "../../artifacts/nextjs-screener/src/lib/query-parser";
import { cache } from "../../artifacts/nextjs-screener/src/lib/cache";
import { displaySymbol, formatMarketCap, formatPrice } from "../../artifacts/nextjs-screener/src/lib/format";
import { validatePortfolioInput, validatePortfolioUpdate } from "../../artifacts/nextjs-screener/src/lib/portfolio-validation";
import { buildPortfolioRisk } from "../../artifacts/nextjs-screener/src/lib/portfolio-risk";
import {
  buildPortfolioPnlChartData,
  getPortfolioAllocationValues,
} from "../../artifacts/nextjs-screener/src/lib/portfolio-allocation";
import { calculatePortfolioCagr } from "../../artifacts/nextjs-screener/src/lib/portfolio-cagr";
import {
  getFundamentalsExchange,
  resolveFundamentalsSymbol,
} from "../../artifacts/nextjs-screener/src/lib/fundamentals-symbol";
import { calculateOneMonthReturn } from "../../artifacts/nextjs-screener/src/lib/gold-etf";
import { filterNifty100Quotes } from "../../artifacts/nextjs-screener/src/lib/market-breadth";
import { computeStockTechnicalData } from "../../artifacts/nextjs-screener/src/lib/stock-technicals";
import {
  isPublicAccountApiRoute,
  isPublicPageRoute,
  isSupportedPublicApiMutationContentType,
  requiresSessionRevocationCheck,
} from "../../artifacts/nextjs-screener/src/lib/auth-route-policy";
import {
  ExpiringSessionCache,
  fetchWithSessionRetry,
} from "../../artifacts/nextjs-screener/src/lib/yahoo-session";
import { hashPassword, validatePassword, verifyPassword } from "../../artifacts/nextjs-screener/src/lib/account-password";
import {
  getQuarterlyShareholdingChange,
  getShareholdingPercent,
  getShareholdingPeriods,
} from "../../artifacts/nextjs-screener/src/lib/nse-shareholding";
import {
  calculateIndicator,
  calculateIndicatorComponents,
  relativeStrengthIndex,
} from "../../artifacts/nextjs-screener/src/lib/chart-analysis";
import {
  buildSumSpreadSeries,
  normalizeClosesInTimeRange,
  normalizeVisibleCloses,
} from "../../artifacts/nextjs-screener/src/lib/chart-comparison";
import { isStockAlertTriggered } from "../../artifacts/nextjs-screener/src/lib/stock-alerts";
import { csvRecords, parseCsv } from "../../artifacts/nextjs-screener/src/lib/csv";
import {
  combinePortfolioPosition,
  calculatePositionMetrics,
  findPurchaseMarkerIndex,
  normalizePositionExchange,
  normalizePositionSymbol,
  inferStockExchange,
  positionHoldingMatches,
} from "../../artifacts/nextjs-screener/src/lib/portfolio-position";
import { buildMutualFundSearchQueries } from "../../artifacts/nextjs-screener/src/lib/mutual-funds";

function stock(overrides: Partial<StockRow> = {}): StockRow {
  return {
    symbol: "X",
    name: "X",
    sector: "",
    exchange: "NSE",
    price: 100,
    change_pct: 0,
    volume: 1,
    pe: null,
    forward_pe: null,
    pb: null,
    market_cap: null,
    eps: null,
    roe: null,
    div_yield: null,
    week52_high: null,
    week52_low: null,
    ...overrides,
  };
}

test("mutual-fund search normalizes broker-style direct plan names", () => {
  const queries = buildMutualFundSearchQueries(
    "Nippon India Large Cap Fund(G)-Direct Plan",
  );
  assert.equal(queries[0], "Nippon India Large Cap Fund(G)-Direct Plan");
  assert.equal(
    queries.includes("Nippon India Large Cap Fund"),
    true,
  );
});

test("portfolio position normalizes symbols and combines weighted buys", () => {
  assert.equal(normalizePositionExchange("nse"), "NSE");
  assert.equal(normalizePositionExchange("BSE"), "BSE");
  assert.equal(normalizePositionExchange("MF"), null);
  assert.equal(normalizePositionSymbol("RELIANCE", "NSE"), "RELIANCE.NS");
  assert.equal(normalizePositionSymbol("reliance.ns", "NSE"), "RELIANCE.NS");
  assert.equal(normalizePositionSymbol("RELIANCE.BO", "BSE"), "RELIANCE.BO");

  const position = combinePortfolioPosition("RELIANCE.NS", "NSE", [
    {
      id: 1,
      portfolioId: 10,
      portfolioName: "Long-term",
      quantity: 10,
      avgPrice: 2900,
      purchaseDate: "2026-03-12",
      notes: null,
    },
    {
      id: 2,
      portfolioId: 11,
      portfolioName: "Trading",
      quantity: 25,
      avgPrice: 2940,
      purchaseDate: null,
      notes: null,
    },
  ]);
  assert.ok(position);
  assert.equal(position.quantity, 35);
  assert.ok(Math.abs(position.averagePrice - 2928.5714285714284) < 1e-9);
  assert.equal(position.buys.length, 2);
});

test("portfolio position matching, P&L, markers, and exchange rules", () => {
  assert.equal(positionHoldingMatches("RELIANCE.NS", "NSE", "RELIANCE", "NSE"), true);
  assert.equal(positionHoldingMatches("RELIANCE.NS", "NSE", "RELIANCE.NS", "NSE"), true);
  assert.equal(positionHoldingMatches("RELIANCE.NS", "NSE", "RELIANCE.BO", "BSE"), false);
  assert.equal(positionHoldingMatches("RELIANCE.NS", "NSE", "101", "MF"), false);

  const position = combinePortfolioPosition("RELIANCE.NS", "NSE", [{
    id: 1,
    portfolioId: 10,
    portfolioName: "Long-term",
    quantity: 25,
    avgPrice: 2940,
    purchaseDate: "2026-03-12",
    notes: null,
  }]);
  assert.ok(position);
  const metrics = calculatePositionMetrics(position, 3005);
  assert.ok(metrics.pnl != null && Math.abs(metrics.pnl - 1625) < 1e-9);
  assert.ok(metrics.pnlPct != null && Math.abs(metrics.pnlPct - (3005 / 2940 - 1) * 100) < 1e-9);
  assert.deepEqual(calculatePositionMetrics(position, null), { pnl: null, pnlPct: null });

  const timestamps = [
    Date.UTC(2026, 2, 6) / 1000,
    Date.UTC(2026, 2, 9) / 1000,
    Date.UTC(2026, 2, 10) / 1000,
  ];
  assert.equal(findPurchaseMarkerIndex(timestamps, "2026-03-08", 0, 2), 1);
  assert.equal(findPurchaseMarkerIndex(timestamps, "2026-03-01", 1, 2), null);
  assert.equal(findPurchaseMarkerIndex(timestamps, "2026-03-12", 0, 2), null);
  assert.equal(findPurchaseMarkerIndex(timestamps, null, 0, 2), null);
});

test("query screener honors AND precedence and parentheses", () => {
  const rows = [
    stock({ symbol: "A", pe: 10, roe: 30, pb: 5 }),
    stock({ symbol: "B", pe: 50, roe: 30, pb: 0.5 }),
    stock({ symbol: "C", pe: 10, roe: 5, pb: 0.5 }),
  ];
  assert.deepEqual(
    applyQuery(rows, "pe < 15 AND roe > 20 OR pb < 1").results.map((row) => row.symbol),
    ["A", "B", "C"],
  );
  assert.deepEqual(
    applyQuery(rows, "pe < 15 AND (roe > 20 OR pb < 1)").results.map((row) => row.symbol),
    ["A", "C"],
  );
});

test("query screener accepts the 52-week preset and rejects malformed numeric syntax", () => {
  const rows = [stock({ symbol: "near", price: 95, week52_high: 100 })];
  const preset = PRESETS.find(({ label }) => label === "52W Near High");
  assert.ok(preset);
  assert.deepEqual(applyQuery(rows, preset.query).results.map((row) => row.symbol), ["near"]);
  for (const query of ["pe < 1.2.3", "pe < .", "pe < 5.", "pe < 1e3 AND", "pe < 1 AND AND roe > 2"]) {
    assert.ok(applyQuery(rows, query).error, `${query} should be rejected`);
  }
  assert.equal(applyQuery(rows, "pe < 1e3").error, undefined);
  const aliased = stock({ pe: 10, pb: 1, market_cap: 10_000, div_yield: 3 });
  assert.deepEqual(
    applyQuery(
      [aliased],
      "price_to_earnings < 15 AND price_to_book < 2 AND market_capitalization >= 10000 AND dividend_yield > 2",
    ).results,
    [aliased],
  );
});

test("portfolio validation bounds numeric values and rejects future purchase dates", () => {
  const valid = {
    symbol: "TCS.NS",
    quantity: 16_777_217,
    avgPrice: 1,
    purchaseDate: null,
  };
  const accepted = validatePortfolioInput(valid);
  assert.ok("value" in accepted);
  if ("value" in accepted) assert.equal(accepted.value.quantity, 16_777_217);
  const formStyle = validatePortfolioInput({
    symbol: "tcs.ns",
    quantity: "16777217",
    avgPrice: "1.5",
    purchaseDate: "",
    name: "",
    exchange: "",
    notes: "",
  });
  assert.ok("value" in formStyle);
  if ("value" in formStyle) {
    assert.equal(formStyle.value.quantity, 16_777_217);
    assert.equal(formStyle.value.avgPrice, 1.5);
    assert.equal(formStyle.value.purchaseDate, null);
  }
  const update = validatePortfolioUpdate({ quantity: "2", avgPrice: "10.5", purchaseDate: "" });
  assert.ok("value" in update);
  if ("value" in update) {
    assert.equal(update.value.quantity, 2);
    assert.equal(update.value.avgPrice, 10.5);
    assert.equal(update.value.purchaseDate, null);
  }
  assert.ok("error" in validatePortfolioInput({ ...valid, quantity: 1e39 }));
  assert.ok("error" in validatePortfolioInput({ ...valid, purchaseDate: "2099-01-01" }));
  assert.ok("error" in validatePortfolioInput({ ...valid, portfolioId: 0 }));
});

test("CSV import parser handles quoted commas, escaped quotes, and missing cells", () => {
  assert.deepEqual(parseCsv('symbol,name\r\nABC,"Alpha, Inc."\r\nXYZ,"He said ""buy"""'), [
    ["symbol", "name"],
    ["ABC", "Alpha, Inc."],
    ["XYZ", 'He said "buy"'],
  ]);
  assert.deepEqual(csvRecords("\uFEFFSymbol,Average Price\nABC,12.5\n"), [
    { symbol: "ABC", average_price: "12.5" },
  ]);
  assert.throws(() => parseCsv('symbol,name\nABC,"unclosed'));
});

test("portfolio CAGR handles dated cash flows and requires complete purchase dates", () => {
  const cagr = calculatePortfolioCagr(
    [{ invested: 100, currentValue: 121, purchaseDate: "2020-01-01" }],
    new Date("2022-01-01T00:00:00.000Z"),
  );
  assert.ok(cagr != null && Math.abs(cagr - 10) < 0.1);
  assert.equal(
    calculatePortfolioCagr(
      [{ invested: 100, currentValue: 110, purchaseDate: null }],
      new Date("2022-01-01T00:00:00.000Z"),
    ),
    null,
  );
  assert.equal(
    calculatePortfolioCagr(
      [{ invested: 100, currentValue: 105, purchaseDate: "2024-01-28" }],
      new Date("2024-02-01T00:00:00.000Z"),
    ),
    null,
  );
});

test("shareholding parses reported percentages and compares adjacent quarters in percentage points", () => {
  const periods = getShareholdingPeriods({
    "30-06-2024": [
      { category: "Promoter & Promoter Group", "shareholdingPercentage": "53.21%" },
    ],
    "31-03-2024": [
      { category: "Promoter & Promoter Group", "shareholdingPercentage": "52.80%" },
    ],
  });
  const previous = periods[0];
  assert.ok(previous);
  assert.equal(getShareholdingPercent(previous.rows, ["Promoter & Promoter Group"]), 52.8);
  const change = getQuarterlyShareholdingChange(periods, ["Promoter & Promoter Group"]);
  assert.ok(change != null && Math.abs(change - 0.41) < 1e-8);
  assert.equal(getShareholdingPercent([{ category: "Promoter & Promoter Group", percentage: "101" }], ["Promoter & Promoter Group"]), null);
});

test("RSI uses Wilder smoothing and MACD histogram is MACD minus its signal line", () => {
  assert.equal(relativeStrengthIndex(Array(30).fill(100))[14], 50);
  const closes = Array.from({ length: 45 }, (_, index) =>
    100 + index * 0.7 + Math.sin(index * 0.8) * 2,
  );
  const rsi = relativeStrengthIndex(closes);
  assert.equal(rsi[13], null);
  assert.ok(rsi[14] != null && rsi[14] >= 0 && rsi[14] <= 100);

  const bars = closes.map((close, index) => ({
    timestamp: index * 86_400,
    open: close - 0.3,
    high: close + 0.7,
    low: close - 0.8,
    close,
    volume: 1_000 + index,
  }));
  const macd = calculateIndicatorComponents(bars, "macd");
  const dif = macd[0]?.values[40];
  const signal = macd[1]?.values[40];
  const histogram = macd[2]?.values[40];
  assert.ok(dif != null && signal != null && histogram != null);
  assert.ok(Math.abs(histogram - (dif - signal)) < 1e-12);

  const rsiComponents = calculateIndicatorComponents(bars, "rsi");
  const rsiValue = rsiComponents[0]?.values[27];
  const rsiMovingAverage = rsiComponents[1]?.values[27];
  assert.ok(rsiValue != null && rsiMovingAverage != null);
  const expectedRsiAverage = rsi
    .slice(14, 28)
    .reduce<number>((sum, value) => sum + (value ?? 0), 0) / 14;
  assert.ok(Math.abs(rsiMovingAverage - expectedRsiAverage) < 1e-12);
});

test("EMA presets use the selected period and SMA-seeded EMA recurrence", () => {
  const closes = Array.from({ length: 205 }, (_, index) => 50 + index);
  const bars = closes.map((close, index) => ({
    timestamp: index * 86_400,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1_000,
  }));
  const ema200 = calculateIndicator(bars, "ema200");
  assert.equal(ema200[198], null);
  assert.equal(ema200[199], 149.5);
  const expectedNext = ema200[199]! + (closes[200]! - ema200[199]!) * (2 / 201);
  assert.ok(ema200[200] != null && Math.abs(ema200[200] - expectedNext) < 1e-12);
});

test("chart spreads sum OHLC bars only at shared timestamps", () => {
  const a = [
    { timestamp: 1, open: 10, high: 12, low: 9, close: 11, volume: 20 },
    { timestamp: 2, open: 11, high: 13, low: 10, close: 12, volume: 21 },
  ];
  const b = [
    { timestamp: 1, open: 20, high: 22, low: 19, close: 21, volume: 30 },
    { timestamp: 3, open: 21, high: 23, low: 20, close: 22, volume: 31 },
  ];
  assert.deepEqual(
    buildSumSpreadSeries([
      { symbol: "A.NS", candles: a },
      { symbol: "B.NS", candles: b },
    ]),
    [{ timestamp: 1, open: 30, high: 34, low: 28, close: 32, volume: 0 }],
  );
  assert.throws(
    () => buildSumSpreadSeries([{ symbol: "A", candles: a }, { symbol: "a", candles: b }]),
    /duplicate symbols/,
  );
});

test("percentage comparisons normalize to the first valid visible close", () => {
  const candles = [
    { timestamp: 1, open: 0, high: 0, low: 0, close: 0, volume: 0 },
    { timestamp: 2, open: 100, high: 100, low: 100, close: 100, volume: 0 },
    { timestamp: 3, open: 110, high: 110, low: 110, close: 110, volume: 0 },
  ];
  const normalized = normalizeVisibleCloses(candles, 1, 2);
  assert.deepEqual(normalized.map(({ timestamp }) => timestamp), [2, 3]);
  assert.ok(Math.abs(normalized[1]!.changePct - 10) < 1e-12);
  assert.deepEqual(
    normalizeClosesInTimeRange(candles, 2, 3).map(({ timestamp, changePct }) => [timestamp, changePct]),
    [[2, 0], [3, normalized[1]!.changePct]],
  );
  assert.equal(isStockAlertTriggered({
    id: "alert",
    symbol: "A.NS",
    condition: "above",
    value: 105,
    createdAt: new Date(0).toISOString(),
    triggered: false,
  }, { symbol: "A.NS", regularMarketPrice: 110 }), true);
});

test("account passwords are salted and verify only against the correct password", () => {
  const firstHash = hashPassword("secure-password-123");
  const secondHash = hashPassword("secure-password-123");
  assert.notEqual(firstHash, secondHash);
  assert.equal(verifyPassword("secure-password-123", firstHash), true);
  assert.equal(verifyPassword("wrong-password", firstHash), false);
  assert.equal(verifyPassword("secure-password-123", "invalid"), false);
  assert.equal(validatePassword("short"), false);
  assert.equal(validatePassword("long-enough-password"), true);
});

test("formatters handle invalid numbers and rounded crore boundaries", () => {
  assert.equal(formatPrice(Number.NaN), "—");
  assert.equal(formatMarketCap(99_999), "₹1.00L Cr");
  assert.equal(displaySymbol("A.NSE.NS"), "A.NSE");
});

test("portfolio sector lookup normalizes Yahoo suffixes", () => {
  const result = buildPortfolioRisk(
    [{ symbol: "TCS.NS", name: "TCS", currentValue: 1_000, quoteAvailable: true, history: [] }],
    [],
    new Map([["TCS", "Technology"]]),
  );
  assert.equal(result.positions[0]?.sector, "Technology");
  assert.equal(result.sectorExposure[0]?.sector, "Technology");
});

test("cache retries after empty values and exceptions", async () => {
  let emptyCalls = 0;
  await cache.getOrSet("test:empty-result", async () => { emptyCalls++; return []; }, 60_000);
  await cache.getOrSet("test:empty-result", async () => { emptyCalls++; return []; }, 60_000);
  assert.equal(emptyCalls, 2);

  let attempts = 0;
  await assert.rejects(
    cache.getOrSet("test:failed-result", async () => {
      attempts++;
      throw new Error("upstream unavailable");
    }, 60_000),
  );
  await cache.getOrSet("test:failed-result", async () => { attempts++; return ["ok"]; }, 60_000);
  assert.equal(attempts, 2);
});

test("stock technical indicators use true EMA20 and return-based volatility", () => {
  const closes = Array.from({ length: 21 }, (_, index) => 100 * 1.01 ** index);
  const technical = computeStockTechnicalData(
    closes.map((close, index) => ({
      date: `2026-01-${String(index + 1).padStart(2, "0")}`,
      timestamp: index,
      close,
      volume: 1,
      rsi: null,
    })),
  );
  let expectedEma20 = closes[0]!;
  for (const close of closes.slice(1)) {
    expectedEma20 = close * (2 / 21) + expectedEma20 * (1 - 2 / 21);
  }
  assert.ok(Math.abs(technical.at(-1)!.ema20! - expectedEma20) < 1e-10);
  assert.ok(technical.at(-1)!.ema20! < closes.at(-1)!);
  assert.ok((technical.at(-1)!.volatility ?? Infinity) < 1e-8);
  assert.equal(relativeStrengthIndex(Array(15).fill(42))[14], 50);
});

test("portfolio risk keeps original weights and rejects missing trading sessions", () => {
  const timestamp = (day: number) => Date.UTC(2026, 0, day) / 1000;
  const risk = buildPortfolioRisk(
    [
      {
        symbol: "A.NS",
        name: "A",
        currentValue: 50,
        quoteAvailable: true,
        history: [
          { timestamp: timestamp(2), close: 100 },
          { timestamp: timestamp(3), close: 110 },
          { timestamp: timestamp(4), close: 121 },
        ],
      },
      {
        symbol: "B.NS",
        name: "B",
        currentValue: 30,
        quoteAvailable: true,
        history: [
          { timestamp: timestamp(2), close: 100 },
          { timestamp: timestamp(3), close: 100 },
          { timestamp: timestamp(4), close: 100 },
        ],
      },
      {
        symbol: "C.NS",
        name: "C",
        currentValue: 20,
        quoteAvailable: true,
        history: [
          { timestamp: timestamp(2), close: 100 },
          { timestamp: timestamp(3), close: 90 },
        ],
      },
    ],
    [],
    new Map(),
  );
  assert.equal(risk.sampleDays, 1);
  assert.ok(Math.abs(risk.series[0]!.portfolioIndex - 103) < 1e-9);
  assert.ok(Math.abs(risk.riskCoveragePct - 90) < 1e-9);

  const skippedGap = buildPortfolioRisk(
    [{
      symbol: "GAP.NS",
      name: "Gap",
      currentValue: 100,
      quoteAvailable: true,
      history: [
        { timestamp: timestamp(2), close: 100 },
        { timestamp: timestamp(4), close: 130 },
      ],
    }],
    [
      { timestamp: timestamp(2), close: 100 },
      { timestamp: timestamp(3), close: 101 },
      { timestamp: timestamp(4), close: 102 },
    ],
    new Map(),
  );
  assert.equal(skippedGap.sampleDays, 0);
  assert.deepEqual(skippedGap.series, []);
});

test("fundamentals and watchlist preserve the requested exchange", () => {
  assert.equal(getFundamentalsExchange("ABC.BO"), "BSE");
  assert.equal(
    resolveFundamentalsSymbol("ABC.BO", [
      { symbol: "ABC.NS" },
      { symbol: "ABC.BO" },
    ]),
    "ABC.BO",
  );
  assert.equal(resolveFundamentalsSymbol("ABC.BO", [{ symbol: "ABC.NS" }]), "ABC.BO");
  assert.equal(
    resolveFundamentalsSymbol("ABC", [{ symbol: "ABC.NS" }, { symbol: "ABC.BO" }]),
    "ABC.NS",
  );
  assert.equal(inferStockExchange("ABC.BO"), "BSE");
  assert.equal(inferStockExchange("ABC.NS"), "NSE");
});

test("NIFTY 100 breadth excludes symbols outside the constituent set", () => {
  const quotes = [
    { symbol: "RELIANCE.NS", price: 100 },
    { symbol: "TCS.NS", price: 200 },
    { symbol: "SMALLCAP.NS", price: 10 },
  ];
  assert.deepEqual(
    filterNifty100Quotes(quotes, ["RELIANCE", "TCS.NS"]),
    quotes.slice(0, 2),
  );
});

test("gold ETF monthly return uses the complete fetched month", () => {
  const closes = [
    ...Array(15).fill(100),
    ...Array(15).fill(200),
  ];
  assert.equal(calculateOneMonthReturn(closes, 220), 120);
  assert.equal(calculateOneMonthReturn([null, 0, -1], 220), null);
});

test("portfolio charts preserve unavailable P&L and use a consistent allocation basis", () => {
  assert.deepEqual(
    getPortfolioAllocationValues([
      { currentValue: 150, invested: 100 },
      { currentValue: 250, invested: 200 },
    ]),
    { basis: "market-value", values: [150, 250] },
  );
  assert.deepEqual(
    getPortfolioAllocationValues([
      { currentValue: 150, invested: 100 },
      { currentValue: null, invested: 200 },
    ]),
    { basis: "invested-cost", values: [100, 200] },
  );
  assert.deepEqual(
    buildPortfolioPnlChartData([
      { name: "Missing", pnlPct: null },
      { name: "Known", pnlPct: 0 },
    ]),
    [
      { name: "Known", pnlPct: 0 },
      { name: "Missing", pnlPct: null },
    ],
  );
});

test("session revocation applies to protected pages and APIs only", () => {
  assert.equal(requiresSessionRevocationCheck("/portfolio"), true);
  assert.equal(requiresSessionRevocationCheck("/api/portfolio"), true);
  assert.equal(requiresSessionRevocationCheck("/login"), false);
  assert.equal(isPublicPageRoute("/reset-password"), true);
  assert.equal(isPublicAccountApiRoute("/api/auth/session"), true);
  assert.equal(isPublicAccountApiRoute("/api/account/reset-password"), true);
});

test("Auth.js accepts form-encoded mutations while account APIs remain JSON-only", () => {
  assert.equal(
    isSupportedPublicApiMutationContentType(
      "/api/auth/callback/credentials",
      "application/x-www-form-urlencoded",
    ),
    true,
  );
  assert.equal(
    isSupportedPublicApiMutationContentType(
      "/api/auth/callback/credentials",
      "application/x-www-form-urlencoded; charset=UTF-8",
    ),
    true,
  );
  assert.equal(
    isSupportedPublicApiMutationContentType("/api/auth/callback/credentials", "text/plain"),
    false,
  );
  assert.equal(
    isSupportedPublicApiMutationContentType("/api/account/signup", "application/x-www-form-urlencoded"),
    false,
  );
  assert.equal(
    isSupportedPublicApiMutationContentType("/api/account/signup", "application/json; charset=utf-8"),
    true,
  );
});

test("Yahoo authentication sessions expire, refresh, and coalesce concurrent loads", async () => {
  let now = 0;
  let loads = 0;
  const sessionCache = new ExpiringSessionCache<{ crumb: string }>(10, () => now);
  const loader = async () => ({ crumb: `session-${++loads}` });
  const first = await sessionCache.get(loader);
  now = 9;
  assert.strictEqual(await sessionCache.get(loader), first);
  now = 10;
  const second = await sessionCache.get(loader);
  assert.equal(second?.crumb, "session-2");
  sessionCache.invalidate(second ?? undefined);
  assert.equal((await sessionCache.get(loader))?.crumb, "session-3");

  const concurrentCache = new ExpiringSessionCache<{ crumb: string }>(10, () => now);
  let release!: (value: { crumb: string }) => void;
  let concurrentLoads = 0;
  const pendingLoader = () => {
    concurrentLoads++;
    return new Promise<{ crumb: string }>((resolve) => {
      release = resolve;
    });
  };
  const pending = concurrentCache.get(pendingLoader);
  const coalesced = concurrentCache.get(pendingLoader);
  assert.equal(concurrentLoads, 1);
  release({ crumb: "shared" });
  assert.strictEqual(await pending, await coalesced);
});

test("Yahoo requests retry once with refreshed credentials after authorization expires", async () => {
  const expiredSession = { crumb: "expired" };
  const refreshedSession = { crumb: "refreshed" };
  let session = expiredSession;
  const invalidated: typeof expiredSession[] = [];
  const sent: (typeof expiredSession | null)[] = [];
  const response = await fetchWithSessionRetry(
    async () => session,
    (value) => {
      invalidated.push(value);
      session = refreshedSession;
    },
    async (value) => {
      sent.push(value);
      return new Response(null, {
        status: value === expiredSession ? 401 : 200,
      });
    },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(sent, [expiredSession, refreshedSession]);
  assert.deepEqual(invalidated, [expiredSession]);
});
