// تصویرسازی برداری اختصاصی گل نرگس (بدون وابستگی به عکس بیرونی)
const KINDS = {
  shahla: { petal: ['#ffffff', '#f4f1dc'], cup: ['#ffd21f', '#f29a0b'] },
  meskin: { petal: ['#ffffff', '#f1f3e6'], cup: ['#fffbe0', '#f3e58a'] },
  porpar: { petal: ['#ffffff', '#f7f0cf'], cup: ['#ffe36b', '#f4b400'], double: true },
  zard: { petal: ['#ffe45c', '#f7c500'], cup: ['#ffc21a', '#e98300'] },
}
const BACKGROUNDS = { cream: ['#fffef7', '#fdf0b8'], mint: ['#f7fbf3', '#d9ead0'], sun: ['#fff8d6', '#ffe489'], snow: ['#ffffff', '#f4f6ee'] }

// مولد تصادفی ثابت تا هر تصویر همیشه یک شکل بماند
const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const n = v => Math.round(v * 10) / 10

function petals(count, length, width, rotate, fill) {
  let out = ''
  for (let i = 0; i < count; i++) {
    out += `<path transform="rotate(${rotate + (360 / count) * i})" fill="${fill}" stroke="#cfc58c" stroke-width="1.2" d="M0 0C${-width} ${-length * 0.25} ${-width} ${-length * 0.8} 0 ${-length}C${width} ${-length * 0.8} ${width} ${-length * 0.25} 0 0Z"/><path transform="rotate(${rotate + (360 / count) * i})" stroke="#e4dfb8" stroke-width=".8" fill="none" d="M0 -8V${-length * 0.7}"/>`
  }
  return out
}

function head(x, y, scale, kind, tilt) {
  const k = KINDS[kind]
  let inner
  if (k.double) {
    inner = petals(6, 26, 12, 30, `url(#p-${kind})`) + petals(6, 18, 9, 0, `url(#c-${kind})`) + petals(5, 10, 6, 18, `url(#p-${kind})`)
  } else {
    inner = `<circle r="15" fill="url(#c-${kind})"/><circle r="15" fill="none" stroke="#e9930a" stroke-opacity="${kind === 'meskin' ? 0.3 : 0.75}" stroke-width="2.4" stroke-dasharray="3 1.6"/><circle r="8" fill="#000" fill-opacity=".07"/><g fill="#d98c00"><circle cx="-3" cy="-1" r="2.2"/><circle cx="3.4" cy="-2" r="2.2"/><circle cx="1" cy="3.4" r="2.2"/></g>`
  }
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(scale)}) rotate(${n(tilt)})">${petals(3, 46, 22, 60, `url(#p-${kind})`)}${petals(3, 46, 23, 0, `url(#p-${kind})`)}${inner}</g>`
}

const defs = () =>
  Object.entries(KINDS)
    .map(([key, k]) => `<radialGradient id="p-${key}" cx="0" cy="0" r="46" gradientUnits="userSpaceOnUse"><stop stop-color="${k.petal[1]}"/><stop offset="1" stop-color="${k.petal[0]}"/></radialGradient><radialGradient id="c-${key}"><stop stop-color="${k.cup[0]}"/><stop offset="1" stop-color="${k.cup[1]}"/></radialGradient>`)
    .join('')

const stem = (x1, y1, x2, y2, w = 5, color = '#4f8a46') => `<path d="M${n(x1)} ${n(y1)}Q${n((x1 + x2) / 2 + (x2 - x1) * 0.15)} ${n((y1 + y2) / 2 + 30)} ${n(x2)} ${n(y2)}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`
const leaf = (x, y, dx, dy, w) => `<path d="M${n(x)} ${n(y)}Q${n(x + dx * 0.25 - w)} ${n(y - dy * 0.6)} ${n(x + dx)} ${n(y - dy)}Q${n(x + dx * 0.35 + w)} ${n(y - dy * 0.5)} ${n(x + w)} ${n(y)}Z" fill="#6aa04f"/>`

function bouquet(kind, rnd, { count, cx, base, spread, top, size = 1.25 }) {
  let back = '', stems = '', heads = []
  for (let i = 0; i < 9; i++) back += leaf(cx - 20 + rnd() * 40, base, (rnd() - 0.5) * spread * 2, 190 + rnd() * 160, 13)
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1 || 1)
    const x = cx + (t - 0.5) * spread * 1.7 + (rnd() - 0.5) * 50
    const y = top + Math.abs(t - 0.5) * 100 + (i % 3) * 78 + rnd() * 24
    stems += stem(cx + (rnd() - 0.5) * 44, base + 50, x, y + 8)
    heads.push([x, y, size * (0.9 + rnd() * 0.35), (rnd() - 0.5) * 50])
  }
  heads.sort((a, b) => a[1] - b[1])
  return back + stems + heads.map(([x, y, s, r]) => head(x, y, s, kind, r)).join('')
}

