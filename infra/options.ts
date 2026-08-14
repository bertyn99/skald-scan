import * as Cloudflare from "alchemy/Cloudflare"
import * as Drizzle from "alchemy/Drizzle"
import * as GitHub from "alchemy/GitHub"
import * as Layer from "effect/Layer"

/**
 * Shared Stack options — Cloudflare + Drizzle providers, remote state store.
 * Drizzle.Schema is yielded only by the infra stack (`infra/Db.ts`).
 */
export const stackOptions = {
  providers: Layer.mergeAll(
    Cloudflare.providers(),
    Drizzle.providers()
  ),
  state: Cloudflare.state()
}

/** App stacks that post PR preview comments (GitHub.Comment). */
export const previewStackOptions = {
  providers: Layer.mergeAll(
    Cloudflare.providers(),
    Drizzle.providers(),
    GitHub.providers()
  ),
  state: Cloudflare.state()
}
