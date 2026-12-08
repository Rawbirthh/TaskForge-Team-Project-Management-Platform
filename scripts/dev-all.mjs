import { spawn, spawnSync } from 'node:child_process';

const procs = [];
const colors = {
  API: '\x1b[32m',
  WEB: '\x1b[34m',
  WORKER: '\x1b[35m',
  REDIS: '\x1b[36m',
};
const reset = '\x1b[0m';

function log(name, msg) {
  const color = colors[name] || '';
  process.stdout.write(`${color}[${name}]${reset} ${msg}`);
}

function ensureRedis() {
  const hasDocker =
    spawnSync('docker', ['--version'], { stdio: 'ignore', shell: true }).status === 0;
  if (!hasDocker) {
    log(
      'REDIS',
      'Docker not found. Start Redis manually on 127.0.0.1:6379 before worker connects.\n',
    );
    return;
  }

  const inspect = spawnSync(
    'docker',
    ['ps', '-a', '--filter', 'name=^/taskforge-redis$', '--format', '{{.Status}}'],
    {
      encoding: 'utf8',
      shell: true,
    },
  );
  const status = (inspect.stdout || '').trim();

  if (!status) {
    log('REDIS', 'Starting redis:7 container (taskforge-redis)...\n');
    const run = spawnSync(
      'docker',
      ['run', '-d', '--name', 'taskforge-redis', '-p', '6379:6379', 'redis:7'],
      {
        stdio: 'inherit',
        shell: true,
      },
    );
    if (run.status !== 0) log('REDIS', 'Failed to start Redis container. Start Redis manually.\n');
  } else if (!status.startsWith('Up')) {
    log('REDIS', 'Starting existing taskforge-redis container...\n');
    spawnSync('docker', ['start', 'taskforge-redis'], { stdio: 'inherit', shell: true });
  } else {
    log('REDIS', 'Container already running.\n');
  }
}

function run(name, cmd) {
  const child = spawn(cmd, { stdio: ['inherit', 'pipe', 'pipe'], shell: true, env: process.env });
  procs.push(child);
  const prefix = (stream) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) log(name, line + '\n');
    });
    stream.on('end', () => {
      if (buf) log(name, buf + '\n');
    });
  };
  prefix(child.stdout);
  prefix(child.stderr);
  child.on('exit', (code) => {
    log(name, `exited with code ${code ?? 0}\n`);
    // If one exits, stop the rest.
    shutdown(code ?? 0);
  });
  return child;
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const p of procs) {
    if (!p.killed) {
      try {
        p.kill('SIGTERM');
      } catch {
        /* ignore shutdown errors */
      }
    }
  }
  // give children a moment, then exit
  setTimeout(() => process.exit(code), 1000).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

ensureRedis();
log('REDIS', 'Redis is required for worker. API/web will still start.\n');
run('API', 'pnpm --filter @taskforge/api dev');
run('WEB', 'pnpm --filter @taskforge/web dev');
run('WORKER', 'pnpm --filter @taskforge/api worker:dev');
