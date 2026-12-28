const express = require('express')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const sharp = require('sharp')
const { DatabaseSync } = require('node:sqlite')
const art = require('./art')
const { CATEGORIES, VARIETIES, SEASON, seed } = require('./data')
const { esc, fa, money, date, icon, layout, heading, more, pageHead, richText } = require('./views')

const env = process.env
const prod = env.NODE_ENV === 'production'
const port = Number(env.PORT || 3020)
const base = env.SITE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`
const secretFile = path.join(__dirname, '.admin-local')
if (!prod && !env.ADMIN_PASSWORD && !fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(9).toString('hex'), { mode: 0o600 })
const adminPassword = env.ADMIN_PASSWORD || (prod ? '' : fs.readFileSync(secretFile, 'utf8').trim())
if (prod && (!base.startsWith('https://') || adminPassword.length < 12)) throw Error('Set SITE_URL (https) and ADMIN_PASSWORD (12+ characters)')

const db = new DatabaseSync(env.DB_PATH || path.join(__dirname, 'shop.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT,category TEXT,title TEXT,summary TEXT,unit TEXT,moq INTEGER,stock INTEGER,tiers TEXT,image TEXT,origin TEXT,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS articles(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,category TEXT,image TEXT,summary TEXT,body TEXT,updated TEXT);
CREATE TABLE IF NOT EXISTS users(phone TEXT PRIMARY KEY,name TEXT,business TEXT,type TEXT,city TEXT,hash TEXT,cart TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,phone TEXT,expires INTEGER,cart TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY AUTOINCREMENT,phone TEXT,created INTEGER,delivery TEXT,shipping TEXT,address TEXT,note TEXT,items TEXT,total INTEGER,status INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS quotes(id INTEGER PRIMARY KEY AUTOINCREMENT,created INTEGER,name TEXT,phone TEXT,city TEXT,kind TEXT,quantity TEXT,message TEXT,done INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,about TEXT,phone TEXT,address TEXT);
INSERT OR IGNORE INTO settings VALUES(1,'گل نرگس تأمین‌کننده تخصصی و عمده نرگس شاخه‌بریده، پیاز و گلدان برای کسب‌وکارهای سراسر کشور است.','','');`)
seed(db)

const run = (sql, ...a) => db.prepare(sql).run(...a)
const get = (sql, ...a) => db.prepare(sql).get(...a)
const all = (sql, ...a) => db.prepare(sql).all(...a)

const STAGES = ['ثبت شد', 'تأیید و پیش‌پرداخت', 'برداشت و بسته‌بندی', 'در مسیر', 'تحویل شد']
const SHIPPING = ['کامیون یخچال‌دار', 'باربری', 'حمل هوایی', 'تحویل در انبار']
const BUSINESS = ['گل‌فروشی', 'تالار و تشریفات', 'هتل و رستوران', 'پخش‌کننده', 'صادرکننده', 'باغدار', 'سایر']
const CUTOFF_DAYS = 1

/* ---------- ابزارها ---------- */
const check = (ok, message = 'اطلاعات واردشده معتبر نیست') => { if (!ok) throw Object.assign(Error(message), { status: 400 }) }
const latin = v => String(v ?? '').replace(/[۰-۹]/g, c => c.charCodeAt(0) - 1776).replace(/[٠-٩]/g, c => c.charCodeAt(0) - 1632).trim()
const int = (v, min = 0, max = 1e9) => {
  const s = latin(v)
  check(/^\d{1,12}$/.test(s) && +s >= min && +s <= max)
  return +s
}
const text = (v, max, required = true) => {
  const s = typeof v === 'string' ? v.trim() : ''
  check((!required || s) && s.length <= max, 'یکی از فیلدها خالی یا بیش از حد طولانی است.')
  return s
}
const phoneNumber = v => {
  const s = latin(v).replace(/[\s-]/g, '').replace(/^(?:\+98|0098)9/, '09')
  check(/^09\d{9}$/.test(s), 'شماره همراه باید ۱۱ رقم باشد و با ۰۹ شروع شود.')
  return s
}
const tiersOf = p => JSON.parse(p.tiers)
const unitPrice = (p, qty) => tiersOf(p).reduce((price, [min, value]) => (qty >= min ? value : price), tiersOf(p)[0][1])
const products = () => all('SELECT * FROM products WHERE active=1 ORDER BY id')
const tehranDay = offset => new Date(Date.now() + 12600000 + offset * 86400000).toISOString().slice(0, 10)

// سبد به صورت {شناسه: تعداد} در نشست ذخیره می‌شود تا مهمان هم بتواند پیش‌فاکتور بسازد
function cartLines(cart) {
  return Object.entries(cart).flatMap(([id, qty]) => {
    const p = get('SELECT * FROM products WHERE id=? AND active=1', Number(id))
    if (!p) return []
    const price = unitPrice(p, qty)
    return [{ id: p.id, title: p.title, unit: p.unit, image: p.image, moq: p.moq, stock: p.stock, qty, price, sum: price * qty }]
  })
}
const sum = lines => lines.reduce((s, l) => s + l.sum, 0)

/* ---------- برنامه ---------- */
const app = express()
app.disable('x-powered-by')
app.use((q, r, next) => {
  r.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'",
  })
  next()
})
app.use(express.static(path.join(__dirname, 'public'), { index: false }))
app.get('/art/:name.svg', (q, r, next) => {
  const svg = art(q.params.name)
  if (!svg) return next()
  r.set('Cache-Control', 'public, max-age=3600').type('svg').send(svg)
})
app.use(express.urlencoded({ extended: false, limit: '8mb' }))

app.use((q, r, next) => {
  r.set('Cache-Control', 'private, no-store')
  if (q.method === 'POST' && ![base, ...(prod ? [] : [`http://127.0.0.1:${port}`, `http://localhost:${port}`])].includes(q.headers.origin)) return r.sendStatus(403)
  q.token = q.headers.cookie?.match(/(?:^|; )nsid=(\w+)/)?.[1] || ''
  q.session = q.token ? get('SELECT * FROM sessions WHERE token=? AND expires>?', q.token, Date.now()) : undefined
  q.admin = q.session?.phone === 'admin'
  q.user = q.session?.phone && !q.admin ? get('SELECT * FROM users WHERE phone=?', q.session.phone) : undefined
  q.cart = Object.entries(JSON.parse(q.user?.cart || q.session?.cart || '{}'))
  q.settings = get('SELECT * FROM settings')
  r.page = options => r.send(layout(q, options))
  next()
})

function startSession(q, r, phone, cart) {
  const token = crypto.randomBytes(32).toString('hex')
  run('DELETE FROM sessions WHERE expires<? OR token=?', Date.now(), q.token)
  run('INSERT INTO sessions VALUES(?,?,?,?)', token, phone, Date.now() + 7 * 86400000, JSON.stringify(cart))
  r.cookie('nsid', token, { maxAge: 7 * 86400000, httpOnly: true, sameSite: 'lax', secure: prod })
}
function saveCart(q, r, cart) {
  const value = JSON.stringify(cart)
  if (q.user) run('UPDATE users SET cart=? WHERE phone=?', value, q.user.phone)
  else if (q.session) run('UPDATE sessions SET cart=? WHERE token=?', value, q.token)
  else startSession(q, r, '', cart)
}

