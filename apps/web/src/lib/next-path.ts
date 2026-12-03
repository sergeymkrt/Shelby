/** Куда вернуть после входа: только путь этого сайта (`/…`, не `//host`), иначе главная. */
export function safeNext(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || v.startsWith("/login"))
    return "/";
  return v;
}

export const loginHref = (path: string) =>
  path === "/" || path.startsWith("/login") ? "/login" : `/login?next=${encodeURIComponent(path)}`;
