import { useEffect } from "react";

import { SITE } from "./site";

interface PageMeta {
  readonly title: string;
  readonly description: string;
  readonly path: string;
}

function setMetaTag(name: string, content: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (tag === null) {
    tag = document.createElement("meta");
    tag.name = name;
    document.head.append(tag);
  }
  tag.content = content;
}

function setCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (link === null) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.append(link);
  }
  link.href = href;
}

/** Client-side routing has no server-rendered head, so each page owns its title and description. */
export function usePageMeta({ title, description, path }: PageMeta) {
  useEffect(() => {
    document.title = title;
    setMetaTag("description", description);
    setCanonical(new URL(path, SITE.url).href);
  }, [title, description, path]);
}
