import { getAuth } from "@/lib/auth";
import { missingEnv } from "@/lib/env";

// Маршруты Better Auth: /api/auth/sign-in/social, /api/auth/callback/discord, /api/auth/sign-out…
// Без настроек входа — 503 с понятным текстом вместо 500.
function handle(request: Request): Promise<Response> | Response {
  if (missingEnv().length)
    return Response.json({ message: "Вход на сайте не настроен (apps/web/.env.example)" }, { status: 503 });
  return getAuth().handler(request);
}

export const GET = handle;
export const POST = handle;
