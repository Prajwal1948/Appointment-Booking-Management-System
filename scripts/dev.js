const { spawn } = require('node:child_process');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

function runNode(name, cwd, args) {
  const child = spawn(process.execPath, args, {
    cwd: path.join(rootDir, cwd),
    stdio: 'inherit',
  });

  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });

  return child;
}

const server = runNode('server', 'server', ['--watch', 'src/index.js']);
const client = runNode('client', 'client', ['./node_modules/vite/bin/vite.js']);

function shutdown() {
  server.kill();
  client.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
