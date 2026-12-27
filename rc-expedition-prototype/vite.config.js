import { defineConfig } from 'vite';
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Local development only. Keep the most recent drives across refreshes
// without exposing a write endpoint or accepting a filename from the browser.
export default defineConfig({
  server: { watch: { ignored: ['**/drive-logs/**'] }, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/drive-logs/**'] } },
  plugins: [{
    name: 'rc-drive-log',
    configureServer(server) {
      const dir = join(server.config.root, 'drive-logs');
      server.ws.on('rc:drive', packet => {
        if (!packet || !Array.isArray(packet.samples) || packet.samples.length > 120) return;
        const data = JSON.stringify(packet);
        if (data.length > 100000) return;
        const name = packet.probe ? 'probe' : 'play';
        const file = join(dir, name + '.log');
        try {
          mkdirSync(dir, { recursive: true });
          if (existsSync(file) && statSync(file).size > 5_000_000) {
            renameSync(file, join(dir, name + '-previous.log'));
          }
          appendFileSync(file, data + '\n');
        } catch (error) {
          server.config.logger.warn('RC drive log: ' + error.message);
        }
      });
    },
  }],
});
