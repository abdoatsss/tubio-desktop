/**
 * node:vm's runInNewContext for youtubei.js' player-script evaluation. The WebView page is the sandbox: the script
 * only sees the variables passed in (plus globals), which is what the desktop's vm call provides too.
 */
function runInNewContext(code: string, sandbox: Record<string, unknown> = {}): unknown {
  const names = Object.keys(sandbox)
  const values = names.map((n) => sandbox[n])
  const fn = new Function(...names, `return ${code}`) as (...args: unknown[]) => unknown
  return fn(...values)
}

export default { runInNewContext }
export { runInNewContext }
