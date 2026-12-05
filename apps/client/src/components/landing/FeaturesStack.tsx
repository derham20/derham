import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

gsap.registerPlugin(ScrollTrigger);

interface FeatureItem {
  num: string;
  title: string;
  description: string;
  cta: string;
  to: "/contracts/create/upload" | "/policies" | "/ai-chat" | "/dashboard";
  surfaceClass: string;
  sketchId: "ocr" | "risks" | "collab" | "seal";
}

const FEATURES: FeatureItem[] = [
  {
    num: "01",
    title: "Multilingual OCR & extraction",
    description:
      "Upload PDF or DOCX contracts in English, French, or Arabic. Derham isolates parties, key dates, financials, jurisdictions, and clauses automatically.",
    cta: "Upload a document",
    to: "/contracts/create/upload",
    surfaceClass: "bg-card text-foreground",
    sketchId: "ocr",
  },
  {
    num: "02",
    title: "Policy engine & risk map",
    description:
      "Evaluate every clause against your internal rulebook. Each finding shows severity, rationale, and the exact source citation in the document.",
    cta: "Explore policies",
    to: "/policies",
    surfaceClass: "bg-background text-foreground",
    sketchId: "risks",
  },
  {
    num: "03",
    title: "AI assistant & live co-editing",
    description:
      "Query contracts in natural language, regenerate high-risk clauses in one click, and edit simultaneously with your teammates in real time.",
    cta: "Open AI chat",
    to: "/ai-chat",
    surfaceClass: "bg-muted text-foreground",
    sketchId: "collab",
  },
  {
    num: "04",
    title: "Immutable hashes & audit trail",
    description:
      "Every version, comment, and approval is timestamped and anchored to its cryptographic hash for end-to-end verification before signing.",
    cta: "Open dashboard",
    to: "/dashboard",
    surfaceClass: "bg-card text-foreground",
    sketchId: "seal",
  },
];

/**
 * Multi-layered architectural Bezier/wireframe sketches inspired by Awake's
 * ScrollRibbon using pure Derham amber & charcoal tokens (zero red).
 */
