import "next-auth";

declare module "next-auth" {
  interface Session {
    issuedAt?: number;
    user: {
      id: string;
    } & NonNullable<import("next-auth").DefaultSession["user"]>;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    sessionStartedAt?: number;
  }
}
