import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
const file = '.private/secrets.json'
if (!existsSync(file))
  throw Error('Run npm start and complete the sensor checks first.')
if (!process.argv.includes('--activate'))
  throw Error('Check schedules and initial targets before adding --activate.')
process.exit(
  spawnSync('node_modules/.bin/wrangler', ['deploy', '--secrets-file', file], {
    stdio: 'inherit',
  }).status ?? 1,
)
