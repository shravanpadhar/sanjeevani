import { requireWorld } from "@/lib/session";
import { handle } from "@/lib/http";
import { incidentsCsv } from "@/engine/reports";

export const runtime = "nodejs";

export const GET = handle(async () => {
  const { repo, world } = await requireWorld();
  const { items } = await repo.listIncidents(world.id, { pageSize: 1000 });
  return new Response(incidentsCsv(items), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sanjeevani-incidents.csv"`,
    },
  });
});
