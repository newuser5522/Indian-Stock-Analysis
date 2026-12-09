import { NextRequest, NextResponse } from "next/server";
import {
  fetchMutualFundHistory,
  searchMutualFunds,
} from "@/lib/mutual-funds";

export const dynamic = "force-dynamic";

function calculateThreeYearCagr(
  history: Awaited<ReturnType<typeof fetchMutualFundHistory>>["history"],
): number | null {
  const latest = history.at(-1);
  if (!latest) return null;

  const years = 3;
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

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) {
    return NextResponse.json(
      { error: "Enter at least two characters to search funds" },
      { status: 400 },
    );
  }
  if (query.length > 100) {
    return NextResponse.json(
      { error: "Search query is too long" },
      { status: 400 },
    );
  }

  try {
    const matches = await searchMutualFunds(query);
    const funds = await Promise.all(
      matches.map(async (match) => {
        try {
          const fund = await fetchMutualFundHistory(match.schemeCode);
          const latest = fund.history.at(-1);
          return {
            ...match,
            fundHouse: fund.fundHouse,
            schemeType: fund.schemeType,
            schemeCategory: fund.schemeCategory,
            latestNav: latest?.nav ?? null,
            latestDate: latest?.date ?? null,
            cagr3y: calculateThreeYearCagr(fund.history),
            historyUnavailable: false,
          };
        } catch (error) {
          console.error(
            `Mutual-fund screener NAV fetch failed for scheme ${match.schemeCode}`,
            error,
          );
          return {
            ...match,
            fundHouse: "",
            schemeType: "",
            schemeCategory: "",
            latestNav: null,
            latestDate: null,
            cagr3y: null,
            historyUnavailable: true,
          };
        }
      }),
    );
    return NextResponse.json(funds);
  } catch (error) {
    console.error("Mutual-fund screener search is unavailable", error);
    return NextResponse.json(
      { error: "Mutual-fund screener is temporarily unavailable" },
      { status: 502 },
    );
  }
}
