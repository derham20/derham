import { useEffect, useRef } from "react";
import * as THREE from "three";
import { getResolvedThemeColors } from "./landing-utils";

interface HeroEmblemsProps {
  reducedMotion: boolean;
}

type Colorway = {
  disc: string;
  rays: string;
  rim: string;
};

type EmblemBody = {
  mesh: THREE.Group;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
};

/**
 * Exact rosette star paths from public/logo-square.svg normalized to a 40x38
 * coordinate space so the 3D medallions faithfully carry the Derham emblem.
 */
const ROSETTE_PATH_D =
  "M18.739 5.98828C18.714 6.33977 18.6774 6.68933 18.6306 7.03696C18.1132 10.8513 16.2966 14.3553 13.4144 17.0363C12.7738 17.6328 12.096 18.1729 11.3886 18.6558C9.54246 19.9143 7.4858 20.7827 5.32129 21.2221V15.2629C6.84582 14.7728 8.26314 13.9441 9.47955 12.8127C11.4412 10.9873 12.6525 8.58914 12.9414 5.98828H18.739ZM18.7346 31.2625H12.9349C12.6345 28.6847 11.4265 26.3096 9.4802 24.4983C8.26378 23.3662 6.84646 22.5382 5.32193 22.0482V16.0896C7.48708 16.5296 9.54374 17.3981 11.3892 18.6565C12.0979 19.1388 12.7751 19.6801 13.4151 20.2754C16.296 22.9564 18.1132 26.459 18.6312 30.2741V30.2753C18.6755 30.6025 18.7102 30.9315 18.7346 31.2625ZM31.9257 15.2654V21.2195C29.7657 20.7789 27.7142 19.9117 25.8719 18.6558C25.1639 18.1729 24.486 17.6322 23.846 17.0363C20.9652 14.3553 19.1473 10.852 18.6306 7.03696C18.5837 6.68997 18.5465 6.34041 18.5214 5.98828H24.3191C24.8031 10.3825 27.8714 13.9711 31.9257 15.2654ZM31.9257 16.0928V22.0456C27.8901 23.3342 24.832 26.8958 24.3268 31.2631H18.5266C18.5516 30.9321 18.5869 30.6031 18.6312 30.276V30.2747C19.1486 26.459 20.9652 22.9564 23.8467 20.276C24.4873 19.6801 25.1639 19.1401 25.8725 18.6571C27.7142 17.4013 29.7657 16.5341 31.9264 16.0935L31.9257 16.0928Z";

const CRESCENT_PATH_D =
  "M39.7969 18.624C39.7966 28.9093 31.4582 37.2471 21.1728 37.2471C20.9131 37.2471 20.6546 37.24 20.3975 37.2295C30.3229 36.8227 38.2449 28.6494 38.2451 18.624C38.2451 8.59844 30.3231 0.423386 20.3975 0.0166007C20.6546 0.00606176 20.9131 5.65694e-06 21.1729 -8.14082e-07C31.4584 -3.64488e-07 39.7969 8.33852 39.7969 18.624Z";

function createDerhamFaceTexture(disc: string, rays: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.fillStyle = disc;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric sheen
    const grad = ctx.createRadialGradient(
      size * 0.34,
      size * 0.28,
      size * 0.04,
      size * 0.5,
      size * 0.5,
      size * 0.52
    );
    grad.addColorStop(0, "rgba(255,255,255,0.18)");
    grad.addColorStop(0.65, "rgba(255,255,255,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.12)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Center the 40x38 emblem paths onto the circular face
    const scale = (size * 0.72) / 38;
    ctx.save();
    ctx.translate(size / 2 - 19.8 * scale, size / 2 - 18.6 * scale);
    ctx.scale(scale, scale);

    ctx.fillStyle = rays;
    ctx.globalAlpha = 0.28;
    ctx.fill(new Path2D(CRESCENT_PATH_D));

    ctx.globalAlpha = 1;
    ctx.fill(new Path2D(ROSETTE_PATH_D));
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createDerhamBumpTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, size, size);

    // Outer engraved bezel ring
    ctx.strokeStyle = "#b8b8b8";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.43, 0, Math.PI * 2);
    ctx.stroke();

    const scale = (size * 0.72) / 38;
    ctx.save();
    ctx.translate(size / 2 - 19.8 * scale, size / 2 - 18.6 * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fill(new Path2D(ROSETTE_PATH_D));
    ctx.restore();
  }

  return new THREE.CanvasTexture(canvas);
}

