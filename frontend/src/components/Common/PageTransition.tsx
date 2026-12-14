/**
 * PageTransition — wraps route/section content with enter animation.
 * Path: frontend/src/components/Common/PageTransition.tsx
 */
import React, { useEffect, useState } from "react";

export interface PageTransitionProps {
  /** Change this when the logical page/section changes */
  transitionKey: string | number;
  children: React.ReactNode;
  className?: string;
  /** fade | slide (default slide = page-enter) */
  variant?: "fade" | "slide";
}

export function PageTransition({
  transitionKey,
  children,
  className = "",
  variant = "slide",
}: PageTransitionProps) {
  const [visible, setVisible] = useState(true);
  const [current, setCurrent] = useState(children);
  const [key, setKey] = useState(transitionKey);

  useEffect(() => {
    if (transitionKey === key) {
      setCurrent(children);
      return;
    }
    setVisible(false);
    const t = window.setTimeout(() => {
      setKey(transitionKey);
      setCurrent(children);
      setVisible(true);
    }, 120);
    return () => window.clearTimeout(t);
  }, [transitionKey, children, key]);

  const anim = variant === "fade" ? "page-fade" : "page-enter";

  return (
    <div
      className={`transition-ui ${visible ? anim : "opacity-0"} ${className}`}
      key={String(key)}
    >
      {current}
    </div>
  );
}

export default PageTransition;