/* ---------- اجزای صفحه ---------- */
const productCard = p => {
  const tiers = tiersOf(p)
  return `<article class="card product"><a href="/products/${p.id}" class="thumb"><img src="${p.image}" alt="${esc(p.title)}" loading="lazy"><em>${CATEGORIES[p.category]}</em></a>
<div class="card-body"><h3><a href="/products/${p.id}">${esc(p.title)}</a></h3><p>${esc(p.summary)}</p>
<dl><div><dt>واحد</dt><dd>${esc(p.unit)}</dd></div><div><dt>حداقل سفارش</dt><dd>${fa(p.moq)}</dd></div></dl>
<div class="price"><span>از</span> <b>${fa(tiers.at(-1)[1])}</b> <span>تا ${money(tiers[0][1])}</span></div>
<a class="btn small ${p.stock >= p.moq ? '' : 'disabled'}" href="/products/${p.id}">${p.stock >= p.moq ? 'مشاهده و سفارش' : 'ناموجود'}</a></div></article>`
}
const articleCard = a => `<article class="card"><a href="/journal/${a.id}" class="thumb wide"><img src="${a.image}" alt="" loading="lazy"></a><div class="card-body"><em class="tag">${esc(a.category)}</em><h3><a href="/journal/${a.id}">${esc(a.title)}</a></h3><p>${esc(a.summary)}</p></div></article>`

function priceTable(rows) {
  return `<div class="table-wrap"><table><thead><tr><th>محصول</th><th>واحد</th><th>پله اول</th><th>پله دوم</th><th>پله سوم</th><th>وضعیت</th></tr></thead><tbody>${rows.map(p => `<tr><th><a href="/products/${p.id}">${esc(p.title)}</a></th><td>${esc(p.unit)}</td>${[0, 1, 2].map(i => { const t = tiersOf(p)[i]; return `<td>${t ? `<b>${fa(t[1])}</b><small>از ${fa(t[0])} واحد</small>` : '—'}</td>` }).join('')}<td>${p.stock >= p.moq ? '<span class="ok">موجود</span>' : '<span class="no">ناموجود</span>'}</td></tr>`).join('')}</tbody></table></div>`
}
const season = () => `<div class="season">${SEASON.map(([month, label, level]) => `<div><div class="meter"><i style="height:${level}%"></i></div><b>${month}</b><small>${label}</small></div>`).join('')}</div>`
const varietyCard = v => `<article class="variety"><img src="${v.image}" alt="${esc(v.name)}" loading="lazy"><h3>${v.name}</h3><i dir="ltr">${v.latin}</i><p>${v.text}</p><dl>${Object.entries(v.facts).map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('')}</dl></article>`

function quoteForm(done) {
  if (done) return '<div class="notice good">درخواست شما ثبت شد. کارشناس فروش با شماره اعلام‌شده تماس می‌گیرد.</div>'
  return `<form method="post" action="/quote" class="form grid2">
<label>نام و نام کسب‌وکار<input name="name" maxlength="100" required></label>
<label>شماره همراه<input name="phone" dir="ltr" inputmode="tel" placeholder="0912 345 6789" required></label>
<label>شهر یا کشور مقصد<input name="city" maxlength="60" required></label>
<label>نوع درخواست<select name="kind"><option>خرید عمده</option><option>قرارداد فصلی</option><option>صادرات</option><option>تأمین مراسم</option><option>پیاز برای کشت</option></select></label>
<label class="full">مقدار حدودی<input name="quantity" maxlength="100" placeholder="مثلاً هفته‌ای ۵۰ دسته" required></label>
<label class="full">توضیحات<textarea name="message" maxlength="1000"></textarea></label>
<button class="btn full">ارسال درخواست استعلام</button></form>`
}

/* ---------- صفحات عمومی ---------- */
app.get('/', (q, r) => {
  const items = products()
  const articles = all('SELECT * FROM articles ORDER BY id LIMIT 3')
  r.page({
    title: 'فروش عمده گل نرگس', index: true, body: `
<section class="hero"><div class="wrap hero-grid">
<div class="hero-copy"><span class="pill">${icon('sprout')} برداشت تازه فصل</span>
<h1>عمده‌فروشی تخصصی<br><mark>گل نرگس</mark></h1>
<p>نرگس شهلا، مسکین و پرپر، مستقیم از نرگس‌زار تا گل‌فروشی، تالار و انبار صادراتی شما؛ با قیمت پلکانی و بسته‌بندی مخصوص حمل.</p>
<div class="actions"><a class="btn" href="/order">${icon('clipboard-list')} ثبت سفارش عمده</a><a class="btn ghost" href="/quote">استعلام قیمت</a></div>
<ul class="hero-points"><li>${icon('badge-percent')} قیمت پلکانی</li><li>${icon('package-check')} درجه‌بندی و بسته‌بندی</li><li>${icon('truck')} ارسال بین‌شهری</li></ul></div>
<div class="hero-photo"><img src="/vase.webp" alt="دسته‌ای از گل نرگس شهلا در گلدان سفید" width="627" height="627" fetchpriority="high"><div class="float"><b>حداقل سفارش</b><span>از ۱۰ دسته</span></div></div>
</div></section>
<section class="wrap segments">
${[['store', 'گل‌فروشی‌ها', 'تأمین منظم روزانه و هفتگی'], ['party-popper', 'تالار و تشریفات', 'تأمین حجمی برای تاریخ مشخص'], ['plane', 'صادرکنندگان', 'کارتن مقاوم و غنچه مناسب سفر'], ['shovel', 'باغداران', 'پیاز برای احداث نرگس‌زار']].map(([i, t, d]) => `<a href="/quote" class="segment">${icon(i)}<b>${t}</b><span>${d}</span></a>`).join('')}
</section>
<section class="wrap">${heading('محصولات پرفروش', 'قیمت‌ها با افزایش تعداد کمتر می‌شود.', more('/products', 'همه محصولات'))}<div class="cards">${items.slice(0, 4).map(productCard).join('')}</div></section>
<section class="band"><div class="wrap">${heading('تابلوی قیمت امروز', date(Date.now()) + ' — قیمت هر واحد به تومان', more('/prices', 'قیمت کامل'))}${priceTable(items.filter(p => p.category === 'cut'))}</div></section>
<section class="wrap">${heading('سفارش در چهار قدم')}
<ol class="steps">${[['ثبت حساب همکار', 'نام کسب‌وکار، شهر و شماره همراه را وارد کنید.'], ['ساخت پیش‌فاکتور', 'تعداد هر رقم را وارد کنید؛ قیمت پلکانی خودکار حساب می‌شود.'], ['تأیید و هماهنگی', 'کارشناس فروش موجودی، روز برداشت و پرداخت را تأیید می‌کند.'], ['برداشت و ارسال', 'بار درجه‌بندی و بسته‌بندی و با روش انتخابی شما ارسال می‌شود.']].map(([t, d], i) => `<li><span>${fa(i + 1)}</span><b>${t}</b><p>${d}</p></li>`).join('')}</ol></section>
<section class="wrap">${heading('تقویم برداشت', 'برای سفارش‌های مناسبتی، زمان اوج فصل را در نظر بگیرید.')}${season()}</section>
<section class="band soft"><div class="wrap">${heading('شناخت ارقام نرگس', '', more('/varieties', 'دانشنامه کامل'))}<div class="cards">${VARIETIES.map(varietyCard).join('')}</div></div></section>
<section class="wrap">${heading('مقالات تخصصی', 'از برداشت تا فروش در گل‌فروشی', more('/journal', 'همه مقالات'))}<div class="cards three">${articles.map(articleCard).join('')}</div></section>
<section class="wrap"><div class="cta"><div><h2>سفارش بزرگ یا قرارداد فصلی دارید؟</h2><p>مقدار، مقصد و تاریخ را بفرستید تا قیمت اختصاصی دریافت کنید.</p></div><a class="btn" href="/quote">دریافت قیمت اختصاصی</a></div></section>`,
  })
})