/**
 * Interactive Three.js 3D physics playground rendering embossed Derham rosette
 * medallions (logo-square.svg) in DESIGN.md finishes across the Hero bottom.
 */
export function HeroEmblems({ reducedMotion }: HeroEmblemsProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const palette = getResolvedThemeColors();
    // High-contrast light & warm amber finishes so dark foreground Hero copy
    // always stays readable even if a medallion bounces upward briefly.
    const colorways: Colorway[] = [
      { disc: palette.card, rays: palette.amberMark, rim: palette.background },
      { disc: palette.background, rays: palette.amberInk, rim: palette.card },
      { disc: palette.amberMark, rays: palette.card, rim: palette.secondary },
      { disc: palette.card, rays: palette.foreground, rim: palette.amberMark },
    ];

    const scene = new THREE.Scene();
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.className = "block h-full w-full";
    host.appendChild(renderer.domElement);

    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 320);
    const halfW = 8;
    const aspect = width / height;
    const halfH = halfW / aspect;

    const camera = new THREE.OrthographicCamera(
      -halfW,
      halfW,
      halfH,
      -halfH,
      0.1,
      40
    );
    camera.position.set(0, 0, 14);
    renderer.setSize(width, height);

    // Studio lighting tailored for warm orange backdrop & dark/light medallions
    const hemi = new THREE.HemisphereLight(0xffffff, 0x3b2408, 1.35);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.85);
    keyLight.position.set(6, 9, 10);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffcf82, 0.95);
    rimLight.position.set(-7, -4, 6);
    scene.add(rimLight);

    const bumpMap = createDerhamBumpTexture();
    const discGeo = new THREE.CylinderGeometry(1, 1, 0.24, 52);
    const ringGeo = new THREE.TorusGeometry(0.985, 0.045, 14, 52);

    const textures: THREE.Texture[] = [bumpMap];
    const materials: THREE.Material[] = [];

    const variantGroups = colorways.map((cw) => {
      const faceTex = createDerhamFaceTexture(cw.disc, cw.rays);
      textures.push(faceTex);

      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        bumpMap,
        bumpScale: 0.035,
        roughness: 0.34,
        metalness: 0.16,
      });
      const sideMat = new THREE.MeshStandardMaterial({
        color: cw.rim,
        roughness: 0.3,
        metalness: 0.24,
      });
      materials.push(faceMat, sideMat);

      return { sideMat, faceMat };
    });

    const count = width < 640 ? 6 : 9;
    const baseRadius = width < 640 ? 0.78 : 0.94;
    const bodies: EmblemBody[] = [];

    // Keep medallions cleanly between the bottom status bar and the hero copy
    const bottomBuffer = halfH * 0.24;
    const topCeiling = -halfH * 0.05;

    for (let i = 0; i < count; i++) {
      const matSet = variantGroups[i % variantGroups.length];
      const group = new THREE.Group();

      const bodyMesh = new THREE.Mesh(discGeo, [
        matSet.sideMat,
        matSet.faceMat,
        matSet.faceMat,
      ]);
      // Orient cylinder face toward camera (+Z)
      bodyMesh.rotation.x = Math.PI / 2;

      const bevelFront = new THREE.Mesh(ringGeo, matSet.sideMat);
      bevelFront.position.z = 0.11;
      const bevelBack = new THREE.Mesh(ringGeo, matSet.sideMat);
      bevelBack.position.z = -0.11;

      group.add(bodyMesh, bevelFront, bevelBack);

      const r = baseRadius * (0.86 + (i % 3) * 0.1);
      group.scale.setScalar(r);

      const spreadX = (i / Math.max(1, count - 1) - 0.5) * (halfW * 1.45);
      const startY = reducedMotion
        ? -halfH + bottomBuffer + r + (i % 2) * (r * 0.8)
        : topCeiling + (i % 3) * 0.9;

      const body: EmblemBody = {
        mesh: group,
        x: spreadX + (Math.random() - 0.5) * 0.6,
        y: startY,
        vx: reducedMotion ? 0 : (Math.random() - 0.5) * 2.2,
        vy: reducedMotion ? 0 : -Math.random() * 1.5,
        radius: r,
        rx: (Math.random() - 0.5) * 0.45,
        ry: (Math.random() - 0.5) * 0.5,
        rz: (Math.random() - 0.5) * 0.8,
        vrx: reducedMotion ? 0 : (Math.random() - 0.5) * 0.9,
        vry: reducedMotion ? 0 : (Math.random() - 0.5) * 1.1,
        vrz: reducedMotion ? 0 : (Math.random() - 0.5) * 1.2,
      };
      group.position.set(body.x, body.y, (i % 3) * 0.12);
      group.rotation.set(body.rx, body.ry, body.rz);
      scene.add(group);
      bodies.push(body);
    }

    let curHalfW = halfW;
    let curHalfH = halfH;

    const pointer = { x: 999, y: 999, active: false, vx: 0, vy: 0 };

    const mapClientToWorld = (clientX: number, clientY: number) => {
      const rect = host.getBoundingClientRect();
      const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      return { x: nx * curHalfW, y: ny * curHalfH };
    };

    const parentEl = host.parentElement ?? host;

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      const pos = mapClientToWorld(e.clientX, e.clientY);
      pointer.vx = Math.max(-12, Math.min(12, (pos.x - pointer.x) * 18));
      pointer.vy = Math.max(-12, Math.min(12, (pos.y - pointer.y) * 18));
      pointer.x = pos.x;
      pointer.y = pos.y;
      pointer.active = true;
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (reducedMotion) return;
      const pos = mapClientToWorld(e.clientX, e.clientY);
      for (const b of bodies) {
        const dx = b.x - pos.x;
        const dy = b.y - pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist < b.radius * 3.4) {
          const force = (1 - dist / (b.radius * 3.4)) * 9.5;
          const nx = dist > 0.001 ? dx / dist : 0;
          const ny = dist > 0.001 ? dy / dist : 1;
          b.vx += nx * force;
          b.vy += Math.abs(ny) * force + 3.8;
          b.vry += (Math.random() - 0.5) * 6;
          b.vrx += (Math.random() - 0.5) * 4;
        }
      }
    };

    parentEl.addEventListener("pointermove", onPointerMove);
    parentEl.addEventListener("pointerleave", onPointerLeave);
    parentEl.addEventListener("pointerdown", onPointerDown);

    const onResize = () => {
      const w = Math.max(host.clientWidth, 320);
      const h = Math.max(host.clientHeight, 320);
      curHalfH = curHalfW / (w / h);
      camera.left = -curHalfW;
      camera.right = curHalfW;
      camera.top = curHalfH;
      camera.bottom = -curHalfH;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const ro = new ResizeObserver(onResize);
    ro.observe(host);

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.032, (now - lastTime) / 1000);
      lastTime = now;

      if (!reducedMotion) {
        const gravity = -12.5;
        const floorY = -curHalfH + curHalfH * 0.24;
        const ceilingY = -curHalfH * 0.02;

        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          b.vy += gravity * dt;

          // Pointer magnetic repulsion & angular flick
          if (pointer.active) {
            const dx = b.x - pointer.x;
            const dy = b.y - pointer.y;
            const dist = Math.hypot(dx, dy);
            const reach = b.radius * 2.1;
            if (dist < reach && dist > 0.001) {
              const push = ((reach - dist) / reach) * 26 * dt;
              b.vx += (dx / dist) * push + pointer.vx * 0.015;
              b.vy += (dy / dist) * push + 2.4 * dt;
              b.vry += pointer.vx * 0.02;
              b.vrx -= pointer.vy * 0.02;
            }
          }

          b.x += b.vx * dt;
          b.y += b.vy * dt;

          b.vx *= 0.992;
          b.vy *= 0.994;

          // Floor & walls
          if (b.y - b.radius < floorY) {
            b.y = floorY + b.radius;
            if (b.vy < 0) b.vy = -b.vy * 0.52;
            b.vx *= 0.95;
            b.vrz -= b.vx * 0.18 * dt;
          }
          if (b.y + b.radius > ceilingY + b.radius * 2.1) {
            b.y = ceilingY + b.radius * 2.1 - b.radius;
            b.vy = -Math.abs(b.vy) * 0.4;
          }
          if (b.x - b.radius < -curHalfW + 0.12) {
            b.x = -curHalfW + 0.12 + b.radius;
            b.vx = Math.abs(b.vx) * 0.68;
          } else if (b.x + b.radius > curHalfW - 0.12) {
            b.x = curHalfW - 0.12 - b.radius;
            b.vx = -Math.abs(b.vx) * 0.68;
          }

          // Circle-circle rigid resolution
          for (let j = i + 1; j < bodies.length; j++) {
            const o = bodies[j];
            const dx = o.x - b.x;
            const dy = o.y - b.y;
            const dist = Math.hypot(dx, dy);
            const minDist = b.radius + o.radius + 0.06;
            if (dist < minDist && dist > 0.0001) {
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = (minDist - dist) * 0.5;
              b.x -= nx * overlap;
              b.y -= ny * overlap;
              o.x += nx * overlap;
              o.y += ny * overlap;

              const rvx = o.vx - b.vx;
              const rvy = o.vy - b.vy;
              const velAlongNormal = rvx * nx + rvy * ny;
              if (velAlongNormal < 0) {
                const restitution = 0.56;
                const jImpulse = -(1 + restitution) * velAlongNormal * 0.5;
                b.vx -= jImpulse * nx;
                b.vy -= jImpulse * ny;
                o.vx += jImpulse * nx;
                o.vy += jImpulse * ny;

                b.vry += (Math.random() - 0.5) * 0.4;
                o.vry += (Math.random() - 0.5) * 0.4;
              }
            }
          }

          // Smooth gentle 3D tilt back toward readable face angle
          b.rx += b.vrx * dt;
          b.ry += b.vry * dt;
          b.rz += b.vrz * dt;
          b.vrx = b.vrx * 0.97 - b.rx * 1.4 * dt;
          b.vry = b.vry * 0.97 - b.ry * 1.1 * dt;
          b.vrz *= 0.96;

          b.mesh.position.x = b.x;
          b.mesh.position.y = b.y;
          b.mesh.rotation.set(b.rx, b.ry, b.rz);
        }
      }

      renderer.render(scene, camera);
      if (!reducedMotion) {
        rafId = requestAnimationFrame(step);
      }
    };

    if (reducedMotion) {
      renderer.render(scene, camera);
    } else {
      rafId = requestAnimationFrame(step);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      parentEl.removeEventListener("pointermove", onPointerMove);
      parentEl.removeEventListener("pointerleave", onPointerLeave);
      parentEl.removeEventListener("pointerdown", onPointerDown);

      discGeo.dispose();
      ringGeo.dispose();
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [reducedMotion]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[5] overflow-hidden rounded-2xl"
    />
  );
}
