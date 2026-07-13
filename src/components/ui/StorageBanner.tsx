/**
 * Shown when the browser refuses to store the user's data — a full quota, or
 * private-mode Safari, which throws on every write (PRD §17: persistence
 * failure). The app carries on from memory, so this warns rather than blocks:
 * what is on screen is real, it just may not survive a refresh.
 */
export function StorageBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className="mb-4 flex items-start justify-between gap-3 rounded-[11px] border border-error-line bg-error-bg px-3.5 py-[11px] text-sm text-error-text"
    >
      <p>{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="cursor-pointer border-none bg-transparent px-1 font-bold text-error-text underline"
      >
        Dismiss
      </button>
    </div>
  );
}
