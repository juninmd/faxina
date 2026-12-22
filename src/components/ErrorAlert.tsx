/** The error box of a panel; renders nothing while there is no error. */
export default function ErrorAlert({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-300"
    >
      {message}
    </div>
  );
}
