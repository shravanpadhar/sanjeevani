import { z } from "zod";
import { getRepo } from "@/db";
import { checkPassword, setAdminCookie, signAdmin } from "@/lib/auth";
import { HttpError, clientIp, handle, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

const Body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

export const POST = handle(async (req: Request) => {
  const repo = await getRepo();
  await rateLimit(repo, "login", clientIp(req), "Too many login attempts; try again later.");
  const { email, password } = Body.parse(await readJson(req));
  if (!(await checkPassword(email, password))) {
    await audit(repo, "system", "auth.login_failed", { ip: clientIp(req) });
    throw new HttpError("UNAUTHORIZED", "Invalid email or password");
  }
  await setAdminCookie(await signAdmin(email));
  await audit(repo, "admin", "auth.login", null);
  return ok({ role: "admin" });
});
