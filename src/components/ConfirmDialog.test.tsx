import { describe, expect, test } from "bun:test";
import { button, click, render, withDom } from "../../test/dom";
import type { Report } from "../domain";
import ConfirmDialog from "./ConfirmDialog";

withDom();

const setup = async (preview = async () => ({ freed: 1e9, removed: 10, skipped: 0, failed: 0 })) => {
  const confirmed: Report["destination"][] = [];
  let previews = 0;
  let closed = 0;
  const host = await render(
    <ConfirmDialog
      amount={2e9}
      caches={2}
      marks={{ count: 1, size: 5e8 }}
      links={2}
      worktrees={1}
      onPreview={() => {
        previews += 1;
        return preview();
      }}
      onClose={() => {
        closed += 1;
      }}
      onConfirm={(d) => confirmed.push(d)}
    />,
  );
  const radio = (label: RegExp) => {
    const input = [...host.querySelectorAll("label")]
      .find((l) => label.test(l.textContent ?? ""))
      ?.querySelector("input");
    if (!input) throw new Error(`no option ${label}`);
    return input;
  };
  const ack = () => host.querySelector<HTMLInputElement>('input[type="checkbox"]');
  return { host, confirmed, radio, ack, previews: () => previews, closed: () => closed };
};

describe("ConfirmDialog", () => {
  test("starts on the trash and confirms it without asking for more", async () => {
    const { host, confirmed, radio, ack } = await setup();
    expect(radio(/Enviar à Lixeira/).checked).toBe(true);
    expect(ack()).toBeNull();
    // A dangling link has no trash to come back from: the dialog says so before the user confirms.
    expect(host.textContent).toContain("2 links quebrados saem direto, sem passar pela Lixeira");

    await click(button(host, /Engolir agora/));
    expect(confirmed).toEqual(["trash"]);
  });

  test("permanent removal stays locked until acknowledged, and each switch asks again", async () => {
    const { host, confirmed, radio, ack } = await setup();
    const go = button(host, /Engolir agora/);

    await click(radio(/Excluir permanentemente/));
    expect(go.disabled).toBe(true);
    expect(host.textContent).toContain("1 repositório vai para a Lixeira mesmo assim");
    expect(host.textContent).not.toContain("link quebrado");

    await click(ack());
    expect(go.disabled).toBe(false);

    await click(radio(/Enviar à Lixeira/));
    await click(radio(/Excluir permanentemente/));
    expect(ack()?.checked).toBe(false);
    expect(go.disabled).toBe(true);

    await click(go);
    expect(confirmed).toEqual([]);

    await click(ack());
    await click(go);
    expect(confirmed).toEqual(["permanent"]);
  });

  test("Simular reports the dry run and confirms nothing", async () => {
    const { host, confirmed, previews } = await setup();
    await click(button(host, "Simular"));

    expect(previews()).toBe(1);
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Nada foi removido.");
    expect(confirmed).toEqual([]);
  });

  test("a failed dry run is shown, not swallowed", async () => {
    const { host } = await setup(async () => {
      throw new Error("Analise novamente antes de simular.");
    });
    await click(button(host, "Simular"));
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Analise novamente antes de simular.");
  });

  test("Voltar and the close button only close", async () => {
    const { host, confirmed, closed } = await setup();
    await click(button(host, "Voltar"));
    await click(host.querySelector('[aria-label="Fechar confirmação"]'));
    expect(closed()).toBe(2);
    expect(confirmed).toEqual([]);
  });

  test("switching destination cancels an in-flight dry run", async () => {
    let resolvePreview: ((r: { freed: number; removed: number; skipped: number; failed: number }) => void) | undefined;
    const { host, radio } = await setup(
      () =>
        new Promise((resolve) => {
          resolvePreview = resolve;
        }),
    );
    await click(button(host, "Simular"));
    expect(button(host, "Simulando…").disabled).toBe(true);

    await click(radio(/Excluir permanentemente/));
    expect(button(host, "Simular").disabled).toBe(false);

    resolvePreview?.({ freed: 999, removed: 1, skipped: 0, failed: 0 });
    await Promise.resolve();
    expect(host.querySelector('[role="status"]')).toBeNull();
  });
});
