/* flat illustrations: grocery items, paper bags, meal plates, event icons */
const ITEM = {
  baguette: `<g><rect x="-13" y="-62" width="26" height="124" rx="13" fill="#E9A957"/><rect x="-13" y="-62" width="12" height="124" rx="6" fill="#F0BC70"/>${[-38,-8,22].map(y=>`<ellipse cx="2" cy="${y}" rx="6" ry="11" fill="#F7D9A4"/>`).join("")}</g>`,
  lettuce: `<g><path d="M-34 30 C-44 -10 -30 -44 -12 -46 C-4 -58 14 -58 20 -46 C38 -44 46 -8 34 30 Z" fill="#2E9F4D"/><path d="M-30 30 C-34 0 -24 -30 -8 -36 C0 -46 10 -46 16 -36 C30 -30 36 0 30 30Z" fill="#7DBB4C"/><path d="M0 30 V-34 M0 -10 L-14 -22 M0 4 L14 -8" stroke="#E2EAA3" stroke-width="4" fill="none" stroke-linecap="round"/></g>`,
  apple: `<g><circle r="24" fill="#D9412F"/><circle cx="-8" cy="-6" r="8" fill="#EE7B67"/><path d="M0 -22 Q2 -34 8 -38" stroke="#5B3A1E" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M4 -28 Q18 -38 24 -28 Q14 -22 4 -28Z" fill="#2E9F4D"/></g>`,
  milk: `<g><path d="M-18 -30 L18 -30 L18 34 L-18 34Z" fill="#F6F0DE"/><path d="M-18 -30 L-8 -48 L28 -48 L18 -30Z" fill="#E6604B"/><path d="M18 -30 L28 -48 L28 22 L18 34Z" fill="#C74A37"/><rect x="-18" y="-22" width="36" height="22" fill="#E6604B"/><circle cy="-11" r="5" fill="#F6F0DE"/></g>`,
  carrot: `<g transform="rotate(18)"><path d="M-11 -30 L11 -30 L2 40 Q0 44 -2 40Z" fill="#F0913C"/><path d="M-6 -16 h8 M-4 2 h7 M-3 18 h5" stroke="#C96D22" stroke-width="3" stroke-linecap="round"/><path d="M0 -30 L-10 -50 M0 -30 L0 -54 M0 -30 L10 -50" stroke="#2E9F4D" stroke-width="6" stroke-linecap="round"/></g>`,
  lemon: `<g><ellipse rx="22" ry="17" fill="#F3C21E"/><ellipse cx="-7" cy="-5" rx="7" ry="4" fill="#FAE07A"/><path d="M21 -2 l7 0" stroke="#D8A80F" stroke-width="5" stroke-linecap="round"/></g>`,
  tomato: `<g><circle r="19" fill="#BE1E42"/><circle cx="-6" cy="-5" r="5" fill="#E0556F"/><path d="M-9 -18 L0 -12 L9 -18 L4 -20 L0 -26 L-4 -20Z" fill="#2E9F4D"/></g>`,
  bread: `<g><rect x="-30" y="-20" width="60" height="40" rx="18" fill="#D99A4E"/><path d="M-16 -14 l-6 26 M0 -16 l-6 30 M16 -14 l-6 26" stroke="#F2C88A" stroke-width="5" stroke-linecap="round"/></g>`,
};
const ICON = {
  family: `<svg viewBox="0 0 120 72">${[[22,30,14,"#F3C21E"],[52,24,16,"#F0913C"],[80,38,11,"#E2EAA3"],[102,40,10,"#BE1E42"]].map(([x,y,r,c])=>`<circle cx="${x}" cy="${72-(y-8)-r*.55-1}" r="${r*.55}" fill="#F6E2C8"/><path d="M${x-r} 72 q0 -${y-8} ${r} -${y-8} q${r} 0 ${r} ${y-8}Z" fill="${c}"/>`).join("")}</svg>`,
  repeat: `<svg viewBox="0 0 90 72"><path d="M20 22 L70 22 L64 70 L26 70Z" fill="#CFA46C"/><path d="M20 22 L26 70 L18 66Z" fill="#B8874F"/><circle cx="45" cy="46" r="15" fill="none" stroke="#1E5C48" stroke-width="5" stroke-dasharray="70 30"/><path d="M56 34 l4 10 -10 -1Z" fill="#1E5C48"/><circle cx="34" cy="14" r="9" fill="#D9412F"/><path d="M50 4 q10 4 12 16" stroke="#2E9F4D" stroke-width="8" fill="none" stroke-linecap="round"/></svg>`,
  newyear: `<svg viewBox="0 0 110 72"><path d="M30 70 L36 34 Q37 22 33 14 L45 14 Q41 22 42 34 L48 70Z" fill="#E2EAA3"/><rect x="31" y="8" width="16" height="8" rx="2" fill="#F3C21E"/><path d="M58 70 L64 40 L74 40 L80 70Z" fill="#fff" opacity=".9"/><path d="M60 52 L78 52" stroke="#F3C21E" stroke-width="10"/>${[[82,10,"#F3C21E"],[96,22,"#F0913C"],[18,20,"#A9CC45"],[90,40,"#fff"],[12,46,"#F3C21E"],[70,18,"#fff"]].map(([x,y,c])=>`<path d="M${x} ${y-6}l2 4 4 2-4 2-2 4-2-4-4-2 4-2Z" fill="${c}"/>`).join("")}</svg>`,
  cake: `<svg viewBox="0 0 100 72"><rect x="16" y="40" width="68" height="30" rx="6" fill="#F6F0DE"/><path d="M16 46 q8 8 17 0 t17 0 t17 0 t17 0 V40 H16Z" fill="#F28C9C"/><rect x="24" y="22" width="52" height="20" rx="5" fill="#F3C21E"/><path d="M24 28 q6 6 13 0 t13 0 t13 0 t13 0 V22 H24Z" fill="#fff"/>${[36,50,64].map(x=>`<rect x="${x-2}" y="8" width="4" height="14" rx="2" fill="#E2EAA3"/><path d="M${x} 0 q4 5 0 8 q-4 -3 0 -8Z" fill="#F0913C"/>`).join("")}</svg>`,
};
const BAGS = [ // items: [name, restX, restY, outX, outRot]
  [["baguette",70,0,-60,-40],["lettuce",112,30,20,25],["apple",92,62,-30,-30],["milk",140,46,70,40]],
  [["lettuce",80,28,-40,-20],["carrot",122,18,50,35],["tomato",70,64,-50,-35],["lemon",128,66,40,30]],
  [["bread",86,40,-50,-25],["milk",132,30,60,30],["apple",108,70,10,20],["lemon",66,74,-60,-30]],
  [["baguette",128,4,60,40],["tomato",78,58,-40,-30],["lettuce",96,30,-10,-15],["carrot",66,40,-70,-35]],
];
function bag(i, delay, label = true) {
  const its = BAGS[i % BAGS.length];
  return `<svg width="200" height="230" viewBox="0 0 200 230">
    <ellipse cx="100" cy="222" rx="92" ry="9" fill="#DDD9CC"/>
    <g class="bod" style="animation-delay:${delay}s">
      <path d="M22 80 L178 80 L166 62 L36 62Z" fill="${"#8F6534"}"/>
      ${its.map(([n, x, y, ox, or], k) => `<g transform="translate(${x} ${y})"><g class="it" style="animation-delay:${delay + k * .35}s;--ox:${ox}px;--or:${or}deg">${ITEM[n]}</g></g>`).join("")}
      <path d="M22 80 L44 92 L44 214 L22 200Z" fill="${"#B8874F"}"/>
      <path d="M44 92 L178 80 L184 206 Q184 214 176 214 L44 214Z" fill="${"#CFA46C"}"/>
      <path d="M44 92 Q110 96 178 80" stroke="#B8874F" stroke-width="3" fill="none"/>
      <path d="M70 110 V200 M156 106 V200" stroke="#DDB882" stroke-width="3"/>
      ${label ? `<rect x="62" y="142" width="104" height="30" rx="8" fill="#E2C493"/><text x="114" y="164" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="800" font-size="17" fill="#FBF8EE">DoorBell</text>` : ""}
    </g></svg>`;
}

