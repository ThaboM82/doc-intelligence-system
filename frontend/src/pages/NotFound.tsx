/**
 * NotFound — 404 page.
 * Path: frontend/src/components/pages/NotFound.tsx
 *
 * Features:
 * 1) Path display + copy
 * 2) Document search + suggested destinations
 * 3) Report issue + theme toggle + Esc to go back
 */
import React, { useEffect, useMemo, useState } from "react";
import {
  FileQuestion,
  Home,
  ArrowLeft,
  Search,
  FileText,
  LayoutDashboard,
  Settings,
  LifeBuoy,
  Compass,
  MessageSquare,
  UploadCloud,
  ShieldAlert,
  Copy,
  Check,
  ExternalLink,
  Keyboard,
  ScrollText,
} from "lucide-react";
import { ThemeToggle } from "../Common/ThemeToggle";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface NotFoundLink {
  label: string;
  description?: string;
  href?: string;
  onClick?: () => void;
  icon?: React.ReactNode;
}

export interface NotFoundProps {
  title?: string;
  description?: string;
  /** HTTP-style code shown above the title (default 404). */
  code?: string | number;
  homeHref?: string;
  onGoHome?: () => void;
  onGoBack?: () => void;
  /** Search handler (e.g. open global search). Defaults to /documents?q= */
  onSearch?: (query: string) => void;
  /** Custom quick links; defaults to common app destinations. */
  links?: NotFoundLink[];
  /** Support / contact URL. */
  supportHref?: string;
  /** Show ambient decorative background. */
  showDecor?: boolean;
  /** Show theme toggle (top-right). Feature 3. */
  showThemeToggle?: boolean;
  /** Path override (defaults to window.location.pathname + search). Feature 1. */
  path?: string;
  /** Report / feedback handler. Feature 3. */
  onReport?: (payload: { path: string; code: string | number }) => void;
  /** Report URL; path & code are appended as query params. */
  reportHref?: string;
  /** Extra class on the root. */
  className?: string;
}

// ---------------------------------------------------------------------------
// Defaults — suggested destinations (feature 2)
// ---------------------------------------------------------------------------

