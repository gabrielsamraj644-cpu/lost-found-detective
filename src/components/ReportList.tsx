import type { ItemReport } from "../../shared/types.ts";

function relative(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "unknown time";
  const diff = Date.now() - then;
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

export function ReportList({
  reports,
  emptyText,
}: {
  reports: ItemReport[];
  emptyText: string;
}) {
  if (!reports.length) {
    return <p className="empty">{emptyText}</p>;
  }

  return (
    <ul className="report-list">
      {reports.map((report) => (
        <li className="report-item" key={report.id}>
          {report.photoUrl ? (
            <img src={report.photoUrl} alt={`${report.title}`} loading="lazy" />
          ) : (
            <div className="report-ph" aria-hidden="true">
              no photo
            </div>
          )}
          <div>
            <div className="report-title">
              <span className={`tag ${report.kind}`}>{report.kind}</span>
              {report.title}
              {report.status === "resolved" && <span className="tag resolved">returned</span>}
            </div>
            <p className="report-meta">
              {report.location} · {relative(report.occurredAt)} · {report.category.replace("-", " ")}
            </p>
            <p className="report-desc">{report.description}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
