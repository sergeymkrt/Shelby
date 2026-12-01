import { ApplicationCommandOptionType, PermissionFlagsBits } from "discord.js";
import { describe, expect, it } from "vitest";
import {
  canHandleApplications,
  getCommandAccess,
  invokedCommandName,
  isManagement,
  type PermissionEnv,
} from "../src/permissions";

const OWNER = "798548965258952765";

function env(settings: Record<string, unknown>): PermissionEnv {
  return {
    ownerId: OWNER,
    serverId: "1",
    settings: { getSetting: async (key, defaultValue) => (key in settings ? settings[key] : defaultValue) },
  };
}

function member(id: string, roleIds: string[], admin = false) {
  return {
    id,
    roles: {
      cache: {
        some: (fn: (role: { id: string }) => boolean) => roleIds.some((roleId) => fn({ id: roleId })),
      },
    },
    permissions: { has: (flag: bigint) => admin && flag === PermissionFlagsBits.Administrator },
  } as never;
}

describe("права", () => {
  it("руководство: владелец, «Администратор» или роль из настройки (ID числом из Python-JSON)", async () => {
    const e = env({ management_role_ids: ["1488650733023789227", 5] });
    expect(await isManagement(member(OWNER, []), e)).toBe(true);
    expect(await isManagement(member("2", [], true), e)).toBe(true);
    expect(await isManagement(member("3", ["1488650733023789227"]), e)).toBe(true);
    expect(await isManagement(member("4", ["999"]), e)).toBe(false);
    expect(await isManagement(null, e)).toBe(false);
  });

  it("заявки: рекрутёры и Chief рекрутёров", async () => {
    const e = env({ recruiter_role_ids: ["11"], chief_recruiter_id: "1488650733023789227" });
    expect(await canHandleApplications(member("5", ["11"]), e)).toBe(true);
    expect(await canHandleApplications(member("1488650733023789227", []), e)).toBe(true);
    expect(await canHandleApplications(member("6", []), e)).toBe(false);
  });

  it("«Доступ к командам»: только команды с ролями, без команд владельца", async () => {
    const access = await getCommandAccess(
      env({
        command_access: { "баллы выдать": ["1488650733023789227", "x"], настройки: ["1"], кик: [] },
      }).settings,
    );
    expect([...access.entries()]).toEqual([["баллы выдать", new Set(["1488650733023789227"])]]);
  });

  it("полное имя команды с подкомандами", () => {
    const interaction = {
      commandName: "баллы",
      options: { data: [{ type: ApplicationCommandOptionType.Subcommand, name: "выдать", options: [] }] },
    };
    expect(invokedCommandName(interaction as never)).toBe("баллы выдать");
  });
});
