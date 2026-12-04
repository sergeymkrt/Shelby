"use client";

import { Button } from "@shelby/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@shelby/ui/dialog";
import { cn } from "@shelby/ui/utils";
import { ArrowUpRightIcon } from "lucide-react";
import type * as React from "react";
import { useBlock } from "@/components/content/edit-provider";
import { ELink, EText } from "@/components/content/editable";
import { PriceCatalog, type PriceCategoryView, type PriceItemView } from "@/components/prices/price-catalog";

const card =
  "group grid min-h-24 content-start gap-1.5 rounded-xl border bg-card p-5 text-foreground no-underline transition-colors duration-160 hover:border-primary/50 hover:bg-accent";

function Body({
  icon,
  title,
  hint,
  arrow = true,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  hint: React.ReactNode;
  arrow?: boolean;
}) {
  return (
    <>
      <span className="flex items-center gap-3">
        <span className="text-primary [&_svg]:size-5">{icon}</span>
        <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">{title}</span>
        {arrow ? (
          <ArrowUpRightIcon
            className="ml-auto size-4 text-muted-foreground transition-colors group-hover:text-primary"
            strokeWidth={1.75}
          />
        ) : null}
      </span>
      <span className="text-sm text-muted-foreground">{hint}</span>
    </>
  );
}

/**
 * Карточка формы (заявления, сервисы): ссылка из блока ✎. Пока адреса нет — карточка без перехода
 * с пометкой; в режиме ✎ — подпись, адрес и подсказка редактируются.
 */
export function FormCard({ k, icon }: { k: string; icon: React.ReactNode }) {
  const { value, editing } = useBlock(k, "link");
  if (editing)
    return (
      <div className={cn(card, "hover:bg-card")}>
        <Body icon={icon} title={value.label} hint={<EText k={`${k}.hint`} />} />
        <ELink k={k} />
      </div>
    );
  if (!value.href)
    return (
      <div className={cn(card, "hover:border-border hover:bg-card")} aria-disabled="true">
        <Body icon={icon} title={value.label} hint="Форма появится позже" arrow={false} />
      </div>
    );
  return (
    <ELink k={k} className={card}>
      {(label) => <Body icon={icon} title={label} hint={<EText k={`${k}.hint`} />} />}
    </ELink>
  );
}

/** «Показать все цены» — полный прейскурант окном, без перезагрузки; данные те же, что у Б4. */
export function AllPrices({
  categories,
  items,
}: {
  categories: PriceCategoryView[];
  items: PriceItemView[];
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          Показать все цены
        </Button>
      </DialogTrigger>
      <DialogContent title="Прейскурант EMS">
        <PriceCatalog categories={categories} items={items} />
      </DialogContent>
    </Dialog>
  );
}
