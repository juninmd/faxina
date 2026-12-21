/** The checkbox of a list row. `onToggle` hears whether Shift was held, which takes the whole range. */
export default function PickBox({
  checked,
  disabled,
  onToggle,
  className = "",
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: (shift: boolean) => void;
  className?: string;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      // The browser reports a checkbox change through its click, which carries the modifier keys.
      onChange={(e) => onToggle((e.nativeEvent as MouseEvent).shiftKey === true)}
      className={`h-4 w-4 cursor-pointer rounded border-slate-700 accent-amber-500 disabled:cursor-not-allowed ${className}`}
    />
  );
}

/** On a row's `onMouseDown`: Shift + click picks a range there, it must not also select its text. */
export const keepTextUnselected = (e: { shiftKey: boolean; preventDefault: () => void }) => {
  if (e.shiftKey) e.preventDefault();
};