const DEFAULT_LINKS: NotFoundLink[] = [
  {
    label: "Dashboard",
    description: "Overview and metrics",
    href: "/?tab=dashboard",
    icon: <LayoutDashboard className="h-4 w-4 text-sky-500" />,
  },
  {
    label: "Documents",
    description: "Browse the library",
    href: "/?tab=documents",
    icon: <FileText className="h-4 w-4 text-sky-500" />,
  },
  {
    label: "Chat",
    description: "Ask your knowledge base",
    href: "/?tab=chat",
    icon: <MessageSquare className="h-4 w-4 text-sky-500" />,
  },
  {
    label: "Upload",
    description: "Ingest new files",
    href: "/?tab=upload",
    icon: <UploadCloud className="h-4 w-4 text-sky-500" />,
  },
  {
    label: "Security",
    description: "Threats & quarantine",
    href: "/?tab=security",
    icon: <ShieldAlert className="h-4 w-4 text-sky-500" />,
  },
  {
    label: "Audit",
    description: "Activity & compliance",
    href: "/?tab=audit",
    icon: <ScrollText className="h-4 w-4 text-sky-500" />,
  },
  {
    label: "Settings",
    description: "Workspace preferences",
    href: "/?tab=settings",
    icon: <Settings className="h-4 w-4 text-sky-500" />,
  },
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function NotFound({
  title = "Page not found",
  description = "The page you requested does not exist, was moved, or you do not have access.",
  code = 404,
  homeHref = "/",
  onGoHome,
  onGoBack,
  onSearch,
  links,
  supportHref,
  showDecor = true,
  showThemeToggle = true,
  path: pathProp,
  onReport,
  reportHref,
  className = "",
}: NotFoundProps) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [canGoBack, setCanGoBack] = useState(true);

  // --- Feature 1: requested path ---
  const path = useMemo(() => {
    if (pathProp) return pathProp;
    if (typeof window !== "undefined") {
      return window.location.pathname + window.location.search;
    }
    return "/";
  }, [pathProp]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setCanGoBack(window.history.length > 1);
    }
  }, []);

  // --- Feature 3: Esc → go back ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (onGoBack) onGoBack();
        else if (typeof window !== "undefined") window.history.back();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onGoBack]);

  const navLinks = useMemo(
    () => (links && links.length ? links : DEFAULT_LINKS),
    [links]
  );

  const goHome = () => {
    if (onGoHome) onGoHome();
    else if (typeof window !== "undefined") window.location.assign(homeHref);
  };

  const goBack = () => {
    if (onGoBack) onGoBack();
    else if (typeof window !== "undefined") window.history.back();
  };

  const openLink = (href?: string, onClick?: () => void) => {
    if (onClick) {
      onClick();
      return;
    }
    if (href && typeof window !== "undefined") {
      window.location.assign(href);
    }
  };

  // --- Feature 2: search ---
  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (onSearch) {
      onSearch(q);
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign(
        `/?tab=documents&q=${encodeURIComponent(q)}`
      );
    }
  };

  // --- Feature 1: copy path ---
  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  // --- Feature 3: report issue ---
  const report = () => {
    if (onReport) {
      onReport({ path, code });
      return;
    }
    if (reportHref && typeof window !== "undefined") {
      const url = reportHref.includes("?")
        ? `${reportHref}&path=${encodeURIComponent(path)}&code=${code}`
        : `${reportHref}?path=${encodeURIComponent(path)}&code=${code}`;
      window.location.assign(url);
      return;
    }
    // Fallback mailto when no handler/href provided
    if (typeof window !== "undefined") {
      const subject = encodeURIComponent(`Broken link (${code}): ${path}`);
      const body = encodeURIComponent(
        `I hit a ${code} on:\n\n${typeof window !== "undefined" ? window.location.href : path}\n\nPlease investigate.`
      );
      window.location.assign(
        `mailto:support@example.com?subject=${subject}&body=${body}`
      );
    }
  };

  return (
    <div
      className={`relative flex min-h-[70vh] flex-col items-center justify-center overflow-hidden px-4 py-16 text-center ${className}`}
    >
      {showDecor ? (
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          aria-hidden
        >
          <div className="absolute left-1/2 top-0 h-64 w-64 -translate-x-1/2 rounded-full bg-sky-500/10 blur-3xl dark:bg-sky-600/15" />
          <div className="absolute bottom-0 right-1/4 h-48 w-48 rounded-full bg-indigo-500/10 blur-3xl dark:bg-indigo-600/10" />
        </div>
      ) : null}

      {/* Feature 3: theme toggle */}
      {showThemeToggle ? (
        <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
          <ThemeToggle compact className="shadow-sm" />
        </div>
      ) : null}

      <div className="relative z-10 w-full max-w-2xl">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          <FileQuestion className="h-8 w-8" />
        </div>

        <p className="text-sm font-semibold uppercase tracking-widest text-slate-500">
          {code}
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          {title}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          {description}
        </p>

        {/* ========== Feature 1: path + copy ========== */}
        <div className="mx-auto mt-4 flex max-w-md items-center justify-center gap-2">
          <code
            className="truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
            title={path}
          >
            {path}
          </code>
          <button
            type="button"
            onClick={() => void copyPath()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Copy path"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={goBack}
            disabled={!canGoBack && !onGoBack}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Go back
          </button>
          <button
            type="button"
            onClick={goHome}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-sky-500/20 transition hover:bg-sky-500"
          >
            <Home className="h-4 w-4" />
            Home
          </button>
          {/* Feature 3: report — always shown */}
          <button
            type="button"
            onClick={report}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ExternalLink className="h-4 w-4" />
            Report issue
          </button>
        </div>

        {/* ========== Feature 2: search ========== */}
        <form
          onSubmit={submitSearch}
          className="mx-auto mt-8 flex max-w-md gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search documents…"
              aria-label="Search documents"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>
          <button
            type="submit"
            className="shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Search
          </button>
        </form>

        {/* ========== Feature 2: suggested destinations ========== */}
        <div className="mt-10">
          <div className="mb-3 flex items-center justify-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
            <Compass className="h-3.5 w-3.5" />
            Suggested destinations
          </div>
          <ul className="grid gap-2 text-left sm:grid-cols-2 lg:grid-cols-3">
            {navLinks.map((link) => (
              <li key={link.label}>
                <button
                  type="button"
                  onClick={() => openLink(link.href, link.onClick)}
                  className="flex w-full items-start gap-2.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-3 text-left transition hover:border-sky-300 hover:bg-sky-50/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-sky-700 dark:hover:bg-slate-900"
                >
                  <span className="mt-0.5 shrink-0">
                    {link.icon ?? (
                      <FileText className="h-4 w-4 text-sky-500" />
                    )}
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                      {link.label}
                    </span>
                    {link.description ? (
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {link.description}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Feature 3: keyboard hint + support */}
        <div className="mt-8 flex flex-col items-center gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Keyboard className="h-3.5 w-3.5" />
            Press{" "}
            <kbd className="rounded border border-slate-300 bg-slate-50 px-1 font-mono dark:border-slate-600 dark:bg-slate-900">
              Esc
            </kbd>{" "}
            to go back
          </span>
          {supportHref ? (
            <p>
              Need help?{" "}
              <a
                href={supportHref}
                className="font-medium text-sky-600 hover:text-sky-500 dark:text-sky-400 dark:hover:text-sky-300"
              >
                Contact support
              </a>
            </p>
          ) : (
            <p className="inline-flex items-center gap-1.5">
              <LifeBuoy className="h-3.5 w-3.5" />
              If this looks wrong, try Home or contact your administrator.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default NotFound;