import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import { Input } from "@cloudflare/kumo/components/input";

type BatchInferenceSettingsProps = {
  twoStage: boolean;
  setTwoStage: (value: boolean) => void;
  fastPixels: number;
  setFastPixels: (value: number) => void;
  retryPixels: number;
  fastSide: number;
  retrySide: number;
  minFastPixels: number;
  disabled: boolean;
};

const formatPixelsLimit = (value: number) => {
  if (value >= 1000000) return `${(value / 1000000).toFixed(value % 1000000 === 0 ? 0 : 1)}MP`;
  return `${Math.round(value / 1000)}K`;
};

export function BatchInferenceSettings({
  twoStage,
  setTwoStage,
  fastPixels,
  setFastPixels,
  retryPixels,
  fastSide,
  retrySide,
  minFastPixels,
  disabled,
}: BatchInferenceSettingsProps) {
  const updateFastPixels = (value: number) => {
    if (!Number.isFinite(value)) return;
    setFastPixels(Math.max(minFastPixels, Math.min(retryPixels, Math.round(value))));
  };

  return (
    <div className="batch-inference-settings">
      <Checkbox
        label="Two-stage"
        checked={twoStage}
        disabled={disabled}
        onCheckedChange={(checked) => setTwoStage(Boolean(checked))}
      />
      <Input
        label="Fast pixels"
        size="sm"
        type="number"
        min={minFastPixels}
        max={retryPixels}
        step={65536}
        value={fastPixels}
        disabled={disabled || !twoStage}
        onChange={(event) => updateFastPixels(Number(event.currentTarget.value))}
      />
      <div className="resize-plan">
        <span>fast {formatPixelsLimit(fastPixels)} / {fastSide}px</span>
        <span>retry {formatPixelsLimit(retryPixels)} / {retrySide}px</span>
      </div>
    </div>
  );
}
