import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  HouseIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useGT } from "gt-react";
import { memo } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import {
  resolveEnvironmentIdentificationPillLabel,
  useEnvironmentStageLabel,
} from "../../environmentIdentification";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SidebarFooter, SidebarMenu, SidebarTrigger, useSidebar } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
  actions,
}: {
  isElectron: boolean;
  actions?: ReactNode;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)+1px-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger aria-label={gt("Toggle main sidebar")} />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
        <div className="flex shrink-0 items-center gap-1">
          <SidebarBrand />
        </div>
        {pillLabel ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
        {actions ? <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
    </div>
  );
});

export function AppTitlebar() {
  const gt = useGT();
  return (
    <header className="relative z-30 hidden h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1 bg-sidebar pr-3 pl-[var(--workspace-controls-left)] drag-region wco:pr-(--workspace-native-controls-inset) md:flex">
      <HistoryNavigationButton direction="back" />
      <HistoryNavigationButton direction="forward" />
      <SidebarTrigger aria-label={gt("Toggle main sidebar")} />
    </header>
  );
}

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-(--sidebar-brand-left) flex gap-1">
        <SidebarBrandMark />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({ direction }: { direction: HistoryDirection }) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt("Go back") : gt("Go forward");
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            className="[-webkit-app-region:no-drag]"
            disabled={!enabled}
            onClick={() => navigateHistory(direction)}
            size="icon-sm"
            variant="ghost"
          />
        }
      >
        <Icon className="size-3.5" />
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        {label}
        {shortcutLabel ? ` (${shortcutLabel})` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

function SidebarBrand() {
  const gt = useGT();
  return (
    <Link
      aria-label={gt("Kilby home")}
      className="relative z-10 ml-(--sidebar-brand-left) hidden h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md text-foreground outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset md:flex"
      to="/"
    >
      <SidebarBrandMark />
    </Link>
  );
}

function SidebarBrandMark() {
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight">
      <svg
        aria-hidden="true"
        viewBox="0 0 200 200"
        className="size-[1.45em] shrink-0 fill-current text-brand"
      >
        <rect x="135" y="36" width="32" height="26" rx="5" transform="rotate(45 151 49)" />
        <rect x="33" y="138" width="32" height="26" rx="5" transform="rotate(45 49 151)" />
        <circle cx="100" cy="100" r="66" fill="none" stroke="currentColor" strokeWidth="23" />
        <circle cx="100" cy="100" r="37" fill="none" stroke="currentColor" strokeWidth="15" />
        <circle cx="100" cy="100" r="11" />
      </svg>
      <span className="truncate text-foreground [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1">
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Kilby"}
      </span>
    </span>
  );
}

function SidebarUtilityRailItem({
  active,
  icon,
  label,
  onClick,
}: {
  active?: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-current={active ? "page" : undefined}
            onClick={onClick}
            className={cn(
              "grid size-8 shrink-0 cursor-pointer place-items-center rounded-(--control-radius) border border-transparent transition-colors [&_svg]:size-4",
              active
                ? "bg-accent text-foreground"
                : "text-muted-foreground hover:bg-accent/40 hover:text-foreground",
            )}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipPopup side="right">{label}</TooltipPopup>
    </Tooltip>
  );
}

const SidebarUtilityRailItems = memo(function SidebarUtilityRailItems() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isOnUtilityPage = isSidebarUtilityPage(pathname);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };
  const handleUsageClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/usage" });
  };
  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };
  const handleHomeClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    <>
      <SidebarUtilityRailItem
        active={!isOnUtilityPage}
        icon={<HouseIcon />}
        label={gt("Home")}
        onClick={handleHomeClick}
      />
      {isOnUtilityPage ? (
        <SidebarUtilityRailItem
          icon={<ArrowLeftIcon />}
          label={gt("Back")}
          onClick={handleBackClick}
        />
      ) : null}
      {pullRequestsSupported ? (
        <SidebarUtilityRailItem
          active={pathname === "/pull-requests"}
          icon={<PullRequestGlyph.pullRequest />}
          label={gt("Pull requests")}
          onClick={handlePullRequestsClick}
        />
      ) : null}
      {issuesSupported ? (
        <SidebarUtilityRailItem
          active={pathname === "/issues"}
          icon={<IssueGlyph.issue />}
          label={gt("Issues", { $context: "sidebar link to the list of issues" })}
          onClick={handleIssuesClick}
        />
      ) : null}
      <SidebarUtilityRailItem
        active={pathname === "/usage"}
        icon={<ChartNoAxesColumnIcon />}
        label={gt("Usage")}
        onClick={handleUsageClick}
      />
      <SidebarUtilityRailItem
        active={pathname === "/settings"}
        icon={<SettingsIcon />}
        label={gt("Settings")}
        onClick={handleSettingsClick}
      />
    </>
  );
});

export const SidebarUtilityRail = memo(function SidebarUtilityRail() {
  const gt = useGT();
  return (
    <nav
      aria-label={gt("Workspace")}
      className="relative z-20 hidden w-12 shrink-0 flex-col items-center gap-1 bg-sidebar px-2 pt-2 pb-2 md:flex"
    >
      <SidebarUtilityRailItems />
    </nav>
  );
});

export const SidebarUtilityRailSheet = memo(function SidebarUtilityRailSheet() {
  const gt = useGT();
  return (
    <nav
      aria-label={gt("Workspace")}
      className="flex w-10 shrink-0 flex-col items-center gap-0.5 border-r border-border/70 px-1 py-2 md:hidden"
    >
      <SidebarUtilityRailItems />
    </nav>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter() {
  return (
    <SidebarFooter>
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
      <SidebarMenu className="flex-row items-center">
        <SidebarThreadUndoNotice />
        <SidebarUpdatePill />
      </SidebarMenu>
    </SidebarFooter>
  );
});
