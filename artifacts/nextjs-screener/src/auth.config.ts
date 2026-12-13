import type { NextAuthConfig } from "next-auth";

const SESSION_MAX_AGE_SECONDS = 24 * 60 * 60;

const authConfig: NextAuthConfig = {
  providers: [],
  trustHost: true,
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
  pages: { signIn: "/login" },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.sessionStartedAt = Math.floor(Date.now() / 1000);
      } else if (typeof token.sessionStartedAt !== "number" && typeof token.iat === "number") {
        token.sessionStartedAt = token.iat;
      }
      if (
        typeof token.sessionStartedAt === "number" &&
        Date.now() >= (token.sessionStartedAt + SESSION_MAX_AGE_SECONDS) * 1000
      ) {
        return null;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      if (typeof token.sessionStartedAt === "number") session.issuedAt = token.sessionStartedAt;
      return session;
    },
  },
};

export default authConfig;
