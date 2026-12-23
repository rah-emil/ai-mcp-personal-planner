import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const LABEL = 'dev.personalplanner.collector';
const EVERY_SECONDS = 15 * 60;

const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function launchAgent(command: string[], log: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>${command.map((part) => `<string>${escape(part)}</string>`).join('')}</array>
  <key>StartInterval</key><integer>${EVERY_SECONDS}</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>${escape(log)}</string>
</dict>
</plist>
`;
}

/**
 * This Node.js by the path that survives an update: Homebrew deletes the folder
 * of the old version, which is where `process.execPath` points.
 */
export function nodePath(searchPath = process.env.PATH ?? '', current = process.execPath): string {
  const files = searchPath.split(path.delimiter).map((folder) => path.join(folder, 'node'));
  return files.find((file) => existsSync(file) && realpathSync(file) === current) ?? current;
}

const plistPath = (home: string) => path.join(home, 'Library/LaunchAgents', `${LABEL}.plist`);
const domain = () => `gui/${process.getuid?.()}`;

export function uninstall(home: string) {
  try {
    execFileSync('launchctl', ['bootout', `${domain()}/${LABEL}`], { stdio: 'ignore' });
  } catch {
    // It was not running.
  }
  rmSync(plistPath(home), { force: true });
}

export function install(home: string, command: string[], log: string) {
  if (process.platform !== 'darwin') {
    console.log(`Add this line to your crontab:\n*/15 * * * * ${command.join(' ')}`);
    return;
  }
  uninstall(home);
  mkdirSync(path.dirname(plistPath(home)), { recursive: true });
  writeFileSync(plistPath(home), launchAgent(command, log));
  execFileSync('launchctl', ['bootstrap', domain(), plistPath(home)]);
  console.log('The collector now runs every 15 minutes.');
}
