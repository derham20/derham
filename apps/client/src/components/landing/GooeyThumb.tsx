import { useEffect, useRef } from "react";
import * as THREE from "three";
import { getResolvedThemeColors, type LandingThemePalette } from "./landing-utils";

export type ChapterArtworkKind = "upload" | "rules" | "decision" | "seal";

interface GooeyThumbProps {
  kind: ChapterArtworkKind;
  chapterCode: string;
  reducedMotion: boolean;
}

const GOOEY_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GOOEY_FRAGMENT = `
  uniform sampler2D uTexture;
  uniform vec2 uMouse;
  uniform float uHover;
  uniform float uTime;
  uniform vec2 uResolution;

  varying vec2 vUv;

  void main() {
    vec2 uv = vUv;
    vec2 aspect = vec2(uResolution.x / max(1.0, uResolution.y), 1.0);
    vec2 diff = (uv - uMouse) * aspect;
    float dist = length(diff);

    // Liquid radial ripple + harmonic gooey warp triggered on hover
    float zone = smoothstep(0.55, 0.0, dist) * uHover;
    float wave = sin(dist * 24.0 - uTime * 4.5) * 0.016 * zone;
    vec2 dir = dist > 0.0001 ? diff / dist : vec2(0.0);

    vec2 swirl = vec2(
      sin(uv.y * 10.0 + uTime * 2.2),
      cos(uv.x * 10.0 - uTime * 1.9)
    ) * 0.008 * uHover;

    vec2 warpedUv = clamp(uv + dir * wave + swirl, vec2(0.002), vec2(0.998));

    float chroma = zone * 0.006;
    float r = texture2D(uTexture, clamp(warpedUv + dir * chroma, 0.002, 0.998)).r;
    float g = texture2D(uTexture, warpedUv).g;
    float b = texture2D(uTexture, clamp(warpedUv - dir * chroma, 0.002, 0.998)).b;

    gl_FragColor = vec4(r, g, b, 1.0);
  }
`;

/**
 * Render sharp English UI illustrations onto an offscreen canvas for each
 * narrative chapter, using pure Derham amber, slate, and emerald tokens (zero red).
 */
