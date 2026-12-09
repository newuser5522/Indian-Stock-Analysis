"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BarChart3 } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiUrl } from "@/lib/api-url";

interface MutualFundNavPoint {
  date: string;
  timestamp: number;
  nav: number;
}

interface MutualFundHistory {
  schemeCode: number;
  schemeName: string;
  fundHouse: string;
  schemeType: string;
  schemeCategory: string;
  latest: MutualFundNavPoint;
  history: MutualFundNavPoint[];
}

const PERIOD_OPTIONS = [
  { label: "1Y", value: "1y", years: 1 },
  { label: "3Y", value: "3y", years: 3 },
  { label: "5Y", value: "5y", years: 5 },
  { label: "MAX", value: "max", years: null },
] as const;

type Period = (typeof PERIOD_OPTIONS)[number]["value"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNavPoint(value: unknown): value is MutualFundNavPoint {
  return (
    isRecord(value) &&
    typeof value.date === "string" &&
    typeof value.timestamp === "number" &&
    Number.isFinite(value.timestamp) &&
    typeof value.nav === "number" &&
    Number.isFinite(value.nav) &&
    value.nav > 0
  );
}

function isMutualFundHistory(value: unknown): value is MutualFundHistory {
  return (
    isRecord(value) &&
    typeof value.schemeCode === "number" &&
    typeof value.schemeName === "string" &&
    typeof value.fundHouse === "string" &&
    typeof value.schemeType === "string" &&
    typeof value.schemeCategory === "string" &&
    isNavPoint(value.latest) &&
    Array.isArray(value.history) &&
    value.history.length > 0 &&
    value.history.every(isNavPoint)
  );
}

function formatNav(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })}`;
}

function formatDate(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function annualizedReturn(
  history: MutualFundNavPoint[],
  years: number,
): number | null {
  const latest = history.at(-1);
  if (!latest) return null;

  const secondsPerYear = 365.25 * 24 * 60 * 60;
  const targetTimestamp = latest.timestamp - years * secondsPerYear;
  const base = history.find((point) => point.timestamp >= targetTimestamp);
  const tolerance = 14 * 24 * 60 * 60;
  if (
    !base ||
    base.timestamp - targetTimestamp > tolerance ||
    latest.timestamp - base.timestamp < years * 365 * 24 * 60 * 60 - tolerance
  ) {
    return null;
  }

  return (Math.pow(latest.nav / base.nav, 1 / years) - 1) * 100;
}

export default function MutualFundDetailPage() {
  const params = useParams<{ schemeCode: string }>();
  const schemeCode = params?.schemeCode ?? "";
  const [period, setPeriod] = useState<Period>("5y");

  const {
    data: fund,
    isLoading,
    isError,
  } = useQuery<MutualFundHistory>({
    queryKey: ["mutual-fund-detail", schemeCode],
    enabled: /^[1-9]\d{0,8}$/.test(schemeCode),
    queryFn: async () => {
      const response = await fetch(
        apiUrl(`/mutual-funds/${schemeCode}?period=max`),
      );
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          isRecord(body) && typeof body.error === "string"
            ? body.error
            : "Mutual-fund details are unavailable";
        throw new Error(message);
      }
      if (!isMutualFundHistory(body)) {
        throw new Error("Mutual-fund details returned invalid data");
      }
      return body;
    },
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  const selectedPeriod = PERIOD_OPTIONS.find((option) => option.value === period)!;
  const chartHistory = useMemo(() => {
    if (!fund) return [];
    if (selectedPeriod.years == null) return fund.history;

    const startTimestamp =
      fund.latest.timestamp -
      selectedPeriod.years * 365.25 * 24 * 60 * 60;
    return fund.history.filter((point) => point.timestamp >= startTimestamp);
  }, [fund, selectedPeriod.years]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Link
        href="/mutual-funds"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Mutual Funds
      </Link>

      {isLoading ? (
        <div className="flex min-h-72 items-center justify-center rounded-lg border bg-card text-sm text-muted-foreground">
          Loading mutual-fund details…
        </div>
      ) : isError || !fund ? (
        <div
          role="alert"
          className="flex min-h-72 flex-col items-center justify-center gap-2 rounded-lg border bg-card p-6 text-center"
        >
          <p className="font-medium">Fund details could not be loaded.</p>
          <p className="text-sm text-muted-foreground">
            Check the scheme code or try again later.
          </p>
        </div>
      ) : (
        <>
          <header className="rounded-lg border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="min-w-0 space-y-2">
                <h1 className="text-2xl font-bold tracking-tight">
                  {fund.schemeName}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {[fund.fundHouse, fund.schemeCategory, fund.schemeType]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  Scheme {fund.schemeCode}
                </p>
              </div>
              <div className="min-w-44">
                <p className="text-xs text-muted-foreground">Latest NAV</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {formatNav(fund.latest.nav)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  As of {formatDate(fund.latest.date)}
                </p>
              </div>
            </div>
          </header>

          <section className="space-y-4 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-semibold">
                  <BarChart3 className="h-4 w-4 text-primary" />
                  NAV performance
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Historical end-of-day NAV. Returns are calculated from
                  published NAVs and are not a forecast.
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-md border p-1">
                {PERIOD_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={period === option.value}
                    onClick={() => setPeriod(option.value)}
                    className={`rounded px-3 py-1 text-xs ${
                      period === option.value
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {chartHistory.length < 2 ? (
              <div className="flex h-72 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
                Not enough NAV history for this period.
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartHistory}
                    margin={{ top: 8, right: 12, bottom: 4, left: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="hsl(var(--border))"
                    />
                    <XAxis
                      dataKey="date"
                      minTickGap={36}
                      tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }}
                      tickFormatter={(value: string) =>
                        new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
                          month: "short",
                          year: "2-digit",
                        })
                      }
                    />
                    <YAxis
                      domain={["auto", "auto"]}
                      tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }}
                      tickFormatter={(value: number) => `₹${value.toFixed(0)}`}
                      width={58}
                    />
                    <Tooltip
                      labelFormatter={(value) => formatDate(String(value))}
                      formatter={(value) => [
                        value == null ? "—" : formatNav(Number(value)),
                        "NAV",
                      ]}
                      contentStyle={{
                        backgroundColor: "hsl(var(--popover))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        color: "hsl(var(--popover-foreground))",
                        fontSize: 11,
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="nav"
                      name="NAV"
                      stroke="#0ea5e9"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="font-semibold">Historical returns</h2>
              <p className="text-xs text-muted-foreground">
                Annualized returns based on NAV history; scheme expenses are
                already reflected in NAV.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {PERIOD_OPTIONS.filter(
                (option): option is (typeof PERIOD_OPTIONS)[number] & {
                  years: number;
                } => option.years != null,
              ).map((option) => {
                const value = annualizedReturn(fund.history, option.years);
                return (
                  <article
                    key={option.value}
                    className="rounded-lg border bg-card p-4"
                  >
                    <p className="text-xs text-muted-foreground">
                      {option.label} {option.years === 1 ? "return" : "CAGR"}
                    </p>
                    <p
                      className={`mt-2 text-xl font-semibold tabular-nums ${
                        value == null
                          ? "text-muted-foreground"
                          : value >= 0
                            ? "text-emerald-500"
                            : "text-red-500"
                      }`}
                    >
                      {value == null
                        ? "Not enough history"
                        : `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`}
                    </p>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="rounded-lg border bg-card p-4">
            <h2 className="mb-3 font-semibold">Fund details</h2>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              {[
                ["Fund house", fund.fundHouse],
                ["Category", fund.schemeCategory],
                ["Scheme type", fund.schemeType],
                ["Scheme code", String(fund.schemeCode)],
                ["NAV history from", formatDate(fund.history[0].date)],
                ["Latest NAV date", formatDate(fund.latest.date)],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-4 border-b border-border/50 py-3 last:border-0"
                  >
                    <dt className="text-sm text-muted-foreground">{label}</dt>
                    <dd className="text-right text-sm font-medium">{value}</dd>
                  </div>
                ))}
            </dl>
          </section>

          <p className="text-[11px] text-muted-foreground">
            Source: MFAPI.in using AMFI-published NAV data. NAVs are end-of-day
            values, not live market quotes. Historical performance does not
            guarantee future returns.
          </p>
        </>
      )}
    </div>
  );
}
