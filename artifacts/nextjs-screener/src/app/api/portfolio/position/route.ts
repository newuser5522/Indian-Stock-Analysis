import { NextRequest, NextResponse } from "next/server";
import { db, eq, isDatabaseConfigured, sql } from "@workspace/db";
import { portfolioGroupTable, portfolioTable } from "@workspace/db/schema";
import { getCurrentUserId } from "@/lib/current-user";
import { databaseFailure } from "@/lib/database-error";
import { fetchQuotes } from "@/lib/yahoo-finance";
import {
  combinePortfolioPosition,
  normalizePositionExchange,
  normalizePositionSymbol,
  type PortfolioPositionBuy,
} from "@/lib/portfolio-position";

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const ownerId = await getCurrentUserId();
  if (ownerId == null) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const exchange = normalizePositionExchange(
      req.nextUrl.searchParams.get("exchange") ?? "NSE",
    );
    const symbol = normalizePositionSymbol(
      req.nextUrl.searchParams.get("symbol"),
      exchange ?? "NSE",
    );
    if (!exchange || !symbol) {
      return NextResponse.json({ error: "Valid symbol and NSE or BSE exchange are required" }, { status: 400 });
    }

    const ticker = symbol.replace(/\.(NS|BO)$/i, "");
    const suffix = exchange === "NSE" ? "NS" : "BO";
    const rawPortfolioId = req.nextUrl.searchParams.get("portfolioId");
    let portfolioId: number | null = null;
    if (rawPortfolioId != null) {
      if (!/^[1-9]\d*$/.test(rawPortfolioId)) {
        return NextResponse.json({ error: "Invalid portfolioId" }, { status: 400 });
      }
      portfolioId = Number(rawPortfolioId);
      if (!Number.isSafeInteger(portfolioId)) {
        return NextResponse.json({ error: "Invalid portfolioId" }, { status: 400 });
      }
      const [ownedPortfolio] = await db
        .select({ id: portfolioGroupTable.id })
        .from(portfolioGroupTable)
        .where(
          sql`${portfolioGroupTable.id} = ${portfolioId} AND ${portfolioGroupTable.ownerId} = ${ownerId}`,
        )
        .limit(1);
      if (!ownedPortfolio) {
        return NextResponse.json({ error: "Portfolio not found" }, { status: 404 });
      }
    }
    const holdings = await db
      .select({
        id: portfolioTable.id,
        portfolioId: portfolioTable.portfolioId,
        portfolioName: portfolioGroupTable.name,
        symbol: portfolioTable.symbol,
        exchange: portfolioTable.exchange,
        quantity: portfolioTable.quantity,
        avgPrice: portfolioTable.avgPrice,
        purchaseDate: portfolioTable.purchaseDate,
        notes: portfolioTable.notes,
      })
      .from(portfolioTable)
      .innerJoin(
        portfolioGroupTable,
        eq(portfolioTable.portfolioId, portfolioGroupTable.id),
      )
      .where(
        sql`${portfolioTable.ownerId} = ${ownerId}
          AND upper(${portfolioTable.exchange}) = ${exchange}
          ${portfolioId == null ? sql`` : sql`AND ${portfolioTable.portfolioId} = ${portfolioId}`}
          AND upper(${portfolioTable.symbol}) IN (${ticker}, ${`${ticker}.${suffix}`}, ${symbol})`,
      );

    const buys: PortfolioPositionBuy[] = holdings
      .filter((holding) => holding.exchange.toUpperCase() !== "MF")
      .map((holding) => ({
        id: holding.id,
        portfolioId: holding.portfolioId,
        portfolioName: holding.portfolioName,
        quantity: holding.quantity,
        avgPrice: holding.avgPrice,
        purchaseDate: holding.purchaseDate,
        notes: holding.notes,
      }));

    const position = combinePortfolioPosition(symbol, exchange, buys);
    if (!position) {
      return NextResponse.json(
        { position: null, lastPrice: null },
        {
          headers: { "Cache-Control": "private, no-store" },
        },
      );
    }

    let lastPrice: number | null = null;
    try {
      const [quote] = await fetchQuotes([symbol]);
      lastPrice =
        quote?.regularMarketPrice != null &&
        Number.isFinite(quote.regularMarketPrice) &&
        quote.regularMarketPrice > 0
          ? quote.regularMarketPrice
          : null;
    } catch {
      lastPrice = null;
    }

    const response = NextResponse.json(
      { position, lastPrice },
      { headers: { "Cache-Control": "private, no-store" } },
    );
    return response;
  } catch (error) {
    console.error("Portfolio position request failed", error);
    const failure = databaseFailure(error, "Portfolio position");
    return NextResponse.json(failure, {
      status: failure.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
