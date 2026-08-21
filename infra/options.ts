import * as Cloudflare from "alchemy/Cloudflare"
import * as GitHub from "alchemy/GitHub"
import * as Layer from "effect/Layer"

/**
 * Cloudflare state store. GitHub is only needed when posting PR preview comments.
 */
export const stackOptions = {
  providers: process.env.PULL_REQUEST
    ? Layer.mergeAll(Cloudflare.providers(), GitHub.providers())
    : Cloudflare.providers(),
  state: Cloudflare.state()
}
