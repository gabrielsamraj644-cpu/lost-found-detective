import type { AgentTrace } from "../../shared/types.ts";

const AGENT_LABELS: Record<AgentTrace["agent"], string> = {
  vision: "Vision agent",
  matching: "Matching agent",
  verification: "Verification agent",
  notification: "Notification agent",
  orchestrator: "Orchestrator",
};

const ICONS: Record<AgentTrace["status"], string> = {
  completed: "✓",
  started: "·",
  skipped: "–",
  failed: "!",
};

export function PipelineTrace({ trace }: { trace: AgentTrace[] }) {
  if (!trace.length) return null;
  return (
    <ol className="trace" aria-label="Agent pipeline log">
      {trace.map((step, index) => (
        <li key={`${step.agent}-${index}`}>
          <span className={`icon ${step.status}`} aria-hidden="true">
            {ICONS[step.status]}
          </span>
          <div>
            <div className="agent">{AGENT_LABELS[step.agent]}</div>
            <div className="summary">{step.summary}</div>
          </div>
          <span className="ms">{step.ms ? `${step.ms} ms` : "—"}</span>
          <span className="sr-only">{step.status}</span>
        </li>
      ))}
    </ol>
  );
}
