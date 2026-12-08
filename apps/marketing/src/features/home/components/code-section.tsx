import codeBoard from "../../../assets/code-board.webp";

type Token = readonly [text: string, className?: string];
type Line = readonly Token[];

const CODE: readonly Line[] = [
  [["// agent-light.kilby", "text-ink-muted"]],
  [
    ["export default", "text-primary"],
    [" () => (", "text-ink-soft"],
  ],
  [
    ["  <board", "text-primary"],
    [" width=", "text-ink-soft"],
    ['"70mm"', "text-success-text"],
    [" height=", "text-ink-soft"],
    ['"55mm"', "text-success-text"],
    [">", "text-ink-soft"],
  ],
  [
    ["    <pinheader", "text-primary"],
    [" name=", "text-brand-700"],
    ['"J1"', "text-success-text"],
    [" pinCount=", "text-brand-700"],
    ["{2}", "text-ink"],
    [" />", "text-ink-soft"],
  ],
  [
    ["      pinLabels=", "text-brand-700"],
    ["{{ ", "text-ink-soft"],
    ["pin1", "text-brand-700"],
    [": ", "text-ink-soft"],
    ['"VIN"', "text-success-text"],
    [", ", "text-ink-soft"],
    ["pin2", "text-brand-700"],
    [": ", "text-ink-soft"],
    ['"GND"', "text-success-text"],
    [" }} />", "text-ink-soft"],
  ],
  [
    ["    <resistor", "text-primary"],
    [" name=", "text-brand-700"],
    ['"R1"', "text-success-text"],
    [" resistance=", "text-brand-700"],
    ['"330"', "text-success-text"],
    [" />", "text-ink-soft"],
  ],
  [
    ["    <led", "text-primary"],
    [" name=", "text-brand-700"],
    ['"D1"', "text-success-text"],
    [" color=", "text-brand-700"],
    ['"limegreen"', "text-success-text"],
    [" />", "text-ink-soft"],
  ],
  [[""]],
  [
    ["    <trace", "text-primary"],
    [" from=", "text-brand-700"],
    ['"J1.VIN"', "text-success-text"],
    [" to=", "text-brand-700"],
    ['"R1.1"', "text-success-text"],
    [" />", "text-ink-soft"],
  ],
  [
    ["    <trace", "text-primary"],
    [" from=", "text-brand-700"],
    ['"R1.2"', "text-success-text"],
    [" to=", "text-brand-700"],
    ['"D1.anode"', "text-success-text"],
    [" />", "text-ink-soft"],
  ],
  [
    ["    <trace", "text-primary"],
    [" from=", "text-brand-700"],
    ['"D1.cathode"', "text-success-text"],
    [" to=", "text-brand-700"],
    ['"net.GND"', "text-success-text"],
    [" />", "text-ink-soft"],
  ],
  [["  </board>", "text-primary"]],
  [[");", "text-ink-soft"]],
];

export function CodeSection() {
  return (
    <section className="bg-canvas pt-8 pb-32">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6">
        <header className="max-w-2xl">
          <p className="text-xs font-medium tracking-[0.14em] text-primary uppercase">Source</p>
          <h2 className="mt-4 text-4xl font-medium tracking-[-0.02em] text-balance text-ink">
            The board is code.
          </h2>
          <p className="mt-4 text-base leading-7 text-pretty text-ink-soft">
            Every sheet is TSX. Agents edit it like any other file, and the canvas, netlist,
            simulation, and PCB follow.
          </p>
        </header>

        <div className="mt-14 grid items-stretch gap-6 lg:grid-cols-12">
          <div className="flex min-w-0 flex-col overflow-hidden rounded-[24px] border border-white/80 bg-white/70 backdrop-blur-sm lg:col-span-7">
            <div className="flex items-center gap-1.5 border-b border-line/60 px-4 py-3">
              <span className="size-2 rounded-full bg-[#ff5f57]" />
              <span className="size-2 rounded-full bg-[#febc2e]" />
              <span className="size-2 rounded-full bg-[#28c840]" />
              <span className="ml-2 font-mono text-xs text-ink-soft">agent-light.kilby</span>
              <span className="ml-auto text-[10px] font-medium tracking-[0.14em] text-ink-muted uppercase">
                TSX
              </span>
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-6">
              <code className="whitespace-pre">
                {CODE.map((line) => {
                  const lineKey = line.map(([text]) => text).join("") || "blank";
                  let offset = 0;
                  return (
                    <span key={lineKey}>
                      {line.map(([text, className]) => {
                        const tokenKey = `${offset}:${text}`;
                        offset += text.length;
                        return (
                          <span key={tokenKey} className={className}>
                            {text}
                          </span>
                        );
                      })}
                      {"\n"}
                    </span>
                  );
                })}
              </code>
            </pre>
          </div>

          <div className="overflow-hidden rounded-[24px] border border-white/80 bg-white/40 p-1.5 lg:col-span-5">
            <img
              src={codeBoard}
              alt="The schematic generated from the agent-light.kilby sheet"
              loading="lazy"
              className="h-full min-h-[320px] w-full rounded-[18px] object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
