import { NextResponse } from "next/server";
import { db, isDatabaseConfigured } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { isAdminSession } from "@/lib/admin-access";

export async function GET() {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: "Administrator access required" }, { status: 403 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  try {
    const users = await db.select({
      id: usersTable.id,
      email: usersTable.email,
      name: usersTable.name,
      createdAt: usersTable.createdAt,
    })
      .from(usersTable)
      .orderBy(usersTable.createdAt)
      .limit(500);
    return NextResponse.json(users);
  } catch (error) {
    console.error("Admin user list failed", error);
    return NextResponse.json({ error: "Could not load users" }, { status: 500 });
  }
}
