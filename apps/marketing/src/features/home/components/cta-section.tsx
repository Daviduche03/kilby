import { Link } from "@tanstack/react-router";

import { ArrowDownIcon } from "../../../components/icons";
import { LazyGlassBackground } from "../../../components/glass-background-lazy";
import { Button } from "../../../components/ui/button";
import { SITE } from "../../../lib/site";

const PLATFORMS = ["macOS", "Windows", "Linux", "iOS", "Android"] as const;

export function CtaSection() {
  return (
    <section className="bg-canvas px-5 pb-32 sm:px-6">
      <div className="relative isolate mx-auto w-full max-w-6xl overflow-hidden rounded-[32px] border border-white/60 p-8 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] sm:p-14">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <LazyGlassBackground />
        </div>
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-7">
            <p className="text-xs font-medium tracking-[0.14em] text-brand-700 uppercase">
              Get started
            </p>
            <h2 className="mt-4 text-4xl leading-[1.05] font-medium tracking-[-0.02em] text-balance text-ink sm:text-6xl">
              Describe the board. Ship the case.
            </h2>
            <p className="mt-5 max-w-md text-base leading-7 text-pretty text-ink-soft">
              Download the app, or point it at a server you already own. The first turn can be a
              circuit.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                to="/download"
                icon={<ArrowDownIcon className="size-4" />}
                className="w-full sm:w-auto"
              >
                Download
              </Button>
              <a
                href={SITE.repositoryUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-ink transition-colors duration-150 hover:bg-black/5"
              >
                View on GitHub
                <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-[24px] border border-white/70 bg-white/55 p-2 backdrop-blur-md">
              <div className="rounded-[18px] bg-white/40 p-6">
                <p className="text-[11px] font-medium tracking-[0.14em] text-ink-muted uppercase">
                  Available on
                </p>
                <ul className="mt-4 space-y-2.5">
                  {PLATFORMS.map((platform) => (
                    <li key={platform} className="text-sm text-ink">
                      {platform}
                    </li>
                  ))}
                </ul>
                <Link
                  to="/download"
                  className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary transition-colors duration-150 hover:text-brand-700"
                >
                  All downloads
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
