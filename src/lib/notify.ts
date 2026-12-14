import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

/** Sends a system notification, asking for permission the first time. False when refused. */
export async function notify(title: string, body: string): Promise<boolean> {
  let allowed = await isPermissionGranted();
  if (!allowed) allowed = (await requestPermission()) === "granted";
  if (allowed) sendNotification({ title, body });
  return allowed;
}
