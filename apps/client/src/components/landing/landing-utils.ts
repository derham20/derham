import { useEffect, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);

export type LandingThemePalette = {
  background: string;
  foreground: string;
  card: string;
  primary: string;
  secondary: string;
  muted: string;
  mutedForeground: string;
  border: string;
  amberInk: string;
  amberMark: string;
};

const FALLBACK_PALETTE: LandingThemePalette = {
  background: "#eff2f9",
  foreground: "#09090b",
  card: "#ffffff",
  primary: "#ff9500",
  secondary: "#ffb534",
  muted: "#f4f4f5",
  mutedForeground: "#827a68",
  border: "#eeeef1",
  amberInk: "#a65f00",
  amberMark: "#ffb54b",
};

let activeLenis: Lenis | null = null;

/**
 * Resolve a CSS color expression (including oklch/var tokens) into a standard
 * hex/rgb string that Three.js Color and 2D Canvas can safely parse.
 */
function resolveCssColor(cssExpr: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const probe = document.createElement("span");
  probe.style.color = cssExpr;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();

  if (!computed) return fallback;

  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return fallback;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = fallback;
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  const toHex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
}

/** Read Derham semantic CSS tokens for WebGL & Canvas rendering. */
export function getResolvedThemeColors(): LandingThemePalette {
  if (typeof window === "undefined") return FALLBACK_PALETTE;
  return {
    background: resolveCssColor("var(--background)", FALLBACK_PALETTE.background),
    foreground: resolveCssColor("var(--foreground)", FALLBACK_PALETTE.foreground),
    card: resolveCssColor("var(--card)", FALLBACK_PALETTE.card),
    primary: resolveCssColor("var(--primary)", FALLBACK_PALETTE.primary),
    secondary: resolveCssColor("var(--secondary)", FALLBACK_PALETTE.secondary),
    muted: resolveCssColor("var(--muted)", FALLBACK_PALETTE.muted),
    mutedForeground: resolveCssColor("var(--muted-foreground)", FALLBACK_PALETTE.mutedForeground),
    border: resolveCssColor("var(--border)", FALLBACK_PALETTE.border),
    amberInk: FALLBACK_PALETTE.amberInk,
    amberMark: FALLBACK_PALETTE.amberMark,
  };
}

/** Subscribe to the user's reduced-motion system preference. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

/** Sync Lenis smooth scroll with GSAP ScrollTrigger on the landing route. */
export function useLenisScroll(disabled: boolean) {
  useEffect(() => {
    if (disabled || typeof window === "undefined") {
      ScrollTrigger.refresh();
      return;
    }

    const lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    activeLenis = lenis;

    const onLenisScroll = () => ScrollTrigger.update();
    lenis.on("scroll", onLenisScroll);

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(onTick);
      lenis.off("scroll", onLenisScroll);
      lenis.destroy();
      if (activeLenis === lenis) activeLenis = null;
    };
  }, [disabled]);
}

/** Smoothly scroll to a section anchor or top of page using Lenis when active. */
export function scrollToLandingTarget(target: string | number) {
  if (typeof window === "undefined") return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (activeLenis && !reduced) {
    activeLenis.scrollTo(target, { offset: -12, duration: 1.1 });
    return;
  }

  if (typeof target === "number") {
    window.scrollTo({ top: target, behavior: reduced ? "auto" : "smooth" });
    return;
  }

  const el = document.querySelector(target);
  if (el) {
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }
}

/** Live HH:MM local time string for Hero/Footer metadata bars. */
export function useLiveTime(): string {
  const format = () =>
    new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());

  const [time, setTime] = useState(format);

  useEffect(() => {
    const id = window.setInterval(() => setTime(format()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  return time;
}
