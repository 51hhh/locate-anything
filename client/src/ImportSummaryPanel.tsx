import { AlertCircle, CheckCircle2, FileWarning, XCircle } from "lucide-react";
import type { ImportSummary } from "./evaluation";

type Props = {
  summary: ImportSummary | null;
  matchedCount?: number;
  totalCount?: number;
};

export function ImportSummaryPanel({ summary, matchedCount = 0, totalCount = 0 }: Props) {
  if (!summary) {
    return (
      <div className="import-summary-empty">
        <FileWarning size={24} />
        <p>还未导入标注数据</p>
      </div>
    );
  }

  const matchRate = totalCount > 0 ? (matchedCount / totalCount) * 100 : 0;
  const unmatchedCount = totalCount - matchedCount;
  const hasIssues = summary.issues.length > 0;
  const hasUnmatched = unmatchedCount > 0;

  return (
    <div className="import-summary-panel">
      <div className="import-summary-header">
        <h3>导入摘要</h3>
        {!hasIssues && !hasUnmatched ? (
          <span className="summary-status success">
            <CheckCircle2 size={14} />
            导入成功
          </span>
        ) : (
          <span className="summary-status warning">
            <AlertCircle size={14} />
            需要注意
          </span>
        )}
      </div>

      <div className="import-stats-grid">
        <div className="import-stat">
          <div className="stat-label">导入文件</div>
          <div className="stat-value">{summary.files}</div>
        </div>

        <div className="import-stat">
          <div className="stat-label">标签文件</div>
          <div className="stat-value">{summary.labels}</div>
        </div>

        <div className="import-stat">
          <div className="stat-label">标注形状</div>
          <div className="stat-value">{summary.shapes}</div>
        </div>

        <div className="import-stat">
          <div className="stat-label">匹配率</div>
          <div className="stat-value">
            {matchRate.toFixed(1)}%
          </div>
        </div>
      </div>

      {totalCount > 0 && (
        <div className="import-match-detail">
          <div className="match-progress-bar">
            <div
              className="match-progress-fill success"
              style={{ width: `${matchRate}%` }}
            />
          </div>
          <div className="match-stats">
            <div className="match-stat success">
              <CheckCircle2 size={14} />
              <span>成功匹配: {matchedCount}</span>
            </div>
            {unmatchedCount > 0 && (
              <div className="match-stat error">
                <XCircle size={14} />
                <span>未匹配: {unmatchedCount}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {hasIssues && (
        <div className="import-issues">
          <div className="issues-header">
            <AlertCircle size={14} />
            <span>格式警告 ({summary.issues.length})</span>
          </div>
          <div className="issues-list">
            {summary.issues.slice(0, 5).map((issue, index) => (
              <div key={index} className="issue-item">
                <code className="issue-file">{issue.file}</code>
                <span className="issue-message">{issue.message}</span>
              </div>
            ))}
            {summary.issues.length > 5 && (
              <div className="issue-item more">
                还有 {summary.issues.length - 5} 个警告...
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
