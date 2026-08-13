import * as Alchemy from "alchemy"

import { INFRA_STACK } from "./ids.ts"

export type InfraOutputs = {
  databaseName: string
  bucketName: string
  cacheTitle: string
  syncControlQueue: string
  syncControlDlq: string
  syncDownloadQueue: string
  syncDownloadDlq: string
}

/** Typed handle — dashboard `yield* Infra` reads these outputs from state. */
export class Infra extends Alchemy.Stack<Infra, InfraOutputs>()(INFRA_STACK) {}
