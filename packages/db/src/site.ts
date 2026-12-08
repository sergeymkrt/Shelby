// Вход для сайта (@shelby/db/site): схема, клиент и репозитории сайта и EMS.
// Без миграций: они читают папку drizzle/ с диска, а бандлер Next её не тащит. Миграции применяет pre-deploy.
export * from "./schema";
export { createDatabase, type Database, type Db } from "./client";
export * from "./repos/ems";
export * from "./repos/site";
export * from "./repos/forms";
export * from "./repos/public-ems";
export * from "./repos/ranks";
export * from "./repos/feedback";
export * from "./repos/licenses";
export * from "./repos/docs";
export * from "./repos/doc-templates";
export * from "./repos/kb";
export * from "./repos/reports";
export * from "./repos/norms";
export * from "./repos/changelog";
export * from "./repos/actions";
export * from "./repos/punishments";
export * from "./repos/absences";
export * from "./repos/work";
export * from "./repos/exams";
export * from "./repos/psid-checks";
export * from "./repos/duty";
export * from "./repos/qualifications";
export * from "./repos/personnel";
export * from "./repos/calendar";
export * from "./repos/ratings";
export * from "./repos/management";
