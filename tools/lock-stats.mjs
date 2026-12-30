// Makes stats/locked.js: the stats page (stats.css and stats.js in a folder outside this repository), scrambled with a passcode.
// PASSCODE=... node tools/lock-stats.mjs <folder>          scramble
// PASSCODE=... node tools/lock-stats.mjs <folder> --open   get the two files back from stats/locked.js
// Never commit the passcode or the two files.
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as c } from 'node:crypto';
const [dir, open] = process.argv.slice(2), code = (process.env.PASSCODE || '').toLowerCase().replace(/[^a-z0-9]/g, ''), OUT = new URL('../stats/locked.js', import.meta.url);
if (!dir || code.length < 12) throw new Error('Needs a folder, and a random PASSCODE of 12 or more letters and numbers: anyone can download the scrambled page and guess at it.');
const ROUNDS = 600000, b64 = (b) => Buffer.from(b).toString('base64'), un = (s) => Buffer.from(s, 'base64');
const key = async (salt, rounds) => c.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, await c.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
if (open) {
  const L = JSON.parse(readFileSync(OUT, 'utf8').replace(/^window\.LOCKED = |;\s*$/g, ''));
  const { css, js } = JSON.parse(new TextDecoder().decode(await c.subtle.decrypt({ name: 'AES-GCM', iv: un(L.iv) }, await key(un(L.salt), L.rounds), un(L.data))));
  writeFileSync(`${dir}/stats.css`, css); writeFileSync(`${dir}/stats.js`, js);
} else {
  const salt = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
  const text = JSON.stringify({ css: readFileSync(`${dir}/stats.css`, 'utf8'), js: readFileSync(`${dir}/stats.js`, 'utf8') });
  const data = await c.subtle.encrypt({ name: 'AES-GCM', iv }, await key(salt, ROUNDS), new TextEncoder().encode(text));
  writeFileSync(OUT, `window.LOCKED = ${JSON.stringify({ rounds: ROUNDS, salt: b64(salt), iv: b64(iv), data: b64(data) })};\n`);
}
