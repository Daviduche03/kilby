import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";

import { DownloadPage } from "../features/download/download-page";
import { HomePage } from "../features/home/home-page";
import { LegalPage } from "../features/legal/legal-page";
import { NotFoundPage } from "./not-found-page";
import { SiteLayout } from "./site-layout";

const rootRoute = createRootRoute({
  component: SiteLayout,
  notFoundComponent: NotFoundPage,
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

const downloadRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/download",
  component: DownloadPage,
});

const legalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/legal",
  component: LegalPage,
});

const routeTree = rootRoute.addChildren([homeRoute, downloadRoute, legalRoute]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
