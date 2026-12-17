import * as RadixSlider from '@radix-ui/react-slider';

export interface SliderProps {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly step?: number;
  readonly disabled?: boolean;
  readonly onValueChange: (value: number) => void;
  /** Called when the user releases the thumb or finishes a key press (the moment to seek). */
  readonly onValueCommit?: (value: number) => void;
}

export function Slider({
  label,
  value,
  max,
  step = 1,
  disabled = false,
  onValueChange,
  onValueCommit,
}: SliderProps) {
  return (
    <RadixSlider.Root
      className="relative flex h-6 pointer-coarse:h-11 w-full touch-none items-center select-none"
      value={[value]}
      max={Math.max(max, 1)}
      step={step}
      disabled={disabled}
      onValueChange={([next]) => {
        if (next !== undefined) onValueChange(next);
      }}
      onValueCommit={([next]) => {
        if (next !== undefined) onValueCommit?.(next);
      }}
    >
      <RadixSlider.Track className="relative h-1 grow rounded-full bg-[var(--control-edge)]">
        <RadixSlider.Range className="absolute h-full rounded-full bg-[var(--color-text)]" />
      </RadixSlider.Track>
      <RadixSlider.Thumb
        aria-label={label}
        className="block size-3.5 rounded-full bg-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
      />
    </RadixSlider.Root>
  );
}
