// Builds the Windows app into ./app. Run: npm run build:app (close Folio first)
import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-build-'));
// Only these go in the app. Your data folder is never copied into it.
const keep = /^\/(package\.json|server\.js|phone\.js|GUIDE\.md|public|desktop|node_modules)(\/|$)/;
const [out] = await packager({ dir: root, name: 'Folio', platform: 'win32', arch: 'x64', out: tmp, icon: path.join(root, 'desktop/icon.ico'), asar: false, prune: true, ignore: (f) => f !== '' && !keep.test(f), win32metadata: { ProductName: 'Folio', FileDescription: 'Folio', CompanyName: 'Folio' } });
fs.rmSync(path.join(root, 'app'), { recursive: true, force: true });
fs.cpSync(out, path.join(root, 'app'), { recursive: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Built', path.join(root, 'app', 'Folio.exe'));
