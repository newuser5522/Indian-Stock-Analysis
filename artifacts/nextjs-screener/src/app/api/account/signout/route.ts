import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { revokeSessionsForUser } from "@/lib/rate-limit";

export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  await revokeSessionsForUser(userId);
  return NextResponse.json({ message: "Session revoked" });
}
