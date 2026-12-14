import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AuthUser } from "../../types/auth.ts";
import {
  expandRoles,
  expandImplies,
  expandEffectiveAccess,
  emptyEffectiveAccess,
  effectiveHasRole,
  effectiveHasPermission,
  effectiveHasAnyPermission,
} from "../expandPermissions.ts";
import {
  ROUTE_ACCESS,
  canAccessRoute,
  evaluateAccessRule,
  filterRoutesByAccess,
  type AppRouteId,
} from "../routeAccess.ts";

function user(partial: Partial<AuthUser>): AuthUser {
  return { id: "u1", username: "tester", ...partial };
}

describe("expandRoles", () => {
  it("includes hierarchy for admin", () => {
    const roles = expandRoles(["admin"]);
    for (const r of ["admin", "operator", "analyst", "viewer"]) {
      assert.ok(roles.includes(r), `missing ${r}`);
    }
  });

  it("skipHierarchy keeps only listed role", () => {
    assert.deepEqual(expandRoles(["admin"], { skipHierarchy: true }), ["admin"]);
  });
});

describe("expandImplies", () => {
  it("delete implies write and read", () => {
    const perms = expandImplies(["documents:delete"]);
    assert.ok(perms.includes("documents:write"));
    assert.ok(perms.includes("documents:read"));
  });
});

describe("expandEffectiveAccess", () => {
  it("analyst gains viewer permissions", () => {
    const access = expandEffectiveAccess(user({ roles: ["analyst"] }));
    assert.equal(access.roleSet.has("viewer"), true);
    assert.equal(access.permissionSet.has("audit:read"), true);
    assert.equal(access.permissionSet.has("chat:use"), true);
  });

  it("superuser can anything", () => {
    const access = expandEffectiveAccess(user({ is_superuser: true }));
    assert.equal(effectiveHasPermission(access, "users:manage"), true);
  });

  it("direct write implies read", () => {
    const access = expandEffectiveAccess(
      user({ roles: [], permissions: ["documents:write"] })
    );
    assert.equal(access.permissionSet.has("documents:read"), true);
  });
});

describe("route access guards", () => {
  it("denies anonymous chat", () => {
    const res = evaluateAccessRule(null, ROUTE_ACCESS.chat);
    assert.equal(res.allowed, false);
    assert.equal(res.reason, "unauthenticated");
  });

  it("allows viewer chat and documents", () => {
    const u = user({ roles: ["viewer"] });
    assert.equal(canAccessRoute(u, "chat").allowed, true);
    assert.equal(canAccessRoute(u, "documents").allowed, true);
    assert.equal(canAccessRoute(u, "admin").allowed, false);
    assert.equal(canAccessRoute(u, "upload").allowed, false);
  });

  it("allows analyst security and audit", () => {
    const u = user({ roles: ["analyst"] });
    assert.equal(canAccessRoute(u, "security").allowed, true);
    assert.equal(canAccessRoute(u, "audit").allowed, true);
  });

  it("allows operator upload", () => {
    assert.equal(
      canAccessRoute(user({ roles: ["operator"] }), "upload").allowed,
      true
    );
  });

  it("permission-only grant opens admin", () => {
    assert.equal(
      canAccessRoute(user({ roles: [], permissions: ["users:manage"] }), "admin")
        .allowed,
      true
    );
  });

  it("superuser sees all routes in filter", () => {
    const nav = (Object.keys(ROUTE_ACCESS) as AppRouteId[]).map((id) => ({ id }));
    const visible = filterRoutesByAccess(nav, user({ is_superuser: true }));
    assert.equal(visible.length, nav.length);
  });

  it("viewer filter hides admin and upload", () => {
    const nav = (Object.keys(ROUTE_ACCESS) as AppRouteId[]).map((id) => ({ id }));
    const ids = filterRoutesByAccess(nav, user({ roles: ["viewer"] })).map((v) => v.id);
    assert.ok(ids.includes("dashboard"));
    assert.ok(ids.includes("chat"));
    assert.ok(!ids.includes("admin"));
    assert.ok(!ids.includes("upload"));
  });

  it("authedOnly dashboard with isAuthenticated and null user", () => {
    const res = canAccessRoute(null, "dashboard", ROUTE_ACCESS, {
      isAuthenticated: true,
    });
    assert.equal(res.allowed, true);
  });

  it("logged-out filter is empty", () => {
    const nav = (Object.keys(ROUTE_ACCESS) as AppRouteId[]).map((id) => ({ id }));
    const visible = filterRoutesByAccess(nav, null, ROUTE_ACCESS, {
      isAuthenticated: false,
    });
    assert.deepEqual(visible, []);
  });
});

describe("effective helpers", () => {
  it("empty access denies", () => {
    const empty = emptyEffectiveAccess();
    assert.equal(effectiveHasRole(empty, "viewer"), false);
    assert.equal(effectiveHasAnyPermission(empty, ["chat:use"]), false);
  });
});
