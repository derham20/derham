import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "@phosphor-icons/react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useSignedIn } from "@/actions/hooks/use-signed-in";

const NEEDS_ROW_ONE = [
  "analyze a contract",
  "check my policies",
  "co-edit with my team",
  "audit clause risks",
  "compare versions",
] as const;

const NEEDS_ROW_TWO = [
  "cite every finding",
  "move faster safely",
  "prepare for signing",
  "centralize records",
  "extract key terms",
] as const;

/**
 * Section 6 — Awake-style 2-step marquee configurator adapted to DESIGN.md
 * (bg-primary with dark foreground ink), routing directly to /register?email=…
 * with zero dead actions.
 */
export function CTA() {
  const navigate = useNavigate();
  const signedIn = useSignedIn();
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedNeed, setSelectedNeed] = useState<string>(NEEDS_ROW_ONE[0]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError("Enter a valid work email (e.g. you@company.com).");
      emailInputRef.current?.focus();
      return;
    }

    setEmailError(null);
    navigate({
      to: "/register",
      search: { email: trimmed },
    });
  };

  return (
    <section
      id="get-started"
      aria-label="Create your Derham workspace"
      className="relative rounded-2xl bg-primary text-foreground overflow-hidden px-5 py-12 md:px-10 md:py-16 shadow-island"
    >
      <div className="mx-auto max-w-[1320px] flex flex-col gap-8">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center rounded-full bg-card/85 px-3 py-1 text-xs font-semibold text-foreground shadow-island">
            Get started now
          </span>
          <span className="font-mono text-xs font-semibold text-foreground/75 tabular-nums">
            STEP 0{step} / 02
          </span>
        </div>

        <AnimatePresence mode="wait">
          {step === 1 ? (
            <motion.div
              key="step-1"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col gap-7"
            >
              <h2 className="font-title font-extrabold tracking-tight text-4xl sm:text-5xl md:text-6xl leading-none">
                I want to
              </h2>

              {/* Dual-track continuous pill marquee */}
              <div
                role="radiogroup"
                aria-label="Choose your primary workflow"
                className="derham-marquee-paused -mx-5 md:-mx-10 flex flex-col gap-3 overflow-hidden py-1"
              >
                {[NEEDS_ROW_ONE, NEEDS_ROW_TWO].map((row, rowIdx) => (
                  <div
                    key={rowIdx}
                    className={cn(
                      "flex w-max items-center gap-3 px-1.5",
                      rowIdx === 0 ? "derham-marquee-left" : "derham-marquee-right"
                    )}
                  >
                    {[...row, ...row].map((label, idx) => {
                      const active = selectedNeed === label;
                      return (
                        <button
                          key={`${label}-${idx}`}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setSelectedNeed(label)}
                          className={cn(
                            "inline-flex items-center gap-2 shrink-0 h-12 md:h-14 px-6 md:px-7 rounded-full text-base md:text-xl font-title font-bold transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/70",
                            active
                              ? "bg-foreground text-card shadow-island"
                              : "bg-card/80 hover:bg-card text-foreground border border-foreground/10"
                          )}
                        >
                          {active && <CheckIcon className="size-4" weight="bold" />}
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <p className="text-sm font-medium text-foreground/85">
                  Selected:{" "}
                  <span className="font-bold text-foreground">{selectedNeed}</span>
                </p>

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="group inline-flex items-center gap-2.5 h-12 px-7 rounded-full bg-foreground hover:bg-foreground/90 text-card text-sm md:text-base font-semibold shadow-island transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-card/80"
                >
                  <span>next</span>
                  <ArrowRightIcon
                    className="size-4 transition-transform group-hover:translate-x-1"
                    weight="bold"
                  />
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.form
              key="step-2"
              onSubmit={handleSubmit}
              noValidate
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-wrap items-center gap-3 md:gap-4">
                <span className="font-title font-extrabold tracking-tight text-3xl sm:text-5xl leading-none">
                  I want to
                </span>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-2 h-11 md:h-12 px-5 rounded-full bg-card hover:bg-background text-foreground font-title font-bold text-base md:text-xl shadow-island transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/70"
                >
                  <ArrowLeftIcon className="size-4" weight="bold" />
                  <span>{selectedNeed}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-4 flex flex-col gap-1.5">
                  <Label
                    htmlFor="cta-full-name"
                    className="text-xs font-semibold uppercase tracking-wider text-foreground/80 ps-3"
                  >
                    Your name
                  </Label>
                  <input
                    id="cta-full-name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="h-12 w-full rounded-full bg-card/90 border border-foreground/15 px-5 text-sm font-medium text-foreground placeholder:text-muted-foreground shadow-island focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/70"
                  />
                </div>

                <div className="md:col-span-5 flex flex-col gap-1.5">
                  <Label
                    htmlFor="cta-email"
                    className="text-xs font-semibold uppercase tracking-wider text-foreground/80 ps-3"
                  >
                    Work email
                  </Label>
                  <input
                    ref={emailInputRef}
                    id="cta-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailError) setEmailError(null);
                    }}
                    aria-invalid={Boolean(emailError)}
                    aria-describedby={emailError ? "cta-email-error" : undefined}
                    placeholder="you@company.com"
                    className="h-12 w-full rounded-full bg-card/90 border border-foreground/15 px-5 text-sm font-medium text-foreground placeholder:text-muted-foreground shadow-island focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/70"
                  />
                  {emailError && (
                    <p
                      id="cta-email-error"
                      className="text-xs font-semibold text-card bg-foreground rounded-full px-3 py-1 self-start mt-1"
                    >
                      {emailError}
                    </p>
                  )}
                </div>

                <div className="md:col-span-3 flex flex-col gap-1.5 md:pt-5">
                  <button
                    type="submit"
                    className="group inline-flex items-center justify-center gap-2 h-12 w-full px-6 rounded-full bg-foreground hover:bg-foreground/90 text-card text-sm font-semibold shadow-island transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-card/80"
                  >
                    <span>Create workspace</span>
                    <ArrowRightIcon
                      className="size-4 transition-transform group-hover:translate-x-1"
                      weight="bold"
                    />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs font-medium text-foreground/80">
                <span>
                  Takes you straight to account setup with your email pre-filled.
                </span>
                <Link
                  to={signedIn ? "/dashboard" : "/login"}
                  className="font-semibold text-foreground underline-offset-4 hover:underline"
                >
                  {signedIn ? "You're signed in: open your workspace →" : "Already have an account? Sign in →"}
                </Link>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

export default CTA;
