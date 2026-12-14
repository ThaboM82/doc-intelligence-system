/**
 * App shell / navigation layout types — enterprise production-ready.
 * Path: frontend/src/components/types/layout.ts
 *
 * (Requested as layout.tsx under types/ — pure types live in .ts.)
 */

import type { ReactNode, CSSProperties } from "react";
import type { AuthPermission, AuthRole } from "./auth";
import type {
  NavBadge,
  Severity,
  ThemeMode,
  ResolvedTheme,
  UIDensity,
  AsyncStatus,
  UiError,
} from "./common";

// ---------------------------------------------------------------------------
// Tabs & navigation
// ---------------------------------------------------------------------------

export type AppTabId =
  | "dashboard"
  | "chat"
  | "documents"
  | "upload"
  | "security"
  | "audit"
  | "admin"
  | "settings"
  | string;

export interface AppTab {
  id: AppTabId;
  label: string;
  short?: string;
  description?: string;
  icon?: ReactNode;
  href?: string;
  badge?: NavBadge;
  /** Hide unless user has one of these roles. */
  roles?: AuthRole[];
  /** Hide unless user has all of these permissions. */
  permissions?: AuthPermission[];
  disabled?: boolean;
  /** Optional group for segmented tab bars. */
  group?: string;
  /** Hotkey hint shown in UI (e.g. "g d"). */
  hotkey?: string;
  order?: number;
  hidden?: boolean;
}

export interface NavItem {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
  icon?: ReactNode;
  children?: NavItem[];
  badge?: NavBadge;
  roles?: AuthRole[];
  permissions?: AuthPermission[];
  external?: boolean;
  dividerAfter?: boolean;
  disabled?: boolean;
  activeMatch?: "exact" | "prefix";
  /** Nested depth hint for renderers. */
  depth?: number;
  tooltip?: string;
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
  current?: boolean;
  icon?: ReactNode;
}

export type NavOrientation = "horizontal" | "vertical";

export interface NavFilterContext {
  roles?: AuthRole[];
  permissions?: AuthPermission[];
}

// ---------------------------------------------------------------------------
// Shell chrome
// ---------------------------------------------------------------------------

export type ShellDensity = UIDensity;

export type ShellSidebarMode = "expanded" | "collapsed" | "hidden" | "overlay";

export type ShellHeaderMode = "default" | "minimal" | "hidden";

export interface ShellLayoutProps {
  title?: string;
  subtitle?: string;
  tabs?: AppTab[];
  activeTab?: AppTabId;
  onTabChange?: (tab: AppTabId) => void;
  sidebar?: ReactNode;
  headerActions?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Force dark chrome (e.g. security / admin). */
  dark?: boolean;
  density?: ShellDensity;
  showMobileNav?: boolean;
  onMobileNavOpenChange?: (open: boolean) => void;
  sidebarMode?: ShellSidebarMode;
  onSidebarModeChange?: (mode: ShellSidebarMode) => void;
  headerMode?: ShellHeaderMode;
  className?: string;
  style?: CSSProperties;
}

export interface SidebarSection {
  id: string;
  title?: string;
  items: NavItem[];
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  roles?: AuthRole[];
  permissions?: AuthPermission[];
}

export interface SidebarState {
  mode: ShellSidebarMode;
  mobileOpen: boolean;
  collapsedSectionIds?: string[];
}

export interface HeaderAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  tone?: Severity;
  disabled?: boolean;
  loading?: boolean;
  tooltip?: string;
  /** Show only on md+ when true. */
  hideOnMobile?: boolean;
  roles?: AuthRole[];
  permissions?: AuthPermission[];
}

export interface ShellChromeState {
  sidebar: SidebarState;
  headerMode: ShellHeaderMode;
  density: ShellDensity;
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  activeTab: AppTabId;
  mobileNavOpen: boolean;
}

// ---------------------------------------------------------------------------
// Page chrome
// ---------------------------------------------------------------------------

export interface PageHeaderProps {
  title: string;
  description?: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
  icon?: ReactNode;
  sticky?: boolean;
  density?: ShellDensity;
  status?: AsyncStatus;
  error?: UiError | null;
}

