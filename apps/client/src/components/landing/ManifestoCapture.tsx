import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

interface ManifestoCaptureProps {
  reducedMotion: boolean;
}

const STATEMENT_ONE_LINES = [
  "We turn complex",
  "contracts into clear,",
  "cited, and sign-ready",
  "team decisions.",
];

const STATEMENT_TWO_LINES = [
  "Whether you're reviewing",
  "a simple agreement, a key",
  "partnership, or a dense",
  "deal, every clause works",
  "as hard as your team.",
];

// Normalized SVG coordinate system matching Awake's 1400x860 dual-shape framing
const VB_W = 1400;
const VB_H = 860;
const SQ_X = 88;
const SQ_Y = 374;
const SQ_S = 374;
const CIR_X = 492;
const CIR_Y = 388;
const CIR_R = 248;

const SQUARE_D = `M ${SQ_X} ${SQ_Y} H ${SQ_X + SQ_S} V ${SQ_Y + SQ_S} H ${SQ_X} Z`;
const CIRCLE_D = `M ${CIR_X - CIR_R} ${CIR_Y} a ${CIR_R} ${CIR_R} 0 1 0 ${CIR_R * 2} 0 a ${CIR_R} ${CIR_R} 0 1 0 ${-CIR_R * 2} 0`;
const EVENODD_COMPOSITE_D = `${SQUARE_D} ${CIRCLE_D}`;

/**
 * Compute 3D cylindrical line rotation transform replicating Awake's exact
 * foreshortened scroll wrap around the circle & square shapes.
 */
function applyCylinderLineTransform(
  el: HTMLElement,
  phase: number,
  radius: number
) {
  const clamped = Math.max(-1, Math.min(1, phase));
  const angleDeg = clamped * 105;
  const angleRad = (angleDeg * Math.PI) / 180;
  const tx = Math.sin(angleRad) * radius;
  const tz = (Math.cos(angleRad) - 1) * radius;
  const opacity = 1 - Math.pow(Math.abs(clamped), 1.8) * 0.96;

  el.style.transform = `translate3d(${tx.toFixed(2)}px, 0px, ${tz.toFixed(2)}px) rotateY(${angleDeg.toFixed(2)}deg)`;
  el.style.opacity = opacity.toFixed(3);
}

/**
 * Section 2 — The Pinned Manifesto ("La Capture"):
 * SVG architectural Square + Circle evenodd cutout, Bezier construction
 * wireframe, and 3D cylindrical scroll-scrubbed kinetic typography.
 */
