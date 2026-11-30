#!/usr/bin/env node
/**
 * Signers to review: Web Bot Auth signers that visited but are not on the
 * operator allow-list (shared/signatures.ts OPERATORS), so their signatures
 * were never checked. The best candidates to add (BACKLOG: quarterly review).
 *
 *   node site-logger/scripts/signers.mjs [--local] [--since YYYY-MM-DD] [--probe]
 *        [--db <name> --config <wrangler.toml>]          another client's log
 *
 * Read-only SELECT on the log. One row per signer: visits, first/last seen,
 * how the dashboards show those visits today (shared deriveVisitor), Cloudflare
 * categories and User-Agent names seen with it.
 *
 * --probe fetches each signer's key directory
 * (https://<signer>/.well-known/http-message-signatures-directory) and prints
 * whether it is live and how many keys it has. Run by hand only: the logger
 * itself never fetches a URL taken from a request (LOG-8).
 *
 * Add a signer when it is an AI agent or assistant (or the infrastructure one
 * runs on), visited more than once, and its directory is live. Skip SEO and
 * monitoring bots Cloudflare already attests. Run from the eleviq-lab root.
 */
import { execFileSync } from "node:child_process";
import { deriveVisitor } from "../../shared/derive.ts";
import { operatorByHost } from "../../shared/signatures.ts";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const local = args.includes("--local");
const probe = args.includes("--probe");
const since = opt("--since");
const db = opt("--db") ?? "eleviq-site-log";
const config = opt("--config") ?? "site-logger/wrangler.toml";
if ((since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) || !/^[a-z0-9-]+$/.test(db)) {
  console.error("usage: signers.mjs [--local] [--since YYYY-MM-DD] [--probe] [--db <name> --config <wrangler.toml>]");
  process.exit(2);
}

// `since` is validated above, so it is safe to put into the SQL text.
const sql = `SELECT ua_match, ua_raw, cf_bot_category, sig_status, sig_agent, referrer_agent, referral_signal,
  internal, visitor, visitor_category, COUNT(*) AS n, MIN(ts) AS first, MAX(ts) AS last
  FROM page_views
  WHERE sig_status IN ('unverifiable', 'invalid') AND sig_agent IS NOT NULL AND sig_agent <> '' AND internal = 0
  ${since ? `AND ts >= '${since}'` : ""}
  GROUP BY ua_match, ua_raw, cf_bot_category, sig_status, sig_agent, referrer_agent, referral_signal, internal, visitor, visitor_category`;

const out = execFileSync(
  "npx",
  ["wrangler", "d1", "execute", db, local ? "--local" : "--remote", "--config", config, "--json", "--command", sql],
  { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
);
const rows = JSON.parse(out)[0].results;

const bump = (m, k, n) => m.set(k, (m.get(k) ?? 0) + n);
const top = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);

const signers = new Map();
for (const r of rows) {
  const host = String(r.sig_agent).toLowerCase();
  if (operatorByHost(host)) continue; // on the list (perhaps added since): not a candidate
  const c = deriveVisitor(r);
  const s = signers.get(host) ?? { host, n: 0, first: r.first, last: r.last, shown: new Map(), cf: new Map(), ua: new Map() };
  s.n += r.n;
  if (r.first < s.first) s.first = r.first;
  if (r.last > s.last) s.last = r.last;
  bump(s.shown, `${c.name ?? host} · ${c.kind} · ${c.level ?? "none"}`, r.n);
  if (r.cf_bot_category) bump(s.cf, r.cf_bot_category, r.n);
  if (r.ua_match || r.ua_raw) bump(s.ua, r.ua_match ?? r.ua_raw, r.n);
  signers.set(host, s);
}

async function directory(host) {
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(host)) return "not a host name";
  try {
    const res = await fetch(`https://${host}/.well-known/http-message-signatures-directory`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return `HTTP ${res.status}`;
    const body = JSON.parse((await res.text()).slice(0, 50_000));
    return Array.isArray(body.keys) ? `live, ${body.keys.length} key(s)` : "no keys array";
  } catch (err) {
    return `unreachable (${err?.cause?.code ?? err?.name ?? "error"})`;
  }
}

const list = [...signers.values()].sort((a, b) => b.n - a.n || a.host.localeCompare(b.host));
console.log(`${list.length} signer(s) not on the allow-list${since ? ` since ${since}` : ""} (${db}):`);
for (const s of list) {
  console.log(`\n${s.host} — ${s.n} visit(s), ${s.first.slice(0, 10)} → ${s.last.slice(0, 10)}`);
  console.log(`  shown as:   ${top(s.shown).join("; ")}`);
  if (s.cf.size) console.log(`  Cloudflare: ${top(s.cf).join(", ")}`);
  if (s.ua.size) console.log(`  User-Agent: ${top(s.ua).slice(0, 3).join(" | ")}`);
  if (probe) console.log(`  directory:  ${await directory(s.host)}`);
}
