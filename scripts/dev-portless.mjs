import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Portless assigns a free port, forwards --port to Expo and owns the route
// for this process only. Metro's --lan keeps the phone on the Wi-Fi address.
const server = spawn('portless', [process.env.PORTLESS_NAME || 'unbounded', 'pnpm', 'run', 'start'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  env: { ...process.env, APP_VARIANT: 'development' },
  stdio: 'inherit',
})

server.on('error', (error) => {
  console.error(error.code === 'ENOENT' ? 'Install Portless or use make start.' : error.message)
  process.exitCode = 1
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.kill(signal))
}
server.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)
})