app.get('/products', (q, r) => {
  const category = Object.hasOwn(CATEGORIES, q.query.category) ? q.query.category : ''
  const search = String(q.query.q || '').slice(0, 60)
  const rows = products().filter(p => (!category || p.category === category) && (p.title + p.summary + p.origin).includes(search))
  r.page({
    title: 'محصولات عمده', index: !search, body: pageHead('محصولات عمده', 'شاخه‌بریده، پیاز و گلدان نرگس با حداقل سفارش و قیمت پلکانی') + `
<section class="wrap"><div class="filters"><div class="chips"><a href="/products" class="${category ? '' : 'on'}">همه</a>${Object.entries(CATEGORIES).map(([k, v]) => `<a href="/products?category=${k}" class="${category === k ? 'on' : ''}">${v}</a>`).join('')}</div>
<form action="/products" class="search"><input name="q" value="${esc(search)}" placeholder="جستجوی رقم یا مبدأ" aria-label="جستجو"><button class="btn small">${icon('search')}</button></form></div>
${rows.length ? `<div class="cards">${rows.map(productCard).join('')}</div>` : '<p class="notice">محصولی پیدا نشد.</p>'}</section>`,
  })
})

app.get('/products/:id', (q, r, next) => {
  const p = get('SELECT * FROM products WHERE id=? AND active=1', Number(q.params.id) || 0)
  if (!p) return next()
  const tiers = tiersOf(p)
  r.page({
    title: p.title, desc: p.summary, index: true, body: `
<section class="wrap detail"><img class="photo" src="${p.image}" alt="${esc(p.title)}">
<div><p class="crumbs"><a href="/products">محصولات</a> / ${CATEGORIES[p.category]}</p><h1>${esc(p.title)}</h1><p class="lead">${esc(p.summary)}</p>
<dl class="specs"><div><dt>واحد فروش</dt><dd>${esc(p.unit)}</dd></div><div><dt>مبدأ</dt><dd>${esc(p.origin)}</dd></div><div><dt>حداقل سفارش</dt><dd>${fa(p.moq)} واحد</dd></div><div><dt>موجودی</dt><dd>${fa(p.stock)} واحد</dd></div></dl>
<table class="tiers"><thead><tr><th>تعداد</th><th>قیمت هر واحد</th></tr></thead><tbody>${tiers.map(([min, price], i) => `<tr><td>${tiers[i + 1] ? `${fa(min)} تا ${fa(tiers[i + 1][0] - 1)}` : `${fa(min)} و بیشتر`}</td><td><b>${money(price)}</b></td></tr>`).join('')}</tbody></table>
${p.stock >= p.moq ? `<form method="post" action="/cart/add" class="buy" data-calc><input type="hidden" name="id" value="${p.id}">
<label>تعداد<input name="qty" type="number" min="${p.moq}" max="${p.stock}" value="${p.moq}" data-tiers="${esc(p.tiers)}" required></label>
<output data-total>${money(unitPrice(p, p.moq) * p.moq)}</output><button class="btn">${icon('plus')} افزودن به پیش‌فاکتور</button></form>` : '<p class="notice">این محصول فعلاً موجود نیست. <a href="/quote">استعلام زمان تأمین</a></p>'}
</div></section>
<section class="wrap">${heading('محصولات مرتبط')}<div class="cards">${products().filter(x => x.id !== p.id).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 4).map(productCard).join('')}</div></section>`,
  })
})

app.get('/prices', (q, r) => r.page({
  title: 'قیمت روز گل نرگس', index: true, body: pageHead('قیمت روز', `${date(Date.now())} — قیمت هر واحد به تومان، بدون هزینه حمل`) + `
<section class="wrap">${Object.entries(CATEGORIES).map(([k, v]) => `<h2 class="sub">${v}</h2>${priceTable(products().filter(p => p.category === k))}`).join('')}
<div class="actions start"><button type="button" class="btn ghost" data-print>${icon('printer')} چاپ فهرست قیمت</button><a class="btn" href="/order">ثبت سفارش</a></div></section>`,
}))

app.get('/order', (q, r) => {
  const cart = Object.fromEntries(q.cart)
  r.page({
    title: 'سفارش سریع عمده', body: pageHead('سفارش سریع', 'تعداد هر محصول را وارد کنید؛ مبلغ با قیمت پلکانی همان لحظه محاسبه می‌شود.') + `
<section class="wrap"><form method="post" action="/cart/bulk" data-calc><div class="table-wrap"><table class="quick"><thead><tr><th>محصول</th><th>واحد</th><th>حداقل</th><th>تعداد سفارش</th><th>مبلغ</th></tr></thead><tbody>
${products().map(p => `<tr><th><img src="${p.image}" alt=""><span>${esc(p.title)}<small>${CATEGORIES[p.category]} · ${esc(p.origin)}</small></span></th><td>${esc(p.unit)}</td><td>${fa(p.moq)}</td><td><input name="q${p.id}" type="number" min="${p.moq}" max="${p.stock}" value="${cart[p.id] || ''}" placeholder="۰" data-tiers="${esc(p.tiers)}" aria-label="تعداد ${esc(p.title)}" ${p.stock >= p.moq ? '' : 'disabled'}></td><td><output data-line>—</output></td></tr>`).join('')}
</tbody></table></div><div class="total-bar"><span>جمع تقریبی: <output data-total>۰ تومان</output></span><button class="btn">ساخت پیش‌فاکتور ${icon('arrow-left')}</button></div></form></section>`,
  })
})

