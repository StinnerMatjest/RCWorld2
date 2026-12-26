import { memo } from "react";

// The drawing behind the trip's name: a city, hills, a coaster with a train on the lift. Drawn from a
// fixed seed, so it is the same picture every time. A trip to Korea gets Seoul's tower and a palace gate.

function draw(korea: boolean): string {
  let seed = 73;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let city = "", trees = "";
  for (let x = 14; x < 576;) {
    const h = (12 + rnd() * 40) * Math.min(1, x / 200), w = 4 + rnd() * 11, y = 146 - h;
    const fill = ["#263c59", "#283d59", "#21344e", "#1c2e47"][Math.floor(rnd() * 4)];
    city += `<path fill="${fill}" d="M${x | 0} 150V${y | 0}h${w | 0}V150Z"/>`;
    for (let a = 0; a < 3; a++) if (rnd() > 0.25) city += `<path d="M${(x + 2) | 0} ${(y + 3 + rnd() * (h - 5)) | 0}h${(w - 4) | 0}" stroke="${rnd() < 0.17 ? "#d58236" : "#425978"}" stroke-width="1.4"/>`;
    x += w + 0.8;
  }
  for (let x = 168; x <= 575; x += 3.2) {
    const y = 148 - Math.min(1, (x - 168) / 230) * (6 + rnd() * 9 + 14 * Math.sin(x * 0.027));
    trees += `<path d="M${x | 0} 150V${y | 0}l3 -4 5 7v40Z"/>`;
  }
  const posts = [335, 359, 383, 407, 431, 455, 479, 503, 527, 551, 575];
  const tops = [131, 112, 92, 71, 50, 33, 35, 67, 100, 115, 123];
  const supports = posts.map((x, i) => `<path d="M${x} ${tops[i]}V155M${x} ${tops[i] + 10}l-24 59m24-59 24 59"/>`).join("");
  const train = [0, 12, 24, 36].map(x => `<g transform="translate(${x} 0)"><path d="M0 -3h10v5H1Z"/><circle cx="3" cy="4" r="1"/><circle cx="8" cy="4" r="1"/><circle cx="4" cy="-9" r="2"/><path d="M4 -3v-4l-3-4m3 5 5-6" stroke-width="1.7"/></g>`).join("");
  return `
<circle cx="356" cy="79" r="44" fill="#ec8a21"/>
<path d="M50 133l85-30 12 1 32-14 7 2 17-8 12 4 22-4 13-7 12 1 11-2 23 10 22-2 22-10 11 1 14-7 12 5 7-1 24 11 15-1 55 18 42-16 55-16v82H50Z" fill="#2c415e"/>
<path d="M0 148l100-36 37-3 16-8 11 1 35-8 18 3 21 9 44-13 9 1 46-12 9 1 33-5 24 9 23 8 61-1 88-9v68H0Z" fill="#1e324e"/>
<g fill="#506684"><path d="M270 41l20-1 3-2h10l4 2h18l-7 1Z M367 53h21l5-3 14 1 6 2 23 1h-69Z M172 65h17l14-2 7 2 27 1h-65Z"/></g>
<path d="M256 50q5-1 8 3q2-5 8-6M237 40q4-1 7 2q2-4 6-4M224 53l5 2 4-4" stroke="#8293a8" stroke-width="1.4" fill="none"/>
${korea ? `<g fill="#162137"><path d="M251 104l30-13 9 1 20-10 20-2 10-7 12 1 11 4 24 9 36 24Z"/>
<path d="M337 79l3-36h3l3 36Z M334 38h15l-1 6h-13Zm2-3h11v3h-11Zm4-9h3v11h-3Z"/><path d="M341.5 9v24" stroke="#617391" stroke-width="1.6"/><path d="M341.5 10v5m0 4v4" stroke="#ec8a21" stroke-width="2"/>
<path d="M234 124Q235 65 241 44L243 41L244 81L246 43Q251 77 251 124Z" fill="#385071"/><path d="M242 46l-2 64M247 74l1 36" stroke="#7793ac" stroke-width="1.1"/></g>` : ""}
${city}
<g fill="#142339">${trees}</g>
<g fill="none" stroke-linejoin="round">
<defs><path id="planner-track" d="M258 154C327 147 339 126 391 81S459 9 486 35S509 110 575 117"/></defs>
<g stroke="#415979" stroke-width="2.6">${supports}</g>
<use href="#planner-track" stroke="#101c31" stroke-width="10"/><use href="#planner-track" stroke="#6683a3" stroke-width="7"/><use href="#planner-track" stroke="#122038" stroke-width="5"/><use href="#planner-track" stroke="#6582a2" stroke-width="5" stroke-dasharray="1.5 4"/>
<use href="#planner-track" stroke="#91a9c1" stroke-width="1.5" y="-4"/>
<g transform="translate(397 68) rotate(-42)" fill="#e9820e" stroke="#e9820e">${train}</g>
</g><path fill="#111f34" d="M60 150l155-8 65 1 69-11 60 2 91-11 75-2v30Z"/>
${korea ? `<g transform="translate(528 76)" fill="#0c1729"><path d="M-25 58v-6h5V19h40v33h5v6ZM-29 17Q-14 18 -1 4V0h2v4Q14 18 29 17L23 22h-46Z M-34 34Q-20 36-12 26h24Q20 36 34 34l-7 6h-54Z"/><path d="M-15 41v9m8-9v9m7-9v9m7-9v9m8-9v9M-14 23v4m7-4v4m7-4v4m7-4v4m7-4v4" stroke="#ab6630" stroke-width="2.7"/></g>` : ""}`;
}

const drawn: Record<string, string> = {};

function Skyline({ korea, className = "" }: { korea: boolean; className?: string }) {
  const key = korea ? "korea" : "plain";
  const html = (drawn[key] ??= draw(korea));
  return <svg viewBox="0 0 575 150" preserveAspectRatio="xMaxYMax meet" aria-hidden="true" className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default memo(Skyline);
