import { NextRequest, NextResponse } from "next/server";
import { db, eq, isDatabaseConfigured } from "@workspace/db";
import {
  passwordResetTokensTable,
  portfolioGroupTable,
  portfolioTable,
  usersTable,
  watchlistTable,
} from "@workspace/db/schema";
import { auth } from "@/auth";
import { isAdminSession } from "@/lib/admin-access";
import { revokeSessionsForUser } from "@/lib/rate-limit";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: "Administrator access required" }, { status: 403 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const [{ id: rawId }, session] = await Promise.all([params, auth()]);
  const id = Number(rawId);
  if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(id)) {
    return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  }
  if (String(id) === session?.user?.id) {
    return NextResponse.json({ error: "You cannot delete your own administrator account" }, { status: 409 });
  }
  try {
    const deleted = await db.transaction(async (tx) => {
      const [user] = await tx.select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, id))
        .limit(1);
      if (!user) return false;
      await tx.delete(passwordResetTokensTable).where(eq(passwordResetTokensTable.userId, id));
      await tx.delete(watchlistTable).where(eq(watchlistTable.ownerId, id));
      await tx.delete(portfolioTable).where(eq(portfolioTable.ownerId, id));
      await tx.delete(portfolioGroupTable).where(eq(portfolioGroupTable.ownerId, id));
      await tx.delete(usersTable).where(eq(usersTable.id, id));
      return true;
    });
    if (!deleted) return NextResponse.json({ error: "User not found" }, { status: 404 });
    await revokeSessionsForUser(String(id));
    return NextResponse.json({ message: "User and associated portfolio/watchlist data deleted" });
  } catch (error) {
    console.error("Admin user deletion failed", error);
    return NextResponse.json({ error: "Could not delete user" }, { status: 500 });
  }
}
