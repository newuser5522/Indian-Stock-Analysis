import { NextResponse } from "next/server";
import { fetchIndianEquityScreenerQuotes } from "@/lib/yahoo-finance";
import { cache } from "@/lib/cache";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const exchangeParam = req.nextUrl.searchParams.get("exchange") ?? "NSE";
  if (exchangeParam !== "NSE" && exchangeParam !== "BSE") {
    return NextResponse.json({ error: "exchange must be NSE or BSE" }, { status: 400 });
  }
  const exchange = exchangeParam;
  try {
    const gainers = await cache.getOrSet(
      `market:top-gainers:${exchange}`,
      async () => (await fetchIndianEquityScreenerQuotes(exchange))
        .filter((q) => (q.regularMarketChangePercent ?? 0) > 0)
        .sort((a, b) => (b.regularMarketChangePercent ?? 0) - (a.regularMarketChangePercent ?? 0))
        .slice(0, 10),
      120_000,
    );
    return NextResponse.json(gainers);
  } catch (error) {
    console.error("Top gainers are unavailable", error);
    return NextResponse.json({ error: "Top gainers are temporarily unavailable" }, { status: 502 });
  }
}
