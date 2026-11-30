import assert from "node:assert/strict";
import { test } from "node:test";
import { supported } from "../src/routes/supported.ts";

test("supported: every checked signer and recognised name, without the demo key or Google-Extended", () => {
  const s = supported();
  const hosts = s.signers.map((x) => x.signer);
  for (const h of ["chatgpt.com", "muse.ai", "agent.bot.goog", "river.ai", "crawler.exa.ai"]) assert.ok(hosts.includes(h), h);
  assert.ok(!hosts.includes("eleviq.solutions"), "demo key is not a visitor");
  const names = s.user_agents.map((x) => x.name);
  assert.ok(names.includes("ChatGPT-User") && names.includes("Barkrowler"));
  assert.ok(!names.includes("Google-Extended"), "robots.txt token, not a User-Agent");
  assert.equal(s.user_agents.find((x) => x.name === "GPTBot")?.cloudflare_attests, true);
});