app.get('/varieties', (q, r) => r.page({
  title: 'دانشنامه ارقام نرگس', index: true, body: pageHead('دانشنامه نرگس', 'ارقام، ویژگی‌ها و کاربرد هر کدام') + `
<section class="wrap"><div class="cards">${VARIETIES.map(varietyCard).join('')}</div>
<p class="notice">نام‌گذاری محلی ارقام در مناطق مختلف متفاوت است؛ برای سفارش بزرگ پیش از خرید، عکس یا نمونه بار بخواهید.</p></section>
<section class="wrap">${heading('تقویم برداشت')}${season()}</section>
<section class="wrap">${heading('مقایسه سریع')}<div class="table-wrap"><table><thead><tr><th>رقم</th><th>رنگ</th><th>عطر</th><th>کاربرد</th></tr></thead><tbody>${VARIETIES.map(v => `<tr><th>${v.name}</th><td>${v.facts['رنگ']}</td><td>${v.facts['عطر']}</td><td>${v.facts['کاربرد']}</td></tr>`).join('')}</tbody></table></div></section>`,
}))

app.get('/journal', (q, r) => {
  const rows = all('SELECT * FROM articles ORDER BY id')
  const categories = [...new Set(rows.map(a => a.category))]
  const category = String(q.query.category || '')
  const search = String(q.query.q || '').slice(0, 60)
  const shown = rows.filter(a => (!category || a.category === category) && (a.title + a.summary + a.body).includes(search))
  r.page({
    title: 'مقالات تخصصی نرگس', index: !search, body: pageHead('مقالات', 'کشت، برداشت، نگهداری، حمل و فروش گل نرگس') + `
<section class="wrap"><div class="filters"><div class="chips"><a href="/journal" class="${category ? '' : 'on'}">همه</a>${categories.map(c => `<a href="/journal?category=${encodeURIComponent(c)}" class="${category === c ? 'on' : ''}">${esc(c)}</a>`).join('')}</div>
<form action="/journal" class="search"><input name="q" value="${esc(search)}" placeholder="جستجو در مقالات" aria-label="جستجو"><button class="btn small">${icon('search')}</button></form></div>
${shown.length ? `<div class="cards three">${shown.map(articleCard).join('')}</div>` : '<p class="notice">مقاله‌ای پیدا نشد.</p>'}</section>`,
  })
})

app.get('/journal/:id', (q, r, next) => {
  const a = get('SELECT * FROM articles WHERE id=?', Number(q.params.id) || 0)
  if (!a) return next()
  const related = all('SELECT * FROM articles WHERE id<>? ORDER BY category=? DESC,id LIMIT 3', a.id, a.category)
  const minutes = Math.max(1, Math.round(a.body.split(/\s+/).length / 180))
  r.page({
    title: a.title, desc: a.summary, index: true, body: `
<article class="wrap story"><p class="crumbs"><a href="/journal">مقالات</a> / ${esc(a.category)}</p><h1>${esc(a.title)}</h1><p class="lead">${esc(a.summary)}</p><small>${date(a.updated)} · ${fa(minutes)} دقیقه مطالعه</small>
<img src="${a.image}" alt="">${richText(a.body)}</article>
<section class="wrap">${heading('مطالب مرتبط')}<div class="cards three">${related.map(articleCard).join('')}</div></section>`,
  })
})

app.get('/services', (q, r) => r.page({
  title: 'بسته‌بندی، حمل و صادرات', index: true, body: pageHead('بسته‌بندی و حمل', 'از نرگس‌زار تا مقصد، با حفظ تازگی') + `
<section class="wrap"><div class="cards three">${[
    ['ruler', 'درجه‌بندی', 'جدا کردن ساقه‌ها بر اساس بلندی، تعداد غنچه و سلامت گل.'],
    ['package', 'دسته و کارتن', 'دسته ۵۰ شاخه با کاغذ محافظ؛ کارتن ۱۰۰۰ شاخه برای مسیرهای دور.'],
    ['thermometer-snowflake', 'زنجیره سرد', 'خنک‌سازی پس از برداشت و نگهداری ایستاده در دمای نزدیک صفر.'],
    ['truck', 'حمل داخلی', 'کامیون یخچال‌دار یا باربری، متناسب با مسافت و حجم.'],
    ['plane', 'صادرات', 'هماهنگی حمل هوایی؛ مدارک و مقررات مقصد پیش از سفارش بررسی می‌شود.'],
    ['file-check-2', 'تحویل و رسیدگی', 'بار را هنگام تحویل بررسی و هر آسیب را همان روز با عکس اعلام کنید.'],
  ].map(([i, t, d]) => `<div class="feature">${icon(i)}<h3>${t}</h3><p>${d}</p></div>`).join('')}</div></section>
<section class="wrap">${heading('روش حمل را چطور انتخاب کنیم؟')}<div class="table-wrap"><table><thead><tr><th>روش</th><th>مناسب برای</th><th>مرحله گل</th></tr></thead><tbody>
<tr><th>تحویل در انبار</th><td>خریدار محلی</td><td>نیمه‌باز</td></tr><tr><th>باربری</th><td>مسیر کوتاه در هوای خنک</td><td>غنچه رنگ‌دار</td></tr><tr><th>کامیون یخچال‌دار</th><td>بین‌استانی و حجم بالا</td><td>غنچه رنگ‌دار</td></tr><tr><th>حمل هوایی</th><td>مقصد دور و صادرات</td><td>گردن‌غازی</td></tr></tbody></table></div></section>
<section class="wrap narrow">${heading('درخواست هماهنگی حمل')}${quoteForm(false)}</section>`,
}))

app.get('/about', (q, r) => r.page({
  title: 'درباره ما و تماس', index: true, body: pageHead('درباره گل نرگس', esc(q.settings.about)) + `
<section class="wrap detail"><img class="photo" src="/vase-wide.webp" alt="گل نرگس در گلدان">
<div><h2>تخصص ما فقط نرگس است</h2><p>تمرکز روی یک گل یعنی شناخت دقیق‌تر ارقام، زمان برداشت و شیوه حمل. خریدار عمده می‌داند چه درجه‌ای، با چه قیمتی و در چه تاریخی دریافت می‌کند.</p>
<h3>اطلاعات تماس</h3><p>${q.settings.phone ? `<a dir="ltr" href="tel:${esc(q.settings.phone)}">${esc(q.settings.phone)}</a>` : 'شماره تماس هنوز ثبت نشده است.'}<br>${esc(q.settings.address)}</p></div></section>
<section class="wrap narrow">${heading('پیام بگذارید')}${quoteForm(false)}</section>`,
}))

app.get('/quote', (q, r) => r.page({ title: 'استعلام قیمت عمده', index: true, body: pageHead('استعلام قیمت', 'برای سفارش حجمی، قرارداد فصلی یا صادرات') + `<section class="wrap narrow">${quoteForm(q.query.sent === '1')}</section>` }))

const attempts = new Map()
function limit(key, max) {
  const now = Date.now()
  for (const [k, v] of attempts) if (v.end < now) attempts.delete(k)
  if (!attempts.has(key)) attempts.set(key, { end: now + 600000, n: 0 })
  check(++attempts.get(key).n <= max, 'تعداد تلاش‌ها زیاد است. ده دقیقه دیگر دوباره امتحان کنید.')
}

