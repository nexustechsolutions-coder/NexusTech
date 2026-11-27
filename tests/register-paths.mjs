import { register } from 'node:module'

const loaderCode = `
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const rootDir = process.cwd()

function resolveTsTarget(candidate) {
  const attempts = [
    candidate,
    candidate + '.ts',
    candidate + '.tsx',
    path.join(candidate, 'index.ts'),
    path.join(candidate, 'index.tsx'),
  ]
  for (const p of attempts) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      return pathToFileURL(p).href
    }
  }
  return null
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context)
  }
  if (specifier === 'next/headers') {
    return nextResolve('next/headers.js', context)
  }
  if (specifier.startsWith('@/')) {
    const abs = path.join(rootDir, specifier.slice(2))
    const resolved = resolveTsTarget(abs)
    if (resolved) {
      return { shortCircuit: true, url: resolved }
    }
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file://')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname)
    const abs = path.resolve(parentDir, specifier)
    const resolved = resolveTsTarget(abs)
    if (resolved) {
      return { shortCircuit: true, url: resolved }
    }
  }
  return nextResolve(specifier, context)
}
`

register(`data:text/javascript;base64,${Buffer.from(loaderCode).toString('base64')}`)
