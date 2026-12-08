import {
  canCreateProjectInEnvironment,
  getNewProjectPathPreview,
} from "@kilby/client-runtime/operations/projects";
import type { EnvironmentId } from "@kilby/contracts";
import { FolderIcon, FolderGit2Icon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useId, useState } from "react";
import { create } from "zustand";

import { useNewProject } from "../hooks/useNewProject";
import { useEnvironments } from "../state/environments";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { MiddleTruncate } from "./ui/middle-truncate";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./ui/select";

interface NewProjectRequest {
  readonly environmentId: EnvironmentId | null;
}

const useRequest = create<{ request: NewProjectRequest | null; session: number }>(() => ({
  request: null,
  session: 0,
}));

/** Opens the small, single-purpose new-project form. */
export function openNewProjectDialog(request: NewProjectRequest) {
  useRequest.setState((state) => ({ request, session: state.session + 1 }));
}

function close() {
  useRequest.setState({ request: null });
}

export function NewProjectDialogHost() {
  const request = useRequest((state) => state.request);
  const session = useRequest((state) => state.session);
  return request ? <NewProjectDialog key={session} request={request} /> : null;
}

function environmentLabel(label: string, isPrimary: boolean, gt: ReturnType<typeof useGT>): string {
  return isPrimary ? gt("This machine") : label;
}

function NewProjectDialog({ request }: { request: NewProjectRequest }) {
  const gt = useGT();
  const nameId = useId();
  const { environments } = useEnvironments();
  const createNewProject = useNewProject();

  const targets = environments
    .filter(
      (environment) =>
        canCreateProjectInEnvironment(environment.connection.phase) &&
        environment.serverConfig?.newProjectsRoot != null,
    )
    .map((environment) => ({
      environmentId: environment.environmentId,
      label: environmentLabel(
        environment.label,
        environment.entry.target._tag === "PrimaryConnectionTarget",
        gt,
      ),
      projectsRoot: environment.serverConfig?.newProjectsRoot ?? "",
      isPrimary: environment.entry.target._tag === "PrimaryConnectionTarget",
    }))
    .sort(
      (left, right) =>
        Number(right.isPrimary) - Number(left.isPrimary) || left.label.localeCompare(right.label),
    );

  const [environmentId, setEnvironmentId] = useState<EnvironmentId | null>(
    request.environmentId ?? targets[0]?.environmentId ?? null,
  );
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const target = targets.find((candidate) => candidate.environmentId === environmentId) ?? null;
  const pathPreview =
    target === null
      ? null
      : name.trim() === ""
        ? target.projectsRoot
        : getNewProjectPathPreview(target.projectsRoot, name);
  const canCreate = name.trim().length > 0 && target !== null && !submitting;

  const submit = async () => {
    if (!canCreate || target === null) return;
    setSubmitting(true);
    const created = await createNewProject({
      environmentId: target.environmentId,
      name: name.trim(),
      publishTo: null,
    });
    setSubmitting(false);
    if (created) close();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>New project</T>
            </DialogTitle>
            <DialogDescription>
              <T>A fresh Git repository for your circuit sheets.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="flex flex-col">
            {targets.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <Label>
                  <T>Machine</T>
                </Label>
                <Select
                  value={environmentId}
                  onValueChange={(value) => {
                    if (value) setEnvironmentId(value as EnvironmentId);
                  }}
                  items={targets.map((candidate) => ({
                    value: candidate.environmentId,
                    label: candidate.label,
                  }))}
                >
                  <SelectTrigger size="sm" aria-label={gt("Machine for the new project")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {targets.map((candidate) => (
                      <SelectItem key={candidate.environmentId} value={candidate.environmentId}>
                        {candidate.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={nameId}>
                <T>Project name</T>
              </Label>
              <Input
                id={nameId}
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={gt("My LED sequencer")}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>
                <T>Location</T>
              </Label>
              <div className="flex min-w-0 items-center gap-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2">
                <FolderGit2Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex min-w-0 font-mono text-muted-foreground text-xs">
                  {pathPreview === null ? (
                    <span>{gt("Choose a project name.")}</span>
                  ) : (
                    <MiddleTruncate value={pathPreview} />
                  )}
                </span>
              </div>
              <p className="text-muted-foreground text-xs">
                <T>Starts with a README, a project icon, and a first commit.</T>
              </p>
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={!canCreate}>
              {submitting ? gt("Creating…") : gt("Create project")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