app.post('/quote', (q, r) => {
  limit('quote' + q.ip, 5)
  const b = q.body
  run('INSERT INTO quotes(created,name,phone,city,kind,quantity,message) VALUES(?,?,?,?,?,?,?)', Date.now(), text(b.name, 100), phoneNumber(b.phone), text(b.city, 60), text(b.kind, 40), text(b.quantity, 100), text(b.message, 1000, false))
  r.redirect(303, '/quote?sent=1')
})

/* ---------- پیش‌فاکتور ---------- */
function validQty(id, value) {
  const p = get('SELECT * FROM products WHERE id=? AND active=1', id)
  check(p, 'محصول پیدا نشد.')
  const qty = int(value, 0, 1e6)
  check(qty >= p.moq, `حداقل سفارش «${p.title}» ${fa(p.moq)} واحد است.`)
  check(qty <= p.stock, `موجودی «${p.title}» ${fa(p.stock)} واحد است.`)
  return qty
}
app.post('/cart/add', (q, r) => {
  const id = int(q.body.id, 1)
  const cart = Object.fromEntries(q.cart)
  cart[id] = validQty(id, Number(latin(q.body.qty)) + (cart[id] || 0))
  saveCart(q, r, cart)
  r.redirect(303, '/cart')
})
app.post('/cart/bulk', (q, r) => {
  const cart = {}
  for (const [key, value] of Object.entries(q.body)) if (/^q\d+$/.test(key) && latin(value) && latin(value) !== '0') cart[key.slice(1)] = validQty(Number(key.slice(1)), value)
  check(Object.keys(cart).length, 'تعداد حداقل یک محصول را وارد کنید.')
  saveCart(q, r, cart)
  r.redirect(303, '/cart')
})
app.post('/cart/update', (q, r) => {
  const id = int(q.body.id, 1)
  const cart = Object.fromEntries(q.cart)
  if (q.body.remove) delete cart[id]
  else cart[id] = validQty(id, q.body.qty)
  saveCart(q, r, cart)
  r.redirect(303, '/cart')
})

app.get('/cart', (q, r) => {
  const lines = cartLines(Object.fromEntries(q.cart))
  const checkout = q.user
    ? `<form method="post" action="/orders" class="form grid2">
<label>تاریخ تحویل<input type="date" name="delivery" min="${tehranDay(CUTOFF_DAYS)}" value="${tehranDay(2)}" required></label>
<label>روش حمل<select name="shipping">${SHIPPING.map(s => `<option>${s}</option>`).join('')}</select></label>
<label class="full">نشانی تحویل<textarea name="address" maxlength="300" required>${esc(q.user.city)}</textarea></label>
<label class="full">توضیحات سفارش<textarea name="note" maxlength="500"></textarea></label>
<p class="full hint">هزینه حمل و شیوه پرداخت پس از تأیید کارشناس اعلام می‌شود. در این نسخه پرداخت آنلاین وجود ندارد.</p>
<button class="btn full">ثبت نهایی سفارش</button></form>`
    : q.admin
      ? '<p class="notice">برای ثبت سفارش از حساب خریدار استفاده کنید.</p>'
      : '<p class="notice">برای ثبت نهایی، وارد حساب همکار شوید.</p><a class="btn" href="/login?next=/cart">ورود یا ثبت‌نام</a>'
  r.page({
    title: 'پیش‌فاکتور', body: pageHead('پیش‌فاکتور', 'تعدادها را بررسی و سفارش را ثبت کنید.') + `<section class="wrap">${lines.length ? `
<div class="cart-grid"><div>${lines.map(l => `<div class="line"><img src="${l.image}" alt=""><div><b>${esc(l.title)}</b><small>${esc(l.unit)} · هر واحد ${money(l.price)}</small>
<form method="post" action="/cart/update"><input type="hidden" name="id" value="${l.id}"><input type="number" name="qty" value="${l.qty}" min="${l.moq}" max="${l.stock}" aria-label="تعداد"><button class="btn small ghost">به‌روزرسانی</button><button class="plain" name="remove" value="1" formnovalidate aria-label="حذف">${icon('trash-2')}</button></form></div><strong>${money(l.sum)}</strong></div>`).join('')}
<div class="total-bar"><span>جمع کالا</span><b>${money(sum(lines))}</b></div></div><aside><h2>مشخصات تحویل</h2>${checkout}</aside></div>` : '<p class="notice">پیش‌فاکتور خالی است.</p><a class="btn" href="/order">سفارش سریع</a>'}</section>`,
  })
})

app.post('/orders', (q, r) => {
  if (!q.user) return r.redirect(303, '/login?next=/cart')
  const b = q.body
  const delivery = latin(b.delivery)
  check(/^\d{4}-\d{2}-\d{2}$/.test(delivery) && delivery >= tehranDay(CUTOFF_DAYS) && delivery <= tehranDay(180), 'تاریخ تحویل معتبر نیست.')
  check(SHIPPING.includes(b.shipping))
  const address = text(b.address, 300)
  const note = text(b.note, 500, false)
  const cart = Object.fromEntries(q.cart)
  check(Object.keys(cart).length, 'پیش‌فاکتور خالی است.')
  db.exec('BEGIN IMMEDIATE')
  try {
    const lines = cartLines(cart)
    check(lines.length === Object.keys(cart).length, 'یکی از محصولات دیگر عرضه نمی‌شود؛ آن را از پیش‌فاکتور حذف کنید.')
    for (const l of lines) {
      check(l.qty >= l.moq, `حداقل سفارش «${l.title}» ${fa(l.moq)} واحد است.`)
      check(run('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?', l.qty, l.id, l.qty).changes, `موجودی «${l.title}» کافی نیست.`)
    }
    const id = run('INSERT INTO orders(phone,created,delivery,shipping,address,note,items,total) VALUES(?,?,?,?,?,?,?,?)', q.user.phone, Date.now(), delivery, b.shipping, address, note, JSON.stringify(lines), sum(lines)).lastInsertRowid
    run("UPDATE users SET cart='{}' WHERE phone=?", q.user.phone)
    db.exec('COMMIT')
    r.redirect(303, `/account#order${id}`)
  } catch (error) {
    db.exec('ROLLBACK')
    // محصول حذف‌شده نباید برای همیشه در سبد بماند
    saveCart(q, r, Object.fromEntries(Object.entries(cart).filter(([id]) => get('SELECT 1 FROM products WHERE id=? AND active=1', Number(id)))))
    throw error
  }
})

/* ---------- حساب کاربری ---------- */
const safeNext = v => (['/cart', '/order', '/account'].includes(v) ? v : '/account')

