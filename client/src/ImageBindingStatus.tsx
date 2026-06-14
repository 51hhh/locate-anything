import { AlertCircle, CheckCircle2, FolderOpen, Info } from "lucide-react";
import { Button } from "@cloudflare/kumo/components/button";

type Props = {
  missingCount: number;
  totalCount: number;
  onBindImages: () => void;
};

export function ImageBindingStatus({ missingCount, totalCount, onBindImages }: Props) {
  if (totalCount === 0) return null;

  const allBound = missingCount === 0;
  const boundCount = totalCount - missingCount;
  const bindRate = totalCount > 0 ? (boundCount / totalCount) * 100 : 0;

  if (allBound) {
    return (
      <div className="image-binding-status success">
        <div className="binding-status-icon">
          <CheckCircle2 size={16} />
        </div>
        <div className="binding-status-content">
          <div className="binding-status-title">
            所有图片已绑定 ({totalCount} 个文件)
          </div>
          <div className="binding-status-hint">
            页面刷新后会自动恢复（如果已授权文件夹访问权限）
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="image-binding-status warning">
      <div className="binding-status-icon">
        <AlertCircle size={16} />
      </div>
      <div className="binding-status-content">
        <div className="binding-status-title">
          需要绑定图片文件 ({missingCount} / {totalCount} 缺失)
        </div>
        <div className="binding-progress-bar">
          <div
            className="binding-progress-fill"
            style={{ width: `${bindRate}%` }}
          />
        </div>
        <div className="binding-status-actions">
          <Button
            size="sm"
            variant="primary"
            icon={<FolderOpen size={14} />}
            onClick={onBindImages}
          >
            选择图片文件夹
          </Button>
          <span className="binding-status-hint">
            选择包含图片的文件夹以自动匹配
          </span>
        </div>
      </div>
    </div>
  );
}

export function FileSystemPermissionTip() {
  return (
    <div className="permission-tip">
      <div className="permission-tip-icon">
        <Info size={14} />
      </div>
      <div className="permission-tip-content">
        <strong>提示：</strong>
        选择文件夹时勾选"记住此决定"，页面刷新后可自动恢复图片。
      </div>
    </div>
  );
}