const SCENES = {
  bunch(kind, rnd) {
    return bouquet(kind, rnd, { count: 13, cx: 300, base: 470, spread: 225, top: 100, size: 1.3 }) +
      '<path d="M255 450Q300 468 345 450L342 492Q300 508 258 492Z" fill="#f6c21c"/><path d="M262 462Q300 476 338 462" stroke="#2f6b3a" stroke-width="5" fill="none"/>'
  },
  vase(kind, rnd) {
    return bouquet(kind, rnd, { count: 13, cx: 300, base: 420, spread: 190, top: 110 }) +
      '<ellipse cx="300" cy="556" rx="130" ry="14" fill="#000" opacity=".08"/><path d="M238 395H362Q356 420 384 455Q410 520 345 555H255Q190 520 216 455Q244 420 238 395Z" fill="#fff" stroke="#e8e1c4" stroke-width="3"/><path d="M270 415Q235 480 272 550M330 415Q365 480 328 550M300 415V552" stroke="#eee8cf" stroke-width="3" fill="none"/>'
  },
  pot(kind, rnd) {
    return bouquet(kind, rnd, { count: 9, cx: 300, base: 420, spread: 150, top: 150 }) +
      '<ellipse cx="300" cy="555" rx="120" ry="13" fill="#000" opacity=".08"/><path d="M205 420H395L370 552H230Z" fill="#2f6b3a"/><rect x="193" y="398" width="214" height="34" rx="9" fill="#3d8048"/><path d="M225 468H375" stroke="#f6c21c" stroke-width="10"/>'
  },
  bulb(kind, rnd) {
    const bulb = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0-92C10-55 70-42 70 12C70 55 36 74 0 74S-70 55-70 12C-70-42-10-55 0-92Z" fill="#c99a5b"/><path d="M0-80C-28-35-40 20-22 70M0-80C28-35 40 20 22 70M0-80V72" stroke="#a77739" stroke-width="3" fill="none"/><path d="M-22 74l-8 25M-6 76l-2 30M10 76l5 27M24 73l12 22" stroke="#e9dcc0" stroke-width="4" stroke-linecap="round"/><path d="M-5-86Q-3-118 8-132Q10-105 5-86Z" fill="#7cab4d"/></g>`
    return '<ellipse cx="300" cy="510" rx="220" ry="22" fill="#000" opacity=".08"/>' + bulb(185, 400, 1) + bulb(415, 405, 0.92) + bulb(300, 390, 1.3) + head(130, 140, 1.1, kind, -20) + head(478, 165, 0.85, kind, 15)
  },
  carton(kind, rnd) {
    let tops = ''
    for (let i = 0; i < 11; i++) {
      const x = 130 + i * 34, y = 165 + (i % 3) * 52 + rnd() * 22
      tops += stem(x, 380, x, y, 6) + head(x, y - 8, 1 + rnd() * 0.25, kind, (rnd() - 0.5) * 40)
    }
    return '<ellipse cx="300" cy="538" rx="230" ry="18" fill="#000" opacity=".09"/><path d="M95 325L135 275H465L505 325Z" fill="#b98a4a"/>' + tops + '<path d="M95 325H505V530H95Z" fill="#dcb473"/><path d="M95 325H505V352H95Z" fill="#cfa35e"/><rect x="205" y="385" width="190" height="92" rx="10" fill="#fffdf2"/>' + head(245, 430, 0.62, kind, 0) + '<path d="M285 418H372M285 442H350" stroke="#2f6b3a" stroke-width="9" stroke-linecap="round"/>'
  },
  field(kind, rnd) {
    let out = '<circle cx="470" cy="110" r="52" fill="#ffd33d"/><path d="M0 285Q150 215 320 275T600 250V600H0Z" fill="#b9d59c"/><path d="M0 345Q200 290 380 350T600 340V600H0Z" fill="#8fbb6c"/>'
    for (let i = 0; i < 46; i++) {
      const y = 300 + (i / 46) * 270 + rnd() * 18, x = rnd() * 600, s = 0.25 + ((y - 300) / 300) * 0.7
      out += stem(x, y + 75 * s, x, y, 4 * s) + head(x, y, s, kind, (rnd() - 0.5) * 40)
    }
    return out
  },
  single(kind) {
    return leaf(285, 600, -150, 380, 24) + leaf(315, 600, 160, 330, 24) + stem(300, 600, 300, 270, 12) + head(300, 260, 3.6, kind, 8)
  },
}

function art(name) {
  const [scene, kind, bg = 'cream', seed = '7'] = name.split('-')
  if (!Object.hasOwn(SCENES, scene) || !Object.hasOwn(KINDS, kind) || !Object.hasOwn(BACKGROUNDS, bg) || !/^\d{1,4}$/.test(seed)) return null
  const [a, b] = BACKGROUNDS[bg]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs>${defs()}<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="600" height="600" fill="url(#bg)"/>${SCENES[scene](kind, random(Number(seed) * 97 + 13))}</svg>`
}

module.exports = art