function authPage(q, r, mode, error = '', values = {}) {
  const next = safeNext(values.next)
  const field = (name, label, attrs = '') => `<label>${label}<input name="${name}" value="${name === 'password' ? '' : esc(values[name])}" ${attrs} required></label>`
  const body = mode === 'admin'
    ? field('phone', 'نام کاربری', 'dir="ltr" autocomplete="username"') + field('password', 'رمز عبور', 'type="password" dir="ltr" autocomplete="current-password"')
    : mode === 'register'
      ? field('business', 'نام کسب‌وکار', 'maxlength="100"') + field('name', 'نام و نام خانوادگی مسئول خرید', 'maxlength="80"') +
        `<label>نوع فعالیت<select name="type">${BUSINESS.map(b => `<option${values.type === b ? ' selected' : ''}>${b}</option>`).join('')}</select></label>` + field('city', 'شهر', 'maxlength="60"') +
        field('phone', 'شماره همراه', 'dir="ltr" inputmode="tel" autocomplete="username"') + field('password', 'رمز عبور (حداقل ۸ کاراکتر)', 'type="password" dir="ltr" autocomplete="new-password" minlength="8" maxlength="128"')
      : field('phone', 'شماره همراه', 'dir="ltr" inputmode="tel" autocomplete="username"') + field('password', 'رمز عبور', 'type="password" dir="ltr" autocomplete="current-password" maxlength="128"')
  r.page({
    title: mode === 'admin' ? 'ورود مدیر' : 'حساب همکاران', body: `<section class="wrap auth"><img src="/logo.svg" alt="" width="70" height="70"><h1>${mode === 'admin' ? 'ورود مدیریت' : 'حساب همکاران'}</h1>
${mode === 'admin' ? '' : `<div class="chips center"><a href="/login?next=${next}" class="${mode === 'login' ? 'on' : ''}">ورود</a><a href="/login?mode=register&next=${next}" class="${mode === 'register' ? 'on' : ''}">ثبت‌نام کسب‌وکار</a></div>`}
${error ? `<p class="notice bad" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/login" class="form"><input type="hidden" name="mode" value="${mode}"><input type="hidden" name="next" value="${next}">${body}<button class="btn">${mode === 'register' ? 'ساخت حساب' : 'ورود'}</button></form></section>`,
  })
}
app.get('/login', (q, r) => authPage(q, r, q.query.mode === 'register' ? 'register' : 'login', '', { next: q.query.next }))

app.post('/login', (q, r) => {
  const mode = ['admin', 'register'].includes(q.body.mode) ? q.body.mode : 'login'
  try {
    const password = typeof q.body.password === 'string' ? q.body.password : ''
    check(password && password.length <= 128, 'رمز عبور را وارد کنید.')
    if (mode === 'admin') {
      limit('admin' + q.ip, 10)
      const digest = s => crypto.createHash('sha256').update(s).digest()
      check(q.body.phone === 'admin' && crypto.timingSafeEqual(digest(password), digest(adminPassword)), 'نام کاربری یا رمز عبور درست نیست.')
      startSession(q, r, 'admin', {})
      return r.redirect(303, '/saleh_admin')
    }
    const phone = phoneNumber(q.body.phone)
    limit(q.ip + phone, 10)
    const user = get('SELECT * FROM users WHERE phone=?', phone)
    const salt = user?.hash.split(':')[0] || crypto.randomBytes(16).toString('hex')
    const hash = `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`
    const guestCart = Object.fromEntries(q.cart)
    if (mode === 'register') {
      check(!user, 'این شماره قبلاً ثبت شده است؛ وارد شوید.')
      check(password.length >= 8, 'رمز عبور باید حداقل ۸ کاراکتر باشد.')
      check(BUSINESS.includes(q.body.type))
      run('INSERT INTO users(phone,name,business,type,city,hash,cart) VALUES(?,?,?,?,?,?,?)', phone, text(q.body.name, 80), text(q.body.business, 100), q.body.type, text(q.body.city, 60), hash, JSON.stringify(guestCart))
    } else {
      check(user && hash === user.hash, 'شماره همراه یا رمز عبور درست نیست.')
      if (Object.keys(guestCart).length && !q.user) run('UPDATE users SET cart=? WHERE phone=?', JSON.stringify(guestCart), phone)
    }
    attempts.delete(q.ip + phone)
    startSession(q, r, phone, {})
    r.redirect(303, safeNext(q.body.next))
  } catch (error) {
    if (!error.status) throw error
    authPage(q, r.status(400), mode, error.message, q.body)
  }
})

app.post('/logout', (q, r) => {
  run('DELETE FROM sessions WHERE token=?', q.token)
  r.clearCookie('nsid').redirect(303, '/')
})

function orderView(o, footer = '') {
  return `<div class="order" id="order${o.id}"><div class="heading"><div><h3>سفارش ${fa(o.id)}</h3><p>ثبت ${date(o.created)} · تحویل ${date(o.delivery + 'T12:00:00+03:30')} · ${esc(o.shipping)}</p></div><span class="status">${STAGES[o.status] ?? 'لغو شد'}</span></div>
<div class="track">${STAGES.map((s, i) => `<span class="${i <= o.status ? 'done' : ''}">${s}</span>`).join('')}</div>
<ul>${JSON.parse(o.items).map(i => `<li><span>${esc(i.title)} — ${fa(i.qty)} × ${esc(i.unit)}</span><b>${money(i.sum)}</b></li>`).join('')}</ul>
<p>${esc(o.address)}${o.note ? '<br>' + esc(o.note) : ''}</p><div class="total-bar"><span>جمع کالا</span><b>${money(o.total)}</b></div>
<div class="actions start"><a class="btn small ghost" href="/invoice/${o.id}">${icon('printer')} پیش‌فاکتور</a>${footer}</div></div>`
}

app.get('/account', (q, r) => {
  if (q.admin) return r.redirect('/saleh_admin')
  if (!q.user) return r.redirect('/login?next=/account')
  const orders = all('SELECT * FROM orders WHERE phone=? ORDER BY id DESC', q.user.phone)
  r.page({
    title: 'حساب من', body: pageHead(esc(q.user.business), `${esc(q.user.type)} · ${esc(q.user.city)} · ${esc(q.user.name)}`) + `<section class="wrap">
<div class="heading"><h2>سفارش‌ها</h2><form method="post" action="/logout"><button class="btn small ghost">خروج</button></form></div>
${orders.map(o => orderView(o, `<form method="post" action="/reorder/${o.id}"><button class="btn small">${icon('rotate-ccw')} سفارش دوباره</button></form>`)).join('') || '<p class="notice">هنوز سفارشی ندارید.</p><a class="btn" href="/order">اولین سفارش</a>'}</section>`,
  })
})

app.post('/reorder/:id', (q, r, next) => {
  const o = q.user && get('SELECT * FROM orders WHERE id=? AND phone=?', Number(q.params.id) || 0, q.user.phone)
  if (!o) return next()
  const cart = {}
  for (const item of JSON.parse(o.items)) {
    const p = get('SELECT * FROM products WHERE id=? AND active=1', item.id)
    if (p && p.stock >= p.moq) cart[p.id] = Math.min(Math.max(item.qty, p.moq), p.stock)
  }
  saveCart(q, r, cart)
  r.redirect(303, '/cart')
})

