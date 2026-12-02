/** Ошибки домена контрактов: код и текст для пользователя (ContractError). */
export type ContractErrorCode = "FORBIDDEN" | "INVALID_INPUT" | "NOT_FOUND" | "CONFLICT" | "ALREADY_REVIEWED";

export class ContractError extends Error {
  constructor(
    readonly code: ContractErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ContractError";
  }
}

export const forbidden = (message = "Недостаточно прав.") => new ContractError("FORBIDDEN", message);
export const invalid = (message: string) => new ContractError("INVALID_INPUT", message);
export const notFound = (message: string) => new ContractError("NOT_FOUND", message);
export const conflict = (message: string) => new ContractError("CONFLICT", message);
