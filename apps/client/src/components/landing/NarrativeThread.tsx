import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRightIcon } from "@phosphor-icons/react";
import { GooeyThumb, type ChapterArtworkKind } from "./GooeyThumb";

gsap.registerPlugin(ScrollTrigger);

interface NarrativeChapter {
  code: string;
  title: string;
  discipline: string;
  summary: string;
  kind: ChapterArtworkKind;
  to: "/contracts/create/upload" | "/policies" | "/ai-chat" | "/contracts";
  cta: string;
}

const CHAPTERS: NarrativeChapter[] = [
  {
    code: "Chapter 01",
    title: "The intake",
    discipline: "Upload & Extraction",
    summary:
      "A PDF or DOCX lands on your desk. Derham extracts the text, detects languages, and structures every clause in seconds.",
    kind: "upload",
    to: "/contracts/create/upload",
    cta: "Upload a contract",
  },
  {
    code: "Chapter 02",
    title: "The review",
    discipline: "Policies & Risks",
    summary:
      "The thread checks every clause against your internal rulebook, surfacing key gaps with exact document citations.",
    kind: "rules",
    to: "/policies",
    cta: "Explore policies",
  },
  {
    code: "Chapter 03",
    title: "The decision",
    discipline: "AI & Co-editing",
    summary:
      "Your teams ask questions in plain language, collaborate on the same live draft, and rewrite flagged clauses without losing history.",
    kind: "decision",
    to: "/ai-chat",
    cta: "Open AI chat",
  },
  {
    code: "Chapter 04",
    title: "The seal",
    discipline: "Audit & Approval",
    summary:
      "Once approved, the contract receives an immutable cryptographic hash and joins a verifiable audit trail before signing.",
    kind: "seal",
    to: "/contracts",
    cta: "Browse contracts",
  },
];

// Continuous S-curve weaving strictly below the header across Chapters 01 -> 04
const THREAD_PATH_D =
  "M 210 385 C 470 360, 820 400, 960 515 C 1110 645, 440 790, 230 970 C 80 1130, 740 1270, 960 1465 C 1060 1555, 1020 1620, 980 1660";

interface NarrativeThreadProps {
  reducedMotion: boolean;
}

/**
 * Section 3 — "The Golden Thread":
 * 2-column staggered showcase matching Awake's CaseGrid, using a continuous
 * scroll-drawn warm amber SVG thread to narrate a contract's journey.
 */
export function NarrativeThread({ reducedMotion }: NarrativeThreadProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const progressPathRef = useRef<SVGPathElement>(null);
  const beadRef = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const progressPath = progressPathRef.current;
    const bead = beadRef.current;
    if (!section || !progressPath) return;

    const totalLen = progressPath.getTotalLength();

    if (reducedMotion) {
      progressPath.style.strokeDasharray = `${totalLen}`;
      progressPath.style.strokeDashoffset = "0";
      if (bead) {
        const endPt = progressPath.getPointAtLength(totalLen);
        bead.setAttribute("cx", `${endPt.x}`);
        bead.setAttribute("cy", `${endPt.y}`);
      }
      return;
    }

    progressPath.style.strokeDasharray = `${totalLen}`;
    progressPath.style.strokeDashoffset = `${totalLen}`;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: section,
        start: "top 68%",
        end: "bottom 75%",
        scrub: 0.45,
        onUpdate: (self) => {
          const p = self.progress;
          const drawn = totalLen * p;
          progressPath.style.strokeDashoffset = `${totalLen - drawn}`;
          if (bead) {
            const pt = progressPath.getPointAtLength(drawn);
            bead.setAttribute("cx", `${pt.x}`);
            bead.setAttribute("cy", `${pt.y}`);
          }
        },
      });
    }, section);

    return () => ctx.revert();
  }, [reducedMotion]);

  return (
    <section
      id="journey"
      ref={sectionRef}
      className="relative rounded-2xl bg-card border shadow-island overflow-hidden px-5 py-12 md:px-10 md:py-20"
    >
      {/* Continuous amber SVG ribbon spanning behind all 4 chapters on desktop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 1700"
        preserveAspectRatio="none"
        className="pointer-events-none hidden md:block absolute inset-0 h-full w-full z-0"
      >
        <path
          d={THREAD_PATH_D}
          fill="none"
          stroke="var(--secondary)"
          strokeOpacity="0.24"
          strokeWidth="42"
          strokeLinecap="round"
        />
        <path
          ref={progressPathRef}
          d={THREAD_PATH_D}
          fill="none"
          stroke="var(--primary)"
          strokeOpacity="0.92"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle
          ref={beadRef}
          cx="210"
          cy="385"
          r="9"
          fill="var(--primary)"
          stroke="currentColor"
          strokeWidth="2.5"
          className="text-foreground"
        />
      </svg>

      {/* Header */}
      <div className="relative z-10 mx-auto max-w-[1320px] mb-12 md:mb-16 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="flex flex-col gap-3 max-w-2xl">
          <span className="inline-flex items-center self-start rounded-full bg-secondary/25 px-3 py-1 text-xs font-semibold text-foreground">
            01 → 04 · The golden thread
          </span>
          <h2 className="font-title font-extrabold tracking-tight text-foreground text-4xl sm:text-5xl md:text-6xl leading-none text-balance">
            The story of every contract.
          </h2>
        </div>
        <p className="max-w-md text-sm md:text-base text-muted-foreground leading-relaxed text-pretty">
          Follow a single document&apos;s path inside Derham: from raw upload to
          final approval, every step stays clear and cited.
        </p>
      </div>

      {/* 2-Column staggered grid */}
      <div className="relative z-10 mx-auto max-w-[1320px] grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-x-14 md:gap-y-16 items-start">
        {CHAPTERS.map((chapter, idx) => (
          <div
            key={chapter.code}
            className={idx % 2 === 1 ? "md:mt-24" : undefined}
          >
            <Link
              to={chapter.to}
              className="group block rounded-2xl border bg-card/95 backdrop-blur-xs p-4 md:p-5 shadow-island transition-colors duration-300 hover:border-primary/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/60"
            >
              <GooeyThumb
                kind={chapter.kind}
                chapterCode={chapter.code}
                reducedMotion={reducedMotion}
              />

              <div className="mt-5 flex flex-col gap-2.5 px-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                    {chapter.discipline}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground group-hover:text-yellow-700 transition-colors">
                    <span>{chapter.cta}</span>
                    <ArrowUpRightIcon
                      className="size-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                      weight="bold"
                    />
                  </span>
                </div>

                <h3 className="font-title font-bold text-2xl md:text-3xl tracking-tight text-foreground">
                  {chapter.title}
                </h3>

                <p className="text-sm text-muted-foreground leading-relaxed text-pretty max-w-prose">
                  {chapter.summary}
                </p>
              </div>
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}

export default NarrativeThread;