export function ManifestoCapture({ reducedMotion }: ManifestoCaptureProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const outlineSqRef = useRef<SVGRectElement>(null);
  const outlineCirRef = useRef<SVGCircleElement>(null);
  const fillPathRef = useRef<SVGPathElement>(null);
  const constructGroupRef = useRef<SVGGElement>(null);
  const handlesGroupRef = useRef<SVGGElement>(null);
  const shapesGroupRef = useRef<SVGGElement>(null);

  const stmt1LineRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const stmt2LineRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Sync GSAP ScrollTrigger pin + scrub for SVG geometry & 3D text lines
  useEffect(() => {
    const outer = outerRef.current;
    const stage = stageRef.current;
    if (!outer || !stage) return;

    const applyProgress = (p: number) => {
      const sq = outlineSqRef.current;
      const cir = outlineCirRef.current;
      if (sq) {
        const len = SQ_S * 4;
        sq.style.strokeDasharray = `${len}`;
        sq.style.strokeDashoffset = `${len * (1 - Math.min(1, p * 1.85))}`;
      }
      if (cir) {
        const len = 2 * Math.PI * CIR_R;
        cir.style.strokeDasharray = `${len}`;
        cir.style.strokeDashoffset = `${len * (1 - Math.min(1, Math.max(0, (p - 0.08) * 1.9)))}`;
      }
      if (fillPathRef.current) {
        const fillAlpha = Math.max(0, Math.min(1, (p - 0.25) / 0.45));
        fillPathRef.current.style.opacity = fillAlpha.toFixed(3);
      }
      if (constructGroupRef.current) {
        // Construction guides trace in early, then fade cleanly as solid shapes settle
        const fadeIn = Math.min(1, p * 2.2);
        const fadeOut = 1 - Math.max(0, Math.min(0.88, (p - 0.48) * 2.1));
        constructGroupRef.current.style.opacity = (fadeIn * fadeOut).toFixed(3);
      }
      if (handlesGroupRef.current) {
        const hAlpha = Math.max(0.08, 1 - Math.max(0, p - 0.52) * 2.0);
        handlesGroupRef.current.style.opacity = hAlpha.toFixed(3);
      }

      const radius = Math.min(720, Math.max(420, stage.clientWidth * 0.54));

      stmt1LineRefs.current.forEach((el, idx) => {
        if (!el) return;
        const start = 0.06 + idx * 0.045;
        const local = Math.max(0, Math.min(1, (p - start) / 0.42));
        applyCylinderLineTransform(el, -local, radius);
      });

      stmt2LineRefs.current.forEach((el, idx) => {
        if (!el) return;
        const start = 0.36 + idx * 0.045;
        const local = Math.max(0, Math.min(1, (p - start) / 0.44));
        applyCylinderLineTransform(el, 1 - local, radius);
      });
    };

    if (reducedMotion || !isDesktop) {
      applyProgress(1);
      stmt1LineRefs.current.forEach((el) => {
        if (el) el.style.opacity = "0";
      });
      return;
    }

    applyProgress(0);

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: outer,
        start: "top 80px",
        end: () => `+=${Math.round(window.innerHeight * 1.65)}`,
        pin: stage,
        scrub: 0.65,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          applyProgress(self.progress);
        },
      });
    }, outer);

    return () => ctx.revert();
  }, [reducedMotion, isDesktop]);

  // Subtle magnetic parallax on the background Square + Circle shapes
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || reducedMotion || !isDesktop) return;

    const onPointerMove = (e: PointerEvent) => {
      if (!shapesGroupRef.current) return;
      const rect = stage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 16;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 12;
      shapesGroupRef.current.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0)`;
    };

    const onPointerLeave = () => {
      if (shapesGroupRef.current) {
        shapesGroupRef.current.style.transform = "translate3d(0px, 0px, 0px)";
      }
    };

    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerleave", onPointerLeave);
    return () => {
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [reducedMotion, isDesktop]);

  return (
    <section
      id="manifesto"
      ref={outerRef}
      aria-label="Derham Manifesto"
      className="relative"
    >
      <div
        ref={stageRef}
        className="relative rounded-2xl bg-background border shadow-island min-h-[540px] md:h-[min(780px,calc(100dvh-6.2rem))] overflow-hidden flex items-center justify-center p-5 md:p-8 select-none"
      >
        {/* Layer 1: Architectural Square + Circle SVG with evenodd cutout & Bezier construction handles */}
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="pointer-events-none absolute inset-0 h-full w-full z-[2]"
        >
          <g
            ref={shapesGroupRef}
            style={{ transition: "transform 0.22s ease-out" }}
          >
            {/* Subtle CAD guides */}
            <g className="text-foreground/10" stroke="currentColor" strokeWidth="1">
              <line x1="0" y1={CIR_Y} x2={VB_W} y2={CIR_Y} strokeDasharray="4 8" />
              <line x1={CIR_X} y1="0" x2={CIR_X} y2={VB_H} strokeDasharray="4 8" />
              <rect
                x={CIR_X - CIR_R}
                y={CIR_Y - CIR_R}
                width={CIR_R * 2}
                height={CIR_R * 2}
                fill="none"
                strokeDasharray="3 6"
              />
            </g>

            {/* Filled composite with evenodd punch-out at square ∩ circle */}
            <path
              ref={fillPathRef}
              d={EVENODD_COMPOSITE_D}
              fillRule="evenodd"
              clipRule="evenodd"
              fill="var(--card)"
              fillOpacity="0.92"
              style={{ opacity: 0 }}
            />

            {/* Soft tinted lobes that sit behind the cutout */}
            <path
              d={EVENODD_COMPOSITE_D}
              fillRule="evenodd"
              clipRule="evenodd"
              fill="currentColor"
              className="text-foreground/[0.045]"
            />

            {/* Construction vectors & Bezier tangents */}
            <g
              ref={constructGroupRef}
              stroke="currentColor"
              className="text-foreground/20"
              strokeWidth="1.2"
              fill="none"
            >
              <line x1={SQ_X} y1={SQ_Y} x2={SQ_X + SQ_S} y2={SQ_Y + SQ_S} />
              <line x1={SQ_X + SQ_S} y1={SQ_Y} x2={SQ_X} y2={SQ_Y + SQ_S} />
              <line
                x1={CIR_X - CIR_R - 48}
                y1={CIR_Y - CIR_R}
                x2={CIR_X + CIR_R + 48}
                y2={CIR_Y - CIR_R}
                strokeDasharray="4 4"
              />
              <line
                x1={CIR_X + CIR_R}
                y1={CIR_Y - CIR_R - 42}
                x2={CIR_X + CIR_R}
                y2={CIR_Y + CIR_R + 42}
                strokeDasharray="4 4"
              />
              <circle cx={CIR_X} cy={CIR_Y} r="28" strokeDasharray="2 4" />
              <path
                d={`M ${CIR_X - 42} ${CIR_Y} Q ${CIR_X} ${CIR_Y} ${CIR_X} ${CIR_Y - 42} Q ${CIR_X} ${CIR_Y} ${CIR_X + 42} ${CIR_Y} Q ${CIR_X} ${CIR_Y} ${CIR_X} ${CIR_Y + 42} Q ${CIR_X} ${CIR_Y} ${CIR_X - 42} ${CIR_Y} Z`}
              />
            </g>

            {/* Scroll-drawn outlines */}
            <rect
              ref={outlineSqRef}
              x={SQ_X}
              y={SQ_Y}
              width={SQ_S}
              height={SQ_S}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              className="text-foreground/30"
            />
            <circle
              ref={outlineCirRef}
              cx={CIR_X}
              cy={CIR_Y}
              r={CIR_R}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              className="text-foreground/35"
            />

            {/* Square anchor nodes & circular Bezier handles */}
            <g ref={handlesGroupRef}>
              {[
                [SQ_X, SQ_Y],
                [SQ_X + SQ_S, SQ_Y],
                [SQ_X, SQ_Y + SQ_S],
                [SQ_X + SQ_S, SQ_Y + SQ_S],
              ].map(([nx, ny], idx) => (
                <rect
                  key={idx}
                  x={nx - 5}
                  y={ny - 5}
                  width="10"
                  height="10"
                  fill="var(--card)"
                  stroke="var(--primary)"
                  strokeWidth="1.8"
                />
              ))}

              {[
                [CIR_X, CIR_Y - CIR_R],
                [CIR_X + CIR_R, CIR_Y],
                [CIR_X, CIR_Y + CIR_R],
                [CIR_X - CIR_R, CIR_Y],
              ].map(([hx, hy], idx) => (
                <circle
                  key={idx}
                  cx={hx}
                  cy={hy}
                  r="5.5"
                  fill="var(--card)"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="text-foreground"
                />
              ))}
            </g>
          </g>
        </svg>

        {/* Layer 2: 3D Cylindrical Scroll-Scrubbed Statements */}
        <div className="manifesto-3d-stage pointer-events-none relative z-10 w-full max-w-4xl px-4 md:px-10 flex items-center justify-center py-12">
          <p
            aria-hidden={reducedMotion || !isDesktop}
            className="manifesto-3d-stage font-title font-extrabold tracking-tight text-foreground text-center leading-[1.1] text-[clamp(1.45rem,3.3vw,3.25rem)] w-full"
          >
            {STATEMENT_ONE_LINES.map((line, i) => (
              <span
                key={line}
                ref={(el) => {
                  stmt1LineRefs.current[i] = el;
                }}
                className="manifesto-3d-line block"
              >
                {line}
              </span>
            ))}
          </p>

          <p className="manifesto-3d-stage absolute inset-x-4 md:inset-x-10 font-title font-extrabold tracking-tight text-foreground text-center leading-[1.1] text-[clamp(1.45rem,3.3vw,3.25rem)]">
            {STATEMENT_TWO_LINES.map((line, i) => (
              <span
                key={line}
                ref={(el) => {
                  stmt2LineRefs.current[i] = el;
                }}
                className="manifesto-3d-line block"
              >
                {line}
              </span>
            ))}
          </p>
        </div>
      </div>
    </section>
  );
}

export default ManifestoCapture;
