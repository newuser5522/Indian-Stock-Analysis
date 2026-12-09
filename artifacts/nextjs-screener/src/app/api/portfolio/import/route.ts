import { NextRequest, NextResponse } from "next/server";
import { count, db, isDatabaseConfigured, sql } from "@workspace/db";
import { portfolioGroupTable, portfolioTable } from "@workspace/db/schema";
import { getCurrentUserId } from "@/lib/current-user";
import { validatePortfolioInput } from "@/lib/portfolio-validation";
import { readJsonBody, RequestBodyError } from "@/lib/request-body";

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
      !("portfolioId" in body) ||
      !Number.isSafeInteger(body.portfolioId) ||
      !("holdings" in body) ||
      !Array.isArray(body.holdings) ||
      body.holdings.length === 0 ||
      body.holdings.length > 200
    ) {
      return NextResponse.json({ error: "Provide a portfolioId and between 1 and 200 holdings." }, { status: 400 });
    }
    const portfolioId = body.portfolioId as number;
    const [portfolio] = await db.select({ id: portfolioGroupTable.id })
      .from(portfolioGroupTable)
      .where(sql`${portfolioGroupTable.id} = ${portfolioId} AND ${portfolioGroupTable.ownerId} = ${ownerId}`);
    if (!portfolio) return NextResponse.json({ error: "Portfolio not found" }, { status: 404 });

    const validated = body.holdings.map((item) => validatePortfolioInput(
      typeof item === "object" && item !== null && !Array.isArray(item)
        ? { ...item, portfolioId }
        : item,
    ));
    const invalidIndex = validated.findIndex((result) => "error" in result);
    if (invalidIndex !== -1) {
      const failure = validated[invalidIndex];
      return NextResponse.json(
        { error: `CSV row ${invalidIndex + 2}: ${failure && "error" in failure ? failure.error : "invalid holding"}` },
        { status: 400 },
      );
    }
    const items = [
      ...new Map(
        validated.flatMap((result) => "value" in result
          ? [[`${result.value.exchange}:${result.value.symbol}`, result.value] as const]
          : []),
      ).values(),
    ];
    const summary = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${ownerId}, ${portfolioId})`);
      const [{ total: existingCount }] = await tx.select({ total: count() })
        .from(portfolioTable)
        .where(sql`${portfolioTable.ownerId} = ${ownerId} AND ${portfolioTable.portfolioId} = ${portfolioId}`);
      let updated = 0;
      let added = 0;
      for (const item of items) {
        const [existing] = await tx.select({ id: portfolioTable.id })
          .from(portfolioTable)
          .where(sql`${portfolioTable.ownerId} = ${ownerId} AND ${portfolioTable.portfolioId} = ${portfolioId} AND ${portfolioTable.symbol} = ${item.symbol} AND ${portfolioTable.exchange} = ${item.exchange}`)
          .limit(1);
        const values = {
          quantity: item.quantity,
          avgPrice: item.avgPrice,
          purchaseDate: item.purchaseDate,
          notes: item.notes,
        };
        if (existing) {
          await tx.update(portfolioTable).set(values)
            .where(sql`${portfolioTable.id} = ${existing.id} AND ${portfolioTable.ownerId} = ${ownerId}`);
          updated += 1;
        } else {
          if (existingCount + added >= 100) {
            throw new Error("Portfolio limit of 100 holdings would be exceeded.");
          }
          await tx.insert(portfolioTable).values({ ...item, ownerId });
          added += 1;
        }
      }
      return { added, updated };
    });
    return NextResponse.json(summary);
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message.startsWith("Portfolio limit")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Portfolio CSV import failed", error);
    return NextResponse.json({ error: "Could not import portfolio CSV" }, { status: 500 });
  }
}
