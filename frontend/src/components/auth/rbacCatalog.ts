/**
 * RBAC catalog — role hierarchy, role→permission map, permission implications.
 *
 * Path: frontend/src/components/auth/rbacCatalog.ts
 *
 * Client-side policy mirror of the backend authorization model.
 * Server `/me` (or token claims) remain authoritative; this catalog:
 *  - fills gaps when the API returns roles without expanded permissions
 *  - keeps nav / route guards consistent offline and during bootstrap
 *  - documents the intended enterprise matrix for operators
 *
 * Conventions
 *  - Role ids and permission strings are lowercase snake/colon form
 *  - Hierarchy is a DAG (child → parents); expansion is BFS and cycle-safe
 *  - Implication graph must remain acyclic
 */

import type { AuthPermission, AuthRole } from "../../types/auth";

// =============================================================================
// Role hierarchy
// =============================================================================

/**
 * Child role → parent roles.
 * Effective roles for a user = declared roles ∪ ancestors.
 *
 *   viewer
 *     └─ analyst
 *          └─ operator
 *               └─ admin
 *
 * `service` is a peer (machine / integration accounts), no human parents.
 */
export const ROLE_PARENTS: Readonly<Record<string, readonly AuthRole[]>> = {
  viewer: [],
  analyst: ["viewer"],
  operator: ["analyst"],
  admin: ["operator"],
  service: [],
} as const;

// =============================================================================
// Base permissions per role (before hierarchy + implication closure)
// =============================================================================

/**
 * Permissions granted directly by each role.
 * Hierarchy expansion unions parent role permissions automatically;
 * keep each entry focused on what that tier uniquely adds when possible,
 * but full lists are acceptable and easier to audit.
 */
export const ROLE_PERMISSIONS: Readonly<
  Record<string, readonly AuthPermission[]>
> = {
  viewer: [
    "documents:read",
    "chat:use",
    "settings:read",
  ],

  analyst: [
    "documents:read",
    "chat:use",
    "security:read",
    "audit:read",
    "analytics:read",
    "settings:read",
  ],

  operator: [
    "documents:read",
    "documents:write",
    "upload:create",
    "chat:use",
    "security:read",
    "security:manage",
    "audit:read",
    "analytics:read",
    "settings:read",
    "settings:write",
  ],

  admin: [
    "documents:read",
    "documents:write",
    "documents:delete",
    "upload:create",
    "chat:use",
    "security:read",
    "security:manage",
    "audit:read",
    "audit:export",
    "analytics:read",
    "settings:read",
    "settings:write",
    "users:manage",
    "roles:manage",
    "api_keys:manage",
  ],

  /** Non-interactive integrations — narrow by default; expand per deployment. */
  service: [
    "documents:read",
    "documents:write",
    "upload:create",
    "chat:use",
    "api_keys:manage",
  ],
} as const;

// =============================================================================
// Permission implication graph
// =============================================================================

/**
 * Holding `key` also grants each listed permission.
 * Expanded via BFS in `expandImplies` (cycle-safe).
 *
 * Examples:
 *  - write → read
 *  - manage → read
 *  - export → read
 */
export const PERMISSION_IMPLIES: Readonly<
  Record<string, readonly AuthPermission[]>
> = {
  "documents:write": ["documents:read"],
  "documents:delete": ["documents:read", "documents:write"],
  "upload:create": ["documents:read"],
  "security:manage": ["security:read"],
  "audit:export": ["audit:read"],
  "settings:write": ["settings:read"],
  "users:manage": ["settings:read"],
  "roles:manage": ["users:manage", "settings:read"],
  "api_keys:manage": ["settings:read"],
} as const;

// =============================================================================
// Catalog metadata (admin UI, docs, tests)
// =============================================================================

/** Deduplicated, sorted list of every permission referenced by the catalog. */
export const ALL_PERMISSIONS: readonly AuthPermission[] = Array.from(
  new Set<AuthPermission>([
    ...Object.values(ROLE_PERMISSIONS).flatMap((p) => [...p]),
    ...(Object.keys(PERMISSION_IMPLIES) as AuthPermission[]),
    ...Object.values(PERMISSION_IMPLIES).flatMap((p) => [...p]),
  ])
).sort() as AuthPermission[];

/** Deduplicated list of every role id in the catalog. */
export const ALL_ROLES: readonly AuthRole[] = Array.from(
  new Set<AuthRole>([
    ...(Object.keys(ROLE_PARENTS) as AuthRole[]),
    ...(Object.keys(ROLE_PERMISSIONS) as AuthRole[]),
  ])
) as AuthRole[];

/** Human labels for roles (settings / admin tables). */
export const ROLE_LABELS: Readonly<Record<string, string>> = {
  viewer: "Viewer",
  analyst: "Analyst",
  operator: "Operator",
  admin: "Administrator",
  service: "Service account",
} as const;

/** Human labels for permissions. */
export const PERMISSION_LABELS: Readonly<Record<string, string>> = {
  "documents:read": "Read documents",
  "documents:write": "Create / update documents",
  "documents:delete": "Delete documents",
  "upload:create": "Upload files",
  "chat:use": "Use RAG chat",
  "security:read": "View security posture",
  "security:manage": "Manage quarantine & scans",
  "audit:read": "View audit log",
  "audit:export": "Export audit log",
  "analytics:read": "View analytics",
  "settings:read": "View settings",
  "settings:write": "Change settings",
  "users:manage": "Manage users",
  "roles:manage": "Manage roles",
  "api_keys:manage": "Manage API keys",
} as const;

/**
 * Lightweight integrity check for tests / startup diagnostics.
 * Returns a list of human-readable problems (empty = OK).
 */
export function validateRbacCatalog(): string[] {
  const problems: string[] = [];

  for (const [role, parents] of Object.entries(ROLE_PARENTS)) {
    for (const parent of parents) {
      if (!(parent in ROLE_PARENTS) && !(parent in ROLE_PERMISSIONS)) {
        problems.push(
          `ROLE_PARENTS["${role}"] references unknown parent "${parent}"`
        );
      }
    }
  }

  // Cycle detection on role graph
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const walk = (role: string, stack: string[]): void => {
    if (visiting.has(role)) {
      problems.push(`Role hierarchy cycle: ${[...stack, role].join(" → ")}`);
      return;
    }
    if (visited.has(role)) return;
    visiting.add(role);
    for (const p of ROLE_PARENTS[role] ?? []) {
      walk(String(p), [...stack, role]);
    }
    visiting.delete(role);
    visited.add(role);
  };
  for (const role of Object.keys(ROLE_PARENTS)) {
    walk(role, []);
  }

  // Implication targets should be known permission-like strings
  for (const [perm, implied] of Object.entries(PERMISSION_IMPLIES)) {
    if (!perm.includes(":")) {
      problems.push(`PERMISSION_IMPLIES key "${perm}" is not namespaced`);
    }
    for (const p of implied) {
      if (!String(p).includes(":")) {
        problems.push(
          `PERMISSION_IMPLIES["${perm}"] implies non-namespaced "${p}"`
        );
      }
    }
  }

  return problems;
}