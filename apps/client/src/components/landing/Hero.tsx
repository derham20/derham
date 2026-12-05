import { Link } from "@tanstack/react-router";
import { motion } from "motion/react";
import { ArrowDownRightIcon, ArrowRightIcon } from "@phosphor-icons/react";
import { HeroInlineNav } from "./Navbar";
import { HeroEmblems } from "./HeroEmblems";
import { scrollToLandingTarget, useLiveTime } from "./landing-utils";
import { useSignedIn } from "@/actions/hooks/use-signed-in";
import { fadeUp, stagger } from "./motion-variants";

interface HeroProps {
  onOpenMenu: () => void;
  reducedMotion: boolean;
}

/**
 * Awake-inspired full-bleed rounded Hero card adapted to Derham's DESIGN.md
 * (bg-primary with dark foreground ink + 3D extruded Derham rosette emblems).
 */
export function Hero({ onOpenMenu, reducedMotion }: HeroProps) {
  const localTime = useLiveTime();
  const signedIn = useSignedIn();

  return (
    <section
      id="hero"
      className="relative rounded-2xl bg-primary text-foreground min-h-[calc(100dvh-1.5rem)] md:min-h-[calc(100dvh-2.5rem)] overflow-hidden flex flex-col justify-between p-5 md:p-8 shadow-island"
    >
      {/* 3D WebGL Derham rosette emblems playground */}
      <HeroEmblems reducedMotion={reducedMotion} />

      {/* Top inline header */}
      <HeroInlineNav onOpenMenu={onOpenMenu} />

      {/* Split monumental display headline & studio intro */}
      <motion.div
        initial="hidden"
        animate="visible"
        variants={stagger}
        className="relative z-10 mt-8 mb-auto pb-32 md:pb-44 flex flex-col gap-6 md:gap-8"
      >
        <div className="flex flex-col gap-6 md:gap-4">
          <h1 className="font-title font-extrabold tracking-tight leading-[0.98] lg:leading-[0.95] text-[clamp(2.4rem,6.4vw,5.8rem)] text-balance select-none">
            <motion.span
              variants={fadeUp}
              className="block lg:flex lg:items-baseline lg:justify-between lg:gap-x-4"
            >
              <span>Read </span>
              <span className="lg:text-right">every</span>
            </motion.span>
            <motion.span
              variants={fadeUp}
              className="block lg:flex lg:items-baseline lg:justify-between lg:gap-x-4"
            >
              <span>contract </span>
              <span className="lg:text-right">before</span>
            </motion.span>
            <motion.span variants={fadeUp} className="block pt-1">
              signing.
            </motion.span>
          </h1>

          <motion.div
            variants={fadeUp}
            className="lg:ms-auto lg:w-1/2 lg:ps-8 pt-2 flex flex-col gap-5 font-sans text-base md:text-lg font-medium tracking-normal leading-relaxed text-foreground/95 max-w-xl"
          >
            <p className="text-pretty">
              Derham extracts every clause, checks it against your internal
              policies, and cites what it found — from upload to a signed
              decision.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to={signedIn ? "/dashboard" : "/register"}
                className="group inline-flex items-center gap-2 h-11 px-6 rounded-full bg-foreground text-card text-sm font-semibold shadow-island hover:bg-foreground/90 transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-card/80"
              >
                <span>{signedIn ? "Open your workspace" : "Get started free"}</span>
                <ArrowRightIcon
                  className="size-4 transition-transform group-hover:translate-x-1"
                  weight="bold"
                />
              </Link>

              <button
                type="button"
                onClick={() => scrollToLandingTarget("#manifesto")}
                className="inline-flex items-center gap-2 h-11 px-5 rounded-full bg-card/90 hover:bg-card text-foreground text-sm font-semibold shadow-island transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
              >
                <span>Explore</span>
                <ArrowDownRightIcon className="size-4" weight="bold" />
              </button>
            </div>
          </motion.div>
        </div>
      </motion.div>

      {/* Bottom hairline metadata bar — isolated on high-legibility backdrop */}
      <div className="relative z-20 rounded-xl bg-primary/90 backdrop-blur-xs border-t border-foreground/20 pt-4 pb-1 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-semibold tracking-wider uppercase">
        <div className="flex items-center gap-3 text-foreground tabular-nums">
          <span>DERHAM · CONTRACT INTELLIGENCE</span>
          <span aria-hidden="true" className="opacity-45">
            /
          </span>
          <span>{localTime}</span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-foreground">
          <Link
            to="/dashboard"
            className="hover:underline underline-offset-4 transition-colors"
          >
            Open workspace
          </Link>
          {!signedIn && (
            <>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <Link
                to="/login"
                className="hover:underline underline-offset-4 transition-colors"
              >
                Sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export default Hero;
