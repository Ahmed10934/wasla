// Wasla — email a new complaint, review or rating to the moderators.
//
// Deploy:  supabase functions deploy notify-report
// Secrets: RESEND_API_KEY (from resend.com, sending access), REPORT_EMAIL (inbox
//          that receives the reports). The mail key lives only here, on the
//          server: the browser never sees it.
//
// Called by the app after a row lands in public.reports. It re-reads the row with
// the service role, so the client cannot put arbitrary text into the email.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  try {
    const { report_id } = await req.json().catch(() => ({ report_id: null }));
    if (!report_id) return json({ ok: false, error: "report_id required" }, 400);

    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: userData } = await asUser.auth.getUser(authHeader.replace("Bearer ", ""));
    const caller = userData && userData.user ? userData.user.id : null;
    if (!caller) return json({ ok: false, error: "not signed in" }, 401);

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: report, error } = await admin
      .from("reports")
      .select("id, kind, stars, body, contact, status, created_at, reporter")
      .eq("id", report_id)
      .single();

    if (error || !report) return json({ ok: false, error: "report not found" }, 404);
    if (report.reporter && report.reporter !== caller) {
      return json({ ok: false, error: "not your report" }, 403);
    }

    const key = Deno.env.get("RESEND_API_KEY");
    const to = Deno.env.get("REPORT_EMAIL");
    if (!key || !to) return json({ ok: true, emailed: false, reason: "mail not configured" });

    const stars = report.stars ? "★".repeat(report.stars) : "";
    const lines = [
      `Kind: ${report.kind}${stars ? " " + stars : ""}`,
      `When: ${report.created_at}`,
      `From profile: ${report.reporter ?? "unknown"}`,
      `Contact: ${report.contact ?? "not given"}`,
      "",
      report.body ?? "",
      "",
      `Open the moderator panel to mark it handled.`
    ];

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("REPORT_FROM") ?? "Wasla <onboarding@resend.dev>",
        to: [to],
        subject: `Wasla: new ${report.kind}${stars ? " " + stars : ""}`,
        text: lines.join("\n")
      })
    });

    const body = await res.text();
    return json({ ok: res.ok, status: res.status, body: body.slice(0, 400) });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }
});
