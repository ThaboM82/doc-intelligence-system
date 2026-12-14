/**
 * Permission expansion pipeline.
 *
 * Path: frontend/src/components/auth/expandPermissions.ts
 *
 * Pipeline
 * --------
 *   user.roles + user.permissions
 *     → expandRoles(ROLE_PARENTS)
 *     → map roles → ROLE_PERMISSIONS
 *     → union with direct user.permissions
 *     → expandImplies(PERMISSION_IMPLIES)
 *     → EffectiveAccess
 *
 * Use `expandEffectiveAccess(user)` once per session / user change and
 * cache on AuthContext as `effective`. Guards and `can()` should read
 * from that object rather than re-expanding on every call.
 */

import type { AuthPermission, AuthRole, AuthUser } from "../types/auth";
import {
  PERMISSION_IMPLIES,
  ROLE_PARENTS,
  ROLE_PERMISSIONS,
} from "./rbacCatalog";

// =============================================================================
// Types
// =============================================================================

export interface EffectiveAccess {
  /** Normalized role ids including ancestors. */
  roles: AuthRole[];
  /** Fully expanded permission strings. */
  permissions: AuthPermission[];
  /** O(1) permission membership. */
  permissionSet: Set<string>;
  /** O(1) role membership (lowercase). */
  roleSet: Set<string>;
  /** Mirrors user.is_superuser — short-circuits checks. */
  isSuperuser: boolean;
}

export interface ExpandOptions {
  /** Extra roles merged in (tests, impersonation, feature flags). */
  extraRoles?: AuthRole[];
  /** Extra permissions merged in. */
  extraPermissions?: AuthPermission[];
  /** Use only listed roles; do not walk ROLE_PARENTS. */
  skipHierarchy?: boolean;
  /** Do not close under PERMISSION_IMPLIES. */
  skipImplies?: boolean;
}

// =============================================================================
// expandRoles
// =============================================================================

/**
 * Expand roles with ancestors from ROLE_PARENTS (BFS, cycle-safe).
 * Role ids are normalized to lowercase.
 */
export function expandRoles(
  roles: readonly AuthRole[] | null | undefined,
  opts?: { skipHierarchy?: boolean }
): AuthRole[] {
  const input = (roles ?? []).map((r) => String(r).toLowerCase());
  if (opts?.skipHierarchy) {
    return Array.from(new Set(input));
  }

  const out = new Set<string>();
  const queue = [...input];

  while (queue.length) {
    const role = queue.shift()!;
    if (out.has(role)) continue;
    out.add(role);
    const parents = ROLE_PARENTS[role] ?? [];
    for (const p of parents) {
      const key = String(p).toLowerCase();
      if (!out.has(key)) queue.push(key);
    }
  }

  return Array.from(out);
}

// =============================================================================
// expandImplies
// =============================================================================

/**
 * Close a permission set under PERMISSION_IMPLIES (BFS, cycle-safe).
 */
export function expandImplies(
  permissions: readonly AuthPermission[] | null | undefined
): AuthPermission[] {
  const out = new Set<string>();
  const queue = [...(permissions ?? []).map(String)];

  while (queue.length) {
    const perm = queue.shift()!;
    if (out.has(perm)) continue;
    out.add(perm);
    const implied = PERMISSION_IMPLIES[perm] ?? [];
    for (const p of implied) {
      const key = String(p);
      if (!out.has(key)) queue.push(key);
    }
  }

  return Array.from(out) as AuthPermission[];
}

// =============================================================================
// Role → base permissions
// =============================================================================

/**
 * Union of ROLE_PERMISSIONS entries for the given (already expanded) roles.
 */
export function permissionsForRoles(
  roles: readonly AuthRole[]
): AuthPermission[] {
  const out = new Set<string>();
  for (const role of roles) {
    const key = String(role).toLowerCase();
    const list = ROLE_PERMISSIONS[key] ?? [];
    for (const p of list) out.add(String(p));
  }
  return Array.from(out) as AuthPermission[];
}

