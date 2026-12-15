/**
 * Turns the first failure the backend reported into one sentence a person can act on.
 * "C:\…\x.log está aberto em ApCent.exe" (or the older "…(os error 32); aberto em ApCent.exe")
 * becomes the program to close; anything else is shown as it came.
 */
export function failureHint(reason: string | undefined): { program?: string; text: string } | null {
  if (!reason?.trim()) return null;
  const held = /aberto em (.+?)(?:;|$)/.exec(reason);
  const program = held?.[1].trim();
  if (program && program !== "outro programa") {
    return { program, text: `${program} ainda está usando parte desses arquivos. Feche o programa e limpe de novo.` };
  }
  if (held) return { text: "Outro programa ainda está usando parte desses arquivos. Feche-o e limpe de novo." };
  return { text: reason };
}