function FeatureSketch({ kind }: { kind: FeatureItem["sketchId"] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 250"
      fill="none"
      className="w-full max-w-[330px] h-auto text-foreground/60 overflow-visible"
    >
      {/* Shared architectural CAD construction guides */}
      <g
        stroke="currentColor"
        strokeOpacity="0.18"
        strokeWidth="1"
        strokeDasharray="4 6"
      >
        <line data-sketch-guide x1="18" y1="125" x2="342" y2="125" />
        <line data-sketch-guide x1="180" y1="14" x2="180" y2="236" />
        <rect data-sketch-guide x="34" y="24" width="292" height="202" rx="14" />
      </g>

      {kind === "ocr" && (
        <g>
          <path
            data-sketch-fill
            d="M 52 38 H 178 L 204 64 V 208 H 52 Z"
            fill="currentColor"
            fillOpacity="0.045"
          />
          <rect
            data-sketch-fill
            x="256"
            y="104"
            width="64"
            height="38"
            rx="8"
            fill="var(--primary)"
            fillOpacity="0.16"
          />

          <path
            data-sketch-stroke
            d="M 52 38 H 178 L 204 64 V 208 H 52 Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            data-sketch-stroke
            d="M 178 38 V 64 H 204"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <line data-sketch-stroke x1="74" y1="88" x2="176" y2="88" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <line data-sketch-stroke x1="74" y1="112" x2="162" y2="112" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <line data-sketch-stroke x1="74" y1="136" x2="182" y2="136" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <line data-sketch-stroke x1="74" y1="160" x2="148" y2="160" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />

          {/* Amber Bezier extraction branches */}
          <path
            data-sketch-accent
            d="M 204 92 C 238 92, 234 56, 256 56"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            data-sketch-accent
            d="M 204 123 C 232 123, 232 123, 256 123"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            data-sketch-accent
            d="M 204 154 C 238 154, 234 190, 256 190"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinecap="round"
          />

          <rect data-sketch-stroke x="256" y="38" width="64" height="36" rx="8" stroke="currentColor" strokeWidth="1.6" />
          <rect data-sketch-accent x="256" y="104" width="64" height="38" rx="8" stroke="var(--primary)" strokeWidth="2" />
          <rect data-sketch-stroke x="256" y="172" width="64" height="36" rx="8" stroke="currentColor" strokeWidth="1.6" />

          {[
            [52, 38],
            [52, 208],
            [204, 208],
            [256, 123],
          ].map(([nx, ny], i) => (
            <rect
              key={i}
              data-sketch-node
              x={nx - 4.5}
              y={ny - 4.5}
              width="9"
              height="9"
              fill="var(--card)"
              stroke="var(--primary)"
              strokeWidth="1.8"
            />
          ))}
          <circle data-sketch-node cx="204" cy="92" r="4" fill="var(--card)" stroke="currentColor" strokeWidth="1.6" />
          <circle data-sketch-node cx="204" cy="154" r="4" fill="var(--card)" stroke="currentColor" strokeWidth="1.6" />
        </g>
      )}

      {kind === "risks" && (
        <g>
          <path
            data-sketch-fill
            d="M 64 58 H 196 V 190 H 64 Z M 136 125 a 74 74 0 1 0 148 0 a 74 74 0 1 0 -148 0"
            fillRule="evenodd"
            fill="currentColor"
            fillOpacity="0.055"
          />
          <circle
            data-sketch-fill
            cx="210"
            cy="125"
            r="38"
            fill="var(--primary)"
            fillOpacity="0.14"
          />

          <rect
            data-sketch-stroke
            x="64"
            y="58"
            width="132"
            height="132"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <circle
            data-sketch-stroke
            cx="210"
            cy="125"
            r="74"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <circle
            data-sketch-accent
            cx="210"
            cy="125"
            r="38"
            stroke="var(--primary)"
            strokeWidth="1.9"
            strokeDasharray="6 4"
          />
          <path
            data-sketch-accent
            d="M 96 176 C 148 156, 178 120, 266 74"
            stroke="var(--primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            data-sketch-stroke
            d="M 142 58 L 196 112"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.3"
          />

          <rect data-sketch-node x="60" y="54" width="8" height="8" fill="var(--card)" stroke="var(--primary)" strokeWidth="1.7" />
          <rect data-sketch-node x="192" y="186" width="8" height="8" fill="var(--card)" stroke="var(--primary)" strokeWidth="1.7" />
          <circle data-sketch-node cx="210" cy="51" r="4.5" fill="var(--card)" stroke="currentColor" strokeWidth="1.6" />
          <circle data-sketch-node cx="210" cy="199" r="4.5" fill="var(--card)" stroke="currentColor" strokeWidth="1.6" />
          <circle data-sketch-node cx="222" cy="100" r="6.5" fill="var(--primary)" stroke="currentColor" strokeWidth="1.8" />
        </g>
      )}

      {kind === "collab" && (
        <g>
          <rect
            data-sketch-fill
            x="66"
            y="42"
            width="228"
            height="86"
            rx="43"
            fill="currentColor"
            fillOpacity="0.05"
          />
          <rect
            data-sketch-stroke
            x="66"
            y="42"
            width="228"
            height="86"
            rx="43"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <line data-sketch-stroke x1="104" y1="74" x2="254" y2="74" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <line data-sketch-accent x1="104" y1="96" x2="216" y2="96" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" />

          <path
            data-sketch-accent
            d="M 96 196 C 122 152, 152 152, 168 128"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            data-sketch-stroke
            d="M 264 194 C 236 156, 208 154, 192 128"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />

          <path
            data-sketch-accent
            d="M 76 176 L 98 188 L 86 192 L 82 204 Z"
            stroke="var(--primary)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            data-sketch-stroke
            d="M 284 174 L 262 186 L 274 190 L 278 202 Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />

          <circle data-sketch-node cx="168" cy="128" r="4.5" fill="var(--card)" stroke="var(--primary)" strokeWidth="1.8" />
          <circle data-sketch-node cx="192" cy="128" r="4.5" fill="var(--card)" stroke="currentColor" strokeWidth="1.8" />
        </g>
      )}

      {kind === "seal" && (
        <g>
          <circle
            data-sketch-fill
            cx="180"
            cy="125"
            r="52"
            fill="var(--primary)"
            fillOpacity="0.16"
          />
          <circle
            data-sketch-stroke
            cx="180"
            cy="125"
            r="74"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <circle
            data-sketch-accent
            cx="180"
            cy="125"
            r="52"
            stroke="var(--primary)"
            strokeWidth="1.9"
            strokeDasharray="7 5"
          />
          <path
            data-sketch-stroke
            d="M 148 125 Q 180 125 180 93 Q 180 125 212 125 Q 180 125 180 157 Q 180 125 148 125 Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <line data-sketch-stroke x1="56" y1="125" x2="106" y2="125" stroke="currentColor" strokeWidth="1.6" />
          <line data-sketch-accent x1="254" y1="125" x2="304" y2="125" stroke="var(--primary)" strokeWidth="2" />

          <rect data-sketch-stroke x="38" y="116" width="18" height="18" rx="4" stroke="currentColor" strokeWidth="1.6" />
          <rect data-sketch-accent x="304" y="116" width="18" height="18" rx="4" stroke="var(--primary)" strokeWidth="1.8" />
          <circle data-sketch-node cx="180" cy="51" r="4.5" fill="var(--card)" stroke="var(--primary)" strokeWidth="1.8" />
          <circle data-sketch-node cx="180" cy="199" r="4.5" fill="var(--card)" stroke="var(--primary)" strokeWidth="1.8" />
        </g>
      )}
    </svg>
  );
}

