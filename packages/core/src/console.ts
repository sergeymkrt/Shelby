/**
 * Консольный лог в формате старого бота: «2026-12-02 12:00:00 INFO    shelby: текст».
 * Обычные записи идут в stdout, ERROR — в stderr: Railway красит весь stderr как ошибки.
 */

type Level = "DEBUG" | "INFO" | "WARNING" | "ERROR";

function stamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

function format(arg: unknown): string {
  if (arg instanceof Error) return arg.stack ?? `${arg.name}: ${arg.message}`;
  if (typeof arg === "string") return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

export interface ConsoleLog {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export function createConsoleLog(name: string): ConsoleLog {
  const write = (level: Level, args: unknown[]) => {
    const line = `${stamp()} ${level.padEnd(7)} ${name}: ${args.map(format).join(" ")}\n`;
    (level === "ERROR" ? process.stderr : process.stdout).write(line);
  };
  return {
    debug: (...args) => {
      if (process.env.DEBUG) write("DEBUG", args);
    },
    info: (...args) => write("INFO", args),
    warn: (...args) => write("WARNING", args),
    error: (...args) => write("ERROR", args),
  };
}
