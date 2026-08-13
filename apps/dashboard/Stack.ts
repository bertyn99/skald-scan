import * as Alchemy from "alchemy"

export type DashboardOutputs = {
  url: string
  workerName: string
}

/** Typed handle — reader `yield* Dashboard` reads the deployed admin URL. */
export class Dashboard extends Alchemy.Stack<Dashboard, DashboardOutputs>()("dashboard") {}
