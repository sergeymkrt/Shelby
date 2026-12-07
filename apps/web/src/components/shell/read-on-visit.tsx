"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { readVisited } from "@/lib/notification-actions";

/** Открыта ли сейчас страница уведомления: путь, а если в ссылке есть запрос или якорь — и они. */
function isHere(link: string): boolean {
  const u = new URL(link, location.origin);
  return (
    u.pathname === location.pathname &&
    (!u.search || u.search === location.search) &&
    (!u.hash || u.hash === location.hash)
  );
}

/** Гасит уведомления о странице, которую человек открыл сам — из меню, «Ждёт вас» или списка. */
export function ReadOnVisit({ links }: { links: readonly string[] }) {
  const pathname = usePathname();
  const sent = useRef(new Set<string>());
  useEffect(() => {
    const here = links.filter((l) => !sent.current.has(`${pathname} ${l}`) && isHere(l));
    if (!here.length) return;
    for (const l of here) sent.current.add(`${pathname} ${l}`);
    // Не вышло — уведомление останется новым, страницу это не ломает.
    readVisited(here).catch(() => {});
  }, [links, pathname]);
  return null;
}
