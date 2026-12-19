import { readFileSync } from 'node:fs';

const releases = JSON.parse(readFileSync(0, 'utf8')).flat();
const stable = releases.filter(r => !r.draft && !r.prerelease);
const latest = stable.find(r => r.tag_name === process.argv[2]);
const setup = latest?.assets.find(a => /-Windows-x64-setup\.exe$/i.test(a.name));
if (!setup || !/^v\d+\.\d+\.\d+$/.test(latest.tag_name) ||
    !/^https:\/\/github\.com\/Astrojorn\/anvil-space-public\/releases\/download\/v[\d.]+\/[\w.-]+\.exe$/.test(setup.browser_download_url)) {
  throw new Error('Expected a stable Windows installer in the public repository');
}
const downloads = stable.flatMap(r => r.assets)
  .filter(a => /-setup\.exe$/i.test(a.name))
  .reduce((sum, a) => sum + a.download_count, 0);
if (!Number.isSafeInteger(downloads)) throw new Error('Invalid installer count');

const count = downloads.toLocaleString('en-US');
console.log(`<svg xmlns="http://www.w3.org/2000/svg" width="244" height="30" viewBox="0 0 244 30">
  <title>Anvil Space ${latest.tag_name} · ${count} downloads</title>
  <rect x=".5" y=".5" width="243" height="29" rx="14.5" fill="#24211e" stroke="#493e35"/>
  <circle cx="17" cy="15" r="4" fill="#ff5a24"/>
  <text x="130" y="20" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" fill="#f6eee4">
    <tspan font-weight="bold" fill="#ffa383">${latest.tag_name}</tspan>  ·  <tspan font-weight="bold">${count}</tspan> downloads
  </text>
</svg>`);
