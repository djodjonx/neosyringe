import { useInterface } from '@djodjonx/neosyringe';

// This folder stands in for a package shared between applications (`@acme/kit`). It is a folder of this example, not a
// published package: the pilot proves a token and a class declared in another file are wired like local ones, and nothing
// about a token that crosses a package boundary (see the workspace-consumer proof for that).

export interface Audit {
  add(entry: string): void;
  entries(): readonly string[];
}

export const auditToken = useInterface<Audit>();

export class MemoryAudit implements Audit {
  private readonly lines: string[] = [];

  add(entry: string): void {
    this.lines.push(entry);
  }

  entries(): readonly string[] {
    return this.lines;
  }
}
