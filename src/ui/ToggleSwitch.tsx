import React, { useId } from 'react';

export interface ToggleSwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function ToggleSwitch({
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: ToggleSwitchProps): React.ReactElement {
  const id = useId();
  const labelId = `${id}-label`;
  const descId = `${id}-desc`;

  return (
    <div className="dv-switch-row">
      <div className="dv-switch-copy">
        <span id={labelId} className="dv-switch-label">
          {label}
        </span>
        {description ? (
          <span id={descId} className="dv-switch-desc">
            {description}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descId : undefined}
        disabled={disabled}
        className="dv-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="dv-switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
