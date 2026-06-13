import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@cloudflare/kumo/components/button";
import { useI18n } from "./i18n";

type Transform = {
  scale: number;
  translateX: number;
  translateY: number;
};

type Props = {
  leftImageUrl: string;
  rightImageUrl: string;
  leftOverlay: React.ReactNode;
  rightOverlay: React.ReactNode;
  leftTitle: string;
  rightTitle: string;
  leftCount: number;
  rightCount: number;
  imageWidth: number;
  imageHeight: number;
  onClose: () => void;
};

export function SyncedImageViewer({
  leftImageUrl,
  rightImageUrl,
  leftOverlay,
  rightOverlay,
  leftTitle,
  rightTitle,
  leftCount,
  rightCount,
  imageWidth,
  imageHeight,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [transform, setTransform] = useState<Transform>({
    scale: 1,
    translateX: 0,
    translateY: 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const leftPaneRef = useRef<HTMLDivElement>(null);

  // 初始化：自动适配并居中
  useEffect(() => {
    if (!leftPaneRef.current || !imageWidth || !imageHeight) return;

    const paneRect = leftPaneRef.current.getBoundingClientRect();

    // 防御性检查：确保 pane 已完成布局
    if (paneRect.width === 0 || paneRect.height === 0) {
      console.warn('Pane not yet rendered, skipping initialization');
      return;
    }

    const scaleX = paneRect.width / imageWidth;
    const scaleY = paneRect.height / imageHeight;
    const fitScale = Math.min(scaleX, scaleY) * 0.9; // 留 10% 边距

    setTransform({
      scale: fitScale,
      translateX: 0,
      translateY: 0,
    });
  }, [imageWidth, imageHeight]);

  const handleWheel = useCallback((event: WheelEvent) => {
    event.preventDefault();

    setTransform((prev) => {
      if (!leftPaneRef.current) return prev;

      const paneRect = leftPaneRef.current.getBoundingClientRect();

      // 鼠标在视口中的位置
      const mouseX = event.clientX - paneRect.left;
      const mouseY = event.clientY - paneRect.top;

      // 鼠标在当前变换下对应的图像坐标
      const beforeX = (mouseX - prev.translateX - paneRect.width / 2) / prev.scale;
      const beforeY = (mouseY - prev.translateY - paneRect.height / 2) / prev.scale;

      // 计算新的缩放比例
      const delta = event.deltaY > 0 ? 0.9 : 1.1;
      const newScale = Math.max(0.1, Math.min(10, prev.scale * delta));

      // 计算新的偏移，使鼠标位置保持不变
      const afterX = beforeX * newScale;
      const afterY = beforeY * newScale;

      const newTranslateX = mouseX - afterX - paneRect.width / 2;
      const newTranslateY = mouseY - afterY - paneRect.height / 2;

      return {
        scale: newScale,
        translateX: newTranslateX,
        translateY: newTranslateY,
      };
    });
  }, []); // 移除 transform 依赖，使用函数式更新

  const handleMouseDown = useCallback((event: React.MouseEvent) => {
    if (event.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: event.clientX, y: event.clientY });
  }, []);

  const handleMouseMove = useCallback((event: MouseEvent) => {
    if (!isDragging) return;
    const dx = event.clientX - dragStart.x;
    const dy = event.clientY - dragStart.y;
    setTransform((prev) => ({
      ...prev,
      translateX: prev.translateX + dx,
      translateY: prev.translateY + dy,
    }));
    setDragStart({ x: event.clientX, y: event.clientY });
  }, [isDragging, dragStart]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleZoomIn = () => {
    if (!leftPaneRef.current) return;
    const paneRect = leftPaneRef.current.getBoundingClientRect();
    const centerX = paneRect.width / 2;
    const centerY = paneRect.height / 2;
    zoomAtPoint(centerX, centerY, 1.2);
  };

  const handleZoomOut = () => {
    if (!leftPaneRef.current) return;
    const paneRect = leftPaneRef.current.getBoundingClientRect();
    const centerX = paneRect.width / 2;
    const centerY = paneRect.height / 2;
    zoomAtPoint(centerX, centerY, 1 / 1.2);
  };

  const zoomAtPoint = (pointX: number, pointY: number, factor: number) => {
    setTransform((prev) => {
      if (!leftPaneRef.current) return prev;

      const paneRect = leftPaneRef.current.getBoundingClientRect();

      const beforeX = (pointX - prev.translateX - paneRect.width / 2) / prev.scale;
      const beforeY = (pointY - prev.translateY - paneRect.height / 2) / prev.scale;

      const newScale = Math.max(0.1, Math.min(10, prev.scale * factor));

      const afterX = beforeX * newScale;
      const afterY = beforeY * newScale;

      const newTranslateX = pointX - afterX - paneRect.width / 2;
      const newTranslateY = pointY - afterY - paneRect.height / 2;

      return {
        scale: newScale,
        translateX: newTranslateX,
        translateY: newTranslateY,
      };
    });
  };

  const handleReset = () => {
    if (!leftPaneRef.current || !imageWidth || !imageHeight) return;

    const paneRect = leftPaneRef.current.getBoundingClientRect();
    const scaleX = paneRect.width / imageWidth;
    const scaleY = paneRect.height / imageHeight;
    const fitScale = Math.min(scaleX, scaleY) * 0.9;

    setTransform({
      scale: fitScale,
      translateX: 0,
      translateY: 0,
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  useEffect(() => {
    if (!isDragging) return;
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        handleZoomIn();
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        handleZoomOut();
      } else if (event.key === "0") {
        event.preventDefault();
        handleReset();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setTransform((prev) => ({ ...prev, translateX: prev.translateX + 50 }));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setTransform((prev) => ({ ...prev, translateX: prev.translateX - 50 }));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setTransform((prev) => ({ ...prev, translateY: prev.translateY + 50 }));
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setTransform((prev) => ({ ...prev, translateY: prev.translateY - 50 }));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, handleZoomIn, handleZoomOut, handleReset]);

  const transformStyle = {
    transform: `translate(${transform.translateX}px, ${transform.translateY}px) scale(${transform.scale})`,
    cursor: isDragging ? "grabbing" : "grab",
  };

  return (
    <div className="synced-viewer-overlay">
      <div className="synced-viewer-container" ref={containerRef}>
        <div className="synced-viewer-toolbar">
          <div className="synced-viewer-info">
            <span className="viewer-scale">{(transform.scale * 100).toFixed(0)}%</span>
            <span className="viewer-hint">{t("review.zoomHint")}</span>
          </div>
          <div className="synced-viewer-controls">
            <Button size="sm" variant="secondary" shape="square" aria-label={t("review.zoomOut")} onClick={handleZoomOut}>
              <ZoomOut size={16} />
            </Button>
            <Button size="sm" variant="secondary" shape="square" aria-label={t("review.zoomIn")} onClick={handleZoomIn}>
              <ZoomIn size={16} />
            </Button>
            <Button size="sm" variant="secondary" shape="square" aria-label={t("review.reset")} onClick={handleReset}>
              <RotateCcw size={16} />
            </Button>
            <Button size="sm" variant="secondary" shape="square" aria-label={t("review.exitFullscreen")} onClick={onClose}>
              <Minimize2 size={16} />
            </Button>
          </div>
        </div>

        <div className="synced-viewer-content" onMouseDown={handleMouseDown}>
          <div className="synced-viewer-pane left-pane" ref={leftPaneRef}>
            <div className="synced-viewer-header">
              <h3>{leftTitle}</h3>
              <span className="count-badge">{leftCount}</span>
            </div>
            <div className="synced-viewer-image-container">
              <div style={transformStyle}>
                <img src={leftImageUrl} alt="" draggable={false} />
                {leftOverlay}
              </div>
            </div>
          </div>

          <div className="synced-viewer-divider" />

          <div className="synced-viewer-pane right-pane">
            <div className="synced-viewer-header">
              <h3>{rightTitle}</h3>
              <span className="count-badge">{rightCount}</span>
            </div>
            <div className="synced-viewer-image-container">
              <div style={transformStyle}>
                <img src={rightImageUrl} alt="" draggable={false} />
                {rightOverlay}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
