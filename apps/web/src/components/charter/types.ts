/** Данные устава для клиента: только то, что показывается. */
export interface ChapterView {
  id: number;
  number: number;
  title: string;
}

export interface ArticleView {
  id: number;
  chapterId: number;
  number: string;
  title: string;
  body: string;
  version: number;
}

export interface SheetItemView {
  articleId: number;
  number: string;
  title: string;
  body: string;
  note: string;
  version: number;
  seenVersion: number;
  deleted: boolean;
}

export interface SheetView {
  id: number;
  title: string;
  items: SheetItemView[];
}

export const articleAnchor = (number: string) => `a-${number}`;

/** Поле ввода на страницах устава. */
export const field =
  "w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground placeholder:text-muted-foreground";
