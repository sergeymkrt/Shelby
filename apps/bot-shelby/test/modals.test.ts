import type { MessageComponentInteraction, ModalSubmitInteraction } from "discord.js";
import { describe, expect, it } from "vitest";
import { showModal } from "../src/framework/modals";
import type { BotContext } from "../src/framework/types";

type Filter = (i: ModalSubmitInteraction) => boolean;

/** Отправка формы доходит до всех ожиданий (как InteractionCollector discord.js); не подошедшие ждут дальше. */
function discord() {
  const waiting: { filter: Filter; resolve: (i: ModalSubmitInteraction) => void; reject: () => void }[] = [];
  const open = (id: string, userId: string) =>
    ({
      id,
      user: { id: userId },
      showModal: async () => undefined,
      awaitModalSubmit: ({ filter }: { filter: Filter }) =>
        new Promise<ModalSubmitInteraction>((resolve, reject) =>
          waiting.push({ filter, resolve, reject: () => reject(new Error("time")) }),
        ),
    }) as unknown as MessageComponentInteraction;
  const submit = (customId: string, userId: string) => {
    const submitted = { customId, user: { id: userId } } as unknown as ModalSubmitInteraction;
    for (const w of [...waiting])
      if (w.filter(submitted)) {
        waiting.splice(waiting.indexOf(w), 1);
        w.resolve(submitted);
      }
  };
  const timeoutAll = () => waiting.splice(0).forEach((w) => w.reject());
  return { open, submit, timeoutAll };
}

const ctx = {} as BotContext;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("showModal с фиксированным custom_id", () => {
  it("отправку обрабатывает только последний показ формы этому человеку", async () => {
    const d = discord();
    const handled: string[] = [];
    const show = (id: string, userId: string, faction: string) =>
      showModal(ctx, d.open(id, userId), {
        owner: "FirstApplicationModal",
        customId: "med_application_first",
        title: "Заявка",
        fields: [],
        onSubmit: async () => void handled.push(faction),
      });

    const first = show("1", "u1", "LSPD"); // открыл и закрыл
    const second = show("2", "u1", "EMS"); // выбрал фракцию заново
    const other = show("3", "u2", "FIB"); // другой человек
    await tick();
    d.submit("med_application_first", "u1");
    await tick();
    expect(handled).toEqual(["EMS"]);

    d.submit("med_application_first", "u2");
    await tick();
    expect(handled).toEqual(["EMS", "FIB"]);

    d.timeoutAll();
    await Promise.all([first, second, other]);
    expect(handled).toEqual(["EMS", "FIB"]);
  });

  it("после отправки форму можно открыть и отправить снова", async () => {
    const d = discord();
    const handled: string[] = [];
    const show = (id: string) =>
      showModal(ctx, d.open(id, "u1"), {
        owner: "CasefilesSearch",
        customId: "casefiles_search",
        title: "Поиск",
        fields: [],
        onSubmit: async () => void handled.push(id),
      });
    const a = show("10");
    await tick();
    d.submit("casefiles_search", "u1");
    await a;
    const b = show("11");
    await tick();
    d.submit("casefiles_search", "u1");
    await b;
    expect(handled).toEqual(["10", "11"]);
  });
});
