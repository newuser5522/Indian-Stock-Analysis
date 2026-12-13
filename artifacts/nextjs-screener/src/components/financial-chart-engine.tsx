"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import {
  AreaSeries,
  BaselineSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesMarkersPluginApi,
  type ISeriesApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { CandlePattern, ChartPattern, PriceLevel, WeeklyBase } from "@/lib/chart-analysis";
import type { StockAlert } from "@/lib/stock-alerts";

export interface FinancialChartHandle {
  takeScreenshot(includePosition?: boolean): HTMLCanvasElement | null;
}

export interface FinancialChartCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface FinancialChartDrawing {
  id: string;
  tool: string;
  points: { index: number; price: number }[];
  text?: string;
}

interface IndicatorLine {
  key: string;
  color: string;
  values: (number | null)[];
}

interface FinancialChartProps {
  data: FinancialChartCandle[];
  chartStyle: "Candles" | "Line" | "Area" | "Bars" | "Baseline";
  candleStyle: "Solid" | "Hollow";
  theme: "dark" | "light";
  interval: string;
  axisType: "Linear" | "Logarithmic";
  invertAxis: boolean;
  percentScale: boolean;
  showGrid: boolean;
  showLatestPrice: boolean;
  showHighLow: boolean;
  hasVolume: boolean;
  magnetSnapping: boolean;
  visibleRange: { start: number; end: number } | null;
  indicators: IndicatorLine[];
  comparisons: { symbol: string; candles: FinancialChartCandle[] }[];
  horizontalLevels: number[];
  alerts: StockAlert[];
  symbol: string;
  positionPrice: number | null;
  drawings: FinancialChartDrawing[];
  selectedHighlight: { start: number; end: number } | null;
  magicPatterns: ChartPattern[];
  candlePatterns: CandlePattern[];
  magicLevels: PriceLevel[];
  magicBases: WeeklyBase[];
  onHoverIndex(index: number | null): void;
  onPointClick(point: { index: number; price: number }): void;
  onVisibleRangeChange(range: { from: number; to: number } | null): void;
}

const PRICE_FORMATTER = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

function priceLabel(value: number): string {
  return `₹${PRICE_FORMATTER.format(value)}`;
}

