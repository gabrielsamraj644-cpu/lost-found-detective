import type { AgentTrace } from "../../shared/types.ts";
import { AlertIcon, CheckIcon, DashIcon } from "./Icons.tsx";

const AGENT_LABELS: Record<AgentTrace["agent"], string> = {
  vision: "Vision agent",
  matching: "Matching agent",
  verification: "Verification agent",
  notification: "Notification agent",
  orchestrator: "Orchestrator",
};

const STATUS_LABELS: Record<AgentTrace["status"], string> = {
  completed: "completed",
  started: "started",
  skipped: "skipped",
  failed: "failed",
};

function StatusIcon({ status }: { status: AgentTrace["status"] }) {
  if (status === "failed") return <AlertIcon />;
  if (status === "completed") return <CheckIcon />;
  return <DashIcon />;
}

export function PipelineTrace({ trace }: { trace: AgentTrace[] }) {
  if (!trace.length) return null;
  return (
    <ol className="trace" aria-label="Agent pipeline log">
      {trace.map((step, index) => (
        <li key={`${step.agent}-${index}`}>
          <span className={`trace-icon ${step.status}`} aria-hidden="true">
            <StatusIcon status={step.status} />
          </span>
          <div>
            <div className="trace-agent">{AGENT_LABELS[step.agent]}</div>
            <p className="trace-summary">{step.summary}</p>
            <span className="sr-only">{STATUS_LABELS[step.status]}</span>
          </div>
          <span className="trace-ms">{step.ms ? `${step.ms} ms` : "—"}</span>
        </li>
      ))}
    </ol>
  );
}
