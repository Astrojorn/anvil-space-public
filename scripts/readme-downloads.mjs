import { readFileSync } from 'node:fs';

const releases = JSON.parse(readFileSync(0, 'utf8')).flat();
const stable = releases.filter(r => !r.draft && !r.prerelease);
const latest = stable.find(r => r.tag_name === process.argv[2]);
const setup = latest?.assets.find(a => /-Windows-x64-setup\.exe$/i.test(a.name));
if (!setup || !/^v\d+\.\d+\.\d+$/.test(latest.tag_name) ||
    !/^https:\/\/github\.com\/Astrojorn\/anvil-space-public\/releases\/download\/v[\d.]+\/[\w.-]+\.exe$/.test(setup.browser_download_url)) {
  throw new Error('Expected a stable Windows installer in the public repository');
}
const downloads = releases.filter(r => !r.draft)
  .flatMap(r => r.assets.filter(a =>
    (!r.prerelease && /-setup\.exe$/i.test(a.name)) ||
    /^Anvil-Space-[\d.]+-Linux-Preview-(amd64\.deb|x86_64\.AppImage)$/.test(a.name)
  ))
  .reduce((sum, a) => sum + a.download_count, 0);
if (!Number.isSafeInteger(downloads)) throw new Error('Invalid installer count');

const count = downloads.toLocaleString('en-US');
console.log(`<svg xmlns="http://www.w3.org/2000/svg" width="244" height="30" viewBox="0 0 244 30">
  <title>Anvil Space ${latest.tag_name} · ${count} downloads</title>
  <style>
    text { fill: #51584b }
    .version { fill: #435a33 }
    @media (prefers-color-scheme: dark) {
      text { fill: #c0c5b9 }
      .version { fill: #bbd2a7 }
    }
  </style>
  <text x="122" y="20" text-anchor="middle" font-family="Arial, sans-serif" font-size="15">
    <tspan font-weight="bold" class="version">●  ${latest.tag_name}</tspan>  ·  <tspan font-weight="bold">${count}</tspan> downloads
  </text>
</svg>`);
