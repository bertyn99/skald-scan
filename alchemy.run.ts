import * as Alchemy from "alchemy"
import * as GitHub from "@alchemy.run/github"
import * as Output from "alchemy/Output"
import * as Effect from "effect/Effect"

import { Dashboard } from "./infra/Dashboard.ts"
import { Ingest } from "./infra/Ingest.ts"
import { GITHUB_OWNER, GITHUB_REPOSITORY } from "./infra/github-repo.ts"
import { stackOptions } from "./infra/options.ts"
import { Reader } from "./infra/Reader.ts"

/**
 * Composition root — one stack for the monorepo.
 * Units live in `infra/` (https://alchemy.run/project-structure/file-layout/).
 */
export default Alchemy.Stack(
  "skald-scan",
  stackOptions,
  Effect.gen(function* () {
    const dashboard = yield* Dashboard
    const ingest = yield* Ingest
    const reader = yield* Reader

    if (process.env.PULL_REQUEST) {
      yield* GitHub.Comment("preview-comment", {
        owner: GITHUB_OWNER,
        repository: GITHUB_REPOSITORY,
        issueNumber: Number(process.env.PULL_REQUEST),
        body: Output.interpolate`
          ## Preview Deployed

          **Reader:** ${reader.url}
          **Dashboard:** ${dashboard.url}

          Built from commit ${process.env.GITHUB_SHA?.slice(0, 7)}

          ---
          _This comment updates automatically with each push._
        `
      })
    }

    return {
      dashboardUrl: dashboard.url,
      ingestUrl: ingest.url,
      readerUrl: reader.url
    }
  })
)
