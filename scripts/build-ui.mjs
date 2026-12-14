import { transformAsync } from '@babel/core'
import tsPreset from '@babel/preset-typescript'
import solidPreset from 'babel-preset-solid'
import * as fs from 'fs'

const solidPlugin = {
  name: 'solid-jsx',
  setup (build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => {
      const source = await fs.promises.readFile(args.path, 'utf8')
      const result = await transformAsync(source, {
        filename: args.path,
        presets: [
          tsPreset,
          [solidPreset, { generate: 'dom', hydratable: false }]
        ]
      })
      return {
        contents: result?.code ?? '',
        loader: 'js'
      }
    })
  }
}

const out = await Bun.build({
  entrypoints: ['src/renderer/app.ts', 'src/renderer/little.ts'],
  outdir: 'dist/renderer',
  target: 'browser',
  format: 'iife',
  conditions: ['browser'],
  plugins: [solidPlugin]
})

if (!out.success) {
  for (const log of out.logs) {
    console.error(log)
  }
  process.exit(1)
}

for (const artifact of out.outputs) {
  const kb = (artifact.size / 1024).toFixed(2)
  console.log(`Built ${artifact.path.split('/').pop()} (${kb} KB)`)
}
