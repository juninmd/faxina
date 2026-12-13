/** Error `start_scan` returns when the user cancels; it mirrors commands/scan_cmd.rs. */
export const SCAN_CANCELLED = "análise cancelada";

/** A cancelled scan is the user's own choice, not a failure to show. */
export function isScanCancelled(error: unknown): boolean {
  return String(error) === SCAN_CANCELLED;
}

/** Error `start_scan` returns while another scan runs; it mirrors commands.rs. */
export const SCAN_BUSY = "já existe uma análise em andamento";
