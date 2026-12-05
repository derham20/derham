import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { ListIcon } from "@phosphor-icons/react";
import { DerhamEmblem } from "./DerhamEmblem";
import { MenuOverlay } from "./MenuOverlay";
import { scrollToLandingTarget } from "./landing-utils";
import { useSignedIn } from "@/actions/hooks/use-signed-in";

interface NavbarBrandProps {
  variant: "hero" | "sticky";
  onOpenMenu: () => void;
}

function NavbarBar({ variant, onOpenMenu }: NavbarBrandProps) {
  const isHero = variant === "hero";
  const signedIn = useSignedIn();

  return (
    <div
      className={
        isHero
          ? "flex items-center justify-between gap-4"
          : "mx-auto max-w-[1440px] rounded-full border bg-card/85 backdrop-blur-md shadow-island px-3.5 md:px-5 py-2 flex items-center justify-between gap-4"
      }
    >
      <button
        type="button"
        onClick={() => scrollToLandingTarget(0)}
        className="flex items-center gap-2.5 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/70"
      >
        <span
          className={
            isHero
              ? "size-9 rounded-xl bg-card flex items-center justify-center shadow-island"
              : "size-8 rounded-lg bg-background flex items-center justify-center border"
          }
        >
          <DerhamEmblem className="size-5" />
        </span>
        <span className="font-title font-extrabold text-lg md:text-xl tracking-tight text-foreground">
          derham.
        </span>
      </button>

      <div className="flex items-center gap-2">
        {signedIn ? (
          <Link
            to="/dashboard"
            className={
              isHero
                ? "inline-flex items-center h-9 px-4 rounded-full bg-card hover:bg-background text-sm font-semibold text-foreground shadow-island transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                : "inline-flex items-center h-9 px-4 rounded-full bg-muted hover:bg-accent text-sm font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
            }
          >
            Open workspace
          </Link>
        ) : (
          <>
            <Link
              to="/login"
              className={
                isHero
                  ? "hidden sm:inline-flex items-center h-9 px-4 rounded-full bg-card/30 hover:bg-card/55 text-sm font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                  : "hidden sm:inline-flex items-center h-9 px-4 rounded-full bg-muted hover:bg-accent text-sm font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
              }
            >
              Sign in
            </Link>

            <Link
              to="/register"
              className={
                isHero
                  ? "inline-flex items-center h-9 px-4 rounded-full bg-card hover:bg-background text-sm font-semibold text-foreground shadow-island transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                  : "inline-flex items-center h-9 px-4 rounded-full bg-muted hover:bg-accent text-sm font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
              }
            >
              Get started
            </Link>
          </>
        )}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          className={
            isHero
              ? "inline-flex items-center gap-2 h-9 px-4 rounded-full bg-foreground hover:bg-foreground/90 text-sm font-semibold text-card transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-card/70"
              : "inline-flex items-center gap-2 h-9 px-4 rounded-full bg-primary hover:bg-primary/90 text-sm font-semibold text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
          }
        >
          <span>menu.</span>
          <ListIcon className="size-4" weight="bold" />
        </button>
      </div>
    </div>
  );
}

/**
 * Dual navigation controller matching Awake's inline-hero + floating sticky pill
 * header + full-screen MenuOverlay.
 */
export function LandingStickyNav({
  menuOpen,
  onOpenMenu,
  onCloseMenu,
}: {
  menuOpen: boolean;
  onOpenMenu: () => void;
  onCloseMenu: () => void;
}) {
  const [showSticky, setShowSticky] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const heroEl = document.getElementById("hero");
      const threshold = heroEl ? heroEl.offsetHeight * 0.72 : 520;
      setShowSticky(window.scrollY > threshold);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <AnimatePresence>
        {showSticky && !menuOpen && (
          <motion.header
            initial={{ y: -24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="fixed top-0 inset-x-0 z-40 px-3 md:px-5 pt-3 pointer-events-none"
          >
            <div className="pointer-events-auto">
              <NavbarBar variant="sticky" onOpenMenu={onOpenMenu} />
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      <MenuOverlay open={menuOpen} onClose={onCloseMenu} />
    </>
  );
}

export function HeroInlineNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="relative z-20">
      <NavbarBar variant="hero" onOpenMenu={onOpenMenu} />
    </header>
  );
}
