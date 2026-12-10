export const SITE = {
  name: "Kilby",
  copyrightYear: 2026,
  tagline: "Circuits, designed by agents.",
  description:
    "Kilby gives coding agents a circuit canvas: describe a board, simulate it, lay out the PCB, and print the case, all in one thread.",
  url: "https://t3.codes",
  repositoryUrl: "https://github.com/Daviduche03/kilby",
  releasesUrl: "https://github.com/Daviduche03/kilby/releases",
} as const;

export const NAV_LINKS = [
  { label: "Overview", to: "/" },
  { label: "Download", to: "/download" },
  { label: "Legal", to: "/legal" },
] as const;
