/**
 * Планировщик как disnake tasks.loop в старом боте: старт при загрузке модуля, первый прогон сразу
 * после подключения к Discord (before_loop → wait_until_ready), дальше по интервалу. Необработанная
 * ошибка останавливает цикл (так ведёт себя tasks.loop), и /бот → «Здоровье» показывает «остановлен».
 */
import { createConsoleLog } from "@shelby/core";
import type { BotContext, LoopDefinition } from "./types";

const log = createConsoleLog("shelby");

export class Loop {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private next: Date | null = null;

  constructor(readonly definition: LoopDefinition) {}

  get cog(): string {
    return this.definition.cog;
  }

  get name(): string {
    return this.definition.name;
  }

  isRunning(): boolean {
    return this.running;
  }

  /** Когда следующий прогон (null — остановлен или идёт сейчас). */
  nextIteration(): Date | null {
    return this.next;
  }

  start(ctx: BotContext): void {
    if (this.running) return;
    this.running = true;
    void this.tick(ctx);
  }

  stop(): void {
    this.running = false;
    this.next = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async tick(ctx: BotContext): Promise<void> {
    if (!this.running) return;
    const started = Date.now();
    this.next = null;
    try {
      await this.definition.run(ctx);
    } catch (error) {
      log.error(
        `Unhandled exception in internal background task '${this.definition.name}' (${this.definition.cog})`,
        error,
      );
      this.stop();
      return;
    }
    if (!this.running) return;
    // Интервал отсчитывается от начала прогона, как в tasks.loop.
    const delay = Math.max(0, started + this.definition.intervalMs - Date.now());
    this.next = new Date(Date.now() + delay);
    this.timer = setTimeout(() => void this.tick(ctx), delay);
  }
}
