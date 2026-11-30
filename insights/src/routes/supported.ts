/**
 * GET /api/supported — which visitors the dashboard can name, for the
 * "Recognised agents" overlay. Straight from the shared signature list, so it
 * always matches what the logger and the dashboard actually use.
 *
 * - signers: Web Bot Auth signers whose signatures are checked (→ Verified).
 *   The demo key is left out: it is ElevIQ's test tool, not a visitor.
 * - user_agents: names recognised in the User-Agent (→ Declared, or Attested
 *   when Cloudflare confirms). Google-Extended is left out: it is a robots.txt
 *   token, never sent as a User-Agent.
 */
import { OPERATORS, UA_SIGNATURES } from "../../../shared/index.ts";

export function supported() {
  const byOp = (a: { operator: string }, b: { operator: string }) => a.operator.localeCompare(b.operator);
  return {
    signers: OPERATORS.filter((o) => !o.demo)
      .map((o) => ({ signer: new URL(o.origin).host, product: o.product, operator: o.operator, kind: o.kind }))
      .sort((a, b) => byOp(a, b) || a.signer.localeCompare(b.signer)),
    user_agents: UA_SIGNATURES.filter((s) => s.name !== "Google-Extended")
      .map((s) => ({ name: s.name, operator: s.operator, kind: s.kind, cloudflare_attests: s.cfVerifies }))
      .sort((a, b) => byOp(a, b) || a.name.localeCompare(b.name)),
  };
}
