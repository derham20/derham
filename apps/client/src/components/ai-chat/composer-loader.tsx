import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * BoardUI's composer loader (free `composer-loader`), trimmed to what the chat
 * uses and recoloured to Derham's amber → orange: a band of light orbiting
 * the pill's rim, with a soft bloom bleeding inward, while the agent works.
 *
 * It paints the pill surface itself and layers the light above it, so the
 * wrapped composer must stay transparent. `active` fades the light in and out.
 */

const SPEED_S = 4.5;
const ARC_DEG = 120;
const LINE_PX = 2.5;
const BLOOM_PX = 16;

export function ComposerLoader({
  children,
  active,
  className,
}: {
  children: ReactNode;
  active: boolean;
  className?: string;
}) {
  const gradientId = `composer-loader-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const clipRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ w: 640, h: 52 });

  useEffect(() => {
    const el = clipRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setBox({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const band = (ARC_DEG / 360) * 100;
  const rx = box.h / 2;
  // Pill perimeter, to convert px into the path's 0–100 units.
  const perimeter = Math.max(1, 2 * (box.w - box.h) + Math.PI * box.h);
  const pxUnits = (px: number) => (px * 100) / perimeter;

  // Each softer layer trails a little behind the crisp line's tip.
  const stroke = (width: number, blur: number, opacity: number, dashLen: number, backPx: number) => {
    const phase = dashLen - band + pxUnits(backPx);
    return (
      <rect
        x={0}
        y={0}
        width={box.w}
        height={box.h}
        rx={rx}
        pathLength={100}
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={`${dashLen} ${100 - dashLen}`}
        className="composer-loader-rect"
        // SVG blur, not a CSS filter: WebKit ignores CSS filters on SVG children.
        filter={`url(#${gradientId}-b${blur})`}
        style={{
          opacity,
          animation: `composer-loader-dash ${SPEED_S}s linear ${(phase * SPEED_S) / 100}s infinite`,
        }}
      />
    );
  };

  return (
    <div className={cn("relative", className)}>
      <span aria-hidden className="absolute inset-0 rounded-full border bg-card shadow-island" />

      <span
        ref={clipRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 overflow-hidden rounded-full transition-opacity duration-500",
          active ? "opacity-100" : "opacity-0",
        )}
      >
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${box.w} ${box.h}`}
          preserveAspectRatio="none"
          className="opacity-80"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" style={{ stopColor: "var(--secondary)" }} />
              <stop offset="50%" style={{ stopColor: "var(--primary)" }} />
              <stop offset="100%" style={{ stopColor: "var(--secondary)" }} />
            </linearGradient>
            {[14, 6, 1].map((blur) => (
              <filter key={blur} id={`${gradientId}-b${blur}`} x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation={blur === 1 ? 0.5 : blur} />
              </filter>
            ))}
          </defs>
          {stroke(BLOOM_PX * 2, 14, 0.3, band * 0.9, BLOOM_PX + 16)}
          {stroke(LINE_PX * 3.2, 6, 0.8, band * 0.95, 10)}
          {stroke(LINE_PX, 1, 1, band, 0)}
        </svg>
      </span>

      <div className="relative">{children}</div>
    </div>
  );
}
