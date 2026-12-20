"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  addExistingAgentAction,
  createAgentAction,
  regenerateAgentTokenAction,
  removeAgentFromProjectAction,
  revokeAgentAction,
  updateAgentRoleAction,
} from "@/lib/actions";
import type { AgentView, OwnedAgentSummary } from "@/lib/types";
import { AgentBadge } from "./agent-badge";
import { LocalTime } from "./local-time";
import { SelectField } from "./select-field";
import { dangerButtonClass, fieldClass, primaryButtonClass, quietButtonClass } from "./ui";

export function AgentsSettings({
  projectId,
  agents,
  availableAgents,
}: {
  projectId: string;
  agents: AgentView[];
  availableAgents: OwnedAgentSummary[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"read" | "edit">("edit");
  const [existingAgentId, setExistingAgentId] = useState(availableAgents[0]?.id ?? "");
  const [existingRole, setExistingRole] = useState<"read" | "edit">("edit");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ label: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await createAgentAction(projectId, { name, role });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setName("");
    setRevealed({ label: result.agent.name, token: result.token });
    setCopied(false);
    router.refresh();
  }

  async function onAddExisting(event: React.FormEvent) {
    event.preventDefault();
    if (!existingAgentId) return;
    setPending(true);
    setError(null);
    const result = await addExistingAgentAction(projectId, existingAgentId, existingRole);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function onCopyToken() {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy token to clipboard.");
    }
  }

  async function onChangeRole(agentId: string, nextRole: string) {
    setError(null);
    const result = await updateAgentRoleAction(projectId, agentId, nextRole);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function onRegenerate(agent: AgentView) {
    if (!window.confirm(`Regenerate token for "${agent.name}"? The previous token will stop working immediately.`)) {
      return;
    }
    setPending(true);
    setError(null);
    const result = await regenerateAgentTokenAction(projectId, agent.id);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRevealed({ label: agent.name, token: result.token });
    setCopied(false);
    router.refresh();
  }

  async function onRevoke(agent: AgentView) {
    if (!window.confirm(`Revoke "${agent.name}"? Its token will stop working immediately across all projects. Existing tasks and comments stay.`)) {
      return;
    }
    setPending(true);
    setError(null);
    const result = await revokeAgentAction(projectId, agent.id);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function onRemove(agent: AgentView) {
    if (!window.confirm(`Remove "${agent.name}" from this project?`)) return;
    setPending(true);
    setError(null);
    const result = await removeAgentFromProjectAction(projectId, agent.id);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <section className="mt-6 rounded-2xl border border-border bg-background p-6 shadow-xs">
      <h2 className="text-base font-semibold text-foreground">Agents</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Create AI agent identities with a bearer token for the REST API (<code className="text-xs">/api/v1</code>) and
        MCP (<code className="text-xs">/api/v1/mcp</code>). Agents cannot delete tasks or manage project settings.
      </p>

      {error ? (
        <p className="mt-4 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">
          {error}
        </p>
      ) : null}

      {revealed ? (
        <div className="mt-4 rounded-xl border border-brand/30 bg-brand-soft/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Token for {revealed.label}</p>
            <button
              type="button"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
              onClick={() => setRevealed(null)}
            >
              Dismiss
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Copy this token now. It is stored as a SHA-256 hash and will not be shown again.
          </p>
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input readOnly value={revealed.token} className={`${fieldClass} font-mono text-xs`} />
            <button type="button" className={primaryButtonClass} onClick={onCopyToken}>
              {copied ? "Copied!" : "Copy token"}
            </button>
          </div>
        </div>
      ) : null}

      <form onSubmit={onCreate} className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={200}
          placeholder="Agent name (e.g. clean-rev)"
          className={fieldClass}
        />
        <SelectField
          value={role}
          onValueChange={(v) => setRole(v === "read" ? "read" : "edit")}
          ariaLabel="Agent access"
          className="sm:max-w-40"
          options={[
            { value: "edit", label: "Edit" },
            { value: "read", label: "Read" },
          ]}
        />
        <button type="submit" className={primaryButtonClass} disabled={pending}>
          {pending ? "Creating…" : "Create agent"}
        </button>
      </form>

      {availableAgents.length > 0 ? (
        <form onSubmit={onAddExisting} className="mt-3 flex flex-col gap-3 border-t border-border/70 pt-3 sm:flex-row">
          <SelectField
            value={existingAgentId}
            onValueChange={setExistingAgentId}
            ariaLabel="Existing agent"
            options={availableAgents.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` }))}
          />
          <SelectField
            value={existingRole}
            onValueChange={(v) => setExistingRole(v === "read" ? "read" : "edit")}
            ariaLabel="Existing agent access"
            className="sm:max-w-40"
            options={[
              { value: "edit", label: "Edit" },
              { value: "read", label: "Read" },
            ]}
          />
          <button type="submit" className={quietButtonClass} disabled={pending}>
            Add existing
          </button>
        </form>
      ) : null}

      <ul className="mt-4 divide-y divide-border">
        {agents.length === 0 ? (
          <li className="py-3 text-sm text-muted-foreground">No agents on this project yet.</li>
        ) : null}
        {agents.map((agent) => {
          const revoked = Boolean(agent.revokedAt);
          return (
            <li key={agent.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-foreground">{agent.name}</p>
                  <AgentBadge />
                  {revoked ? (
                    <span className="rounded-full bg-critical/10 px-2 py-0.5 text-[11px] font-medium text-critical">
                      Revoked
                    </span>
                  ) : (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      Active
                    </span>
                  )}
                </div>
                <p className="mt-0.5 font-mono text-xs text-muted-foreground">{agent.id}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Created <LocalTime iso={agent.createdAt} />
                  {agent.lastUsedAt ? (
                    <>
                      {" "}
                      &middot; Last used <LocalTime iso={agent.lastUsedAt} />
                    </>
                  ) : (
                    " · Never used"
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!revoked ? (
                  <>
                    <SelectField
                      value={agent.role}
                      onValueChange={(value) => onChangeRole(agent.id, value)}
                      ariaLabel={`Access for ${agent.name}`}
                      className="w-28"
                      options={[
                        { value: "read", label: "Read" },
                        { value: "edit", label: "Edit" },
                      ]}
                    />
                    <button
                      type="button"
                      className={quietButtonClass}
                      disabled={pending}
                      onClick={() => onRegenerate(agent)}
                    >
                      Regenerate
                    </button>
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={pending}
                      onClick={() => onRevoke(agent)}
                    >
                      Revoke
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className={quietButtonClass}
                  disabled={pending}
                  onClick={() => onRemove(agent)}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
