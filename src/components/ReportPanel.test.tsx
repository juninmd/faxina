import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createReport, EMPTY_TOTALS } from "../domain";
import ReportPanel from "./ReportPanel";

const render = (report: ReturnType<typeof createReport>) =>
  renderToStaticMarkup(
    <ReportPanel report={report} history={[report]} totals={EMPTY_TOTALS} navigate={() => undefined} />,
  );

describe("ReportPanel", () => {
  test("a cleanup where something stayed never reads as all done", () => {
    const html = render(
      createReport([], "trash", 1000, 0, 9, 0, { failed: 2, reason: "Feche o Chrome antes de limpar." }),
    );
    expect(html).toContain("Limpeza parcial");
    expect(html).toContain("2 item(ns) não puderam ser removidos.");
    expect(html).toContain("Feche o Chrome antes de limpar.");
    expect(html).not.toContain("Tudo no lugar");
  });

  test("a clean run keeps the success message", () => {
    const html = render(createReport([], "trash", 1000, 0, 9));
    expect(html).toContain("Tudo no lugar. Inclusive na Lixeira.");
    expect(html).not.toContain("Limpeza parcial");
  });
});
