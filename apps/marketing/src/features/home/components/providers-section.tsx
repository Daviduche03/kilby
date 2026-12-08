import { ArrowDownIcon } from "../../../components/icons";
import { Button } from "../../../components/ui/button";

const PROVIDERS = ["Codex", "Claude Code", "Cursor", "Grok", "OpenCode", "Antigravity"] as const;

export function ProvidersSection() {
  return (
    <section className="bg-canvas pt-8 pb-32">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-5">
            <p className="text-xs font-medium tracking-[0.14em] text-primary uppercase">
              Providers
            </p>
            <h2 className="mt-4 text-4xl font-medium tracking-[-0.02em] text-balance text-ink">
              Bring your own agent.
            </h2>
            <p className="mt-4 max-w-md text-base leading-7 text-pretty text-ink-soft">
              Kilby runs the coding agents you already pay for. Point one at a board and keep the
              subscription you have.
            </p>
            <Button
              to="/download"
              icon={<ArrowDownIcon className="size-4" />}
              className="mt-8 w-full sm:w-auto"
            >
              Download
            </Button>
          </div>

          <div className="lg:col-span-7">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {PROVIDERS.map((provider) => (
                <div
                  key={provider}
                  className="flex items-center gap-2.5 rounded-[14px] border border-white/85 bg-white/65 px-4 py-4 text-[15px] font-medium text-ink backdrop-blur-sm"
                >
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
                  {provider}
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-ink-muted">
              Each one runs on your machine, with its own auth and its own limits.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
