import { type RefObject, useEffect } from "react";

/** Opens the `<dialog>` as a modal while the component is mounted and gives the focus back when it leaves. */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>): void {
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [ref]);
}
