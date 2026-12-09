import { NextRequest, NextResponse } from "next/server";
import { fetchIndianEquityScreenerQuotes } from "@/lib/yahoo-finance";
import { cache } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const exchangeParam = req.nextUrl.searchParams.get("exchange") ?? "NSE";
  if (exchangeParam !== "NSE" && exchangeParam !== "BSE") {
    return NextResponse.json({ error: "exchange must be NSE or BSE" }, { status: 400 });
  }
  const exchange = exchangeParam;
  try {
    const active = await cache.getOrSet(
      `market:most-active:${exchange}`,
      async () => (await fetchIndianEquityScreenerQuotes(exchange))
        .filter((q) => (q.regularMarketVolume ?? 0) > 0)
        .sort((a, b) => (b.regularMarketVolume ?? 0) - (a.regularMarketVolume ?? 0))
        .slice(0, 10),
      120_000,
    );
    return NextResponse.json(active);
  } catch (error) {
    console.error("Most active stocks are unavailable", error);
    return NextResponse.json({ error: "Most active stocks are temporarily unavailable" }, { status: 502 });
  }
}
