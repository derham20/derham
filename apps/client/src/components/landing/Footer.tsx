import { Link } from "@tanstack/react-router";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { DerhamEmblem } from "./DerhamEmblem";
import { scrollToLandingTarget, useLiveTime } from "./landing-utils";
import { useSignedIn } from "@/actions/hooks/use-signed-in";

/**
 * Section 7 — Awake-inspired dark rounded Footer adapted to DESIGN.md
 * with real platform routes, section anchors, live clock, and scroll-to-top.
 */
export function Footer() {
  const localTime = useLiveTime();
  const signedIn = useSignedIn();

  return (
    <footer className="rounded-2xl bg-foreground text-card px-5 py-10 md:px-10 md:py-14 shadow-island">
      <div className="mx-auto max-w-[1320px] flex flex-col gap-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 pb-10 border-b border-card/15">
          {/* Brand block */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <span className="size-10 rounded-xl bg-card/10 flex items-center justify-center">
                <DerhamEmblem className="size-6" />
              </span>
              <span className="font-title font-extrabold text-3xl md:text-4xl tracking-tight text-card">
                derham.
              </span>
            </div>
            <p className="text-sm text-card/70 leading-relaxed max-w-sm text-pretty">
              Contract intelligence that stays clear, cited, and collaborative —
              from raw upload to a signed decision.
            </p>
          </div>

          {/* 3 structured columns matching Awake footer */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-8 text-sm">
            <div className="flex flex-col gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-card/55">
                Explore
              </span>
              <button
                type="button"
                onClick={() => scrollToLandingTarget("#hero")}
                className="text-left text-card/85 hover:text-secondary transition-colors cursor-pointer"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => scrollToLandingTarget("#manifesto")}
                className="text-left text-card/85 hover:text-secondary transition-colors cursor-pointer"
              >
                Manifesto
              </button>
              <button
                type="button"
                onClick={() => scrollToLandingTarget("#journey")}
                className="text-left text-card/85 hover:text-secondary transition-colors cursor-pointer"
              >
                The thread
              </button>
              <button
                type="button"
                onClick={() => scrollToLandingTarget("#features")}
                className="text-left text-card/85 hover:text-secondary transition-colors cursor-pointer"
              >
                Features
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-card/55">
                Platform
              </span>
              <Link
                to="/dashboard"
                className="text-card/85 hover:text-secondary transition-colors"
              >
                Dashboard
              </Link>
              <Link
                to="/contracts"
                className="text-card/85 hover:text-secondary transition-colors"
              >
                Contracts
              </Link>
              <Link
                to="/policies"
                className="text-card/85 hover:text-secondary transition-colors"
              >
                Policies
              </Link>
              <Link
                to="/ai-chat"
                className="text-card/85 hover:text-secondary transition-colors"
              >
                AI Chat
              </Link>
            </div>

            <div className="flex flex-col gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-card/55">
                Access
              </span>
              {signedIn ? (
                <Link
                  to="/dashboard"
                  className="text-card/85 hover:text-secondary transition-colors"
                >
                  Open workspace
                </Link>
              ) : (
                <>
                  <Link
                    to="/register"
                    className="text-card/85 hover:text-secondary transition-colors"
                  >
                    Create account
                  </Link>
                  <Link
                    to="/login"
                    className="text-card/85 hover:text-secondary transition-colors"
                  >
                    Sign in
                  </Link>
                </>
              )}
              <div className="pt-2 flex flex-col gap-0.5 text-xs text-card/55 tabular-nums">
                <span>Local time</span>
                <span className="text-card/85 font-semibold">{localTime}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom utility bar */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-card/60">
          <p>© 2026 Derham · Contract intelligence</p>

          <button
            type="button"
            onClick={() => scrollToLandingTarget(0)}
            className="inline-flex items-center gap-2 rounded-full bg-card/10 hover:bg-card/20 px-4 h-9 text-xs font-semibold text-card transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-secondary/70"
          >
            <span>Back to top</span>
            <ArrowUpIcon className="size-3.5" weight="bold" />
          </button>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
