import { describe, expect, test } from "bun:test";
import { act, Suspense } from "react";
import { render, withDom } from "../../test/dom";
import { lazyPage } from "./lazyPage";

withDom();

const Hello = ({ name }: { name: string }) => <p>Olá, {name}</p>;

describe("lazyPage", () => {
  test("loads the chunk once and renders the page after it arrives", async () => {
    let loads = 0;
    const Page = lazyPage(async () => {
      loads += 1;
      return Hello;
    });
    const host = await render(
      <Suspense fallback={<span>carregando</span>}>
        <Page name="Ana" />
      </Suspense>,
    );
    await act(async () => {
      await Page.preload();
    });
    expect(host.textContent).toBe("Olá, Ana");
    await Page.preload();
    expect(loads).toBe(1);
  });

  test("a preloaded page renders on the first pass, without the fallback", async () => {
    const Page = lazyPage(async () => Hello);
    await Page.preload();
    const host = await render(
      <Suspense fallback={<span>carregando</span>}>
        <Page name="Bia" />
      </Suspense>,
    );
    expect(host.textContent).toBe("Olá, Bia");
  });
});