function paintChapterArtwork(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: ChapterArtworkKind,
  chapterCode: string,
  palette: LandingThemePalette
) {
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(
    w * 0.82,
    h * 0.18,
    20,
    w * 0.72,
    h * 0.25,
    w * 0.75
  );
  glow.addColorStop(0, "rgba(255, 149, 0, 0.24)");
  glow.addColorStop(0.55, "rgba(255, 181, 52, 0.12)");
  glow.addColorStop(1, "rgba(239, 242, 249, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(9, 9, 11, 0.045)";
  ctx.lineWidth = 1;
  const step = 44;
  ctx.beginPath();
  for (let x = step; x < w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = step; y < h; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Top-left chapter badge
  ctx.fillStyle = palette.card;
  ctx.beginPath();
  ctx.roundRect(42, 40, 152, 42, 21);
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.foreground;
  ctx.font = '700 20px "DM Sans", Inter, sans-serif';
  ctx.fillText(chapterCode, 62, 68);

  const padX = 52;
  const cardY = 120;
  const cardW = w - padX * 2;
  const cardH = h - 180;

  ctx.save();
  ctx.shadowColor = "rgba(9, 9, 11, 0.08)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = palette.card;
  ctx.beginPath();
  ctx.roundRect(padX, cardY, cardW, cardH, 28);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "rgba(9, 9, 11, 0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(padX, cardY, cardW, cardH, 28);
  ctx.stroke();

  const innerX = padX + 44;
  const innerW = cardW - 88;

  if (kind === "upload") {
    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 48, innerW, 180, 20);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "rgba(255, 149, 0, 0.12)";
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 48, innerW, 180, 20);
    ctx.fill();

    ctx.fillStyle = palette.foreground;
    ctx.font = '700 28px "DM Sans", Inter, sans-serif';
    ctx.fillText("master-services-agreement.pdf", innerX + 32, cardY + 124);
    ctx.fillStyle = palette.mutedForeground;
    ctx.font = "500 21px Inter, sans-serif";
    ctx.fillText("EN / AR · 24 pages extracted via OCR", innerX + 32, cardY + 166);

    const clauses = [
      { title: "Clause 01 · Scope & Deliverables", tag: "Parsed", color: "#008236", bg: "#f3faf4" },
      { title: "Clause 04 · Liability Cap", tag: "Priority", color: palette.amberInk, bg: "#fef9f3" },
      { title: "Clause 09 · Term & Renewal", tag: "Parsed", color: "#1447e6", bg: "#f4f6ff" },
    ];
    clauses.forEach((c, idx) => {
      const cy = cardY + 266 + idx * 124;
      ctx.fillStyle = palette.background;
      ctx.beginPath();
      ctx.roundRect(innerX, cy, innerW, 98, 18);
      ctx.fill();

      ctx.fillStyle = palette.foreground;
      ctx.font = '600 22px Inter, sans-serif';
      ctx.fillText(c.title, innerX + 26, cy + 56);

      ctx.fillStyle = c.bg;
      ctx.beginPath();
      ctx.roundRect(innerX + innerW - 144, cy + 28, 118, 42, 21);
      ctx.fill();
      ctx.fillStyle = c.color;
      ctx.font = '600 18px Inter, sans-serif';
      ctx.fillText(c.tag, innerX + innerW - 114, cy + 55);
    });
  } else if (kind === "rules") {
    ctx.fillStyle = palette.foreground;
    ctx.font = '700 30px "DM Sans", Inter, sans-serif';
    ctx.fillText("Compliance check", innerX, cardY + 84);

    ctx.fillStyle = palette.muted;
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 114, innerW, 18, 9);
    ctx.fill();

    const barGrad = ctx.createLinearGradient(innerX, 0, innerX + innerW * 0.82, 0);
    barGrad.addColorStop(0, palette.primary);
    barGrad.addColorStop(1, palette.secondary);
    ctx.fillStyle = barGrad;
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 114, innerW * 0.82, 18, 9);
    ctx.fill();

    // Amber finding island (zero red)
    ctx.fillStyle = "#fef9f3";
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 174, innerW, 218, 20);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 149, 0, 0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = palette.amberInk;
    ctx.font = '700 19px Inter, sans-serif';
    ctx.fillText("POLICY FLAG · INTERNAL RULE P-12", innerX + 28, cardY + 220);

    ctx.fillStyle = palette.foreground;
    ctx.font = '600 24px "DM Sans", Inter, sans-serif';
    ctx.fillText("Indemnity is uncapped relative to", innerX + 28, cardY + 268);
    ctx.fillText("annual contract value.", innerX + 28, cardY + 302);

    ctx.fillStyle = palette.amberInk;
    ctx.font = '600 19px ui-monospace, Menlo, monospace';
    ctx.fillText("Verified citation → Sec. 14.2 · p. 11", innerX + 28, cardY + 356);

    ctx.fillStyle = "#f3faf4";
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 424, innerW, 150, 20);
    ctx.fill();
    ctx.fillStyle = "#008236";
    ctx.font = '700 19px Inter, sans-serif';
    ctx.fillText("ALIGNED · 18 CLAUSES VERIFIED", innerX + 28, cardY + 474);
    ctx.fillStyle = palette.foreground;
    ctx.font = '500 21px Inter, sans-serif';
    ctx.fillText("Confidentiality, venue, and notice terms match.", innerX + 28, cardY + 522);
  } else if (kind === "decision") {
    ctx.fillStyle = palette.foreground;
    ctx.font = '700 30px "DM Sans", Inter, sans-serif';
    ctx.fillText("Review & AI assistant", innerX, cardY + 84);

    ctx.fillStyle = palette.background;
    ctx.beginPath();
    ctx.roundRect(innerX + 70, cardY + 132, innerW - 70, 96, 20);
    ctx.fill();
    ctx.fillStyle = palette.foreground;
    ctx.font = '500 21px Inter, sans-serif';
    ctx.fillText("“Rewrite Clause 14.2 to match our", innerX + 98, cardY + 174);
    ctx.fillText("12-month fee cap policy.”", innerX + 98, cardY + 206);

    ctx.fillStyle = "#fef9f3";
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 260, innerW, 240, 22);
    ctx.fill();

    ctx.fillStyle = palette.primary;
    ctx.beginPath();
    ctx.roundRect(innerX + 22, cardY + 286, 8, 188, 4);
    ctx.fill();

    ctx.fillStyle = palette.amberInk;
    ctx.font = '700 18px Inter, sans-serif';
    ctx.fillText("CITED DRAFT · READY FOR APPROVAL", innerX + 52, cardY + 314);

    ctx.fillStyle = palette.foreground;
    ctx.font = '500 22px Inter, sans-serif';
    ctx.fillText("Aggregate liability of either party", innerX + 52, cardY + 362);
    ctx.fillText("shall not exceed fees invoiced in the", innerX + 52, cardY + 398);
    ctx.fillText("twelve (12) months prior to the claim.", innerX + 52, cardY + 434);

    ctx.fillStyle = palette.foreground;
    ctx.beginPath();
    ctx.roundRect(innerX, cardY + 530, 220, 56, 28);
    ctx.fill();
    ctx.fillStyle = palette.card;
    ctx.font = '600 20px Inter, sans-serif';
    ctx.fillText("Apply v2.4", innerX + 56, cardY + 566);

    ctx.fillStyle = palette.primary;
    ctx.beginPath();
    ctx.roundRect(innerX + 240, cardY + 530, 250, 56, 28);
    ctx.fill();
    ctx.fillStyle = palette.foreground;
    ctx.font = '700 20px Inter, sans-serif';
    ctx.fillText("2 reviewers online", innerX + 276, cardY + 566);
  } else {
    ctx.fillStyle = palette.foreground;
    ctx.font = '700 30px "DM Sans", Inter, sans-serif';
    ctx.fillText("Decision & audit trail", innerX, cardY + 84);

    const cx = w / 2;
    const cy = cardY + 258;
    ctx.fillStyle = "rgba(255, 181, 75, 0.22)";
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.amberMark;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = palette.primary;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = palette.foreground;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + 2);
    ctx.lineTo(cx - 5, cy + 19);
    ctx.lineTo(cx + 26, cy - 16);
    ctx.stroke();

    const logs = [
      "SHA-256 · 8f4c...a92d · Verified digest",
      "Sign-off · Legal & Finance · v3.0",
      "Status · Approved and archived",
    ];
    logs.forEach((entry, idx) => {
      const ly = cardY + 408 + idx * 68;
      ctx.fillStyle = idx === 2 ? "#f3faf4" : palette.background;
      ctx.beginPath();
      ctx.roundRect(innerX, ly, innerW, 52, 16);
      ctx.fill();
      ctx.fillStyle = idx === 2 ? "#008236" : palette.foreground;
      ctx.font =
        idx === 0
          ? '600 18px ui-monospace, Menlo, monospace'
          : '600 19px Inter, sans-serif';
      ctx.fillText(entry, innerX + 24, ly + 33);
    });
  }
}