app.get('/invoice/:id', (q, r, next) => {
  const o = get('SELECT * FROM orders WHERE id=?', Number(q.params.id) || 0)
  if (!o || (!q.admin && q.user?.phone !== o.phone)) return next()
  const u = get('SELECT * FROM users WHERE phone=?', o.phone)
  r.page({
    title: `پیش‌فاکتور ${o.id}`, body: `<section class="wrap invoice"><h1>پیش‌فاکتور گل نرگس — شماره ${fa(o.id)}</h1><p>خریدار: ${esc(u?.business)} (${esc(u?.name)}) · <span dir="ltr">${esc(o.phone)}</span><br>نشانی: ${esc(o.address)}<br>تاریخ صدور: ${date(o.created)} · تحویل: ${date(o.delivery + 'T12:00:00+03:30')}</p>
<div class="table-wrap"><table><thead><tr><th>شرح</th><th>تعداد</th><th>قیمت واحد</th><th>جمع</th></tr></thead><tbody>${JSON.parse(o.items).map(i => `<tr><th>${esc(i.title)}<small>${esc(i.unit)}</small></th><td>${fa(i.qty)}</td><td>${money(i.price)}</td><td>${money(i.sum)}</td></tr>`).join('')}</tbody></table></div>
<h2>جمع کالا: ${money(o.total)}</h2><p>هزینه حمل جداگانه محاسبه می‌شود.</p><button type="button" class="btn" data-print>${icon('printer')} چاپ یا ذخیره PDF</button></section>`,
  })
})

/* ---------- مدیریت ---------- */
app.use('/saleh_admin', (q, r, next) => (q.admin ? next() : authPage(q, r, 'admin')))

const photoInput = '<label>عکس (JPG، PNG یا WebP تا ۵ مگابایت)<input type="file" accept="image/jpeg,image/png,image/webp"><input type="hidden" name="photo"></label>'
const uploads = path.join(__dirname, 'public', 'uploads')
async function savePhoto(table, id, data) {
  if (!data) return
  const match = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data)
  check(match, 'فایل عکس معتبر نیست.')
  const image = await sharp(Buffer.from(match[1], 'base64'), { limitInputPixels: 40000000 }).rotate().resize(1000, 1000, { fit: 'cover' }).webp().toBuffer().catch(() => null)
  check(image, 'فایل عکس معتبر نیست.')
  const name = crypto.randomBytes(16).toString('hex') + '.webp'
  fs.mkdirSync(uploads, { recursive: true })
  fs.writeFileSync(path.join(uploads, name), image)
  if (env.DB_PATH === ':memory:') process.once('exit', () => fs.rmSync(path.join(uploads, name), { force: true }))
  run(`UPDATE ${table} SET image=? WHERE id=?`, '/uploads/' + name, id)
}
const input = (name, label, value, attrs = 'required') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`
function productEditor(p = {}) {
  const tiers = p.tiers ? tiersOf(p) : []
  return `<details><summary>${p.id ? esc(p.title) + (p.active ? '' : ' (غیرفعال)') : '+ محصول جدید'}</summary><form method="post" action="/saleh_admin/product" class="form grid2"><input type="hidden" name="id" value="${p.id || 0}">
${input('title', 'عنوان', p.title, 'required maxlength="80"')}<label>دسته<select name="category">${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}"${p.category === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
${input('summary', 'توضیح کوتاه', p.summary, 'required maxlength="200"')}${input('unit', 'واحد فروش', p.unit)}${input('origin', 'مبدأ', p.origin)}${input('moq', 'حداقل سفارش', p.moq, 'type="number" min="1" required')}${input('stock', 'موجودی', p.stock, 'type="number" min="0" required')}
${[0, 1, 2].map(i => input('min' + i, `پله ${fa(i + 1)}: از تعداد`, tiers[i]?.[0], `type="number" min="1" ${i ? '' : 'required'}`) + input('price' + i, `پله ${fa(i + 1)}: قیمت (تومان)`, tiers[i]?.[1], `type="number" min="1" ${i ? '' : 'required'}`)).join('')}
${photoInput}<label class="check"><input type="checkbox" name="active" ${p.id && !p.active ? '' : 'checked'}> نمایش در سایت</label><button class="btn full">ذخیره</button></form></details>`
}
function articleEditor(a = {}) {
  return `<details><summary>${a.id ? esc(a.title) : '+ مقاله جدید'}</summary><form method="post" action="/saleh_admin/article" class="form"><input type="hidden" name="id" value="${a.id || 0}">
