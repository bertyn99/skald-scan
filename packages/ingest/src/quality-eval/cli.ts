import { parseQualityEvalArgs, qualityEvalHelp, runQualityEval } from './run.ts'

try {
  const args = parseQualityEvalArgs(process.argv.slice(2))
  if (args.help) {
    console.log(qualityEvalHelp())
    process.exit(0)
  }

  const result = await runQualityEval(args)
  console.log(result.markdown)
  console.log(`wrote ${result.galleryPath}`)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(message)
  console.error('')
  console.error(qualityEvalHelp())
  process.exit(1)
}
