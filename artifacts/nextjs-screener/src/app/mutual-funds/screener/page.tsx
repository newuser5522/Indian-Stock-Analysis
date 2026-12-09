"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react";
import Link from "next/link";
import { apiUrl } from "@/lib/api-url";

interface ScreenerFund {
  schemeCode: number;
  schemeName: string;
  fundHouse: string;
  schemeType: string;
  schemeCategory: string;
  latestNav: number | null;
  latestDate: string | null;
  cagr3y: number | null;
  historyUnavailable: boolean;
}

type PlanFilter = "all" | "direct" | "regular" | "other";
type SortOrder = "relevance" | "cagr-desc" | "cagr-asc" | "name";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScreenerFund(value: unknown): value is ScreenerFund {
  return (
    isRecord(value) &&
    typeof value.schemeCode === "number" &&
    typeof value.schemeName === "string" &&
    typeof value.fundHouse === "string" &&
    typeof value.schemeType === "string" &&
    typeof value.schemeCategory === "string" &&
    (typeof value.latestNav === "number" || value.latestNav === null) &&
    (typeof value.latestDate === "string" || value.latestDate === null) &&
    (typeof value.cagr3y === "number" || value.cagr3y === null) &&
    typeof value.historyUnavailable === "boolean"
  );
}

function fundPlan(schemeName: string): Exclude<PlanFilter, "all"> {
  if (/\bdirect\b/i.test(schemeName)) return "direct";
  if (/\bregular\b/i.test(schemeName)) return "regular";
  return "other";
}