/* ---------- meal plates: one illustrated style for every dish ---------- */
const rice = (cx, cy) => `<g>${[[0,0],[8,4],[-7,5],[3,-7],[-5,-4],[10,-4],[-10,-2],[2,9]].map(([x,y])=>`<ellipse cx="${cx+x}" cy="${cy+y}" rx="4.5" ry="2.6" fill="#fff" stroke="#E8E2D2" stroke-width=".8" transform="rotate(${x*7} ${cx+x} ${cy+y})"/>`).join("")}</g>`;
const PLATE = {
  paprikash: `<circle cx="60" cy="60" r="34" fill="#D9573A"/><circle cx="52" cy="50" r="10" fill="#E57A55"/>${[[48,66,-30],[70,52,20],[66,74,60]].map(([x,y,r])=>`<g transform="rotate(${r} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="11" ry="8" fill="#C9874A"/><rect x="${x+8}" y="${y-2.5}" width="9" height="5" rx="2.5" fill="#F6F0DE"/></g>`).join("")}<ellipse cx="44" cy="44" rx="7" ry="5" fill="#FBF8EE"/>${rice(80,76)}`,
  bolognese: `${[0,1,2,3,4].map(i=>`<path d="M${28+i*3} ${50+i*4} q16 -14 32 0 t32 0" stroke="#F3C21E" stroke-width="5" fill="none" stroke-linecap="round"/>`).join("")}<circle cx="60" cy="58" r="17" fill="#BE1E42"/><circle cx="54" cy="54" r="4" fill="#8E1530"/><circle cx="66" cy="62" r="3.5" fill="#8E1530"/><path d="M70 42 q8 -6 12 2 q-8 4 -12 -2Z" fill="#2E9F4D"/>`,
  roast: `<ellipse cx="54" cy="52" rx="22" ry="15" fill="#D9A15E"/><path d="M38 46 l30 -6 M38 54 l32 -6 M42 62 l28 -6" stroke="#B57A3C" stroke-width="3"/>${[[76,70],[64,82],[84,52]].map(([x,y])=>`<path d="M${x-9} ${y+6} L${x} ${y-9} L${x+9} ${y+6}Z" fill="#F3C21E" stroke="#D8A80F" stroke-width="1.5"/>`).join("")}${[[40,76],[46,84],[34,70]].map(([x,y])=>`<rect x="${x}" y="${y}" width="18" height="5" rx="2.5" fill="#F0913C" transform="rotate(-25 ${x} ${y})"/>`).join("")}`,
  fusilli: `${[[44,46],[64,40],[76,58],[52,64],[66,76],[40,72],[84,74]].map(([x,y],i)=>`<g transform="rotate(${i*40} ${x} ${y})"><rect x="${x-11}" y="${y-5}" width="22" height="10" rx="5" fill="#F3C21E"/><path d="M${x-6} ${y-5} l-3 10 M${x} ${y-5} l-3 10 M${x+6} ${y-5} l-3 10" stroke="#D8A80F" stroke-width="2"/></g>`).join("")}<circle cx="60" cy="58" r="8" fill="#BE1E42"/><circle cx="78" cy="42" r="6" fill="#BE1E42"/><path d="M48 82 q6 -5 10 2 q-6 3 -10 -2Z" fill="#2E9F4D"/>`,
  salmon: `<path d="M30 48 Q34 34 60 36 L76 40 Q82 52 74 62 L44 64 Q30 60 30 48Z" fill="#F28C6B"/>${[42,52,62].map(x=>`<path d="M${x} 40 q4 10 0 22" stroke="#FBD0BE" stroke-width="3" fill="none"/>`).join("")}${rice(46,80)}${[[76,74],[88,62],[84,84]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="8" fill="#2E9F4D"/><circle cx="${x}" cy="${y}" r="5.5" fill="#E2EAA3"/>`).join("")}`,
  omelette: `<path d="M26 62 A30 26 0 0 1 86 62Z" fill="#F3C21E"/><path d="M30 62 A26 20 0 0 1 82 62" stroke="#FAE07A" stroke-width="4" fill="none"/>${[[42,54],[58,48],[72,56]].map(([x,y])=>`<path d="M${x-6} ${y} a6 5 0 0 1 12 0Z" fill="#C9A57A"/><rect x="${x-2}" y="${y}" width="4" height="5" fill="#E8D4B2"/>`).join("")}<rect x="54" y="70" width="30" height="22" rx="7" fill="#D99A4E" transform="rotate(-8 69 81)"/><rect x="58" y="73" width="22" height="16" rx="5" fill="#F2C88A" transform="rotate(-8 69 81)"/><path d="M36 76 q6 -5 10 2 q-6 3 -10 -2Z" fill="#2E9F4D"/>`,
  porkolt: `<circle cx="60" cy="60" r="34" fill="#8E3B22"/><circle cx="60" cy="60" r="28" fill="#A9472A"/>${[[48,48],[68,46],[56,66],[74,66],[42,64]].map(([x,y],i)=>`<rect x="${x-7}" y="${y-6}" width="14" height="12" rx="3" fill="${i%2?"#6E2D18":"#F3C21E"}" transform="rotate(${i*17} ${x} ${y})"/>`).join("")}<circle cx="78" cy="50" r="6" fill="none" stroke="#2E9F4D" stroke-width="3"/><circle cx="50" cy="78" r="4" fill="#FBF8EE"/>`,
};
const plate = (k) => `<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="56" fill="#fff"/><circle cx="60" cy="60" r="46" fill="#F6F3EA"/>${PLATE[k]}</svg>`;
