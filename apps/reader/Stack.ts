import * as Alchemy from 'alchemy'

export type ReaderOutputs = {
  url: string
  workerName: string
}

export class Reader extends Alchemy.Stack<Reader, ReaderOutputs>()('reader') {}
