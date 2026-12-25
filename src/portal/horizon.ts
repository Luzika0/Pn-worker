// Keep the backdrop decorative and independent of the interactive pricing cards.
const stars = Array.from({length: 78}, (_, i) => {
  const x=(i*73+31)%1440, y=(i*i*17+37)%183;
  if (x>450 && x<990 && y>26) return "";
  return `<circle cx="${x}" cy="${y}" r="${0.6+i%4*0.35}"/>`;
}).join("");

export const horizon = `<div class="horizon" aria-hidden="true">
<svg viewBox="0 0 1440 440" preserveAspectRatio="none">
<defs>
  <linearGradient id="snow" x1="0" y1="0" x2="0.9" y2="1">
    <stop stop-color="#fcfaff"/><stop offset="1" stop-color="#91baff"/>
  </linearGradient>
  <linearGradient id="ridge" x1="0" y1="0" x2=".2" y2="1">
    <stop stop-color="#4167cc"/><stop offset=".65" stop-color="#7091e7"/><stop offset="1" stop-color="#c5d9ff"/>
  </linearGradient>
</defs>
<g fill="white" opacity=".68">${stars}</g>
<g fill="#dcecff">
  <path d="M320 50l2 9 9 2-9 2-2 9-2-9-9-2 9-2zM1026 74l1.5 6 6 1.5-6 1.5-1.5 6-1.5-6-6-1.5 6-1.5z"/>
  <path opacity=".55" d="M181 26l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM1340 47l1.5 6 6 1.5-6 1.5-1.5 6-1.5-6-6-1.5 6-1.5z"/>
</g>
<path fill="#c6cbfa" opacity=".62" d="M0 183l155-64 53 38 86-18 52 25 24-7 73 28 53-11 124 44 230 12 81-37 78-4 74-31 39 12 91-29 39 14 59-11 71-35 58 27v304H0Z"/>
<path fill="#879fe9" d="M0 193l71-72 39 20 36-13 83 53 58-11 23 9 27-20 32 16 51 8 74 35 183 33 245-39 102-13 90-39 54 15 86-30 89-28 97-34v357H0Z"/>
<path fill="url(#ridge)" d="M0 141l64-29 42 16 47-45 18-10 26 30 17 3 43 41 13-1 38 30 39 13 90 50 224 49 298-35 94-64 60-18 45-33 12 3 38-18 41 2 35-28 22-6 31-30 35 48 28 8 40 12v323H0Z"/>
<path fill="url(#snow)" d="M36 125l28-13 42 16 47-45 18-10-21 27-7 21-25 14 6-11-30 26-29-28-1 17-14-10zM171 73l26 30 17 3 43 41 13-1 38 30-50-17-25-21-18-11-27-16 10 22-28-22 7 1z"/>
<path fill="#264fae" opacity=".69" d="M171 73l-10 44 23 23-18-9 12 42-29 7-60 42 44-59-5-9 31-50zM206 133l53 40-17-1-14-16z"/>
<path fill="url(#snow)" d="M1113 171l45-33 12 3 38-18 41 2 35-28 22-6 31-30-23 45-42 25 9-18-40 36-12-12-24-1-38 17-8-2zM1337 61l35 48 28 8 40 17v24l-60-30-25-30 1 18z"/>
<path fill="#284da6" d="M1337 61l-4 46-17 26 12 3-29 60 55-63-15-25z"/>
<path fill="#355dc5" d="M0 138l69 43 17-4 75 37 46 1 137 81 656-1 224-57 107-71 64-20 45-32v325H0Z"/>
<path fill="#173e9a" opacity=".82" d="M0 177l62 37 61 21 122 93 1023-13 172-120v245H0Z"/>
</svg></div>`;