function formatNav(value: number | null): string {
  if (value == null) return "—";
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })}`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function MutualFundScreenerPage() {
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState("");
  const [searchError, setSearchError] = useState("");
  const [category, setCategory] = useState("all");
  const [plan, setPlan] = useState<PlanFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("relevance");

  const {
    data: funds = [],
    isFetching,
    isError,
    error,
  } = useQuery<ScreenerFund[]>({
    queryKey: ["mutual-fund-screener", query],
    enabled: query.length >= 2,
    queryFn: async () => {
      const response = await fetch(
        apiUrl(`/mutual-funds/screener?q=${encodeURIComponent(query)}`),
      );
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          isRecord(body) && typeof body.error === "string"
            ? body.error
            : "Mutual-fund screener is unavailable";
        throw new Error(message);
      }
      if (!Array.isArray(body) || !body.every(isScreenerFund)) {
        throw new Error("Mutual-fund screener returned invalid data");
      }
      return body;
    },
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  const categories = useMemo(
    () =>
      [...new Set(funds.map((fund) => fund.schemeCategory).filter(Boolean))].sort(
        (left, right) => left.localeCompare(right),
      ),
    [funds],
  );

  const visibleFunds = useMemo(() => {
    const filtered = funds.filter((fund) => {
      const matchesCategory =
        category === "all" || fund.schemeCategory === category;
      const matchesPlan = plan === "all" || fundPlan(fund.schemeName) === plan;
      return matchesCategory && matchesPlan;
    });

    if (sortOrder === "name") {
      return filtered.sort((left, right) =>
        left.schemeName.localeCompare(right.schemeName),
      );
    }
    if (sortOrder === "cagr-desc" || sortOrder === "cagr-asc") {
      const direction = sortOrder === "cagr-desc" ? -1 : 1;
      return filtered.sort((left, right) => {
        if (left.cagr3y == null) return right.cagr3y == null ? 0 : 1;
        if (right.cagr3y == null) return -1;
        return (left.cagr3y - right.cagr3y) * direction;
      });
    }
    return filtered;
  }, [category, funds, plan, sortOrder]);

  function searchFunds(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = searchText.trim().replace(/\s+/g, " ");
    if (normalized.length < 2) {
      setSearchError("Enter at least two characters to search.");
      setQuery("");
      return;
    }
    setSearchError("");
    setCategory("all");
    setPlan("all");
    setQuery(normalized);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Link
        href="/mutual-funds"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Mutual Funds
      </Link>

      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">
          Mutual Funds Screener
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Search schemes, filter by category or plan, and compare NAV-derived
          3-year CAGR. Results are limited to the first 20 search matches.
          AUM and expense ratio aren’t provided by the current data source.
        </p>
      </header>

      <section className="space-y-4 rounded-lg border bg-card p-4">
        <form onSubmit={searchFunds} className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="mutual-fund-screener-search">
            Search mutual funds
          </label>
          <input
            id="mutual-fund-screener-search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search by fund name or AMC…"
            className="h-10 min-w-56 flex-1 rounded-md border bg-background px-3 text-sm"
          />
          <button
            type="submit"
            disabled={isFetching}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            <Search className="h-4 w-4" />
            {isFetching ? "Searching…" : "Search funds"}
          </button>
        </form>

        {searchError && (
          <p role="alert" className="text-sm text-destructive">
            {searchError}
          </p>
        )}
        {isError && (
          <p role="alert" className="text-sm text-destructive">
            {error instanceof Error
              ? error.message
              : "Mutual-fund screener is unavailable"}
          </p>
        )}

        {query.length >= 2 && (
          <div className="flex flex-wrap items-end gap-3 border-t pt-4">
            <label className="grid gap-1 text-xs text-muted-foreground">
              Category
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="h-9 min-w-44 rounded-md border bg-background px-2 text-sm text-foreground"
              >
                <option value="all">All categories</option>
                {categories.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Plan
              <select
                value={plan}
                onChange={(event) =>
                  setPlan(event.target.value as PlanFilter)
                }
                className="h-9 min-w-36 rounded-md border bg-background px-2 text-sm text-foreground"
              >
                <option value="all">All plans</option>
                <option value="direct">Direct</option>
                <option value="regular">Regular</option>
                <option value="other">Unspecified</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Sort by
              <select
                value={sortOrder}
                onChange={(event) =>
                  setSortOrder(event.target.value as SortOrder)
                }
                className="h-9 min-w-44 rounded-md border bg-background px-2 text-sm text-foreground"
              >
                <option value="relevance">Search relevance</option>
                <option value="cagr-desc">3Y CAGR: high to low</option>
                <option value="cagr-asc">3Y CAGR: low to high</option>
                <option value="name">Name: A to Z</option>
              </select>
            </label>
            <p className="ml-auto text-xs text-muted-foreground">
              Showing {visibleFunds.length} of {funds.length} matches
            </p>
          </div>
        )}

        {query.length < 2 ? (
          <div className="flex min-h-48 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Search for a fund or fund house to start screening.
          </div>
        ) : isFetching ? (
          <div className="flex min-h-48 items-center justify-center text-sm text-muted-foreground">
            Loading scheme details and NAV history…
          </div>
        ) : funds.length === 0 ? (
          <div className="flex min-h-48 items-center justify-center text-sm text-muted-foreground">
            No matching schemes found.
          </div>
        ) : visibleFunds.length === 0 ? (
          <div className="flex min-h-48 items-center justify-center text-sm text-muted-foreground">
            No schemes match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-190 text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-3 font-medium">
                    #
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Fund name
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Category
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Plan
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">
                    Latest NAV
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">
                    3Y CAGR
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {visibleFunds.map((fund, index) => {
                  const planName = fundPlan(fund.schemeName);
                  return (
                    <tr
                      key={fund.schemeCode}
                      className="hover:bg-muted/30"
                    >
                      <td className="px-3 py-3 text-muted-foreground">
                        {index + 1}
                      </td>
                      <td className="max-w-md px-3 py-3">
                        <Link
                          href={`/mutual-funds/${fund.schemeCode}`}
                          className="font-medium hover:text-primary"
                        >
                          {fund.schemeName}
                        </Link>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {fund.fundHouse || `Scheme ${fund.schemeCode}`}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        {fund.schemeCategory || "—"}
                      </td>
                      <td className="px-3 py-3 capitalize">
                        {planName === "other" ? "Unspecified" : planName}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        <span>{formatNav(fund.latestNav)}</span>
                        {fund.latestDate && (
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {formatDate(fund.latestDate)}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-medium tabular-nums ${
                          fund.cagr3y == null
                            ? "text-muted-foreground"
                            : fund.cagr3y >= 0
                              ? "text-emerald-500"
                              : "text-red-500"
                        }`}
                        title={
                          fund.historyUnavailable
                            ? "NAV history is currently unavailable"
                            : fund.cagr3y == null
                              ? "Not enough NAV history for a 3-year CAGR"
                              : "Calculated from published NAVs"
                        }
                      >
                        {fund.cagr3y == null
                          ? fund.historyUnavailable
                            ? "Unavailable"
                            : "Insufficient history"
                          : `${fund.cagr3y >= 0 ? "+" : ""}${fund.cagr3y.toFixed(2)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          Source: MFAPI.in using AMFI-published NAV data. Plan is inferred from
          scheme names; 3Y CAGR is calculated from NAV history. NAVs are
          end-of-day values. This screener does not include AUM or expense ratio.
        </p>
      </section>
    </div>
  );
}