export const FinancialChartEngine = forwardRef<FinancialChartHandle, FinancialChartProps>(
  function FinancialChartEngine(
    {
      data,
      chartStyle,
      candleStyle,
      theme,
      interval,
      axisType,
      invertAxis,
      percentScale,
      showGrid,
      showLatestPrice,
      showHighLow,
      hasVolume,
      magnetSnapping,
      visibleRange,
      indicators,
      comparisons,
      horizontalLevels,
      alerts,
      symbol,
      positionPrice,
      drawings,
      selectedHighlight,
      magicPatterns,
      candlePatterns,
      magicLevels,
      magicBases,
      onHoverIndex,
      onPointClick,
      onVisibleRangeChange,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const priceSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
    const markerApiRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
    const priceLinesRef = useRef<{ series: ISeriesApi<SeriesType>; line: IPriceLine }[]>([]);
    const positionPriceLineRef = useRef<IPriceLine | null>(null);
    const indicatorSeriesRef = useRef<ISeriesApi<"Line">[]>([]);
    const comparisonSeriesRef = useRef<ISeriesApi<"Line">[]>([]);
    const drawingSeriesRef = useRef<ISeriesApi<"Line">[]>([]);
    const hoverCallbackRef = useRef(onHoverIndex);
    const clickCallbackRef = useRef(onPointClick);
    const rangeCallbackRef = useRef(onVisibleRangeChange);
    const dataRef = useRef(data);
    const snappingRef = useRef(magnetSnapping);
    const symbolRef = useRef(symbol);
    const levelsRef = useRef(horizontalLevels);

    hoverCallbackRef.current = onHoverIndex;
    clickCallbackRef.current = onPointClick;
    rangeCallbackRef.current = onVisibleRangeChange;
    dataRef.current = data;
    snappingRef.current = magnetSnapping;
    symbolRef.current = symbol;
    levelsRef.current = horizontalLevels;

    useImperativeHandle(ref, () => ({
      takeScreenshot: (includePosition = true) => {
        const chart = chartRef.current;
        if (!chart) return null;
        const positionLine = positionPriceLineRef.current;
        if (!includePosition) {
          positionLine?.applyOptions({ lineVisible: false, axisLabelVisible: false });
        }
        try {
          return chart.takeScreenshot();
        } finally {
          if (!includePosition) {
            positionLine?.applyOptions({ lineVisible: true, axisLabelVisible: true });
          }
        }
      },
    }), []);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const background = theme === "dark" ? "#0f0f10" : "#ffffff";
      const textColor = theme === "dark" ? "#a6acb5" : "#475569";
      const gridColor = theme === "dark" ? "rgba(148, 163, 184, 0.12)" : "rgba(100, 116, 139, 0.16)";
      const accentColor = theme === "dark" ? "#66a3ff" : "#2563eb";
      const chart = createChart(container, {
        autoSize: true,
        layout: {
          background: { type: ColorType.Solid, color: background },
          textColor,
          attributionLogo: true,
          panes: { enableResize: true },
        },
        grid: {
          vertLines: { color: showGrid ? gridColor : "transparent" },
          horzLines: { color: showGrid ? gridColor : "transparent" },
        },
        rightPriceScale: {
          borderColor: gridColor,
          mode: percentScale
            ? PriceScaleMode.Percentage
            : axisType === "Logarithmic"
              ? PriceScaleMode.Logarithmic
              : PriceScaleMode.Normal,
          invertScale: invertAxis,
          scaleMargins: { top: 0.1, bottom: 0.1 },
        },
        timeScale: {
          borderColor: gridColor,
          timeVisible: ["1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h"].includes(interval),
          secondsVisible: false,
          rightOffset: 6,
          barSpacing: 7,
          fixLeftEdge: false,
        },
        crosshair: {
          mode: magnetSnapping ? CrosshairMode.Magnet : CrosshairMode.Normal,
          vertLine: { color: accentColor, style: LineStyle.Dashed, labelBackgroundColor: accentColor },
          horzLine: { color: accentColor, style: LineStyle.Dashed, labelBackgroundColor: accentColor },
        },
        localization: {
          locale: "en-IN",
          priceFormatter: percentScale
            ? (price: number) => `${price.toFixed(2)}%`
            : priceLabel,
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: {
          mouseWheel: true,
          pinch: true,
          axisPressedMouseMove: { time: true, price: true },
          axisDoubleClickReset: true,
        },
      });

      const candleOptions = {
        upColor: candleStyle === "Hollow" ? background : "#22c55e",
        downColor: "#ef4444",
        borderUpColor: "#22c55e",
        borderDownColor: "#ef4444",
        wickUpColor: "#22c55e",
        wickDownColor: "#ef4444",
        lastValueVisible: showLatestPrice,
        priceLineVisible: false,
      };
      let priceSeries: ISeriesApi<SeriesType>;
      if (chartStyle === "Candles") {
        priceSeries = chart.addSeries(CandlestickSeries, candleOptions);
      } else if (chartStyle === "Bars") {
        priceSeries = chart.addSeries(BarSeries, {
          upColor: "#22c55e",
          downColor: "#ef4444",
          openVisible: true,
          lastValueVisible: showLatestPrice,
          priceLineVisible: false,
        });
      } else if (chartStyle === "Area") {
        priceSeries = chart.addSeries(AreaSeries, {
          lineColor: "#38bdf8",
          topColor: "rgba(56, 189, 248, 0.3)",
          bottomColor: "rgba(56, 189, 248, 0.02)",
          lastValueVisible: showLatestPrice,
          priceLineVisible: false,
        });
      } else if (chartStyle === "Baseline") {
        priceSeries = chart.addSeries(BaselineSeries, {
          baseValue: { type: "price", price: data.at(-1)?.open ?? 0 },
          topLineColor: "#22c55e",
          topFillColor1: "rgba(34, 197, 94, 0.2)",
          topFillColor2: "rgba(34, 197, 94, 0.02)",
          bottomLineColor: "#ef4444",
          bottomFillColor1: "rgba(239, 68, 68, 0.02)",
          bottomFillColor2: "rgba(239, 68, 68, 0.2)",
          lastValueVisible: showLatestPrice,
          priceLineVisible: false,
        });
      } else {
        priceSeries = chart.addSeries(LineSeries, {
          color: "#38bdf8",
          lineWidth: 2,
          lastValueVisible: showLatestPrice,
          priceLineVisible: false,
        });
      }

      const candleData = data.map((candle) => ({
        time: candle.timestamp as UTCTimestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      }));
      if (chartStyle === "Candles" || chartStyle === "Bars") {
        priceSeries.setData(candleData);
      } else {
        priceSeries.setData(data.map((candle) => ({
          time: candle.timestamp as UTCTimestamp,
          value: candle.close,
        })));
      }
      chartRef.current = chart;
      priceSeriesRef.current = priceSeries;

      if (hasVolume) {
        const volumePane = chart.addPane();
        volumePane.setStretchFactor(0.22);
        const volumeSeries = volumePane.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceLineVisible: false,
          lastValueVisible: false,
          base: 0,
        });
        volumeSeries.setData(data.map((candle) => ({
          time: candle.timestamp as UTCTimestamp,
          value: candle.volume,
          color: candle.close >= candle.open
            ? "rgba(34, 197, 94, 0.45)"
            : "rgba(239, 68, 68, 0.45)",
        })));
        volumeSeriesRef.current = volumeSeries;
      } else {
        volumeSeriesRef.current = null;
      }

      const timeToIndex = new Map(data.map((candle, index) => [candle.timestamp, index]));
      chart.subscribeCrosshairMove((event) => {
        if (event.time == null) {
          hoverCallbackRef.current(null);
          return;
        }
        const index = timeToIndex.get(Number(event.time));
        hoverCallbackRef.current(index ?? null);
      });
      chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        rangeCallbackRef.current(range);
      });
      chart.subscribeClick((event) => {
        if (event.time == null || !event.point) return;
        const index = timeToIndex.get(Number(event.time));
        const candle = index == null ? undefined : dataRef.current[index];
        if (!candle || index == null) return;
        let price = priceSeries.coordinateToPrice(event.point.y) ?? candle.close;
        if (snappingRef.current) {
          price = [candle.open, candle.high, candle.low, candle.close].reduce(
            (nearest, value) =>
              Math.abs(priceSeries.priceToCoordinate(value)! - event.point!.y) <
              Math.abs(priceSeries.priceToCoordinate(nearest)! - event.point!.y)
                ? value
                : nearest,
          );
        }
        clickCallbackRef.current({ index, price });
      });

      return () => {
        hoverCallbackRef.current(null);
        chart.remove();
        chartRef.current = null;
        priceSeriesRef.current = null;
        volumeSeriesRef.current = null;
        markerApiRef.current = null;
        priceLinesRef.current = [];
        positionPriceLineRef.current = null;
        indicatorSeriesRef.current = [];
        comparisonSeriesRef.current = [];
        drawingSeriesRef.current = [];
      };
    }, [
      data,
      chartStyle,
      candleStyle,
      theme,
      interval,
      axisType,
      invertAxis,
      percentScale,
      showGrid,
      showLatestPrice,
      hasVolume,
      magnetSnapping,
    ]);

    useEffect(() => {
      const chart = chartRef.current;
      const priceSeries = priceSeriesRef.current;
      if (!chart || !priceSeries) return;

      const candleData = data.map((candle) => ({
        time: candle.timestamp as UTCTimestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      }));
      if (chartStyle === "Candles" || chartStyle === "Bars") {
        priceSeries.setData(candleData);
      } else {
        priceSeries.setData(data.map((candle) => ({
          time: candle.timestamp as UTCTimestamp,
          value: candle.close,
        })));
      }
      volumeSeriesRef.current?.setData(data.map((candle) => ({
        time: candle.timestamp as UTCTimestamp,
        value: candle.volume,
        color: candle.close >= candle.open
          ? "rgba(34, 197, 94, 0.45)"
          : "rgba(239, 68, 68, 0.45)",
      })));

      const timeScale = chart.timeScale();
      if (visibleRange && data.length > 1) {
        timeScale.setVisibleLogicalRange({
          from: Math.max(0, Math.min(visibleRange.start, data.length - 1)),
          to: Math.max(0, Math.min(visibleRange.end, data.length - 1)),
        });
      } else {
        timeScale.fitContent();
      }
    }, [data, chartStyle, visibleRange]);

    useEffect(() => {
      const chart = chartRef.current;
      const priceSeries = priceSeriesRef.current;
      if (!chart || !priceSeries) return;

      for (const { series, line } of priceLinesRef.current) {
        series.removePriceLine(line);
      }
      priceLinesRef.current = [];
      for (const series of [...indicatorSeriesRef.current, ...comparisonSeriesRef.current, ...drawingSeriesRef.current]) {
        chart.removeSeries(series);
      }
      indicatorSeriesRef.current = [];
      comparisonSeriesRef.current = [];
      drawingSeriesRef.current = [];

      const addPriceLine = (
        price: number,
        title: string,
        color: string,
        lineStyle: LineStyle = LineStyle.Dashed,
      ) => {
        if (!Number.isFinite(price) || price <= 0) return;
        const line = priceSeries.createPriceLine({
          price,
          title,
          color,
          lineWidth: 1,
          lineStyle,
          axisLabelVisible: true,
          lineVisible: true,
        });
        priceLinesRef.current.push({ series: priceSeries, line });
      };

      if (showLatestPrice && data.length > 0) {
        addPriceLine(data[data.length - 1]!.close, "Last", "#14b8a6");
      }
      if (showHighLow && data.length > 0) {
        const from = Math.max(0, Math.floor(visibleRange?.start ?? 0));
        const to = Math.min(data.length - 1, Math.floor(visibleRange?.end ?? data.length - 1));
        const visibleData = data.slice(from, to + 1);
        const high = Math.max(...visibleData.map((candle) => candle.high));
        const low = Math.min(...visibleData.map((candle) => candle.low));
        addPriceLine(high, "High", "#f97316");
        addPriceLine(low, "Low", "#38bdf8");
      }
      horizontalLevels.forEach((level, index) => addPriceLine(level, `Level ${index + 1}`, "#f59e0b"));
      alerts
        .filter((alert) => !alert.triggered && alert.symbol === symbol && (alert.condition === "above" || alert.condition === "below"))
        .forEach((alert) => addPriceLine(alert.value, "Alert", "#facc15"));
      positionPriceLineRef.current = null;
      if (positionPrice != null && Number.isFinite(positionPrice) && positionPrice > 0) {
        const line = priceSeries.createPriceLine({
          price: positionPrice,
          title: "My position",
          color: "#22c55e",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          lineVisible: true,
        });
        positionPriceLineRef.current = line;
        priceLinesRef.current.push({ series: priceSeries, line });
      }
      magicLevels.forEach((level) =>
        addPriceLine(
          level.price,
          `${level.kind} · ${level.touches}`,
          level.kind === "Support" ? "#22c55e" : "#ef4444",
        ),
      );
      magicBases.forEach((base, index) => {
        addPriceLine(base.high, `Base ${index + 1} high`, "#f59e0b");
        addPriceLine(base.low, `Base ${index + 1} low`, "#f59e0b");
      });

      for (const indicator of indicators) {
        const lineSeries = chart.addSeries(LineSeries, {
          color: indicator.color,
          lineWidth: 1,
          title: indicator.key,
          lastValueVisible: false,
          priceLineVisible: false,
          crosshairMarkerVisible: false,
        });
        lineSeries.setData(
          indicator.values.flatMap((value, index) =>
            value == null || !Number.isFinite(value) || !data[index]
              ? []
              : [{ time: data[index]!.timestamp as UTCTimestamp, value }],
          ),
        );
        indicatorSeriesRef.current.push(lineSeries);
      }

      for (const [comparisonIndex, comparison] of comparisons.entries()) {
        const baseline = comparison.candles[0]?.close;
        if (!baseline || !Number.isFinite(baseline)) continue;
        const lineSeries = chart.addSeries(LineSeries, {
          color: ["#60a5fa", "#f472b6", "#fbbf24", "#a78bfa", "#34d399"][comparisonIndex % 5]!,
          lineWidth: 2,
          title: comparison.symbol,
          lastValueVisible: false,
          priceLineVisible: false,
          crosshairMarkerVisible: false,
        });
        lineSeries.setData(
          comparison.candles.map((candle) => ({
            time: candle.timestamp as UTCTimestamp,
            value: percentScale
              ? ((candle.close / baseline) - 1) * 100
              : data[0]!.close * (candle.close / baseline),
          })),
        );
        comparisonSeriesRef.current.push(lineSeries);
      }

      for (const drawing of drawings) {
        const points = drawing.points
          .filter((point) => data[point.index] && Number.isFinite(point.price))
          .map((point) => ({
            time: data[point.index]!.timestamp as UTCTimestamp,
            value: point.price,
          }));
        if (points.length === 0) continue;
        if (points.length === 1 || drawing.tool.includes("Straight Line") || drawing.tool.includes("Ray Line")) {
          addPriceLine(points[0]!.value, drawing.text || drawing.tool, "#a78bfa", LineStyle.Solid);
          continue;
        }
        const lineSeries = chart.addSeries(LineSeries, {
          color: "#a78bfa",
          lineWidth: 2,
          title: drawing.text || drawing.tool,
          lastValueVisible: false,
          priceLineVisible: false,
          crosshairMarkerVisible: false,
        });
        lineSeries.setData(points);
        drawingSeriesRef.current.push(lineSeries);
      }

      const markers: SeriesMarker<Time>[] = [];
      if (selectedHighlight) {
        for (const [index, label] of [[selectedHighlight.start, "Start"], [selectedHighlight.end, "End"]] as const) {
          const candle = data[index];
          if (candle) {
            markers.push({
              time: candle.timestamp as UTCTimestamp,
              position: "aboveBar",
              color: "#f59e0b",
              shape: "circle",
              text: label,
            });
          }
        }
      }
      for (const pattern of magicPatterns) {
        const candle = data[pattern.endIndex];
        if (candle) {
          markers.push({
            time: candle.timestamp as UTCTimestamp,
            position: pattern.bias === "Bearish" ? "aboveBar" : "belowBar",
            color: pattern.bias === "Bullish" ? "#22c55e" : pattern.bias === "Bearish" ? "#ef4444" : "#94a3b8",
            shape: pattern.bias === "Bearish" ? "arrowDown" : "arrowUp",
            text: pattern.name,
          });
        }
      }
      for (const pattern of candlePatterns) {
        const candle = data[pattern.index];
        if (candle) {
          markers.push({
            time: candle.timestamp as UTCTimestamp,
            position: pattern.bias === "Bearish" ? "aboveBar" : "belowBar",
            color: pattern.bias === "Bullish" ? "#22c55e" : pattern.bias === "Bearish" ? "#ef4444" : "#94a3b8",
            shape: pattern.bias === "Bearish" ? "arrowDown" : "arrowUp",
            text: pattern.name,
          });
        }
      }
      const markerApi = markerApiRef.current ?? createSeriesMarkers(priceSeries);
      markerApiRef.current = markerApi;
      markerApi.setMarkers(markers);
    }, [
      data,
      showLatestPrice,
      showHighLow,
      horizontalLevels,
      alerts,
      symbol,
      positionPrice,
      magicLevels,
      magicBases,
      indicators,
      comparisons,
      percentScale,
      drawings,
      selectedHighlight,
      magicPatterns,
      candlePatterns,
      visibleRange,
      chartStyle,
      candleStyle,
      theme,
      interval,
      axisType,
      invertAxis,
      showGrid,
      hasVolume,
      magnetSnapping,
    ]);

    return (
      <div
        ref={containerRef}
        className="h-full min-h-75 w-full"
        role="img"
        aria-label="Interactive stock price chart"
      />
    );
  },
);
