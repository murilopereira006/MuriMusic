import { useId } from 'react';

export interface RadioOption<V extends string> {
  readonly value: V;
  readonly label: string;
}

export interface RadioGroupProps<V extends string> {
  readonly legend: string;
  readonly value: V;
  readonly options: readonly RadioOption<V>[];
  readonly onValueChange: (value: V) => void;
  readonly disabled?: boolean;
}

/** Native radios: free keyboard behavior (arrows), correct semantics and no extra dependency. */
export function RadioGroup<V extends string>({
  legend,
  value,
  options,
  onValueChange,
  disabled = false,
}: RadioGroupProps<V>) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-1 border-0 p-0" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-[var(--color-surface-2)] px-4 text-sm has-[:checked]:ring-2 has-[:checked]:ring-[var(--color-accent)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--color-focus)]"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => {
                onValueChange(option.value);
              }}
              className="size-4 accent-[var(--color-bg)]"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
