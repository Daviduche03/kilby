import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { CloseIcon, GitHubIcon, MenuIcon } from "./icons";
import { BrandMark } from "./brand-mark";
import { Button } from "./ui/button";
import { NAV_LINKS, SITE } from "../lib/site";

const navLinkClass =
  "inline-flex h-8 items-center px-3 text-sm text-header-ink transition-colors duration-150 hover:text-ink font-medium";
const iconButtonClass =
  "inline-flex size-8 items-center justify-center text-header-ink transition-colors duration-150 hover:text-ink";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const close = () => setOpen(false);

  // The header only gets a fill once content can slide under it, like the reference site.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 ${scrolled ? "bg-canvas" : "bg-transparent"}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-4 focus:z-50 focus:rounded-button focus:bg-canvas focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-ink"
      >
        Skip to content
      </a>

      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-5 sm:px-6">
        <Link to="/" onClick={close} className="flex items-center gap-2.5">
          <BrandMark className="size-[22px] text-primary" />
          <span className="text-base font-medium tracking-[-0.01em] text-ink">{SITE.name}</span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={navLinkClass}
              activeProps={{ className: "text-ink", "aria-current": "page" }}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={SITE.repositoryUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub"
            className={`${iconButtonClass} hidden sm:inline-flex`}
          >
            <GitHubIcon className="size-[18px]" />
          </a>
          <Button to="/download" className="hidden sm:inline-flex">
            Get started
          </Button>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            className={`${iconButtonClass} md:hidden`}
          >
            {open ? <CloseIcon className="size-5" /> : <MenuIcon className="size-5" />}
          </button>
        </div>
      </div>

      {open ? (
        <div id="mobile-nav" className="bg-canvas md:hidden">
          <nav
            aria-label="Mobile"
            className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-5 py-4"
          >
            {NAV_LINKS.map((link) => (
              <Link key={link.to} to={link.to} onClick={close} className={`${navLinkClass} py-2.5`}>
                {link.label}
              </Link>
            ))}
            <a
              href={SITE.repositoryUrl}
              target="_blank"
              rel="noreferrer"
              onClick={close}
              className={`${navLinkClass} py-2.5`}
            >
              GitHub
            </a>
            <Button to="/download" className="mt-2">
              Get started
            </Button>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
