// Draws public/icon.svg at Windows icon sizes and writes desktop/icon.ico. Run: npx electron desktop/icon.mjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
app.whenReady().then(async () => {
  const svg = 'data:image/svg+xml;base64,' + fs.readFileSync(new URL('../public/icon.svg', import.meta.url)).toString('base64');
  const w = new BrowserWindow({ show: false }); await w.loadURL('data:text/html,<p>');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = (await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src=${JSON.stringify(svg)};await i.decode();return ${JSON.stringify(sizes)}.map(s=>{const c=document.createElement('canvas');c.width=c.height=s;c.getContext('2d').drawImage(i,0,0,s,s);return c.toDataURL('image/png').split(',')[1]})})()`)).map((b) => Buffer.from(b, 'base64'));
  const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = s % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(off, o + 12); off += pngs[i].length; });
  fs.writeFileSync(new URL('./icon.ico', import.meta.url), Buffer.concat([head, ...pngs]));
  app.quit();
});
