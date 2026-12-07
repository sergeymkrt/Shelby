import "server-only";

import { isChief } from "@shelby/core/site";
import type { Viewer } from "./viewer";

/** Общие каналы сайта в Discord выбирают техадминистратор и CD/DCD (решено 2026-12-08). */
export const canSetChannels = (viewer: Viewer): boolean =>
  viewer.access.admin || (viewer.access.ems && viewer.actor !== null && isChief(viewer.actor));
