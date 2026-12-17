import { decrypt, encrypt } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace, getCurrentUser } from "@/lib/session";

export const META_OAUTH_STATE_COOKIE = "signal_meta_oauth_state";
export const META_SELECTION_COOKIE = "signal_meta_selection";
export const META_CONTEXT_TTL_SECONDS = 10 * 60;
const MAX_COOKIE_VALUE_LENGTH = 3800;

export const metaCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: META_CONTEXT_TTL_SECONDS,
} as const;

type MetaContext = {
  userId: string;
  workspaceId: string;
  expiresAt: number;
};

type MetaOAuthState = MetaContext & { state: string };
type MetaSelection = MetaContext & { accessToken: string; tokenExpiresAt: string | null };

export async function getMetaOwnerContext() {
  const [user, workspace] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !workspace) return { status: 401 } as const;

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.userId, workspaceId: workspace.id } },
    select: { role: true },
  });
  if (membership?.role !== "OWNER") return { status: 403 } as const;

  return { status: 200, userId: user.userId, workspaceId: workspace.id } as const;
}

export function writeMetaContext<T extends MetaContext>(context: T): string {
  const value = encrypt(JSON.stringify(context));
  if (value.length > MAX_COOKIE_VALUE_LENGTH) throw new Error("Contextul Meta depășește dimensiunea unui cookie.");
  return value;
}

function readMetaContext(value: string | undefined): (MetaContext & Record<string, unknown>) | null {
  if (!value || value.length > MAX_COOKIE_VALUE_LENGTH) return null;

  try {
    const context: unknown = JSON.parse(decrypt(value));
    if (!context || typeof context !== "object"
      || !("userId" in context) || typeof context.userId !== "string"
      || !("workspaceId" in context) || typeof context.workspaceId !== "string"
      || !("expiresAt" in context) || typeof context.expiresAt !== "number"
      || !Number.isFinite(context.expiresAt) || context.expiresAt <= Date.now()) return null;
    return { ...context, userId: context.userId, workspaceId: context.workspaceId, expiresAt: context.expiresAt };
  } catch {
    return null;
  }
}

export function readMetaOAuthStateCookie(value: string | undefined): MetaOAuthState | null {
  const context = readMetaContext(value);
  if (!context || !("state" in context) || typeof context.state !== "string") return null;
  return { userId: context.userId, workspaceId: context.workspaceId, expiresAt: context.expiresAt, state: context.state };
}

export function readMetaSelectionCookie(value: string | undefined): MetaSelection | null {
  const context = readMetaContext(value);
  if (!context || !("accessToken" in context) || typeof context.accessToken !== "string" || !context.accessToken
    || !("tokenExpiresAt" in context)) return null;
  const expires = context.tokenExpiresAt;
  if (expires !== null && (typeof expires !== "string" || !(Date.parse(expires) > Date.now()))) return null;

  return {
    userId: context.userId,
    workspaceId: context.workspaceId,
    expiresAt: context.expiresAt,
    accessToken: context.accessToken,
    tokenExpiresAt: expires,
  };
}
