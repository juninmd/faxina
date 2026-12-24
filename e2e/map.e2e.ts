import { expect, open, test } from "./fixtures";

// The header and the Órbita used to stay painted over the expanded map, covering its title and buttons.
test("the expanded map covers the window and its buttons stay reachable", async ({ app }) => {
  await open(app, "Explorar", "Mapa");
  await app.getByRole("button", { name: "Mapear pasta pessoal" }).click();
  await app.getByRole("button", { name: "Expandir mapa" }).click();

  const map = app.getByRole("dialog", { name: "Explorador visual do disco" });
  await expect(map).toBeVisible();
  const { width, height } = app.viewportSize() ?? { width: 0, height: 0 };
  const covered = await map.evaluate(
    (el, [w, h]) =>
      [
        [40, 40],
        [w / 2, 30],
        [w - 40, 40],
        [w - 40, h - 40],
      ].map(([x, y]) => el.contains(document.elementFromPoint(x, y))),
    [width, height],
  );
  expect(covered).toEqual([true, true, true, true]);

  await map.getByRole("button", { name: "Reanalisar" }).click();
  await map.getByRole("button", { name: "Sair da tela cheia" }).click();
  await expect(map).toHaveCount(0);
});
