import { startTransition, use } from "react";
import { act, render } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ChatUIMessage } from "@/lib/ai/types";

import { usePanelKey } from "./use-panel-key";

type Page = { chatId: string | null; messages: ChatUIMessage[] };

const STORED: ChatUIMessage = { id: "first", role: "user", parts: [] };

/** One question asked, then a refresh that React has rendered and cannot commit
 * yet, as on a slow phone. */
async function duringRefresh(messages: ChatUIMessage[]) {
  let panel!: ReturnType<typeof usePanelKey>;
  const never = new Promise<void>(() => undefined);

  function Section({ chatId, messages: shown }: Page) {
    panel = usePanelKey(chatId, shown);
    return <output>{panel.key}</output>;
  }
  function Rest({ late }: { late: boolean }) {
    if (late) use(never);
    return null;
  }
  const page = (props: Page, late: boolean) => (
    <>
      <Section {...props} />
      <Rest late={late} />
    </>
  );

  const view = render(page({ chatId: null, messages: [] }, false));
  act(() => panel.onAsk("first"));
  await act(() => {
    startTransition(() =>
      view.rerender(page({ chatId: "chat-1", messages }, true)),
    );
    return Promise.resolve();
  });

  return { ...panel, shownKey: () => view.getByRole("status").textContent };
}

it("keeps the panel when a second question is asked during a refresh", async () => {
  const { onAsk, shownKey } = await duringRefresh([STORED]);

  act(() => onAsk("second"));

  expect(shownKey()).toBe("0");
});

it("keeps the panel when the answer ends during a refresh", async () => {
  const { onStored, shownKey } = await duringRefresh([]);

  act(() => onStored());

  expect(shownKey()).toBe("0");
});
