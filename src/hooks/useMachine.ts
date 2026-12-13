import { check } from "@tauri-apps/plugin-updater";
import { useEffect, useState } from "react";
import { api, type DiskInfo } from "../lib/api";

/** Home folder, mounted disks and whether an update is waiting: what the app knows about the machine. */
export function useMachine() {
  const [home, setHome] = useState("");
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [diskMount, setDiskMount] = useState("");
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    api.homeDir().then(setHome, () => setHome(""));
    api.listDisks().then(setDisks, () => setDisks([]));
  }, []);
  // A quiet look for a new version marks Ajustes; the Atualizações tab does the real install.
  useEffect(() => {
    const t = setTimeout(() => {
      check({ timeout: 15000 }).then(
        (u) => setUpdateReady(!!u),
        () => setUpdateReady(false),
      );
    }, 4000);
    return () => clearTimeout(t);
  }, []);

  // Free space changes after any removal, so the disk cards must not keep the old numbers.
  const refreshDisks = () => api.listDisks().then(setDisks, () => undefined);
  const primaryDisk = disks.find((d) => d.mount === diskMount) ?? disks[0] ?? null;

  return { home, disks, primaryDisk, setDiskMount, refreshDisks, updateReady };
}
