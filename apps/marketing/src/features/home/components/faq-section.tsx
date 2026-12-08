const FAQ = [
  {
    q: "What can I build with it?",
    a: "Schematics, simulations, a PCB layout, and a printable enclosure. The agent writes the circuit source; the canvas, checks, and 3D views run beside it.",
  },
  {
    q: "Does it need another subscription?",
    a: "No. Kilby runs the agent CLIs and accounts you already have.",
  },
  {
    q: "Where does it run?",
    a: "On your machine or a server you own. The desktop app is a client; long turns keep running after you close the lid.",
  },
  {
    q: "Is the CAD real?",
    a: "Yes. The Case tab runs OpenCascade in the browser and exports STEP or STL, and the board renders in 3D.",
  },
  {
    q: "Can I reach it from my phone?",
    a: "Yes. Open the web app over your network or a tunnel and the same threads are there.",
  },
  {
    q: "Is it open source?",
    a: "Yes. The full source is on GitHub.",
  },
] as const;

function PlusIcon({ className }: { readonly className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function FaqSection() {
  return (
    <section className="bg-canvas pt-8 pb-40">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-5">
            <p className="text-xs font-medium tracking-[0.14em] text-primary uppercase">FAQ</p>
            <h2 className="mt-4 text-4xl font-medium tracking-[-0.02em] text-balance text-ink">
              Questions, answered.
            </h2>
            <p className="mt-4 max-w-sm text-base leading-7 text-pretty text-ink-soft">
              What Kilby is, what it can build, and what it needs from you.
            </p>
          </div>

          <div className="lg:col-span-7">
            <div className="divide-y divide-line/70">
              {FAQ.map((item) => (
                <details key={item.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <PlusIcon className="size-4 shrink-0 text-ink-muted transition-transform duration-150 group-open:rotate-45" />
                  </summary>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-pretty text-ink-soft">
                    {item.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
