import { spawn } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// Start Vite dev server and compile main process, then launch Electron
const viteProc = spawn(npmCmd, ['exec', 'vite'], {
  cwd: root,
  stdio: 'inherit',
  shell: true,
});

const tscProc = spawn(npmCmd, ['run', 'build:main'], {
  cwd: root,
  stdio: 'inherit',
  shell: true,
});

tscProc.on('exit', (code) => {
  if (code !== 0) {
    viteProc.kill();
    process.exit(code ?? 1);
  }
  const electronBin = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron');
  const appProc = spawn(electronBin, ['.'], {
    cwd: root,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      MORPHE_DEV_URL: 'http://localhost:5173',
    },
  });
  appProc.on('exit', () => {
    viteProc.kill();
    process.exit(0);
  });
});
