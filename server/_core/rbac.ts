export type CanonicalRbacRole = "USER" | "AGENT" | "AGENCY_ADMIN" | "SUPERADMIN";

export function resolveCanonicalRbacRole(
  user: {
    role?: string | null;
    rbacRole?: string | null;
    email?: string | null;
  } | null | undefined,
  opts?: { isAgencyAdmin?: boolean },
): CanonicalRbacRole {
  if (!user) return "USER";
  if (user.role === "admin" || user.rbacRole === "SUPERADMIN") return "SUPERADMIN";
  if (opts?.isAgencyAdmin || user.rbacRole === "AGENCY_ADMIN") return "AGENCY_ADMIN";
  if (user.role === "agent" || user.rbacRole === "AGENT") return "AGENT";
  return "USER";
}

export function hasMinimumRbacRole(
  actual: CanonicalRbacRole,
  required: CanonicalRbacRole,
): boolean {
  const rank: Record<CanonicalRbacRole, number> = {
    USER: 1,
    AGENT: 2,
    AGENCY_ADMIN: 3,
    SUPERADMIN: 4,
  };
  return rank[actual] >= rank[required];
}
