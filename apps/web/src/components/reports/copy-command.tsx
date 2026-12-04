"use client";

import { Button } from "@shelby/ui/button";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

/** Команда кадрового бота после одобрения повышения (§9.2): сайт её не выполняет, только даёт скопировать. */
export function CopyCommand({ command }: { command: string }) {
  const [done, setDone] = useState(false);
  return (
    <section className="grid gap-2 rounded-xl border border-primary/40 bg-card p-5">
      <h2 className="m-0 text-sm font-medium text-muted-foreground">Команда для кадрового бота</h2>
      <code className="block rounded-md bg-muted px-3 py-2 font-mono text-sm break-all">{command}</code>
      <div>
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(command);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }}
        >
          {done ? <CheckIcon /> : <CopyIcon />}
          {done ? "Скопировано" : "Скопировать"}
        </Button>
      </div>
    </section>
  );
}
