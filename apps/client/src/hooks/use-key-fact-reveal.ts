import { useEffect, type RefObject } from "react";

const STEP_MS = 1400; // between one fact starting to light up and the next (each takes ~1.2 s to draw)
const SETTLE_MS = 900; // let the page settle first: the sequence plays on every load

/**
 * Lights up the key facts marked in a document one after the other, in the order of the key facts list, once the
 * document is on screen (not drawn already highlighted). Runs again whenever `trigger` changes (a new analysis, a
 * new view). With reduced motion they are simply lit (CSS).
 */
export function useKeyFactReveal(container: RefObject<HTMLElement | null>, trigger: string) {
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    let tries = 0;
    const start = () => {
      const marks = [...(container.current?.querySelectorAll<HTMLElement>("[data-key-fact]") ?? [])];
      if (!marks.length && tries++ < 15) {
        timers.push(setTimeout(start, 150)); // the editor draws the document just after mounting
        return;
      }
      marks.forEach((m) => m.classList.remove("is-lit"));
      marks
        .sort((a, b) => Number(a.dataset.keyFactIndex ?? 0) - Number(b.dataset.keyFactIndex ?? 0))
        .forEach((m, i) => timers.push(setTimeout(() => m.classList.add("is-lit"), SETTLE_MS + i * STEP_MS)));
    };
    start();
    return () => timers.forEach(clearTimeout);
  }, [container, trigger]);
}
