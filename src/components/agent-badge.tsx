import { isAgentId } from "@/lib/domain";

export function AgentBadge() {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-brand/25 bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-strong"
      title="AI Agent"
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2.5" y="4.5" width="11" height="9" rx="2" />
        <path d="M8 2v2.5" />
        <circle cx="6" cy="9" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="10" cy="9" r="0.9" fill="currentColor" stroke="none" />
      </svg>
      Bot
    </span>
  );
}

export function ActorName({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className ?? ""}`}>
      <span>{name}</span>
      {isAgentId(id) ? <AgentBadge /> : null}
    </span>
  );
}
