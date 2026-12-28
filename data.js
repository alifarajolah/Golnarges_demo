// داده‌های نمونه نسخه آزمایشی؛ قیمت و موجودی از پنل مدیریت قابل تغییر است.
const fs = require('node:fs')
const path = require('node:path')

const CATEGORIES = { cut: 'شاخه‌بریده', bulb: 'پیاز نرگس', pot: 'گلدانی' }

// tiers: [حداقل تعداد، قیمت هر واحد به تومان]
const PRODUCTS = [
  ['cut', 'نرگس شهلا ممتاز', 'درجه ممتاز، ساقه ۴۰ تا ۴۵ سانتی‌متر', 'دسته ۵۰ شاخه', 10, 800, [[10, 620000], [50, 570000], [200, 520000]], '/art/bunch-shahla-cream-2.svg', 'بهبهان'],
  ['cut', 'نرگس شهلا درجه یک', 'مناسب فروش روزانه گل‌فروشی، ساقه ۳۵ تا ۴۰ سانتی‌متر', 'دسته ۵۰ شاخه', 10, 1500, [[10, 480000], [50, 440000], [200, 395000]], '/art/bunch-shahla-mint-12.svg', 'کازرون'],
  ['cut', 'نرگس مسکین', 'گل روشن و ملایم برای تشریفات و مراسم', 'دسته ۵۰ شاخه', 10, 600, [[10, 540000], [50, 495000], [200, 450000]], '/art/bunch-meskin-sun-4.svg', 'خوسف'],
  ['cut', 'نرگس پرپر', 'پرحجم و چندلایه، مناسب سبد و استند', 'دسته ۵۰ شاخه', 10, 400, [[10, 690000], [50, 630000], [200, 575000]], '/art/bunch-porpar-snow-6.svg', 'فارس'],
  ['cut', 'کارتن صادراتی شهلا', 'بیست دسته پنجاه‌تایی، غنچه گردن‌غازی، بسته‌بندی مقاوم', 'کارتن ۱۰۰۰ شاخه', 2, 120, [[2, 11800000], [10, 10900000], [30, 9900000]], '/art/carton-shahla-mint-5.svg', 'بهبهان'],
  ['bulb', 'پیاز نرگس شهلا', 'پیاز سالم و درشت برای احداث نرگس‌زار', 'کیسه ۱۰۰ عددی', 5, 300, [[5, 1450000], [20, 1320000], [50, 1180000]], '/art/bulb-shahla-cream-1.svg', 'کازرون'],
  ['bulb', 'پیاز نرگس پرپر', 'پیاز درجه‌بندی‌شده رقم پرپر', 'کیسه ۱۰۰ عددی', 5, 150, [[5, 1750000], [20, 1590000], [50, 1430000]], '/art/bulb-porpar-mint-1.svg', 'فارس'],
  ['pot', 'گلدان نرگس شهلا', 'گلدان آماده فروش با چند ساقه غنچه‌دار', 'سینی ۱۲ گلدان', 2, 200, [[2, 1680000], [10, 1520000], [30, 1380000]], '/art/pot-shahla-sun-3.svg', 'جویبار'],
]

const VARIETIES = [
  { name: 'نرگس شهلا', latin: 'Narcissus tazetta', image: '/art/single-shahla-cream-1.svg', text: 'گلبرگ سفید با کاسه زرد پررنگ. عطر قوی و ماندگار دارد و پرتقاضاترین رقم بازار است.', facts: { رنگ: 'سفید و زرد', عطر: 'قوی', کاربرد: 'فروش شاخه‌ای و دسته‌گل' } },
  { name: 'نرگس مسکین', latin: 'Narcissus', image: '/art/single-meskin-mint-1.svg', text: 'ظاهر روشن و ملایم با کاسه سفید تا کرم. برای چیدمان‌های تمام‌سفید و مراسم رسمی انتخاب می‌شود.', facts: { رنگ: 'سفید و کرم', عطر: 'ملایم', کاربرد: 'تشریفات و مراسم' } },
  { name: 'نرگس پرپر', latin: 'Narcissus tazetta (double)', image: '/art/single-porpar-sun-1.svg', text: 'گلبرگ‌های چندلایه و حجیم دارد و با تعداد شاخه کمتر، سبد را پر نشان می‌دهد.', facts: { رنگ: 'سفید و زرد', عطر: 'متوسط تا قوی', کاربرد: 'سبد و استند' } },
  { name: 'نرگس زرد', latin: 'Narcissus pseudonarcissus', image: '/art/single-zard-snow-1.svg', text: 'گل درشت تمام‌زرد که بیشتر به صورت پیاز و گلدان عرضه می‌شود.', facts: { رنگ: 'زرد', عطر: 'کم', کاربرد: 'گلدان و فضای سبز' } },
]

// فصل برداشت از آبان (۸) تا اسفند (۱۲)
const SEASON = [['آبان', 'شروع برداشت', 45], ['آذر', 'افزایش عرضه', 75], ['دی', 'اوج فصل', 100], ['بهمن', 'اوج فصل', 90], ['اسفند', 'پایان برداشت', 50]]

function articles() {
  const text = fs.readFileSync(path.join(__dirname, 'content', 'articles.md'), 'utf8').replaceAll('\r', '')
  return text.trim().split(/^# /m).slice(1).map(block => {
    const [title, category, art, summary, ...body] = block.trim().split('\n')
    return { title, category, image: `/art/${art}.svg`, summary, body: body.join('\n').trim() }
  })
}

function seed(db) {
  const count = table => db.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c
  if (!count('products')) {
    const add = db.prepare('INSERT INTO products(category,title,summary,unit,moq,stock,tiers,image,origin) VALUES(?,?,?,?,?,?,?,?,?)')
    for (const p of PRODUCTS) add.run(...p.map(v => (Array.isArray(v) ? JSON.stringify(v) : v)))
  }
  if (!count('articles')) {
    const add = db.prepare('INSERT INTO articles(title,category,image,summary,body,updated) VALUES(?,?,?,?,?,?)')
    for (const a of articles()) add.run(a.title, a.category, a.image, a.summary, a.body, new Date().toISOString())
  }
}

module.exports = { CATEGORIES, VARIETIES, SEASON, seed }