// =============================================================================
// Full pipeline
// =============================================================================

/**
 * Run the full expansion pipeline for a user (or null when logged out).
 */
export function expandEffectiveAccess(
  user: AuthUser | null | undefined,
  opts?: ExpandOptions
): EffectiveAccess {
  const isSuperuser = Boolean(user?.is_superuser);

  const baseRoles: AuthRole[] = [
    ...((user?.roles ?? []) as AuthRole[]),
    ...((opts?.extraRoles ?? []) as AuthRole[]),
  ];

  const expandedRoles = expandRoles(baseRoles, {
    skipHierarchy: opts?.skipHierarchy,
  });

  const fromRoles = permissionsForRoles(expandedRoles);

  const direct: AuthPermission[] = [
    ...((user?.permissions ?? []) as AuthPermission[]),
    ...((opts?.extraPermissions ?? []) as AuthPermission[]),
  ];

  const merged = Array.from(
    new Set<string>([...fromRoles, ...direct].map(String))
  ) as AuthPermission[];

  const permissions = opts?.skipImplies ? merged : expandImplies(merged);

  return {
    roles: expandedRoles,
    permissions,
    permissionSet: new Set(permissions.map(String)),
    roleSet: new Set(expandedRoles.map((r) => String(r).toLowerCase())),
    isSuperuser,
  };
}

/** Convenience: only the expanded permission list. */
export function expandEffectivePermissions(
  user: AuthUser | null | undefined,
  opts?: ExpandOptions
): AuthPermission[] {
  return expandEffectiveAccess(user, opts).permissions;
}

/** Empty access bag (logged out / cleared session). */
export function emptyEffectiveAccess(): EffectiveAccess {
  return {
    roles: [],
    permissions: [],
    permissionSet: new Set(),
    roleSet: new Set(),
    isSuperuser: false,
  };
}

// =============================================================================
// Checks against EffectiveAccess
// =============================================================================

export function effectiveHasRole(
  access: EffectiveAccess,
  role: AuthRole | string
): boolean {
  if (access.isSuperuser) return true;
  return access.roleSet.has(String(role).toLowerCase());
}

export function effectiveHasAnyRole(
  access: EffectiveAccess,
  roles: readonly (AuthRole | string)[]
): boolean {
  if (access.isSuperuser) return true;
  return roles.some((r) => access.roleSet.has(String(r).toLowerCase()));
}

export function effectiveHasAllRoles(
  access: EffectiveAccess,
  roles: readonly (AuthRole | string)[]
): boolean {
  if (access.isSuperuser) return true;
  return roles.every((r) => access.roleSet.has(String(r).toLowerCase()));
}

/**
 * When given an array, requires **all** permissions (AND).
 * Use `effectiveHasAnyPermission` for OR.
 */
export function effectiveHasPermission(
  access: EffectiveAccess,
  permission: AuthPermission | string | readonly (AuthPermission | string)[]
): boolean {
  if (access.isSuperuser) return true;
  const need = Array.isArray(permission) ? permission : [permission];
  return need.every((p) => access.permissionSet.has(String(p)));
}

export function effectiveHasAnyPermission(
  access: EffectiveAccess,
  permissions: readonly (AuthPermission | string)[]
): boolean {
  if (access.isSuperuser) return true;
  return permissions.some((p) => access.permissionSet.has(String(p)));
}

/**
 * Compare two effective snapshots (e.g. avoid re-renders when unchanged).
 */
export function effectiveAccessEquals(
  a: EffectiveAccess | null | undefined,
  b: EffectiveAccess | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.isSuperuser !== b.isSuperuser) return false;
  if (a.roles.length !== b.roles.length) return false;
  if (a.permissions.length !== b.permissions.length) return false;
  for (const r of a.roles) {
    if (!b.roleSet.has(String(r).toLowerCase())) return false;
  }
  for (const p of a.permissions) {
    if (!b.permissionSet.has(String(p))) return false;
  }
  return true;
}