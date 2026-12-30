import type { ChangeView } from "../types";
import { figureMove } from "../../shared/numbers";
import { readableLine } from "../../shared/text";
import { formatDate, formatDateTime, timeAgo } from "../lib/time";

type Props = { change: ChangeView; now: number };

export function ChangeCard({ change, now }: Props) {
  const headingId = `change-${change._id}`;
  return (
    <article className="change" aria-labelledby={headingId}>
      <header className="change-header">
        {change.archivedAt !== undefined ? (
          <h4 id={headingId}>
            Changes since the archived copy of{" "}
            <time dateTime={new Date(change.archivedAt).toISOString()}>{formatDate(change.archivedAt)}</time>
            <span className="muted"> (compared {timeAgo(change.detectedAt, now)})</span>
          </h4>
        ) : (
          <h4 id={headingId}>
            Changed <time dateTime={new Date(change.detectedAt).toISOString()}>{formatDateTime(change.detectedAt)}</time>
            <span className="muted"> ({timeAgo(change.detectedAt, now)})</span>
          </h4>
        )}
        <p className="change-counts">
          <span className="count-add">+{change.added} added</span>
          <span className="count-remove">−{change.removed} removed</span>
          {change.archivedAt !== undefined ? <span className="badge badge-archive">Internet Archive</span> : null}
          {change.source === "fixture" ? <span className="badge badge-synthetic">Synthetic</span> : null}
        </p>
      </header>

      {change.numberChanges.length > 0 ? (
        <div className="figures">
          <h5>Figures that changed</h5>
          <ul>
            {change.numberChanges.map((figure, index) => {
              const move = figureMove(figure.before, figure.after);
              return (
                <li key={index}>
                  <span className="figure">
                    <del>{figure.before}</del>
                    <span aria-hidden="true"> → </span>
                    <span className="sr-only"> changed to </span>
                    <ins>{figure.after}</ins>
                  </span>
                  {move !== null ? (
                    <span className="figure-move">{move}</span>
                  ) : null}
                  <span className="figure-line">{readableLine(figure.line)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="diff" role="group" aria-label="Changed lines">
        {change.lines.map((line, index) =>
          line.kind === "gap" ? (
            <div key={index} className="diff-gap">
              {line.skipped === 1 ? "1 unchanged line" : `${line.skipped} unchanged lines`}
            </div>
          ) : (
            <div key={index} className={`diff-line diff-${line.kind}`}>
              <span className="diff-sign" aria-hidden="true">
                {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
              </span>
              <span className="sr-only">{line.kind === "add" ? "Added: " : line.kind === "remove" ? "Removed: " : ""}</span>
              <span className="diff-text">{line.text === "" ? " " : line.text}</span>
            </div>
          ),
        )}
      </div>
      {change.approximate ? (
        <p className="note">This page changed a lot, so the line matching above is approximate.</p>
      ) : null}
      {change.truncated ? <p className="note">Some lines were shortened or left out to keep this record small.</p> : null}
    </article>
  );
}