/**
 * Prepare SVG geometry primitives inside a FeatureSketch container for
 * scroll-scrubbed stroke drawing (dashArray = length -> dashOffset = length).
 */
function prepareSketch(cardEl: HTMLElement) {
  const guides = Array.from(cardEl.querySelectorAll<SVGGeometryElement>("[data-sketch-guide]"));
  const strokes = Array.from(
    cardEl.querySelectorAll<SVGGeometryElement>("[data-sketch-stroke], [data-sketch-accent]")
  );
  const nodes = Array.from(cardEl.querySelectorAll<SVGElement>("[data-sketch-node]"));
  const fills = Array.from(cardEl.querySelectorAll<SVGElement>("[data-sketch-fill]"));

  const initDash = (el: SVGGeometryElement) => {
    const len = typeof el.getTotalLength === "function" ? el.getTotalLength() : 200;
    gsap.set(el, {
      strokeDasharray: len,
      strokeDashoffset: len,
    });
  };

  guides.forEach(initDash);
  strokes.forEach(initDash);
  gsap.set(nodes, { opacity: 0, scale: 0.55, transformOrigin: "center center" });
  gsap.set(fills, { opacity: 0 });

  return { guides, strokes, nodes, fills };
}

/** Append multi-stage ScrollRibbon drawing tweens onto a GSAP timeline. */
function animateSketchOnTimeline(
  tl: gsap.core.Timeline,
  parts: ReturnType<typeof prepareSketch>,
  atTime: number,
  span: number
) {
  if (parts.guides.length > 0) {
    tl.to(
      parts.guides,
      {
        strokeDashoffset: 0,
        duration: span * 0.45,
        stagger: span * 0.05,
        ease: "power1.out",
      },
      atTime
    );
  }

  if (parts.strokes.length > 0) {
    tl.to(
      parts.strokes,
      {
        strokeDashoffset: 0,
        duration: span * 0.65,
        stagger: span * 0.04,
        ease: "power2.out",
      },
      atTime + span * 0.14
    );
  }

  if (parts.fills.length > 0) {
    tl.to(
      parts.fills,
      {
        opacity: 1,
        duration: span * 0.35,
        ease: "power1.out",
      },
      atTime + span * 0.55
    );
  }

  if (parts.nodes.length > 0) {
    tl.to(
      parts.nodes,
      {
        opacity: 1,
        scale: 1,
        duration: span * 0.3,
        stagger: span * 0.03,
        ease: "back.out(1.6)",
      },
      atTime + span * 0.62
    );
  }
}

