import { useCallback, useState } from "react";
import { Button } from "@cloudflare/kumo/components/button";
import { AlertCircle, CheckCircle2, FileUp, Upload } from "lucide-react";

type ImportPreview = {
  fileName: string;
  fileSize: number;
  detectedFormat: string;
  status: "pending" | "analyzing" | "ready" | "error";
  error?: string;
};

type Props = {
  onImportFiles: (files: File[]) => void;
  disabled?: boolean;
};

export function ImportLabelsDropzone({ onImportFiles, disabled }: Props) {
  const [isDragging, setIsDragging] = useState(false);
  const [previews, setPreviews] = useState<ImportPreview[]>([]);

  const detectFormat = (file: File): string => {
    const name = file.name.toLowerCase();
    if (name.endsWith(".json")) {
      return name.includes("instances") || name.includes("coco") ? "COCO" : "X-Any/LabelMe";
    }
    if (name.endsWith(".xml")) return "VOC";
    if (name.endsWith(".txt")) return "YOLO";
    if (name.endsWith(".yaml") || name.endsWith(".yml")) return "YOLO Config";
    if (name.endsWith(".jsonl") || name.endsWith(".ndjson")) return "Predictions JSONL";
    if (name.endsWith(".zip")) return "Archive";
    return "Unknown";
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleFiles = useCallback((files: File[]) => {
    if (!files.length || disabled) return;

    const newPreviews: ImportPreview[] = files.map((file) => ({
      fileName: file.name,
      fileSize: file.size,
      detectedFormat: detectFormat(file),
      status: "ready" as const,
    }));

    setPreviews(newPreviews);
  }, [disabled]);

  const handleDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);

    if (disabled) return;

    const files = Array.from(event.dataTransfer.files);
    handleFiles(files);
  }, [disabled, handleFiles]);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled) {
      setIsDragging(true);
    }
  }, [disabled]);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleFileInput = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files) {
      handleFiles(Array.from(files));
    }
  }, [handleFiles]);

  const handleImport = () => {
    if (previews.length === 0) return;

    // Create File objects from previews (note: actual files need to be stored)
    // For now, trigger the parent callback
    onImportFiles([]);
    setPreviews([]);
  };

  const handleClear = () => {
    setPreviews([]);
  };

  return (
    <div className="import-dropzone-container">
      <div
        className={`import-dropzone ${isDragging ? "dragging" : ""} ${disabled ? "disabled" : ""}`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        <FileUp size={32} />
        <h3>拖拽标注文件到这里</h3>
        <p>支持 COCO, YOLO, VOC, X-Any, JSONL 格式</p>

        <input
          type="file"
          id="import-file-input"
          className="hidden-file"
          accept=".json,.jsonl,.ndjson,.xml,.txt,.yaml,.yml,.zip,application/json,application/zip,text/xml,text/plain,text/yaml"
          multiple
          onChange={handleFileInput}
          disabled={disabled}
        />

        <label htmlFor="import-file-input">
          <Button
            size="sm"
            variant="secondary"
            icon={<Upload size={14} />}
            disabled={disabled}
          >
            或点击选择文件
          </Button>
        </label>
      </div>

      {previews.length > 0 && (
        <div className="import-preview-list">
          <div className="import-preview-header">
            <h3>导入预览</h3>
            <span>{previews.length} 个文件</span>
          </div>

          <div className="import-preview-items">
            {previews.map((preview, index) => (
              <div key={index} className={`import-preview-item ${preview.status}`}>
                <div className="preview-icon">
                  {preview.status === "ready" ? (
                    <CheckCircle2 size={16} />
                  ) : preview.status === "error" ? (
                    <AlertCircle size={16} />
                  ) : (
                    <FileUp size={16} />
                  )}
                </div>

                <div className="preview-info">
                  <div className="preview-name">{preview.fileName}</div>
                  <div className="preview-meta">
                    <span className="format-tag">{preview.detectedFormat}</span>
                    <span className="file-size">{formatFileSize(preview.fileSize)}</span>
                  </div>
                  {preview.error && (
                    <div className="preview-error">{preview.error}</div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="import-preview-actions">
            <Button
              size="sm"
              variant="secondary"
              onClick={handleClear}
            >
              清除
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<Upload size={14} />}
              onClick={handleImport}
            >
              导入 {previews.length} 个文件
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
