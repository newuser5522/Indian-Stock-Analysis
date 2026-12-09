import { auth } from "@/auth";

export async function isAdminSession(): Promise<boolean> {
  const configuredAdminEmail = process.env.AUTH_ADMIN_EMAIL?.trim().toLowerCase();
  if (!configuredAdminEmail) return false;
  const session = await auth();
  return session?.user?.email?.trim().toLowerCase() === configuredAdminEmail;
}