interface FeaturesStackProps {
  reducedMotion: boolean;
}

/**
 * Section 5 — Pinned Perspective Feature Deck with scroll-drawn SVG sketches:
 * High-contrast bg-foreground frame pinning 4 sequentially stacked cards where
 * each card's architectural sketch draws itself stroke-by-stroke on scroll.
 */
export function FeaturesStack({ reducedMotion }: FeaturesStackProps) {
  const outerRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [activeCard, setActiveCard] = useState(0);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const stackedMode = !reducedMotion && isDesktop;

  useEffect(() => {
    const outer = outerRef.current;
    const stage = stageRef.current;
    const cards = cardRefs.current.filter(Boolean) as HTMLDivElement[];
    if (!outer || !stage || cards.length < 2) return;

    if (reducedMotion) {
      cards.forEach((card) => {
        gsap.set(card, { clearProps: "all" });
        const els = card.querySelectorAll(
          "[data-sketch-guide], [data-sketch-stroke], [data-sketch-accent], [data-sketch-node], [data-sketch-fill]"
        );
        gsap.set(els, { clearProps: "all" });
      });
      return;
    }

    if (!stackedMode) {
      const ctx = gsap.context(() => {
        cards.forEach((card) => {
          gsap.set(card, { clearProps: "all" });
          const parts = prepareSketch(card);
          const cardTl = gsap.timeline({
            scrollTrigger: {
              trigger: card,
              start: "top 82%",
              end: "top 35%",
              scrub: 0.45,
            },
          });
          animateSketchOnTimeline(cardTl, parts, 0, 1);
        });
      }, outer);

      return () => ctx.revert();
    }

    const restRotations = [-1.0, 1.0, -0.6, 0.35];

    cards.forEach((card, i) => {
      if (i === 0) {
        gsap.set(card, {
          yPercent: 0,
          y: 0,
          scale: 1,
          rotate: restRotations[0],
          opacity: 1,
        });
      } else {
        gsap.set(card, {
          yPercent: 120,
          y: 0,
          scale: 1,
          rotate: restRotations[i] + 2.5,
          opacity: 1,
        });
      }
    });

    const ctx = gsap.context(() => {
      const preparedSketches = cards.map((c) => prepareSketch(c));

      const entryTl = gsap.timeline({
        scrollTrigger: {
          trigger: outer,
          start: "top 82%",
          end: "top 80px",
          scrub: 0.45,
        },
      });
      animateSketchOnTimeline(entryTl, preparedSketches[0], 0, 1);

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: outer,
          start: "top 80px",
          end: () => `+=${Math.round(window.innerHeight * 2.3)}`,
          pin: stage,
          scrub: 0.75,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            const idx = Math.min(
              FEATURES.length - 1,
              Math.floor(self.progress * FEATURES.length * 0.999)
            );
            setActiveCard(idx);
          },
        },
      });

      for (let i = 1; i < cards.length; i++) {
        const incoming = cards[i];
        const stepPos = (i - 1) * 1.0;

        for (let prev = 0; prev < i; prev++) {
          const depth = i - prev;
          tl.to(
            cards[prev],
            {
              scale: Math.max(0.91, 1 - depth * 0.028),
              y: -depth * 14,
              duration: 0.72,
              ease: "none",
            },
            stepPos
          );
        }

        tl.to(
          incoming,
          {
            yPercent: 0,
            y: 0,
            rotate: restRotations[i],
            scale: 1,
            duration: 0.72,
            ease: "none",
          },
          stepPos
        );

        animateSketchOnTimeline(tl, preparedSketches[i], stepPos + 0.25, 0.75);
      }
    }, outer);

    return () => ctx.revert();
  }, [stackedMode, reducedMotion]);

  return (
    <section
      id="features"
      ref={outerRef}
      aria-label="Core features"
      className="relative"
    >
      <div
        ref={stageRef}
        className={cn(
          "relative rounded-2xl bg-foreground text-card overflow-hidden p-5 md:p-10 shadow-island flex flex-col",
          !stackedMode
            ? "gap-8 py-10"
            : "h-[min(780px,calc(100dvh-6.2rem))] min-h-[580px] justify-between"
        )}
      >
        {/* Top bar */}
        <div className="relative z-10 mx-auto w-full max-w-[1320px] flex flex-col sm:flex-row sm:items-end justify-between gap-4 shrink-0">
          <div>
            <span className="inline-flex items-center rounded-full bg-card/10 px-3 py-1 text-xs font-semibold text-card/85 mb-3">
              Complete platform
            </span>
            <h2 className="font-title font-extrabold tracking-tight text-card text-4xl sm:text-5xl md:text-6xl leading-none">
              Features
            </h2>
          </div>

          {stackedMode && (
            <div className="font-mono text-xs md:text-sm text-card/75 tabular-nums flex items-center gap-2">
              <span className="text-secondary font-bold">
                {String(activeCard + 1).padStart(2, "0")}
              </span>
              <span>/</span>
              <span>{String(FEATURES.length).padStart(2, "0")}</span>
            </div>
          )}
        </div>

        {/* Stacked perspective deck stage — clipped cleanly above footer hint */}
        <div
          className={cn(
            "relative mx-auto w-full max-w-5xl",
            !stackedMode
              ? "flex flex-col gap-5"
              : "flex-1 min-h-0 pt-11 pb-2 overflow-hidden"
          )}
        >
          <div
            className={cn(
              "relative w-full",
              stackedMode ? "h-full max-h-[430px] mx-auto" : "flex flex-col gap-5"
            )}
          >
            {FEATURES.map((feature, idx) => (
              <div
                key={feature.num}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                style={stackedMode ? { zIndex: idx + 1 } : undefined}
                className={cn(
                  "w-full rounded-2xl border shadow-island p-6 md:p-9 grid grid-cols-1 md:grid-cols-12 gap-6 items-center isolate",
                  feature.surfaceClass,
                  stackedMode && "absolute inset-0 h-full overflow-hidden"
                )}
              >
                <div className="md:col-span-7 flex flex-col gap-3 md:gap-4">
                  <span className="inline-flex items-center self-start rounded-full bg-secondary/25 px-3 py-0.5 font-title font-extrabold text-xl md:text-2xl text-foreground tabular-nums">
                    {feature.num}
                  </span>

                  <h3 className="font-title font-extrabold text-2xl sm:text-3xl md:text-4xl tracking-tight text-foreground text-balance">
                    {feature.title}
                  </h3>

                  <p className="text-sm md:text-base text-muted-foreground leading-relaxed max-w-xl text-pretty">
                    {feature.description}
                  </p>

                  <div className="pt-1 md:pt-2">
                    <Link
                      to={feature.to}
                      className="group inline-flex items-center gap-2 h-11 px-6 rounded-full bg-foreground text-card text-sm font-semibold shadow-island hover:bg-foreground/90 transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
                    >
                      <span>{feature.cta}</span>
                      <ArrowRightIcon
                        className="size-4 transition-transform group-hover:translate-x-1"
                        weight="bold"
                      />
                    </Link>
                  </div>
                </div>

                <div className="md:col-span-5 flex items-center justify-center md:justify-end">
                  <FeatureSketch kind={feature.sketchId} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {stackedMode && (
          <div className="relative z-10 mx-auto w-full max-w-[1320px] shrink-0 flex items-center justify-between text-xs text-card/65">
            <span>Scroll to stack modules</span>
            <span className="font-mono">01 — 04</span>
          </div>
        )}
      </div>
    </section>
  );
}

export default FeaturesStack;
