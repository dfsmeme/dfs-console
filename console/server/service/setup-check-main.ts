import { checkSetup, SetupBlocked } from './setup-check.ts'

try {
  checkSetup(process.argv[2])
} catch (error) {
  console.error(error instanceof SetupBlocked ? error.file : (error as Error).message)
  process.exitCode = 1
}
