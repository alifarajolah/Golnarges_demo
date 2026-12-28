const assert = require('node:assert/strict')
Object.assign(process.env, { PORT: '3289', DB_PATH: ':memory:', NODE_ENV: 'test', SITE_URL: 'http://127.0.0.1:3289', ADMIN_PASSWORD: 'test-admin-only' })
const server = require('./server')
const base = process.env.SITE_URL

function client() {
  let cookie = ''
  return async (path, body, origin = base) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'manual',
      headers: { cookie, ...(body ? { origin, 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: body ? new URLSearchParams(body) : undefined,
    })
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie
    return { status: res.status, location: res.headers.get('location'), text: await res.text() }
  }
}
const day = n => new Date(Date.now() + 12600000 + n * 86400000).toISOString().slice(0, 10)

async function test() {
  const guest = client()
  for (const path of ['/', '/products', '/products?category=bulb', '/products/1', '/prices', '/order', '/varieties', '/journal', '/journal/1', '/services', '/about', '/quote', '/cart', '/login', '/login?mode=register', '/sitemap.xml', '/robots.txt']) {
    assert.equal((await guest(path)).status, 200, path)
  }
  const home = (await guest('/')).text
  for (const src of new Set([...home.matchAll(/(?:src|href)="(\/[^"]+\.(?:svg|webp|css|js))"/g)].map(m => m[1]))) assert.equal((await guest(src)).status, 200, src)
  assert.equal((await guest('/art/nope-x.svg')).status, 404)
  assert.equal((await guest('/products/999')).status, 404)
  assert.equal((await guest('/account')).location, '/login?next=/account')
  assert.equal((await guest('/cart/add', { id: 1, qty: 10 }, 'http://evil.example')).status, 403)
  assert.equal((await guest('/cart/add', { id: 1, qty: 3 })).status, 400, 'below minimum order')
  assert.equal((await guest('/cart/add', { id: 1, qty: 100000 })).status, 400, 'above stock')

  // مهمان پیش‌فاکتور می‌سازد و بعد ثبت‌نام می‌کند
  assert.equal((await guest('/cart/bulk', { q1: '۵۰', q2: '10', q3: '' })).location, '/cart')
  assert.match((await guest('/cart')).text, /۳۳[٬,]۳۰۰[٬,]۰۰۰/, 'tier price: 50×570000 + 10×480000')
  const account = { mode: 'register', next: '/cart', business: 'گل‌فروشی آزمایشی', name: 'خریدار', type: 'گل‌فروشی', city: 'تهران', phone: '09120000000', password: 'test-pass-123' }
  assert.equal((await guest('/login', account)).location, '/cart')
  assert.match((await guest('/cart')).text, /نرگس شهلا ممتاز/, 'guest cart kept')
  assert.equal((await guest('/orders', { delivery: day(-1), shipping: 'باربری', address: 'تهران' })).status, 400)
  assert.equal((await guest('/orders', { delivery: day(3), shipping: 'باربری', address: 'تهران', note: '' })).location, '/account#order1')
  assert.match((await guest('/account')).text, /سفارش ۱/)
  assert.equal((await guest('/invoice/1')).status, 200)
  assert.match((await guest('/products/1')).text, /۷۵۰ واحد/, 'stock reduced')
  assert.equal((await client()('/invoice/1')).status, 404, 'invoice is private')
  assert.equal((await guest('/reorder/1', {})).location, '/cart')

  assert.equal((await guest('/quote', { name: '<script>x</script>', phone: '09121111111', city: 'دبی', kind: 'صادرات', quantity: '۱۰ کارتن', message: '' })).location, '/quote?sent=1')

  const admin = client()
  assert.match((await admin('/saleh_admin')).text, /ورود مدیریت/)
  assert.equal((await admin('/login', { mode: 'admin', phone: 'admin', password: 'wrong' })).status, 400)
  assert.equal((await admin('/login', { mode: 'admin', phone: 'admin', password: 'test-admin-only' })).location, '/saleh_admin')
  const panel = (await admin('/saleh_admin')).text
  assert(panel.includes('&lt;script&gt;') && !panel.includes('<script>x'), 'input escaped')
  assert.equal((await admin('/saleh_admin/order/1', { status: '-1' })).status, 303)
  assert.match((await admin('/products/1')).text, /۸۰۰ واحد/, 'cancel restores stock')
  assert.equal((await admin('/saleh_admin/order/1', { status: '2' })).status, 400)
  const product = { id: 1, category: 'cut', title: 'نرگس ویرایش‌شده', summary: 'x', unit: 'دسته', origin: 'بهبهان', moq: 10, stock: 100, min0: 10, price0: 700000, active: 'on' }
  assert.equal((await admin('/saleh_admin/product', product)).status, 303)
  assert.equal((await admin('/saleh_admin/product', { ...product, min0: 20 })).status, 400)
  assert.match((await admin('/products/1')).text, /نرگس ویرایش‌شده/)
  assert.equal((await admin('/saleh_admin/article', { id: 0, title: 'مقاله آزمایشی', category: 'آزمایش', summary: 's', body: '## تیتر\n- مورد\n\n[بد](javascript:alert(1))' })).status, 303)
  const journal = (await admin('/journal')).text
  const id = journal.match(/journal\/(\d+)">مقاله آزمایشی/)[1]
  const story = (await admin('/journal/' + id)).text
  assert(story.includes('<h2>تیتر</h2>') && story.includes('<li>مورد</li>') && !story.includes('href="javascript'))
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
  assert.equal((await admin('/saleh_admin/product', { ...product, photo: png })).status, 303)
  const photo = (await admin('/products/1')).text.match(/\/uploads\/\w+\.webp/)[0]
  assert.equal((await admin(photo)).status, 200)
  assert.equal((await admin('/saleh_admin/product', { ...product, photo: 'data:image/png;base64,aGVsbG8=' })).status, 400)
  console.log('همه آزمون‌ها موفق بود')
}

test().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => { server.closeAllConnections(); server.close() })
