import { ArrowDownIcon } from "../../components/icons";
import { SITE } from "../../lib/site";
import { usePageMeta } from "../../lib/seo";

// Bump with each release: asset names embed the version (Kilby-<version>-<arch>.<ext>),
// except the Linux AppImage, whose published name carries no version.
const RELEASE_VERSION = "0.0.1";
const assetUrl = (asset: string) =>
  `${SITE.releasesUrl}/latest/download/Kilby-${RELEASE_VERSION}-${asset}`;

const PLATFORMS = [
  {
    name: "macOS",
    format: ".dmg",
    detail: "Apple Silicon (arm64). Intel build on the releases page.",
    href: assetUrl("arm64.dmg"),
  },
  {
    name: "Windows",
    format: ".exe",
    detail: "Windows 10 and 11, x64.",
    href: assetUrl("x64.exe"),
  },
  {
    name: "Linux",
    format: ".AppImage",
    detail: "Any x64 distribution, portable and self-contained.",
    href: `${SITE.releasesUrl}/latest/download/Kilby-x86_64.AppImage`,
  },
] as const;

const REQUIREMENTS = [
  { label: "macOS", detail: "13 or later" },
  { label: "Windows", detail: "10 or 11" },
  { label: "Linux", detail: "x64, glibc" },
] as const;

export function DownloadPage() {
  usePageMeta({
    title: `Download ${SITE.name}`,
    description: "Download Kilby for macOS, Windows, and Linux.",
    path: "/download",
  });

  return (
    <main id="main" className="bg-canvas">
      <section className="mx-auto w-full max-w-6xl px-5 pt-20 pb-16 sm:px-6">
        <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <img src="/kilby-512.png" alt="" className="size-20 rounded-[20px]" />
          <p className="mt-7 text-xs font-medium tracking-[0.14em] text-primary uppercase">
            Download
          </p>
          <h1 className="mt-4 text-5xl font-medium tracking-[-0.02em] text-balance text-ink sm:text-6xl">
            Get Kilby.
          </h1>
          <p className="mt-4 text-lg leading-7 text-pretty text-ink-soft">
            The desktop app for macOS, Windows, and Linux. It is a client: your server, agents, and
            boards stay on hardware you own.
          </p>
        </div>

        <div className="mt-14 grid gap-4 sm:grid-cols-3">
          {PLATFORMS.map((platform) => (
            <a
              key={platform.name}
              href={platform.href}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col rounded-[20px] border border-white/80 bg-brand-50 p-6 transition-colors duration-150 hover:bg-brand-100"
            >
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-xl font-medium text-ink">{platform.name}</h2>
                <span className="rounded-button bg-white/70 px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                  {platform.format}
                </span>
              </div>
              <p className="mt-2 text-sm leading-6 text-ink-soft">{platform.detail}</p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-primary">
                Get the build
                <ArrowDownIcon className="size-4" />
              </span>
            </a>
          ))}
        </div>
        <p className="mt-6 text-center text-sm text-ink-muted">
          Every build and checksum is published on GitHub.
        </p>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 pb-24 sm:px-6">
        <div className="rounded-[24px] border border-white/80 bg-white/50 p-6 sm:p-8">
          <div className="grid gap-6 sm:grid-cols-3">
            {REQUIREMENTS.map((requirement) => (
              <div key={requirement.label}>
                <p className="text-[11px] font-medium tracking-[0.14em] text-ink-muted uppercase">
                  {requirement.label}
                </p>
                <p className="mt-2 text-sm text-ink">{requirement.detail}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 border-t border-line/60 pt-6 text-sm leading-6 text-ink-soft">
            <span className="font-medium text-ink">Beta builds are unsigned.</span> On macOS,
            right-click the app and choose Open the first time.
          </p>
        </div>
      </section>
    </main>
  );
}
