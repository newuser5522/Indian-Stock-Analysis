import { db, eq, sql } from "@workspace/db";
import { portfolioGroupTable } from "@workspace/db/schema";

export async function ensureDefaultPortfolio(ownerId: number): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${ownerId}, 73641203)`);
    const [existing] = await tx
      .select({ id: portfolioGroupTable.id })
      .from(portfolioGroupTable)
      .where(eq(portfolioGroupTable.ownerId, ownerId))
      .orderBy(portfolioGroupTable.id)
      .limit(1);
    if (existing) return existing.id;
    const [created] = await tx
      .insert(portfolioGroupTable)
      .values({ ownerId, name: "My Portfolio" })
      .returning({ id: portfolioGroupTable.id });
    return created.id;
  });
}
