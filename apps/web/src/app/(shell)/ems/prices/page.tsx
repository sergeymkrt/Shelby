import { listPrices } from "@shelby/db/site";
import type { Metadata } from "next";
import { PriceCatalog } from "@/components/prices/price-catalog";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canEditPrices } from "@/lib/public-ems";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Прейскурант" };

/** Б4 «Прейскурант»: открыт всем; правят CD/DCD и техадминистратор. */
export default async function PricesPage() {
  const [{ categories, items }, canEdit] = await Promise.all([
    listPrices(getDb()),
    getViewer().then(canEditPrices),
  ]);
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems/info", label: "EMS" }, { label: "Прейскурант" }]}
        overline="Б4"
        title="Прейскурант"
        lead="Цены на услуги EMS."
      />
      <PriceCatalog
        categories={categories.map((c) => ({ id: c.id, title: c.title }))}
        items={items.map((i) => ({
          id: i.id,
          categoryId: i.categoryId,
          title: i.title,
          description: i.description,
          price: i.price,
          featured: i.featured,
          imageKey: i.imageKey,
        }))}
        canEdit={canEdit}
      />
    </>
  );
}
