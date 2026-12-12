export function tagEntries(body) {
  return body.split(/\r?\n/u).map((line) => line.trim()).filter((line) => /^[#@].+$/u.test(line));
}
