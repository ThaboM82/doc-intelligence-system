/**
 * Auth / session / RBAC types — enterprise production-ready.
 * Path: frontend/src/components/types/auth.ts
 *
 * Aligns with frontend/src/services/auth.ts and LoginPage flows.
 */

import type { EntityId, ISODateTime, PaginationParams, SortParams } from "./api";

// ---------------------------------------------------------------------------
// User & roles
// ---------------------------------------------------------------------------

export type AuthRole =
  | "admin"
  | "operator"
  | "analyst"
  | "viewer"
  | "service"
  | string;

export type AuthPermission =
  | "documents:read"
  | "documents:write"
  | "documents:delete"
  | "upload:create"
  | "chat:use"
  | "security:read"
  | "security:manage"
  | "audit:read"
  | "audit:export"
  | "analytics:read"
  | "settings:read"
  | "settings:write"
  | "users:manage"
  | "roles:manage"
  | "api_keys:manage"
  | string;

export interface AuthUser {
  id: EntityId;
  username: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  avatar_url?: string;
  roles?: AuthRole[];
  permissions?: AuthPermission[];
  is_active?: boolean;
  is_superuser?: boolean;
  mfa_enabled?: boolean;
  email_verified?: boolean;
  last_login_at?: ISODateTime;
  created_at?: ISODateTime;
  updated_at?: ISODateTime;
  org_id?: EntityId;
  org_name?: string;
  locale?: string;
  timezone?: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AuthUserSummary {
  id: EntityId;
  username: string;
  display_name?: string;
  email?: string;
  roles?: AuthRole[];
  is_active?: boolean;
  avatar_url?: string;
}

export interface AuthUserListQuery extends PaginationParams, SortParams {
  q?: string;
  role?: AuthRole;
  is_active?: boolean;
  org_id?: EntityId;
}

// ---------------------------------------------------------------------------
// Login / register / MFA
// ---------------------------------------------------------------------------

export type MfaMethod = "totp" | "recovery" | "email" | "sms" | "webauthn";

export interface LoginRequest {
  username: string;
  password: string;
  /** Optional org / tenant slug. */
  tenant?: string;
  remember_me?: boolean;
}

export interface LoginResponse {
  authenticated?: boolean;
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  csrf_token?: string;
  user?: AuthUser;
  message?: string;
  /** When true, client must complete MFA before session is active. */
  mfa_required?: boolean;
  mfa_token?: string;
  methods?: MfaMethod[];
}

export interface MfaVerifyRequest {
  mfa_token: string;
  code: string;
  method?: MfaMethod;
  remember_device?: boolean;
}

export interface MfaVerifyResponse extends LoginResponse {
  mfa_required?: false;
}

export interface MfaSetupStartResponse {
  secret?: string;
  otpauth_url?: string;
  qr_data_url?: string;
  methods?: MfaMethod[];
}

export interface MfaSetupConfirmRequest {
  code: string;
  method?: MfaMethod;
}

export interface MfaSetupConfirmResponse {
  enabled: boolean;
  recovery_codes?: string[];
  message?: string;
}

export interface MfaDisableRequest {
  password: string;
  code?: string;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
  first_name?: string;
  last_name?: string;
  invite_code?: string;
  tenant?: string;
  accept_terms?: boolean;
}

export interface RegisterResponse {
  user?: AuthUser;
  message?: string;
  requires_verification?: boolean;
  verification_sent?: boolean;
}

export interface PasswordResetRequest {
  email: string;
  tenant?: string;
}

export interface PasswordResetConfirm {
  token: string;
  password: string;
}

export interface ChangePasswordRequest {
  current_password: string;
new_password: string;
}

export interface EmailVerifyRequest {
  token: string;
}

export interface EmailVerifyResponse {
  verified: boolean;
  message?: string;
}

// ---------------------------------------------------------------------------
// Tokens & session
// ---------------------------------------------------------------------------

export interface TokenPair {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  csrf_token?: string;
  scope?: string;
}

export interface RefreshResponse {
  authenticated?: boolean;
  access_token?: string;
  expires_in?: number;
  csrf_token?: string;
  refresh_token?: string;
  user?: AuthUser;
}

export interface SessionInfo {
  authenticated: boolean;
  user?: AuthUser;
  expires_at?: ISODateTime;
  issued_at?: ISODateTime;
  session_id?: string;
  mfa_verified?: boolean;
  /** Effective permission set for guards. */
  permissions?: AuthPermission[];
  roles?: AuthRole[];
  tenant?: string;
}

export type AuthStatus =
  | "anonymous"
  | "authenticated"
  | "mfa_pending"
  | "expired"
  | "locked"
  | "refreshing";

export interface AuthTokens {
  accessToken: string | null;
  csrfToken: string | null;
  expiresAt?: number | null;
}

// ---------------------------------------------------------------------------
// Session list / devices (enterprise)
// ---------------------------------------------------------------------------

export interface AuthDevice {
  id: string;
  name?: string;
  user_agent?: string;
  ip?: string;
  last_seen_at?: ISODateTime;
  created_at?: ISODateTime;
  current?: boolean;
}

export interface AuthSessionRecord {
  id: string;
  user_id: EntityId;
  device?: AuthDevice;
  created_at?: ISODateTime;
  expires_at?: ISODateTime;
  last_active_at?: ISODateTime;
  revoked?: boolean;
}

export interface RevokeSessionRequest {
  session_id: string;
}

// ---------------------------------------------------------------------------
// Org / tenant
// ---------------------------------------------------------------------------

export interface AuthTenant {
  id: EntityId;
  slug: string;
  name: string;
  logo_url?: string;
  is_active?: boolean;
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

export type InviteStatus = "pending" | "accepted" | "expired" | "revoked";

export interface AuthInvite {
  id: string;
  email: string;
  roles?: AuthRole[];
  status: InviteStatus;
  invited_by?: EntityId;
  created_at?: ISODateTime;
  expires_at?: ISODateTime;
  accepted_at?: ISODateTime;
}

export interface CreateInviteRequest {
  email: string;
  roles?: AuthRole[];
  expires_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// API keys (service accounts)
// ---------------------------------------------------------------------------

export type ApiKeyStatus = "active" | "revoked" | "expired";

export interface AuthApiKey {
  id: string;
  name: string;
  prefix?: string;
  status: ApiKeyStatus;
  scopes?: AuthPermission[];
  created_at?: ISODateTime;
  expires_at?: ISODateTime;
  last_used_at?: ISODateTime;
  /** Only returned once on create. */
  secret?: string;
}

export interface CreateApiKeyRequest {
  name: string;
  scopes?: AuthPermission[];
  expires_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Password policy (settings bridge)
// ---------------------------------------------------------------------------

export interface PasswordPolicy {
  min_length?: number;
  require_uppercase?: boolean;
  require_lowercase?: boolean;
  require_digit?: boolean;
  require_special?: boolean;
  max_age_days?: number;
  prevent_reuse?: number;
}

// ---------------------------------------------------------------------------
// Guards / events / helpers
// ---------------------------------------------------------------------------

export interface AuthGuardContext {
  user: AuthUser | null;
  roles: AuthRole[];
  permissions: AuthPermission[];
  authenticated: boolean;
  status: AuthStatus;
  tenant?: string;
}

export type AuthEventType =
  | "login"
  | "logout"
  | "refresh"
  | "mfa_required"
  | "mfa_verified"
  | "session_expired"
  | "unauthorized"
  | "user_updated"
  | "tokens_cleared";

export interface AuthEvent {
  type: AuthEventType;
  user?: AuthUser | null;
  at: number;
  detail?: string;
}

export function hasRole(
  user: AuthUser | null | undefined,
  role: AuthRole | AuthRole[]
): boolean {
  if (!user?.roles?.length) return false;
  const need = Array.isArray(role) ? role : [role];
  return need.some((r) => user.roles!.includes(r));
}

export function hasAnyRole(
  user: AuthUser | null | undefined,
  roles: AuthRole[]
): boolean {
  return hasRole(user, roles);
}

export function hasAllRoles(
  user: AuthUser | null | undefined,
  roles: AuthRole[]
): boolean {
  if (!user?.roles?.length) return false;
  return roles.every((r) => user.roles!.includes(r));
}

export function hasPermission(
  user: AuthUser | null | undefined,
  permission: AuthPermission | AuthPermission[]
): boolean {
  if (!user) return false;
  if (user.is_superuser) return true;
  const perms = user.permissions ?? [];
  if (!perms.length) return false;
  const need = Array.isArray(permission) ? permission : [permission];
  return need.every((p) => perms.includes(p));
}

export function hasAnyPermission(
  user: AuthUser | null | undefined,
  permissions: AuthPermission[]
): boolean {
  if (!user) return false;
  if (user.is_superuser) return true;
  const perms = user.permissions ?? [];
  return permissions.some((p) => perms.includes(p));
}

export function displayName(user: AuthUser | null | undefined): string {
  if (!user) return "Guest";
  if (user.display_name) return user.display_name;
  const full = [user.first_name, user.last_name].filter(Boolean).join(" ");
  if (full) return full;
  return user.username || user.email || String(user.id);
}

export function isAuthenticated(
  session: SessionInfo | null | undefined
): boolean {
  return !!session?.authenticated && !!session.user;
}

export function normalizeRoles(user: AuthUser | null | undefined): AuthRole[] {
  return user?.roles?.length ? [...user.roles] : [];
}

export function normalizePermissions(
  user: AuthUser | null | undefined
): AuthPermission[] {
  return user?.permissions?.length ? [...user.permissions] : [];
}

export function initials(user: AuthUser | null | undefined): string {
  if (!user) return "?";
  const source =
    user.display_name ||
    [user.first_name, user.last_name].filter(Boolean).join(" ") ||
    user.username ||
    user.email ||
    "";
  const parts = source.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "?";
}