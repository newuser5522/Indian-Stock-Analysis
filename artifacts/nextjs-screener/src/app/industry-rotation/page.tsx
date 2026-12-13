"use client";

import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { apiUrl } from "@/lib/api-url";
import { changeColor } from "@/lib/format";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Cell,
} from "recharts";

interface IndustryRotationSector {
  sector: string;
  stockCount: number;
  advances: number;
  declines: number;
  unchanged: number;
  adRatio: number;
  avgChange1d: number;
  strongUp: number;
  strongDown: number;
  topStock: string;
  topStockChange: number;
  worstStock: string;
  worstStockChange: number;
  change1w: number | null;
  change1m: number | null;
  change3m: number | null;
  rsRatio: number | null;
  rsMomentum: number | null;
  quadrant: "Leading" | "Weakening" | "Lagging" | "Improving" | null;
  momentum: "accelerating" | "decelerating" | "stable" | null;
}

interface IndustryRrgPoint {
  industry: string;
  stockCount: number;
  historyCount: number;
  change1d: number | null;
  change1w: number | null;
  change1m: number | null;
  change3m: number | null;
  rsRatio: number | null;
  rsMomentum: number | null;
  quadrant: "Leading" | "Weakening" | "Lagging" | "Improving" | null;
}

interface SectorRotationPoint {
  sector: string;
  quadrant: "Leading" | "Weakening" | "Lagging" | "Improving";
}

interface IndustryHeatmap {
  industries: {
    industry: string;
    stocks: {
      symbol: string;
      name: string;
      change1d: number | null;
    }[];
  }[];
}

type Quadrant = "Leading" | "Improving" | "Weakening" | "Lagging";

const QUADRANTS: Quadrant[] = ["Leading", "Improving", "Weakening", "Lagging"];

const QUADRANT_COLORS = {
  Leading: "#22c55e",
  Weakening: "#f59e0b",
  Lagging: "#ef4444",
  Improving: "#22d3ee",
};

