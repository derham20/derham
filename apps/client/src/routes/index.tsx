import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { MotionConfig } from "motion/react";

import "@/components/landing/landing.css";
import { LandingStickyNav } from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
import ManifestoCapture from "@/components/landing/ManifestoCapture";
import NarrativeThread from "@/components/landing/NarrativeThread";
import FeaturesStack from "@/components/landing/FeaturesStack";
import CTA from "@/components/landing/CTA";
import Footer from "@/components/landing/Footer";
import {
  useLenisScroll,
  usePrefersReducedMotion,
} from "@/components/landing/landing-utils";

export const Route = createFileRoute("/")({
  component: LandingPage,
});

function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  useLenisScroll(reducedMotion || menuOpen);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-card text-foreground">
        <LandingStickyNav
          menuOpen={menuOpen}
          onOpenMenu={() => setMenuOpen(true)}
          onCloseMenu={() => setMenuOpen(false)}
        />

        <main className="p-3 md:p-5 flex flex-col gap-3 md:gap-5 overflow-x-clip">
          <Hero
            onOpenMenu={() => setMenuOpen(true)}
            reducedMotion={reducedMotion}
          />
          <ManifestoCapture reducedMotion={reducedMotion} />
          <NarrativeThread reducedMotion={reducedMotion} />
          <FeaturesStack reducedMotion={reducedMotion} />
          <CTA />
          <Footer />
        </main>
      </div>
    </MotionConfig>
  );
}
