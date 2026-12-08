import agentShot from "../../../assets/bento-agent.webp";
import canvasShot from "../../../assets/bento-canvas.webp";
import caseShot from "../../../assets/bento-case.webp";
import threadsShot from "../../../assets/bento-threads.webp";

const CARDS = [
  {
    title: "Every thread, one list",
    body: "Projects, threads, and what each one is doing. Settle a finished turn or pick it back up.",
    image: threadsShot,
    alt: "The Kilby thread list with project threads and their status",
    span: "lg:col-span-7",
  },
  {
    title: "Agents that keep working",
    body: "Long turns, subagents, and follow-ups keep running on the machine after you close the lid.",
    image: agentShot,
    alt: "A Kilby thread showing an agent's long-running reply",
    span: "lg:col-span-5",
  },
  {
    title: "The circuit beside the code",
    body: "Parts, nets, and a live schematic canvas live next to the thread that is designing them.",
    image: canvasShot,
    alt: "The Kilby circuit canvas with parts and a 3D board preview",
    span: "lg:col-span-5",
  },
  {
    title: "The board, in three dimensions",
    body: "Inspect the rendered board, its parts, and their placement without leaving the app.",
    image: caseShot,
    alt: "The Kilby 3D board preview with its parts placed",
    span: "lg:col-span-7",
  },
] as const;

export function BentoGrid() {
  return (
    <section className="bg-canvas pt-24 pb-32">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6">
        <header className="max-w-2xl">
          <h2 className="text-3xl font-medium tracking-[-0.02em] text-balance text-ink sm:text-4xl">
            From the thread to the case
          </h2>
          <p className="mt-3 text-base leading-7 text-pretty text-ink-soft">
            Follow one turn from the agent's reply, through the circuit it designed, to the board it
            rendered.
          </p>
        </header>

        <div className="mt-14 grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-12">
          {CARDS.map((card) => (
            <article key={card.title} className={`flex flex-col ${card.span}`}>
              <div className="rounded-panel bg-brand-100 p-3">
                <div className="overflow-hidden rounded-[18px] border border-white/80 bg-white/40 p-1.5 shadow-[inset_0_1px_0_#fff,0_18px_40px_-24px_rgba(26,26,26,0.35)] ring-1 ring-black/[0.05]">
                  <img
                    src={card.image}
                    alt={card.alt}
                    loading="lazy"
                    className="h-72 w-full rounded-[13px] object-cover object-top"
                  />
                </div>
              </div>
              <h3 className="mt-5 text-lg font-medium tracking-[-0.01em] text-ink">{card.title}</h3>
              <p className="mt-2 max-w-md text-sm leading-6 text-ink-soft">{card.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
