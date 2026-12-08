import { Outlet } from "@tanstack/react-router";

import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";

export function SiteLayout() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <SiteHeader />
      <Outlet />
      <SiteFooter />
    </div>
  );
}
