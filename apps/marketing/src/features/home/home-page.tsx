import { GitHubIcon, ArrowDownIcon } from "../../components/icons";
import { LazyGlassBackground } from "../../components/glass-background-lazy";
import { Button } from "../../components/ui/button";
import productShot from "../../assets/product-shot.webp";
import { SITE } from "../../lib/site";
import { usePageMeta } from "../../lib/seo";
import { BentoGrid } from "./components/bento-grid";
import { CodeSection } from "./components/code-section";
import { CtaSection } from "./components/cta-section";
import { FaqSection } from "./components/faq-section";
import { ProvidersSection } from "./components/providers-section";

export function HomePage() {
  usePageMeta({
    title: `${SITE.name} | ${SITE.tagline}`,
    description: SITE.description,
    path: "/",
  });

  return (
    <>
      <main id="main" className="relative isolate">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-16 bottom-0 -z-10 overflow-hidden [mask-image:linear-gradient(to_bottom,black_78%,transparent_100%)]"
        >
          <LazyGlassBackground />
        </div>

        <section className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-6xl flex-col items-center px-5 pt-20 pb-16 sm:px-6 sm:pt-24 lg:pt-28">
          <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
            <h1 className="max-w-[680px] text-[2.75rem] leading-[1.06] font-medium tracking-[-0.01em] text-balance text-ink sm:text-6xl lg:text-[4rem]">
              Circuits, designed by agents.
            </h1>

            <p className="mt-7 max-w-[700px] text-md text-pretty text-header-ink">
              Kilby gives coding agents a circuit canvas: describe the board, simulate it, lay out
              the PCB, and print the case, all in the same thread.
            </p>

            <div className="mt-8 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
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
                className="btn-glass w-full sm:w-auto"
              >
                <GitHubIcon className="size-4" />
                View on GitHub
              </a>
            </div>
          </div>

          <div className="mt-16 w-full max-w-[1100px] rounded-[28px] border border-white/80 bg-white/45 p-2 shadow-[inset_0_1px_0_#fff,inset_0_0_0_1px_rgba(255,255,255,0.65),0_18px_50px_-18px_rgba(26,26,26,0.35)] ring-1 ring-black/[0.06] backdrop-blur-md">
            <img
              src={productShot}
              alt="A Kilby thread with an agent-generated case and its 3D STEP preview"
              className="block w-full rounded-[20px] shadow-[0_0_0_1px_rgba(26,26,26,0.12),0_1px_4px_rgba(26,26,26,0.08)]"
            />
          </div>
        </section>
      </main>

      <BentoGrid />
      <CodeSection />
      <ProvidersSection />
      <FaqSection />
      <CtaSection />
    </>
  );
}