export default function IndustryRotationPage() {
  const [selectedQuadrant, setSelectedQuadrant] = useState<Quadrant | null>(null);
  const [expandedIndustry, setExpandedIndustry] = useState<string | null>(null);

  const {
    data = [],
    isLoading,
    isError,
  } = useQuery<IndustryRotationSector[]>({
    queryKey: ["market", "industry-rotation"],
    queryFn: async () => {
      const response = await fetch(apiUrl("/market/industry-rotation"));
      if (!response.ok) throw new Error("Industry rotation request failed");
      return response.json();
    },
    staleTime: 3 * 60 * 1000,
  });

  const {
    data: rrgData = [],
    isLoading: isRrgLoading,
    isError: isRrgError,
    isFetching: isRrgFetching,
    refetch: refetchRrg,
  } = useQuery<IndustryRrgPoint[]>({
    queryKey: ["market", "industry-rrg"],
    queryFn: async () => {
      const response = await fetch(apiUrl("/market/industry-rrg"));
      if (!response.ok) throw new Error("Industry RRG request failed");
      return response.json();
    },
    staleTime: 15 * 60 * 1000,
  });

  const { data: sectorRrg = [] } = useQuery<SectorRotationPoint[]>({
    queryKey: ["market", "sector-performance"],
    queryFn: async () => {
      const response = await fetch(apiUrl("/market/sector-performance"));
      if (!response.ok) throw new Error("Sector rotation request failed");
      return response.json();
    },
    staleTime: 10 * 60 * 1000,
  });

  const {
    data: heatmap,
    isLoading: isHeatmapLoading,
    isError: isHeatmapError,
  } = useQuery<IndustryHeatmap>({
    queryKey: ["market", "heatmap", "all-nse-industries"],
    queryFn: async () => {
      const response = await fetch(apiUrl("/market/heatmap"));
      if (!response.ok) throw new Error("Industry stock list request failed");
      return response.json();
    },
    staleTime: 15 * 60 * 1000,
  });

  const leading = rrgData.filter((d) => d.quadrant === "Leading").length;
  const weakening = rrgData.filter((d) => d.quadrant === "Weakening").length;
  const lagging = rrgData.filter((d) => d.quadrant === "Lagging").length;
  const improving = rrgData.filter((d) => d.quadrant === "Improving").length;
  const chartData = rrgData.filter(
    (industry) =>
      industry.rsRatio != null &&
      industry.rsMomentum != null &&
      industry.quadrant != null,
  );
  const selectedChartData = selectedQuadrant
    ? chartData.filter((industry) => industry.quadrant === selectedQuadrant)
    : chartData;
  const selectedIndustries = selectedChartData.map((industry) => ({
    ...industry,
    stocks:
      heatmap?.industries.find((item) => item.industry === industry.industry)
        ?.stocks ?? [],
  }));
  const selectedQuadrantLabel = selectedQuadrant ?? "All quadrants";
  const noChartDataMessage = selectedQuadrant
    ? `No industries are currently in the ${selectedQuadrant} quadrant.`
    : "No industries with valid RRG data are available.";
  const formatPercent = (value: number | null) =>
    value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
  const openIndustry = (industry: IndustryRrgPoint) => {
    if (!industry.quadrant) return;
    setSelectedQuadrant(industry.quadrant);
    setExpandedIndustry(industry.industry);
    window.requestAnimationFrame(() => {
      document
        .getElementById("industry-details")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <RotateCcw className="h-6 w-6 text-primary" />
          Industry Rotation
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Sector momentum, relative strength, and rotation analysis
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-lg border bg-card p-4">
          <div className="text-xs text-muted-foreground mb-1">Leading</div>
          <div className="text-2xl font-bold text-green-500">{leading}</div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="text-xs text-muted-foreground mb-1">Improving</div>
          <div className="text-2xl font-bold text-cyan-500">{improving}</div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="text-xs text-muted-foreground mb-1">Weakening</div>
          <div className="text-2xl font-bold text-amber-500">{weakening}</div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="text-xs text-muted-foreground mb-1">Lagging</div>
          <div className="text-2xl font-bold text-red-500">{lagging}</div>
        </div>
      </div>

      <Tabs defaultValue="chart">
        <TabsList className="mb-4">
          <TabsTrigger value="chart">Industry RRG</TabsTrigger>
          <TabsTrigger value="table">Sector Table</TabsTrigger>
        </TabsList>

        <TabsContent value="chart" className="mt-0">
          {sectorRrg.some((sector) => sector.quadrant === "Weakening" || sector.quadrant === "Improving") && (
            <Card className="mb-4 border-amber-500/30 p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Sector quadrant shifts
              </h3>
              <div className="flex flex-wrap gap-2">
                {sectorRrg
                  .filter((sector) => sector.quadrant === "Weakening" || sector.quadrant === "Improving")
                  .map((sector) => (
                    <span key={sector.sector} className={`rounded-full px-3 py-1 text-xs font-semibold ${QUADRANT_COLORS[sector.quadrant] === "#f59e0b" ? "bg-amber-500/10 text-amber-500" : "bg-cyan-500/10 text-cyan-500"}`}>
                      {sector.sector} · {sector.quadrant}
                    </span>
                  ))}
              </div>
            </Card>
          )}
          <Card className="p-4">
            <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <button
                type="button"
                aria-pressed={selectedQuadrant === null}
                onClick={() => {
                  setSelectedQuadrant(null);
                  setExpandedIndustry(null);
                }}
                className={`rounded-md border px-3 py-2 text-left transition-colors ${
                  selectedQuadrant === null
                    ? "border-2 bg-accent"
                    : "bg-background hover:bg-accent/50"
                }`}
                style={{
                  borderColor:
                    selectedQuadrant === null ? "hsl(var(--primary))" : undefined,
                }}
              >
                <span className="block text-xs font-semibold text-primary">
                  All quadrants
                </span>
                <span className="block text-lg font-bold tabular-nums">
                  {chartData.length}
                </span>
              </button>
              {QUADRANTS.map((quadrant) => {
                const count = rrgData.filter(
                  (industry) => industry.quadrant === quadrant,
                ).length;
                const isSelected = selectedQuadrant === quadrant;
                return (
                  <button
                    key={quadrant}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedQuadrant(quadrant);
                      setExpandedIndustry(null);
                    }}
                    className={`rounded-md border px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? "border-2 bg-accent"
                        : "bg-background hover:bg-accent/50"
                    }`}
                    style={{
                      borderColor: isSelected ? QUADRANT_COLORS[quadrant] : undefined,
                    }}
                  >
                    <span
                      className="block text-xs font-semibold"
                      style={{ color: QUADRANT_COLORS[quadrant] }}
                    >
                      {quadrant}
                    </span>
                    <span className="block text-lg font-bold tabular-nums">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              Showing {selectedQuadrant ? `${selectedQuadrant.toLowerCase()} industries` : "all quadrants"}.
              Select a quadrant to filter the chart, or select a dot to open that
              industry’s stocks. Yahoo Finance daily price history is compared
              with the NIFTY 50 proxy; up to three large stocks represent each
              industry. RS-Ratio and RS-Momentum are simplified relative-return
              proxies, not standardized RRG indicator values.
            </p>
            {isRrgLoading ? (
              <div className="h-31.25 flex items-center justify-center text-muted-foreground text-sm">
                Loading...
              </div>
            ) : isRrgError ? (
              <div className="h-31.25 flex flex-col items-center justify-center gap-3 text-sm">
                <p role="alert" className="text-center text-amber-500">
                  Live industry history could not be loaded from the data provider.
                </p>
                <button
                  type="button"
                  onClick={() => refetchRrg()}
                  disabled={isRrgFetching}
                  className="rounded-md border px-3 py-1.5 font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRrgFetching ? "Retrying…" : "Try again"}
                </button>
              </div>
            ) : selectedChartData.length === 0 ? (
              <div className="h-31.25 flex items-center justify-center text-muted-foreground text-sm">
                {noChartDataMessage}
              </div>
            ) : (
              <div className="h-105 w-full relative">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart
                    margin={{ top: 20, right: 20, bottom: 20, left: 20 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="hsl(217,33%,17%)"
                      opacity={0.5}
                    />
                    <XAxis
                      type="number"
                      dataKey="rsRatio"
                      name="RS-Ratio"
                      domain={["auto", "auto"]}
                      stroke="hsl(215,20%,55%)"
                      tick={{ fill: "hsl(215,20%,55%)", fontSize: 11 }}
                      label={{
                        value: "RS-Ratio",
                        position: "insideBottom",
                        offset: -10,
                        fill: "hsl(215,20%,55%)",
                        fontSize: 12,
                      }}
                    />
                    <YAxis
                      type="number"
                      dataKey="rsMomentum"
                      name="RS-Momentum"
                      domain={["auto", "auto"]}
                      stroke="hsl(215,20%,55%)"
                      tick={{ fill: "hsl(215,20%,55%)", fontSize: 11 }}
                      label={{
                        value: "RS-Momentum",
                        angle: -90,
                        position: "insideLeft",
                        offset: 15,
                        fill: "hsl(215,20%,55%)",
                        fontSize: 12,
                      }}
                    />
                    <ReferenceLine
                      x={100}
                      stroke="hsl(217,33%,25%)"
                      strokeWidth={1.5}
                    />
                    <ReferenceLine
                      y={100}
                      stroke="hsl(217,33%,25%)"
                      strokeWidth={1.5}
                    />
                    <Tooltip
                      cursor={{ strokeDasharray: "3 3" }}
                      contentStyle={{
                        backgroundColor: "hsl(222,47%,10%)",
                        border: "1px solid hsl(217,33%,17%)",
                        borderRadius: 6,
                        fontSize: 11,
                      }}
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload as IndustryRrgPoint;
                          return (
                            <div className="bg-card border border-border p-3 rounded-lg shadow-xl text-xs space-y-1">
                              <p className="font-bold text-base mb-1">
                                {d.industry}
                              </p>
                              <p className="text-muted-foreground">
                                Quadrant:{" "}
                                <span
                                  style={{
                                    color: d.quadrant
                                      ? QUADRANT_COLORS[d.quadrant]
                                      : undefined,
                                  }}
                                  className="font-bold"
                                >
                                  {d.quadrant ?? "Unavailable"}
                                </span>
                              </p>
                              <p>
                                RS-Ratio:{" "}
                                <span className="font-mono">
                                  {d.rsRatio?.toFixed(2) ?? "—"}
                                </span>
                              </p>
                              <p>
                                RS-Momentum:{" "}
                                <span className="font-mono">
                                  {d.rsMomentum?.toFixed(2) ?? "—"}
                                </span>
                              </p>
                              <p>Representative-stock history: {d.historyCount} of {d.stockCount}</p>
                              <p>1D Change: <span className={`font-mono ${d.change1d == null ? "" : changeColor(d.change1d)}`}>{formatPercent(d.change1d)}</span></p>
                              <p>1M Change: <span className={`font-mono ${d.change1m == null ? "" : changeColor(d.change1m)}`}>{formatPercent(d.change1m)}</span></p>
                              <p>3M Change: <span className={`font-mono ${d.change3m == null ? "" : changeColor(d.change3m)}`}>{formatPercent(d.change3m)}</span></p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Scatter data={selectedChartData}>
                      {selectedChartData.map((industry) => (
                        <Cell
                          key={industry.industry}
                          fill={
                            industry.quadrant
                              ? QUADRANT_COLORS[industry.quadrant]
                              : "#888"
                          }
                          cursor="pointer"
                          role="button"
                          tabIndex={0}
                          aria-label={`Show ${industry.industry} stocks (${industry.quadrant ?? "Unavailable"})`}
                          onClick={() => openIndustry(industry)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              openIndustry(industry);
                            }
                          }}
                        />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
                {selectedQuadrant ? (
                  <div
                    className="absolute right-8 top-4 pointer-events-none text-sm font-bold uppercase tracking-widest opacity-40"
                    style={{ color: QUADRANT_COLORS[selectedQuadrant] }}
                  >
                    {selectedQuadrant}
                  </div>
                ) : (
                  <>
                    {(["Improving", "Leading", "Lagging", "Weakening"] as Quadrant[]).map(
                      (quadrant, index) => (
                        <div
                          key={quadrant}
                          className={`absolute pointer-events-none text-xs font-bold uppercase tracking-widest opacity-40 ${
                            index < 2 ? "top-3" : "bottom-8"
                          } ${index % 2 === 0 ? "left-12" : "right-8"}`}
                          style={{ color: QUADRANT_COLORS[quadrant] }}
                        >
                          {quadrant}
                        </div>
                      ),
                    )}
                  </>
                )}
              </div>
            )}
          </Card>
          {!isRrgLoading && !isRrgError && chartData.length > 0 && (
            <Card id="industry-details" className="mt-4 overflow-hidden">
              <div className="border-b px-4 py-3">
                <h2 className="text-sm font-semibold">
                  {selectedQuadrantLabel} industries
                </h2>
                <p className="text-xs text-muted-foreground">
                  Expand an industry to see its stocks.
                </p>
              </div>
              {selectedIndustries.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {noChartDataMessage}
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Industry</TableHead>
                      <TableHead className="text-right">Stocks</TableHead>
                      <TableHead className="text-right">1D</TableHead>
                      <TableHead className="text-right">1W</TableHead>
                      <TableHead className="text-right">1M</TableHead>
                      <TableHead className="text-right">3M</TableHead>
                      <TableHead className="text-right">RS-Ratio</TableHead>
                      <TableHead className="text-right">RS-Momentum</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedIndustries.map((industry) => {
                      const isExpanded = expandedIndustry === industry.industry;
                      return (
                        <Fragment key={industry.industry}>
                          <TableRow>
                            <TableCell>
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedIndustry(
                                    isExpanded ? null : industry.industry,
                                  )
                                }
                                className="flex items-center gap-2 text-left font-medium hover:text-primary"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 shrink-0" />
                                )}
                                {industry.industry}
                              </button>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {industry.stockCount}
                            </TableCell>
                            {[industry.change1d, industry.change1w, industry.change1m, industry.change3m].map(
                              (change, index) => (
                                <TableCell
                                  key={`${industry.industry}-${index}`}
                                  className={`text-right tabular-nums ${change == null ? "" : changeColor(change)}`}
                                >
                                  {formatPercent(change)}
                                </TableCell>
                              ),
                            )}
                            <TableCell className="text-right tabular-nums">
                              {industry.rsRatio?.toFixed(2) ?? "—"}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {industry.rsMomentum?.toFixed(2) ?? "—"}
                            </TableCell>
                          </TableRow>
                          {isExpanded && (
                            <TableRow>
                              <TableCell colSpan={8} className="bg-muted/20 p-4">
                                {isHeatmapLoading ? (
                                  <p className="text-sm text-muted-foreground">
                                    Loading stocks…
                                  </p>
                                ) : isHeatmapError ? (
                                  <p role="alert" className="text-sm text-amber-500">
                                    Industry stocks are unavailable. Please try again later.
                                  </p>
                                ) : industry.stocks.length === 0 ? (
                                  <p className="text-sm text-muted-foreground">
                                    No stock listings are available for this industry.
                                  </p>
                                ) : (
                                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                    {industry.stocks.map((stock) => (
                                      <Link
                                        key={stock.symbol}
                                        href={`/stock/${encodeURIComponent(stock.symbol)}`}
                                        className="flex min-w-0 items-center justify-between gap-3 rounded-md border bg-card px-3 py-2 hover:bg-accent/50"
                                      >
                                        <span className="min-w-0">
                                          <span className="block truncate text-xs font-semibold">
                                            {stock.name}
                                          </span>
                                          <span className="block text-[10px] text-muted-foreground">
                                            {stock.symbol.replace(/\.NS$/i, "")}
                                          </span>
                                        </span>
                                        <span className={`shrink-0 text-xs font-semibold tabular-nums ${stock.change1d == null ? "text-muted-foreground" : changeColor(stock.change1d)}`}>
                                          {formatPercent(stock.change1d)}
                                        </span>
                                      </Link>
                                    ))}
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </Card>
          )}
        </TabsContent>

        <TabsContent value="table" className="mt-0">
          <Card className="overflow-hidden">
            {isLoading ? (
              <div className="text-center py-16 text-muted-foreground text-sm">
                Loading...
              </div>
            ) : isError ? (
              <div
                role="alert"
                className="text-center py-16 text-amber-500 text-sm"
              >
                Live market data is unavailable. Please try again later.
              </div>
            ) : data.length === 0 ? (
              <div className="text-center py-16 text-muted-foreground text-sm">
                No market data available
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sector</TableHead>
                    <TableHead className="text-right">Stocks</TableHead>
                    <TableHead className="text-center">A/D</TableHead>
                    <TableHead className="text-right">Today</TableHead>
                    <TableHead className="text-right">1W</TableHead>
                    <TableHead className="text-right">1M</TableHead>
                    <TableHead className="text-right">3M</TableHead>
                    <TableHead className="text-right">RS</TableHead>
                    <TableHead>Quadrant</TableHead>
                    <TableHead>Momentum</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((d) => (
                    <TableRow key={d.sector}>
                      <TableCell className="font-medium text-cyan-400">
                        {d.sector}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {d.stockCount}
                      </TableCell>
                      <TableCell className="text-center text-xs tabular-nums">
                        <span className="text-green-500">{d.advances}</span> /{" "}
                        <span className="text-red-500">{d.declines}</span>
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums ${d.avgChange1d == null ? "" : changeColor(d.avgChange1d)}`}
                      >
                        {formatPercent(d.avgChange1d)}
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums ${d.change1w == null ? "" : changeColor(d.change1w)}`}
                      >
                        {formatPercent(d.change1w)}
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums ${d.change1m == null ? "" : changeColor(d.change1m)}`}
                      >
                        {formatPercent(d.change1m)}
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums ${d.change3m == null ? "" : changeColor(d.change3m)}`}
                      >
                        {formatPercent(d.change3m)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        {d.rsRatio?.toFixed(1) ?? "—"}
                      </TableCell>
                      <TableCell>
                        {d.quadrant ? (
                          <Badge
                            variant="outline"
                            style={{
                              color: QUADRANT_COLORS[d.quadrant],
                              borderColor: QUADRANT_COLORS[d.quadrant],
                            }}
                          >
                            {d.quadrant}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {d.momentum ? (
                          <Badge
                            variant="outline"
                            className={
                              d.momentum === "accelerating"
                                ? "bg-green-500/10 text-green-500 border-green-500/30"
                                : d.momentum === "decelerating"
                                  ? "bg-red-500/10 text-red-500 border-red-500/30"
                                  : "bg-muted/40 text-muted-foreground border-muted"
                            }
                          >
                            {d.momentum}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