/**
 * Three.js WebGL liquid-distortion thumbnail card matching Awake's GooeyThumb.
 */
export function GooeyThumb({ kind, chapterCode, reducedMotion }: GooeyThumbProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const palette = getResolvedThemeColors();
    const texW = 840;
    const texH = 920;

    const artCanvas = document.createElement("canvas");
    artCanvas.width = texW;
    artCanvas.height = texH;
    const artCtx = artCanvas.getContext("2d");
    if (artCtx) {
      paintChapterArtwork(artCtx, texW, texH, kind, chapterCode, palette);
    }

    if (reducedMotion) {
      artCanvas.className = "block h-full w-full object-cover";
      host.appendChild(artCanvas);
      return () => {
        artCanvas.remove();
      };
    }

    const texture = new THREE.CanvasTexture(artCanvas);
    // Keep NoColorSpace for unlit ShaderMaterial so #ff9500 and #eff2f9 render pixel-exact without gamma red-shift
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;

    const w = Math.max(host.clientWidth, 240);
    const h = Math.max(host.clientHeight, 260);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 5);
    camera.position.z = 1;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.domElement.className = "block h-full w-full";
    host.appendChild(renderer.domElement);

    const uniforms = {
      uTexture: { value: texture },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) },
      uHover: { value: 0 },
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(w, h) },
    };

    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: GOOEY_VERTEX,
      fragmentShader: GOOEY_FRAGMENT,
    });

    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.Mesh(geo, material);
    scene.add(mesh);

    let targetHover = 0;
    let targetMx = 0.5;
    let targetMy = 0.5;
    let needsRender = true;
    let rafId = 0;

    const onPointerEnter = () => {
      targetHover = 1;
      needsRender = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      targetMx = (e.clientX - rect.left) / Math.max(1, rect.width);
      targetMy = 1 - (e.clientY - rect.top) / Math.max(1, rect.height);
      targetHover = 1;
      needsRender = true;
    };

    const onPointerLeave = () => {
      targetHover = 0;
      needsRender = true;
    };

    host.addEventListener("pointerenter", onPointerEnter);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerleave", onPointerLeave);

    const ro = new ResizeObserver(() => {
      const nw = Math.max(host.clientWidth, 240);
      const nh = Math.max(host.clientHeight, 260);
      renderer.setSize(nw, nh);
      uniforms.uResolution.value.set(nw, nh);
      needsRender = true;
    });
    ro.observe(host);

    const tick = (now: number) => {
      uniforms.uTime.value = now * 0.001;
      uniforms.uHover.value += (targetHover - uniforms.uHover.value) * 0.1;
      uniforms.uMouse.value.x += (targetMx - uniforms.uMouse.value.x) * 0.14;
      uniforms.uMouse.value.y += (targetMy - uniforms.uMouse.value.y) * 0.14;

      if (needsRender || uniforms.uHover.value > 0.005) {
        renderer.render(scene, camera);
        if (uniforms.uHover.value <= 0.005 && targetHover === 0) {
          needsRender = false;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      host.removeEventListener("pointerenter", onPointerEnter);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerleave", onPointerLeave);
      geo.dispose();
      material.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [kind, chapterCode, reducedMotion]);

  return (
    <div
      ref={hostRef}
      className="relative aspect-[10/11] w-full overflow-hidden rounded-xl border bg-background"
    />
  );
}
