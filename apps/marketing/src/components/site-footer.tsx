import { Link } from "@tanstack/react-router";

import { BrandMark } from "./brand-mark";
import { SITE } from "../lib/site";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Overview", to: "/" },
      { label: "Download", to: "/download" },
      { label: "Legal", to: "/legal" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Documentation", href: `${SITE.repositoryUrl}/tree/main/docs` },
      { label: "GitHub", href: SITE.repositoryUrl },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-line/70 bg-canvas text-ink">
      <div className="mx-auto w-full max-w-6xl px-5 py-20 sm:px-6">
        <div className="grid gap-14 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <Link to="/" className="inline-flex items-center gap-3">
              <BrandMark className="size-7 text-brand-400" />
              <span className="text-xl font-medium tracking-[-0.01em]">Kilby</span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-6 text-pretty text-ink-soft">
              {SITE.tagline}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:gap-16 lg:col-span-6">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <h2 className="text-[11px] font-medium tracking-[0.14em] text-ink-muted uppercase">
                  {column.title}
                </h2>
                <ul className="mt-4 space-y-3">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      {"to" in link ? (
                        <Link
                          to={link.to}
                          className="text-sm text-ink-soft transition-colors duration-150 hover:text-ink"
                        >
                          {link.label}
                        </Link>
                      ) : (
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm text-ink-soft transition-colors duration-150 hover:text-ink"
                        >
                          {link.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <p
          aria-hidden="true"
          className="footer-watermark pointer-events-none mt-12 pb-10 select-none text-[clamp(3.5rem,13vw,10rem)] leading-[0.8] font-medium tracking-[-0.04em]"
        >
          Kilby
        </p>

        <div className="mt-8 flex flex-col gap-3 border-t border-line/70 pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {SITE.copyrightYear} Kilby. All rights reserved.</p>
          <a href="#main" className="transition-colors duration-150 hover:text-ink">
            Back to top <span aria-hidden="true">↑</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