${input('title', 'عنوان', a.title, 'required maxlength="100"')}${input('category', 'دسته', a.category, 'required maxlength="40"')}${input('summary', 'خلاصه', a.summary, 'required maxlength="200"')}
<label>متن (تیتر با ##، فهرست با -، پیوند [متن](/نشانی))<textarea name="body" class="tall" required maxlength="30000">${esc(a.body)}</textarea></label>${photoInput}<button class="btn">ذخیره و انتشار</button></form>
${a.id ? `<form method="post" action="/saleh_admin/article/${a.id}/delete" data-confirm="این مقاله حذف شود؟"><button class="btn small ghost">حذف مقاله</button></form>` : ''}</details>`
}

app.get('/saleh_admin', (q, r) => {
  const orders = all('SELECT o.*,u.business,u.name FROM orders o LEFT JOIN users u ON u.phone=o.phone ORDER BY o.id DESC')
  const quotes = all('SELECT * FROM quotes ORDER BY done,id DESC')
  const users = all('SELECT * FROM users')
  const s = q.settings
  r.page({
    title: 'مدیریت', body: pageHead('پنل مدیریت', 'سفارش‌ها، استعلام‌ها، محصولات و مقالات') + `<section class="wrap">
<div class="heading"><div class="chips"><a href="#orders">سفارش‌ها</a><a href="#quotes">استعلام‌ها</a><a href="#products">محصولات</a><a href="#articles">مقالات</a><a href="#users">همکاران</a><a href="#settings">تنظیمات</a></div><form method="post" action="/logout"><button class="btn small ghost">خروج</button></form></div>
<div class="stats">${[['سفارش باز', orders.filter(o => o.status >= 0 && o.status < 4).length], ['استعلام بی‌پاسخ', quotes.filter(x => !x.done).length], ['همکار ثبت‌شده', users.length], ['فروش (تومان)', orders.filter(o => o.status >= 0).reduce((t, o) => t + o.total, 0)]].map(([t, v]) => `<div><b>${fa(v)}</b><span>${t}</span></div>`).join('')}</div>
<h2 class="sub" id="orders">سفارش‌ها</h2>${orders.map(o => orderView(o, o.status < 0 ? '' : `<form method="post" action="/saleh_admin/order/${o.id}" class="inline"><b>${esc(o.business)} · <span dir="ltr">${esc(o.phone)}</span></b><select name="status" aria-label="وضعیت">${STAGES.map((st, i) => `<option value="${i}"${i === o.status ? ' selected' : ''}>${st}</option>`).join('')}<option value="-1">لغو و برگشت موجودی</option></select><button class="btn small">ثبت وضعیت</button></form>`)).join('') || '<p class="notice">سفارشی ثبت نشده است.</p>'}
<h2 class="sub" id="quotes">استعلام‌ها</h2>${quotes.map(x => `<div class="order${x.done ? ' muted' : ''}"><h3>${esc(x.name)} — ${esc(x.kind)}</h3><p><span dir="ltr">${esc(x.phone)}</span> · ${esc(x.city)} · ${esc(x.quantity)} · ${date(x.created)}<br>${esc(x.message)}</p><form method="post" action="/saleh_admin/quote/${x.id}"><button class="btn small ghost">${x.done ? 'بازگرداندن به پیگیری' : 'پیگیری شد'}</button></form></div>`).join('') || '<p class="notice">استعلامی ثبت نشده است.</p>'}
<h2 class="sub" id="products">محصولات و قیمت‌ها</h2>${productEditor()}${all('SELECT * FROM products ORDER BY id').map(productEditor).join('')}
<h2 class="sub" id="articles">مقالات</h2>${articleEditor()}${all('SELECT * FROM articles ORDER BY id').map(articleEditor).join('')}
<h2 class="sub" id="users">همکاران</h2><div class="table-wrap"><table><thead><tr><th>کسب‌وکار</th><th>مسئول</th><th>نوع</th><th>شهر</th><th>همراه</th></tr></thead><tbody>${users.map(u => `<tr><th>${esc(u.business)}</th><td>${esc(u.name)}</td><td>${esc(u.type)}</td><td>${esc(u.city)}</td><td dir="ltr">${esc(u.phone)}</td></tr>`).join('')}</tbody></table></div>
<h2 class="sub" id="settings">تماس و درباره ما</h2><form method="post" action="/saleh_admin/settings" class="form"><label>درباره ما<textarea name="about" required maxlength="600">${esc(s.about)}</textarea></label>${input('phone', 'تلفن', s.phone, 'dir="ltr" maxlength="30"')}${input('address', 'نشانی', s.address, 'maxlength="200"')}<button class="btn">ذخیره</button></form></section>`,
  })
})

app.post('/saleh_admin/order/:id', (q, r, next) => {
  const o = get('SELECT * FROM orders WHERE id=?', Number(q.params.id) || 0)
  if (!o) return next()
  check(o.status >= 0, 'سفارش لغوشده قابل تغییر نیست.')
  const status = q.body.status === '-1' ? -1 : int(q.body.status, 0, STAGES.length - 1)
  if (status === -1) for (const i of JSON.parse(o.items)) run('UPDATE products SET stock=stock+? WHERE id=?', i.qty, i.id)
  run('UPDATE orders SET status=? WHERE id=?', status, o.id)
  r.redirect(303, `/saleh_admin#order${o.id}`)
})
app.post('/saleh_admin/quote/:id', (q, r) => {
  run('UPDATE quotes SET done=1-done WHERE id=?', Number(q.params.id) || 0)
  r.redirect(303, '/saleh_admin#quotes')
})
app.post('/saleh_admin/product', async (q, r) => {
  const b = q.body
  const id = int(b.id)
  check(Object.hasOwn(CATEGORIES, b.category))
  const tiers = [0, 1, 2].flatMap(i => (b['min' + i] || b['price' + i] ? [[int(b['min' + i], 1), int(b['price' + i], 1)]] : []))
  const moq = int(b.moq, 1)
  check(tiers.length && tiers[0][0] === moq && tiers.every((t, i) => !i || t[0] > tiers[i - 1][0]), 'پله اول باید برابر حداقل سفارش و پله‌ها صعودی باشند.')
  const values = [b.category, text(b.title, 80), text(b.summary, 200), text(b.unit, 40), moq, int(b.stock), JSON.stringify(tiers), text(b.origin, 40), b.active ? 1 : 0]
  let saved = id
  if (id) run('UPDATE products SET category=?,title=?,summary=?,unit=?,moq=?,stock=?,tiers=?,origin=?,active=? WHERE id=?', ...values, id)
  else saved = Number(run("INSERT INTO products(category,title,summary,unit,moq,stock,tiers,origin,active,image) VALUES(?,?,?,?,?,?,?,?,?,'/art/bunch-shahla-cream-2.svg')", ...values).lastInsertRowid)
  await savePhoto('products', saved, b.photo)
  r.redirect(303, '/saleh_admin#products')
})
app.post('/saleh_admin/article', async (q, r) => {
  const b = q.body
  const id = int(b.id)
  const values = [text(b.title, 100), text(b.category, 40), text(b.summary, 200), text(b.body, 30000), new Date().toISOString()]
  let saved = id
  if (id) run('UPDATE articles SET title=?,category=?,summary=?,body=?,updated=? WHERE id=?', ...values, id)
  else saved = Number(run("INSERT INTO articles(title,category,summary,body,updated,image) VALUES(?,?,?,?,?,'/art/field-shahla-cream-3.svg')", ...values).lastInsertRowid)
  await savePhoto('articles', saved, b.photo)
  r.redirect(303, '/saleh_admin#articles')
})
app.post('/saleh_admin/article/:id/delete', (q, r) => {
  run('DELETE FROM articles WHERE id=?', Number(q.params.id) || 0)
  r.redirect(303, '/saleh_admin#articles')
})
app.post('/saleh_admin/settings', (q, r) => {
  run('UPDATE settings SET about=?,phone=?,address=?', text(q.body.about, 600), text(q.body.phone, 30, false), text(q.body.address, 200, false))
  r.redirect(303, '/saleh_admin#settings')
})

/* ---------- سایر ---------- */
app.get('/robots.txt', (q, r) => r.type('text').send(`User-agent: *\nDisallow: /saleh_admin\nDisallow: /invoice/\nSitemap: ${base}/sitemap.xml`))
app.get('/sitemap.xml', (q, r) => {
  const urls = ['/', '/products', '/prices', '/varieties', '/journal', '/services', '/about', '/quote', ...products().map(p => '/products/' + p.id), ...all('SELECT id FROM articles').map(a => '/journal/' + a.id)]
  r.type('xml').send(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${esc(base + u)}</loc></url>`).join('')}</urlset>`)
})
app.use((q, r) => r.status(404).page({ title: 'پیدا نشد', body: '<section class="wrap auth"><h1>صفحه پیدا نشد</h1><a class="btn" href="/">بازگشت به خانه</a></section>' }))
app.use((error, q, r, next) => {
  if (!error.status) console.error(error)
  if (!r.page) return r.sendStatus(error.status || 500)
  r.status(error.status || 500).page({ title: 'خطا', body: `<section class="wrap auth"><h1>${error.status === 400 ? esc(error.message) : 'درخواست انجام نشد'}</h1><button type="button" class="btn" data-back>بازگشت</button></section>` })
})

module.exports = app.listen(port, prod ? '0.0.0.0' : '127.0.0.1', () => console.log(base))
