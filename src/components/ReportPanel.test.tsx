import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createReport, EMPTY_TOTALS } from "../domain";
import ReportPanel from "./ReportPanel";

const render = (report: ReturnType<typeof createReport>) =>
  renderToStaticMarkup(
    <ReportPanel
      report={report}
      history={[report]}
      totals={EMPTY_TOTALS}
      navigate={() => undefined}
      onScan={() => undefined}
    />,
  );

describe("ReportPanel", () => {
  test("a cleanup where something stayed never reads as all done", () => {
    const html = render(
      createReport([], "trash", 1000, 0, 9, 0, { failed: 2, reason: "Feche o Chrome antes de limpar." }),
    );
    expect(html).toContain("2 itens ficaram para trás.");
    expect(html).toContain("Feche o Chrome antes de limpar.");
    expect(html).toContain("Limpar de novo");
    expect(html).not.toContain("Tudo no lugar");
  });

  test("a file held open names the program, keeps the OS text behind details", () => {
    const reason = "O arquivo já está sendo usado por outro processo. (os error 32); aberto em ApCent.exe";
    const html = render(createReport([], "trash", 1000, 350, 309_900, 0, { failed: 41, reason }));
    expect(html).toContain("41 itens ficaram para trás.");
    expect(html).toContain("ApCent.exe</strong> ainda está usando parte desses arquivos");
    expect(html).toContain("350 mantidos por segurança");
    expect(html).toContain("<details");
    expect(html).not.toContain("item(ns)");
  });

  test("a clean run keeps the success message", () => {
    const html = render(createReport([], "trash", 1000, 0, 9));
    expect(html).toContain("Tudo no lugar. Inclusive na Lixeira.");
    expect(html).not.toContain("ficaram para trás");
    expect(html).not.toContain("Limpar de novo");
  });
});
