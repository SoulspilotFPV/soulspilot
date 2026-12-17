"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { startVarco, type VarcoScene, type VarcoState } from "./varco/engine";
import TransitionLink from "./shell/TransitionLink";
import { base } from "@/lib/site";

const clip = (name: string) => `${base}/viaggio/${name}.mp4`;

// ptIn: dove si posa il luogo quando arriva; ptOut: verso dove si entra quando si apre. drift: movimento in più (riprese quasi ferme)
const SCENES: VarcoScene[] = [
  { sky: true },
  { video: clip("monviso"), ptIn: [0.78, 0.33], ptOut: [0.84, 0.32], drift: 1 },
  { video: clip("camoscio"), ptIn: [0.5, 0.55], ptOut: [0.38, 0.48], drift: 0 },
  { video: clip("fenestrelle"), ptIn: [0.66, 0.16], ptOut: [0.66, 0.12], drift: 0.5 },
  { video: clip("grinzane"), ptIn: [0.48, 0.46], ptOut: [0.48, 0.46], drift: 1 },
  { video: clip("tenerife"), ptIn: [0.62, 0.3], ptOut: [0.62, 0.3], drift: 0 },
];

type Cap = { s: number; eyebrow: string; title: ReactNode; link?: { href: string; label: string; text: string } };

const CAPS: Cap[] = [
  { s: 1, eyebrow: "Territorio · Monviso", title: <>Tutto comincia da un punto <span className="accent">che emerge</span>.</> },
  { s: 2, eyebrow: "Natura", title: <>Poi la montagna <span className="accent">prende vita</span>.</> },
  {
    s: 3,
    eyebrow: "Cultura · Forte di Fenestrelle",
    title: <>Dove vive il camoscio, l&apos;uomo <span className="accent">ha costruito</span>.</>,
    link: { href: "/progetti/fenestrelle", label: "Rotta: Fenestrelle", text: "Apri il progetto" },
  },
  { s: 4, eyebrow: "Cultura · Castello di Grinzane Cavour", title: <>Tra le vigne, la storia <span className="accent">ha messo radici</span>.</> },
  { s: 5, eyebrow: "Natura · Tenerife", title: <>E da lassù lo sguardo <span className="accent">riparte</span>.</> },
];

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Il viaggio della Home: dal bianco delle nuvole ai luoghi, ognuno si apre sul successivo con un gesto suo. */
export default function Varco() {
  const section = useRef<HTMLElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const intro = useRef<HTMLParagraphElement>(null);
  const caps = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (!section.current || !canvas.current || !wrap.current) return;
    const w = wrap.current;
    let lastOn = -2;
    let lastOp = -1;
    const onFrame = (s: VarcoState) => {
      // il viaggio emerge dal bianco delle nuvole mentre la sezione sale
      const op = Math.round(sstep(0.45, 1, s.enter) * 1000) / 1000;
      if (op !== lastOp) { w.style.opacity = String(op); lastOp = op; }
      // quale testo è acceso: l'invito nel cielo, poi il luogo mentre lo si vive (mai durante un passaggio)
      let on = -1;
      if (s.visible && s.enter >= 1) {
        if (s.end) on = SCENES.length - 1;
        else if (s.p === 0 && s.L > 0.06 && s.L < 0.88) on = s.A;
      }
      if (on === lastOn) return;
      lastOn = on;
      if (intro.current) intro.current.dataset.on = String(on === 0);
      caps.current.forEach((el, i) => { if (el) el.dataset.on = String(CAPS[i].s === on); });
    };
    return startVarco({ canvas: canvas.current, section: section.current, scenes: SCENES, onFrame });
  }, []);

  return (
    <section ref={section} id="viaggio" data-scene="varco" aria-label="Il viaggio" className="relative h-[1350vh]">
      <div ref={wrap} data-covers className="sticky top-0 h-screen overflow-hidden bg-[#f1f0ec]" style={{ opacity: 0 }}>
        <canvas ref={canvas} className="absolute inset-0 block h-full w-full" aria-hidden />

        <p
          ref={intro}
          data-on="false"
          className="varco-cap absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-[clamp(34px,5.4vw,68px)] font-semibold leading-[1.05] tracking-[-0.04em] text-ink"
        >
          Ora scendiamo <span className="accent">piano…</span>
        </p>

        {CAPS.map((c, i) => (
          <div
            key={c.s}
            ref={(el) => { caps.current[i] = el; }}
            data-on="false"
            className="varco-cap absolute inset-x-7 bottom-12 text-white sm:inset-x-10 sm:bottom-16 md:inset-x-16"
          >
            <p className="mb-5 font-mono text-[12px] uppercase tracking-[0.2em] text-white/85 [text-shadow:0_1px_20px_rgba(0,0,0,.35)]">{c.eyebrow}</p>
            <h2 className="max-w-[18ch] text-[clamp(34px,5.4vw,84px)] font-semibold leading-[1] tracking-[-0.045em] [text-shadow:0_2px_50px_rgba(0,0,0,.35)]">
              {c.title}
            </h2>
            {c.link && (
              <TransitionLink href={c.link.href} label={c.link.label} className="btn btn-light mt-7 inline-flex">
                {c.link.text} <span className="dot" aria-hidden />
              </TransitionLink>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
