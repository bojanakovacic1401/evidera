import { randomUUID } from "node:crypto";
import type { ProjectInput, ProjectSummary } from "../shared/contracts.ts";
import { InputError } from "./domain/errors.ts";
import { primaryProjectId, sampleProjects, starterProject } from "./sampleProjects.ts";
import { Workspace } from "./workspace.ts";
import type { WorkspaceOptions } from "./workspace.ts";

interface Entry {
  summary: ProjectSummary;
  workspace: Workspace;
  loaded?: Promise<void>;
  autoload: boolean;
}

export class Projects {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly ai: WorkspaceOptions["ai"]) {
    for (const sample of sampleProjects) {
      const { id, grant, status, outflowMinor } = sample;
      this.entries.set(id, {
        summary: { id, grant, status, outflowMinor }, autoload: true,
        workspace: new Workspace({ id, grant, sample, ai }),
      });
    }
    this.entries.set(starterProject.id, {
      summary: starterProject, autoload: false,
      workspace: new Workspace({ id: starterProject.id, grant: starterProject.grant, ai }),
    });
  }

  summaries() {
    return [...this.entries.values()].map(({ summary, workspace, loaded, autoload }) => ({
      ...summary, outflowMinor: !loaded && autoload ? summary.outflowMinor : workspace.outflowMinor,
    }));
  }

  async workspace(id: unknown) {
    const key = id === undefined ? "starter" : id;
    const entry = typeof key === "string" ? this.entries.get(key) : undefined;
    if (!entry) throw new InputError(["Projekat nije pronađen.", "Project not found."], 404);
    if (entry.autoload) {
      entry.loaded ??= entry.workspace.loadDemo().then(() => undefined).catch(error => {
        entry.loaded = undefined;
        throw error;
      });
      await entry.loaded;
    }
    return entry.workspace;
  }

  create(input: ProjectInput): ProjectSummary {
    const id = randomUUID();
    const grant = { ...input, currency: "RSD" as const };
    const summary: ProjectSummary = { id, grant, status: "active", outflowMinor: 0 };
    this.entries.set(id, { summary, autoload: false, workspace: new Workspace({ id, grant, ai: this.ai }) });
    return summary;
  }

  get defaultProjectId() {
    return primaryProjectId;
  }
}