export interface PageSectionProps {
  id?: string;
  title?: string;
  description?: string;
  actions?: ReactNode;
  children?: ReactNode;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  className?: string;
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export interface PageScaffoldProps {
  header?: PageHeaderProps;
  children?: ReactNode;
  sidebar?: ReactNode;
  maxWidth?: "sm" | "md" | "lg" | "xl" | "full";
  padding?: boolean;
  className?: string;
}

// ---------------------------------------------------------------------------
// Panels / split layouts
// ---------------------------------------------------------------------------

export type SplitDirection = "horizontal" | "vertical";

export interface SplitPaneConfig {
  id: string;
  size?: number | string;
  minSize?: number | string;
  maxSize?: number | string;
  collapsible?: boolean;
  collapsed?: boolean;
}

export interface SplitLayoutProps {
  direction?: SplitDirection;
  panes: SplitPaneConfig[];
  children: ReactNode[];
  onResize?: (sizes: Array<number | string>) => void;
  className?: string;
}

export interface DrawerProps {
  open: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: "left" | "right" | "top" | "bottom";
  title?: string;
  description?: string;
  children?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  dismissible?: boolean;
}

export interface ModalLayoutProps {
  open: boolean;
  onOpenChange?: (open: boolean) => void;
  title?: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  preventCloseOnOutsideClick?: boolean;
}

// ---------------------------------------------------------------------------
// Command palette / shortcuts
// ---------------------------------------------------------------------------

export interface CommandItem {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  keywords?: string[];
  shortcut?: string[];
  group?: string;
  onSelect?: () => void;
  href?: string;
  roles?: AuthRole[];
  permissions?: AuthPermission[];
  disabled?: boolean;
}

export interface CommandGroup {
  id: string;
  label: string;
  items: CommandItem[];
}

export interface CommandPaletteState {
  open: boolean;
  query: string;
  activeIndex: number;
}

// ---------------------------------------------------------------------------
// Viewport / responsive
// ---------------------------------------------------------------------------

export type Breakpoint = "sm" | "md" | "lg" | "xl" | "2xl";

export const BREAKPOINTS_PX: Record<Breakpoint, number> = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
};

export interface ViewportState {
  width: number;
  height: number;
  breakpoint: Breakpoint | "xs";
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
}

export function breakpointFromWidth(width: number): Breakpoint | "xs" {
  if (width >= BREAKPOINTS_PX["2xl"]) return "2xl";
  if (width >= BREAKPOINTS_PX.xl) return "xl";
  if (width >= BREAKPOINTS_PX.lg) return "lg";
  if (width >= BREAKPOINTS_PX.md) return "md";
  if (width >= BREAKPOINTS_PX.sm) return "sm";
  return "xs";
}

export function viewportFromSize(width: number, height: number): ViewportState {
  const breakpoint = breakpointFromWidth(width);
  return {
    width,
    height,
    breakpoint,
    isMobile: width < BREAKPOINTS_PX.md,
    isTablet: width >= BREAKPOINTS_PX.md && width < BREAKPOINTS_PX.lg,
    isDesktop: width >= BREAKPOINTS_PX.lg,
  };
}

// ---------------------------------------------------------------------------
// Access helpers
// ---------------------------------------------------------------------------

export function filterNavItems(
  items: NavItem[],
  ctx: NavFilterContext = {}
): NavItem[] {
  const roles = ctx.roles ?? [];
  const perms = ctx.permissions ?? [];

  return items
    .filter((item) => {
      if (item.roles?.length && !item.roles.some((r) => roles.includes(r))) {
        return false;
      }
      if (
        item.permissions?.length &&
        !item.permissions.every((p) => perms.includes(p))
      ) {
        return false;
      }
      return !item.disabled;
    })
    .map((item) => ({
      ...item,
      children: item.children
        ? filterNavItems(item.children, ctx)
        : undefined,
    }));
}

export function filterAppTabs(
  tabs: AppTab[],
  ctx: NavFilterContext = {}
): AppTab[] {
  const roles = ctx.roles ?? [];
  const perms = ctx.permissions ?? [];

  return tabs
    .filter((tab) => {
      if (tab.hidden) return false;
      if (tab.disabled) return false;
      if (tab.roles?.length && !tab.roles.some((r) => roles.includes(r))) {
        return false;
      }
      if (
        tab.permissions?.length &&
        !tab.permissions.every((p) => perms.includes(p))
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export function findTab(
  tabs: AppTab[],
  id: AppTabId | null | undefined
): AppTab | undefined {
  if (!id) return undefined;
  return tabs.find((t) => t.id === id);
}

// ---------------------------------------------------------------------------
// Default shell config
// ---------------------------------------------------------------------------

export const DEFAULT_SHELL_CHROME: ShellChromeState = {
  sidebar: {
    mode: "expanded",
    mobileOpen: false,
    collapsedSectionIds: [],
  },
  headerMode: "default",
  density: "comfortable",
  theme: "system",
  resolvedTheme: "light",
  activeTab: "dashboard",
  mobileNavOpen: false,
};

export function createShellChromeState(
  partial?: Partial<ShellChromeState>
): ShellChromeState {
  return {
    ...DEFAULT_SHELL_CHROME,
    ...partial,
    sidebar: {
      ...DEFAULT_SHELL_CHROME.sidebar,
      ...(partial?.sidebar ?? {}),
    },
  };
}