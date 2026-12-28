// Export the public storefront with a fresh sample database.
const fs = require('node:fs/promises')
const path = require('node:path')
const { once } = require('node:events')
const { DatabaseSync } = require('node:sqlite')

const root = path.resolve(__dirname, '..')
const output = path.join(root, 'docs')
const prefix = '/Golnarges_demo'
Object.assign(process.env, {
  NODE_ENV: 'test', PORT: '0', DB_PATH: 'file:golnarges-pages?mode=memory&cache=shared',
  ADMIN_PASSWORD: 'unused-build-credential', SITE_URL: 'http://localhost',
})
const server = require('../server')

async function write(name, data) {
  const file = path.join(output, name)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, data)
}

async function build() {
  if (!server.listening) await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const db = new DatabaseSync(process.env.DB_PATH)
  // The storefront sitemap includes every product and article detail page.
  const sitemap = await (await fetch(origin + '/sitemap.xml')).text()
  const routes = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => new URL(m[1]).pathname)
  routes.push('/order', '/cart', '/account')
  const artFiles = new Set()
  const catalog = []
  for (const route of routes) {
    const response = await fetch(origin + (route === '/account' ? '/cart' : route))
    if (!response.ok) throw Error(route + ' ' + response.status)
    let html = await response.text()
    for (const match of html.matchAll(/src="(\/art\/[^"]+\.svg)"/g)) artFiles.add(match[1])
    html = html.replace(/href="\/login"/g, 'href="/account"')
      .replace(/<span>ورود همکاران<\/span>/g, '<span>سفارش‌های من</span>')
      .replace('فروش ویژه همکاران و مشتریان عمده', 'دموی آزمایشی · سفارش‌ها فقط در این مرورگر ذخیره می‌شوند')
      .replace(/(href|src|action)="\/(?!\/)([^"#?]*)([^"]*)"/g, (_, attr, target, suffix) => {
        const trailing = target && !/\.\w+$/.test(target) ? '/' : ''
        return attr + '="' + prefix + '/' + target + trailing + suffix + '"'
      })
      .replace(/content="index,follow"/g, 'content="noindex,nofollow"')
      .replace('</head>', '<script defer src="' + prefix + '/catalog.js"></script><script defer src="' + prefix + '/demo.js"></script></head>')
    if (route === '/account') html = html.replace('<title>پیش‌فاکتور', '<title>سفارش‌های من')
    await write(route.slice(1) + (route === '/' ? '' : '/') + 'index.html', html)
  }
  for (const product of db.prepare('SELECT * FROM products').all()) {
    catalog.push({ ...product, tiers: JSON.parse(product.tiers) })
  }
  const articles = db.prepare('SELECT id,title,category,summary,body FROM articles').all()
  db.close()
  await write('catalog.js', 'const demoCatalog = ' + JSON.stringify({ products: catalog, articles }) + '\n')
  for (const url of artFiles) {
    const res = await fetch(origin + url)
    if (!res.ok) throw Error(url)
    await write(url.slice(1), await res.text())
  }
  for (const entry of await fs.readdir(path.join(root, 'public'), { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(css|js|svg|webp|woff2|ttf)$/.test(entry.name)) continue
    const file = path.join(root, 'public', entry.name)
    if (entry.name === 'style.css') await write(entry.name, (await fs.readFile(file, 'utf8')).replaceAll('url(/', 'url(./'))
    else await fs.copyFile(file, path.join(output, entry.name))
  }
  await fs.copyFile(path.join(__dirname, 'demo.js'), path.join(output, 'demo.js'))
  await write('.nojekyll', '')
}
build().catch(err => { console.error(err); process.exitCode = 1 }).finally(() => server.close())
