import { NextRequest, NextResponse } from "next/server";
import { db, eq, isDatabaseConfigured, sql } from "@workspace/db";
import { watchlistTable } from "@workspace/db";
import { getCurrentUserId } from "@/lib/current-user";
import { readJsonBody, RequestBodyError } from "@/lib/request-body";
import { inferStockExchange } from "@/lib/portfolio-position";

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const ownerId = await getCurrentUserId();
  if (ownerId == null) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  try {
    const body: unknown = await readJsonBody(req);
    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      !("symbols" in body) ||
      !Array.isArray(body.symbols) ||
      body.symbols.length === 0 ||
      body.symbols.length > 200 ||
      !body.symbols.every((symbol) => typeof symbol === "string")
    ) {
      return NextResponse.json({ error: "Provide between 1 and 200 watchlist symbols." }, { status: 400 });
    }
    const symbols = [...new Set((body.symbols as string[]).map((symbol) => symbol.trim().toUpperCase()))];
    if (symbols.some((symbol) => !/^[A-Z0-9.^&=_-]{1,50}$/.test(symbol))) {
      return NextResponse.json({ error: "CSV contains an invalid stock symbol." }, { status: 400 });
    }
    const imported = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${ownerId}, 73641201)`);
      const existing = await tx.select({ symbol: watchlistTable.symbol })
        .from(watchlistTable)
        .where(eq(watchlistTable.ownerId, ownerId));
      const existingSymbols = new Set(existing.map((row) => row.symbol));
      const additions = symbols.filter((symbol) => !existingSymbols.has(symbol));
      if (existing.length + additions.length > 200) {
        throw new Error("Watchlist limit of 200 symbols would be exceeded.");
      }
      if (additions.length > 0) {
        await tx.insert(watchlistTable)
          .values(additions.map((symbol) => ({ ownerId, symbol, name: symbol, exchange: inferStockExchange(symbol) })))
          .onConflictDoNothing();
      }
      return { added: additions.length, alreadyPresent: symbols.length - additions.length };
    });
    return NextResponse.json(imported);
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message.startsWith("Watchlist limit")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Watchlist CSV import failed", error);
    return NextResponse.json({ error: "Could not import watchlist CSV" }, { status: 500 });
  }
}
