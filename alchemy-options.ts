import { CloudflareStateStore } from "alchemy/state";

/**
 * Use Cloudflare Durable Object state when ALCHEMY_STATE_TOKEN is set (CI / remote).
 * Local `pnpm dev` / deploy without the token keeps the default filesystem store under `.alchemy/`.
 *
 * @see https://v1.alchemy.run/guides/cloudflare-state-store
 */
export function withAlchemyStateStore<T extends Record<string, unknown>>(
  options: T = {} as T
): T & {
  stateStore?: (scope: ConstructorParameters<typeof CloudflareStateStore>[0]) => CloudflareStateStore
} {
  if (!process.env.ALCHEMY_STATE_TOKEN) {
    return options;
  }

  return {
    ...options,
    stateStore: (scope) => new CloudflareStateStore(scope)
  };
}
