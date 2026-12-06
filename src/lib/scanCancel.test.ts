import { expect, test } from "bun:test";
import { isScanCancelled, SCAN_CANCELLED } from "./scanCancel";

test("the user's own cancel is not reported as an error", () => {
  expect(isScanCancelled(SCAN_CANCELLED)).toBe(true);
  expect(isScanCancelled("análise cancelada")).toBe(true);
});

test("any other scan failure is still an error", () => {
  expect(isScanCancelled("pasta não encontrada")).toBe(false);
  expect(isScanCancelled("pasta protegida do sistema")).toBe(false);
  expect(isScanCancelled("")).toBe(false);
});
