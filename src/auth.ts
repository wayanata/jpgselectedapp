import NextAuth from "next-auth";
import type { DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { readProcessEnv } from "@/lib/read-env";

// Auth.js defaults are AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET only; support GOOGLE_CLIENT_* too (see env.example).
const googleClientId =
  process.env.AUTH_GOOGLE_ID ?? process.env.GOOGLE_CLIENT_ID ?? "";
const googleClientSecret =
  process.env.AUTH_GOOGLE_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? "";

/**
 * PrismaAdapter only when explicitly enabled, using runtime env reads (see `read-env.ts`).
 */
function prismaAdapterEnabled(): boolean {
  if (readProcessEnv("SKIP_PRISMA_ADAPTER") === "1") return false;
  if (readProcessEnv("AUTH_USE_PRISMA_ADAPTER") !== "1") return false;
  const url = readProcessEnv("DATABASE_URL");
  if (!url || url.trim() === "") return false;
  return true;
}

const googleProvider = Google({
  clientId: googleClientId,
  clientSecret: googleClientSecret,
  authorization: {
    params: {
      scope:
        "openid email profile https://www.googleapis.com/auth/drive.readonly",
      prompt: "consent",
      access_type: "offline",
      response_type: "code",
    },
  },
});

const sessionCallback = {
  session({
    session,
    user,
    token,
  }: {
    session: DefaultSession & { user: DefaultSession["user"] & { id?: string } };
    user?: { id: string };
    token?: { sub?: string };
  }) {
    if (user) {
      session.user.id = user.id;
    } else if (token?.sub) {
      session.user.id = token.sub;
    }
    return session;
  },
};

/**
 * Auth.js never updates a linked Account's tokens on later sign-ins, so a stale refresh token
 * (e.g. from another OAuth client) would stay forever and break Drive access for pick links.
 * Store the fresh Google tokens on every sign-in.
 */
const events = {
  async signIn({
    account,
  }: {
    account?: {
      provider: string;
      providerAccountId: string;
      access_token?: string;
      refresh_token?: string;
      expires_at?: number;
      scope?: string;
      id_token?: string;
      token_type?: string;
    } | null;
  }) {
    if (!account || account.provider !== "google" || !prismaAdapterEnabled()) return;
    // `update` on the unique key is one query; `updateMany` needs a transaction, which the
    // Neon HTTP adapter rejects ("Transactions are not supported in HTTP mode").
    await prisma.account.update({
      where: {
        provider_providerAccountId: {
          provider: "google",
          providerAccountId: account.providerAccountId,
        },
      },
      data: {
        access_token: account.access_token ?? null,
        expires_at: account.expires_at ?? null,
        scope: account.scope ?? null,
        id_token: account.id_token ?? null,
        token_type: account.token_type ?? null,
        ...(account.refresh_token ? { refresh_token: account.refresh_token } : {}),
      },
    });
  },
};

/** Lazy config so each Auth invocation sees current env. */
export const { handlers, auth, signIn, signOut } = NextAuth(async () => ({
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  ...(prismaAdapterEnabled()
    ? { adapter: PrismaAdapter(prisma) }
    : { session: { strategy: "jwt" } }),
  trustHost: true,
  providers: [googleProvider],
  callbacks: sessionCallback,
  events,
}));

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}
