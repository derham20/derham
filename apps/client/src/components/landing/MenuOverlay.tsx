import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRightIcon, XIcon } from "@phosphor-icons/react";
import { DerhamEmblem } from "./DerhamEmblem";
import { scrollToLandingTarget } from "./landing-utils";
import { useSignedIn } from "@/actions/hooks/use-signed-in";

const OVERLAY_LINKS = [
  { num: "00", label: "Home", target: "#hero" },
  { num: "01", label: "Manifesto", target: "#manifesto" },
  { num: "02", label: "The thread", target: "#journey" },
  { num: "03", label: "Features", target: "#features" },
  { num: "04", label: "Get started", target: "#get-started" },
] as const;

interface MenuOverlayProps {
  open: boolean;
  onClose: () => void;
}

/** Full-screen rounded Awake-style navigation overlay adapted to DESIGN.md. */
export function MenuOverlay({ open, onClose }: MenuOverlayProps) {
  const signedIn = useSignedIn();
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const handleNavigateSection = (target: string) => {
    onClose();
    window.setTimeout(() => scrollToLandingTarget(target), 120);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Main menu"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="fixed inset-0 z-50 bg-card/85 backdrop-blur-sm p-3 md:p-5 flex"
        >
          <motion.div
            initial={{ y: 20, scale: 0.985, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 12, scale: 0.99, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex-1 rounded-2xl bg-primary text-foreground overflow-hidden flex flex-col justify-between p-5 md:p-8 shadow-island"
          >
            {/* Decorative sweeping arc inspired by Awake's overlay */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1200 900"
              fill="none"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
              preserveAspectRatio="none"
            >
              <path
                d="M -80 860 C 120 420 520 120 1080 -60"
                stroke="currentColor"
                strokeWidth="56"
                strokeLinecap="round"
                className="text-card/45"
              />
              <circle
                cx="260"
                cy="620"
                r="170"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray="8 10"
                className="text-foreground/30"
              />
            </svg>

            {/* Top bar */}
            <div className="relative z-10 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => handleNavigateSection("#hero")}
                className="flex items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60 cursor-pointer"
              >
                <span className="size-9 rounded-xl bg-card flex items-center justify-center shadow-island">
                  <DerhamEmblem className="size-5" />
                </span>
                <span className="font-title font-extrabold text-xl tracking-tight">
                  derham.
                </span>
              </button>

              <div className="flex items-center gap-2.5">
                <Link
                  to={signedIn ? "/dashboard" : "/login"}
                  onClick={onClose}
                  className="hidden sm:inline-flex items-center h-10 px-5 rounded-full bg-card/40 hover:bg-card/70 text-sm font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                >
                  {signedIn ? "Open workspace" : "Sign in"}
                </Link>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-card hover:bg-background text-sm font-bold text-foreground shadow-island transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                >
                  <span>close.</span>
                  <XIcon className="size-4" weight="bold" />
                </button>
              </div>
            </div>

            {/* Numbered monumental links */}
            <nav
              aria-label="Full-screen navigation"
              className="relative z-10 my-auto flex flex-col items-end gap-2 md:gap-3 py-6"
            >
              {OVERLAY_LINKS.map((item, idx) => (
                <motion.button
                  key={item.num}
                  type="button"
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.4,
                    delay: 0.05 + idx * 0.04,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => handleNavigateSection(item.target)}
                  className="group flex items-baseline gap-4 md:gap-6 text-right cursor-pointer rounded-xl px-3 py-1 transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                >
                  <span className="font-mono text-xs md:text-sm font-semibold text-foreground/65 tabular-nums group-hover:text-foreground transition-colors">
                    {item.num}
                  </span>
                  <span className="font-title font-extrabold tracking-tight leading-none text-3xl sm:text-5xl md:text-6xl group-hover:-translate-x-2 transition-transform duration-300">
                    {item.label}
                  </span>
                </motion.button>
              ))}
            </nav>

            {/* Bottom platform routes */}
            <div className="relative z-10 border-t border-foreground/20 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs md:text-sm font-medium">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="text-foreground/70 uppercase tracking-wider text-xs font-semibold">
                  Platform
                </span>
                <Link
                  to="/dashboard"
                  onClick={onClose}
                  className="hover:underline underline-offset-4"
                >
                  Dashboard
                </Link>
                <Link
                  to="/contracts"
                  onClick={onClose}
                  className="hover:underline underline-offset-4"
                >
                  Contracts
                </Link>
                <Link
                  to="/policies"
                  onClick={onClose}
                  className="hover:underline underline-offset-4"
                >
                  Policies
                </Link>
                <Link
                  to="/ai-chat"
                  onClick={onClose}
                  className="hover:underline underline-offset-4"
                >
                  AI Chat
                </Link>
              </div>

              <Link
                to={signedIn ? "/dashboard" : "/register"}
                onClick={onClose}
                className="inline-flex items-center gap-2 self-start sm:self-auto rounded-full bg-foreground text-card px-5 h-10 font-semibold hover:bg-foreground/90 transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-card/70"
              >
                <span>{signedIn ? "Open workspace" : "Create account"}</span>
                <ArrowRightIcon className="size-4" weight="bold" />
              </Link>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
