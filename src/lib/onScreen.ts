/**
 * Calls `onChange` whenever `el` enters or leaves the viewport, so an ambient canvas loop can stop
 * while nobody can see it (the Órbita tray slid away, the overview scrolled past). Without
 * IntersectionObserver the element counts as always visible. Returns the cleanup.
 */
export function watchOnScreen(el: Element, onChange: (visible: boolean) => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    onChange(true);
    return () => {};
  }
  const io = new IntersectionObserver((entries) => {
    const last = entries[entries.length - 1];
    if (last) onChange(last.isIntersecting);
  });
  io.observe(el);
  return () => io.disconnect();
}
