const fs = require('node:fs')

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const fa = v => Number(v).toLocaleString('fa-IR')
const money = v => `${fa(v)} تومان`
const date = v => new Date(v).toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium' })

const iconCache = new Map()
function icon(name) {
  if (!iconCache.has(name)) {
    const file = require.resolve(`lucide-static/icons/${name}.svg`)
    iconCache.set(name, fs.readFileSync(file, 'utf8').replace('stroke-width="2"', 'stroke-width="1.7" aria-hidden="true"'))
  }
  return iconCache.get(name)
}

const NAV = [['/', 'خانه'], ['/products', 'محصولات عمده'], ['/prices', 'قیمت روز'], ['/order', 'سفارش سریع'], ['/varieties', 'دانشنامه نرگس'], ['/journal', 'مقالات'], ['/services', 'بسته‌بندی و حمل'], ['/about', 'تماس با ما']]

const brand = '<a class="brand" href="/"><img src="/logo.svg" alt="" width="46" height="46"><span><b>گل نرگس</b><small>عمده‌فروشی تخصصی</small></span></a>'

function layout(q, { title, body, desc = 'فروش عمده گل نرگس شاخه‌بریده، پیاز و گلدان برای گل‌فروشی‌ها، تشریفات و صادرکنندگان.', index = false }) {
  const path = q.path
  const menu = NAV.map(([href, text]) => `<a href="${href}"${path === href || (href !== '/' && path.startsWith(href + '/')) ? ' class="active" aria-current="page"' : ''}>${text}</a>`).join('')
  const { phone, address } = q.settings
  const items = q.cart.length
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | گل نرگس</title><meta name="description" content="${esc(desc)}"><meta name="robots" content="${index ? 'index,follow' : 'noindex,nofollow'}">
<link rel="icon" href="/logo.svg"><link rel="stylesheet" href="/style.css"><script defer src="/client.js"></script></head><body>
<div class="strip"><div class="wrap"><span>${icon('sprout')} فصل برداشت: آبان تا اسفند</span><span>${phone ? `<a dir="ltr" href="tel:${esc(phone)}">${esc(phone)}</a>` : 'فروش ویژه همکاران و مشتریان عمده'}</span></div></div>
<header><div class="wrap bar">${brand}
<div class="tools">
<a href="${q.admin ? '/saleh_admin' : q.user ? '/account' : '/login'}" class="tool">${icon('user-round')}<span>${q.admin ? 'مدیریت' : q.user ? 'حساب من' : 'ورود همکاران'}</span></a>
<a href="/cart" class="tool cart">${icon('package')}<span>پیش‌فاکتور</span>${items ? `<small>${fa(items)}</small>` : ''}</a>
<button type="button" class="plain burger" id="burger" aria-label="فهرست" aria-expanded="false">${icon('menu')}</button>
</div></div><nav class="wrap" id="nav">${menu}</nav></header>
<main>${body}</main>
<footer><div class="wrap foot">
<div>${brand}<p>${esc(q.settings.about)}</p></div>
<div><h4>خرید عمده</h4><a href="/products">محصولات</a><a href="/prices">قیمت روز</a><a href="/order">سفارش سریع</a><a href="/quote">استعلام قیمت</a></div>
<div><h4>دانستنی‌ها</h4><a href="/varieties">دانشنامه ارقام</a><a href="/journal">مقالات</a><a href="/services">بسته‌بندی و حمل</a></div>
<div><h4>ارتباط</h4>${phone ? `<a dir="ltr" href="tel:${esc(phone)}">${esc(phone)}</a>` : '<span>شماره تماس ثبت نشده</span>'}<span>${esc(address || 'نشانی ثبت نشده')}</span><a href="/about">فرم تماس و درباره ما</a></div>
</div><p class="wrap demo">نسخه آزمایشی — قیمت‌ها، موجودی و مشخصات محصولات نمونه هستند.</p></footer></body></html>`
}

const heading = (title, lead = '', link = '') => `<div class="heading"><div><h2>${title}</h2>${lead ? `<p>${lead}</p>` : ''}</div>${link}</div>`
const more = (href, text) => `<a class="more" href="${href}">${text} ${icon('arrow-left')}</a>`
const pageHead = (title, lead) => `<div class="page-head"><div class="wrap"><h1>${title}</h1><p>${lead}</p></div></div>`

// نمایش متن مقاله: تیتر، فهرست، پیوند و پاراگراف
function richText(text) {
  const inline = s => esc(s).replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+|\/(?!\/)[^\s)]*)\)/g, (_, label, url) => `<a href="${url}"${url.startsWith('https') ? ' rel="noopener" target="_blank"' : ''}>${label}</a>`)
  return String(text).split(/\n{2,}|\n(?=## )|(?<=^## .*)\n/m).filter(s => s.trim()).map(block => {
    const lines = block.trim().split('\n')
    if (lines[0].startsWith('## ')) return `<h2>${inline(lines[0].slice(3))}</h2>` + (lines.length > 1 ? richText(lines.slice(1).join('\n')) : '')
    if (lines.every(l => l.startsWith('- '))) return `<ul>${lines.map(l => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`
    return `<p>${lines.map(inline).join('<br>')}</p>`
  }).join('')
}

module.exports = { esc, fa, money, date, icon, layout, heading, more, pageHead, richText }
