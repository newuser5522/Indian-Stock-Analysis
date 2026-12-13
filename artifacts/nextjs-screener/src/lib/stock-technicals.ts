export interface StockTechnicalInput {
  date: string;
  timestamp: number;
  close: number;
  volume: number;
  rsi: number | null;
}

export interface StockTechnicalPoint extends StockTechnicalInput {
  sma20: number | null;
  sma50: number | null;
  ema20: number | null;
  macd: number | null;
  signal: number | null;
  roc20: number | null;
  volatility: number | null;
}

export function computeStockTechnicalData(
  data: readonly StockTechnicalInput[],
): StockTechnicalPoint[] {
  let ema12: number | null = null;
  let ema20: number | null = null;
  let ema26: number | null = null;
  let signal: number | null = null;
  const alpha12 = 2 / 13;
  const alpha20 = 2 / 21;
  const alpha26 = 2 / 27;
  const alphaSignal = 2 / 10;

  return data.map((point, index) => {
    ema12 = ema12 == null ? point.close : point.close * alpha12 + ema12 * (1 - alpha12);
    ema20 = ema20 == null ? point.close : point.close * alpha20 + ema20 * (1 - alpha20);
    ema26 = ema26 == null ? point.close : point.close * alpha26 + ema26 * (1 - alpha26);
    const macd = ema12 - ema26;
    signal = signal == null ? macd : macd * alphaSignal + signal * (1 - alphaSignal);

    const window20 = data.slice(Math.max(0, index - 19), index + 1).map((item) => item.close);
    const window50 = data.slice(Math.max(0, index - 49), index + 1).map((item) => item.close);
    const sma20 = window20.length >= 20
      ? window20.reduce((sum, value) => sum + value, 0) / window20.length
      : null;
    const sma50 = window50.length >= 50
      ? window50.reduce((sum, value) => sum + value, 0) / window50.length
      : null;
    const returnWindow = data.slice(Math.max(0, index - 20), index + 1);
    const dailyReturns = returnWindow.slice(1).map((item, returnIndex) => {
      const previousClose = returnWindow[returnIndex].close;
      return item.close / previousClose - 1;
    });
    const averageReturn = dailyReturns.length >= 20
      ? dailyReturns.reduce((sum, value) => sum + value, 0) / dailyReturns.length
      : null;
    const volatility = averageReturn == null
      ? null
      : Math.sqrt(
          dailyReturns.reduce((sum, value) => sum + (value - averageReturn) ** 2, 0) /
            (dailyReturns.length - 1),
        ) * 100;
    const oldClose = index >= 20 ? data[index - 20].close : null;

    return {
      ...point,
      sma20,
      sma50,
      ema20,
      macd,
      signal,
      roc20: oldClose ? ((point.close - oldClose) / oldClose) * 100 : null,
      volatility,
    };
  });
}
