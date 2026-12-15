/*
 * Deletes verification files whose time is up.
 *
 * Supabase refuses direct DELETEs on storage.objects, so this has to run
 * through the Storage API with the service role. It removes:
 *   - an approved clip once 7 days have passed since approval,
 *   - any file still attached to a declined request,
 * then marks the row deleted_at so it is never picked up twice.
 *
 * Only the scheduler may call it: the request must carry the service role key.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const auth = req.headers.get("Authorization") || "";
  if (!service || auth !== `Bearer ${service}`) {
    return new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403,
      headers: { "content-type": "application/json" }
    });
  }

  const sb = createClient(Deno.env.get("SUPABASE_URL") || "", service);
  const { data: due, error } = await sb.from("verifications_due_for_deletion").select("*");
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { "content-type": "application/json" }
    });
  }

  let removed = 0;
  for (const row of due ?? []) {
    const paths = [row.audio_path, row.photo_path].filter(Boolean);
    if (paths.length) {
      const { error: rmError } = await sb.storage.from("verification").remove(paths);
      if (rmError) continue;
    }
    await sb.from("verification_requests")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", row.id);
    removed += 1;
  }

  return new Response(JSON.stringify({ removed }), {
    headers: { "content-type": "application/json" }
  });
});
