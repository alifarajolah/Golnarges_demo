// Only the Pages build loads this script. Orders stay on the visitor's device.
(() => {
  const base = new URL('.', document.currentScript.src)
  const url = path => new URL(path, base).href
  const route = location.pathname.slice(base.pathname.length).replace(/\/$/, '')
  const key = 'golnarges-wholesale:demo:v1'
  const params = new URLSearchParams(location.search)
  const fa = value => Number(value).toLocaleString('fa-IR')
  const money = value => fa(value) + ' تومان'
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
  const read = () => JSON.parse(localStorage.getItem(key) || '{"cart":{},"orders":[],"quotes":[]}')
  const write = state => localStorage.setItem(key, JSON.stringify(state))
  const product = id => demoCatalog.products.find(p => p.id === Number(id))
  const day = offset => new Date(Date.now() + 12600000 + offset * 86400000).toISOString().slice(0, 10)
  const main = document.querySelector('main')
  const qtyInput = (p, qty) => `<input type="number" aria-label="تعداد" name="qty" value="${qty}" min="${p.moq}" max="${p.stock}" required>`
  function notice(message, form = main) {
    let node = form.querySelector('[data-feedback]')
    if (!node) {
      node = document.createElement('p')
      node.className = 'notice'
      node.dataset.feedback = ''
      node.setAttribute('role', 'status')
      form.prepend(node)
    }
    node.textContent = message
    node.scrollIntoView({ block: 'nearest' })
  }
  function line(id, qty) {
    const p = product(id)
    if (!p || !Number.isInteger(qty) || qty < p.moq || qty > p.stock) throw Error('تعداد انتخابی خارج از محدودهٔ سفارش است.')
    const price = p.tiers.reduce((sum, [min, value]) => qty >= min ? value : sum, p.tiers[0][1])
    return { id: p.id, title: p.title, unit: p.unit, qty, price, sum: qty * price }
  }
  const linesOf = cart => Object.entries(cart).map(([id, qty]) => line(id, qty))
  const total = lines => lines.reduce((sum, l) => sum + l.sum, 0)
  function showCart(state) {
    const section = main.querySelector('section.wrap')
    const lines = linesOf(state.cart)
    if (!lines.length) return
    section.innerHTML = `<div class="cart-grid"><div>${lines.map(l => {
      const p = product(l.id)
      return `<div class="line"><img src="${url(p.image.slice(1))}" alt=""><div><b>${escape(l.title)}</b>
        <small>${escape(l.unit)} · هر واحد ${money(l.price)}</small>
        <form data-demo="update"><input type="hidden" name="id" value="${p.id}">${qtyInput(p, l.qty)}
        <button class="btn small ghost">به‌روزرسانی</button><button class="plain" name="remove" formnovalidate>حذف</button></form></div><strong>${money(l.sum)}</strong></div>`
    }).join('')}<div class="total-bar"><span>جمع کالا</span><b>${money(total(lines))}</b></div></div>
    <aside><h2>مشخصات تحویل آزمایشی</h2><form data-demo="checkout" class="form grid2">
    <label>تاریخ تحویل<input type="date" name="delivery" min="${day(1)}" max="${day(180)}" value="${day(2)}" required></label>
    <label>روش حمل<select name="shipping"><option>کامیون یخچال‌دار</option><option>باربری</option><option>حمل هوایی</option><option>تحویل در انبار</option></select></label>
    <label class="full">نشانی نمونه<input name="address" maxlength="300" placeholder="مثلاً تهران، بازار گل" required></label>
    <p class="full hint">از اطلاعات نمونه استفاده کنید. این سفارش فقط در مرورگر شما ثبت می‌شود.</p>
    <button class="btn full">ثبت سفارش آزمایشی</button></form></aside></div>`
  }
  function showOrders(state) {
    const orderId = params.get('invoice')
    const orders = orderId ? state.orders.filter(o => String(o.id) === orderId) : state.orders.slice().reverse()
    main.innerHTML = `<div class="page-head"><div class="wrap"><h1>${orderId ? 'پیش‌فاکتور آزمایشی' : 'سفارش‌های من'}</h1>
    <p>سفارش‌های آزمایشی ذخیره‌شده در این مرورگر</p></div></div><section class="wrap">
    ${orders.map(o => `<article class="order" id="order${o.id}"><div class="heading"><h2>سفارش ${fa(o.id)}</h2><span class="status">ثبت شد</span></div>
    <p>تحویل ${new Date(o.delivery + 'T12:00:00').toLocaleDateString('fa-IR')} · ${escape(o.shipping)} · ${escape(o.address)}</p>
    <ul>${o.lines.map(l => `<li><span>${escape(l.title)} · ${fa(l.qty)} × ${money(l.price)}</span><b>${money(l.sum)}</b></li>`).join('')}</ul>
    <div class="total-bar"><span>جمع کالا</span><b>${money(total(o.lines))}</b></div>
    <div class="actions start">${orderId ? '<button class="btn" data-demo-print>چاپ پیش‌فاکتور</button>' : `<a class="btn small ghost" href="?invoice=${o.id}">پیش‌فاکتور</a>`}
    <form data-demo="reorder"><input type="hidden" name="id" value="${o.id}"><button class="btn small">سفارش دوباره</button></form></div></article>`).join('') || '<p class="notice">سفارشی برای نمایش وجود ندارد.</p>'}
    <a class="btn ghost" href="${url('order/')}">سفارش سریع</a></section>`
    main.querySelector('[data-demo-print]')?.addEventListener('click', () => window.print())
  }
  function filterCards() {
    const category = params.get('category') || ''
    const q = (params.get('q') || '').trim()
    const search = main.querySelector('.search input')
    search.value = q
    main.querySelectorAll('.chips a').forEach(a => a.classList.toggle('on', (new URL(a.href).searchParams.get('category') || '') === category))
    const records = route === 'journal' ? demoCatalog.articles : demoCatalog.products
    let count = 0
    for (const card of main.querySelectorAll('.cards .card')) {
      const id = Number(new URL(card.querySelector('a').href).pathname.split('/').filter(Boolean).pop())
      const item = records.find(p => p.id === id)
      const visible = item && (!category || item.category === category) && [item.title,item.summary,item.origin,item.body].join(' ').includes(q)
      if (visible) count++
      else card.remove()
    }
    if (!count) notice('نتیجه‌ای پیدا نشد.', main.querySelector('.cards').parentElement)
  }
  function update(event) {
    const form = event.target
    if (form.matches('.search')) return
    event.preventDefault()
    const data = Object.fromEntries(new FormData(form))
    const action = form.dataset.demo || new URL(form.action).pathname.slice(base.pathname.length).replace(/\/$/, '')
    try {
      const state = read()
      let next = 'cart/'
      if (action === 'cart/add') {
        const qty = (state.cart[data.id] || 0) + Number(data.qty)
        state.cart[data.id] = line(data.id, qty).qty
      } else if (action === 'cart/bulk') {
        const cart = {}
        for (const [field, value] of Object.entries(data)) {
          if (/^q\d+$/.test(field) && Number(value)) cart[field.slice(1)] = line(field.slice(1), Number(value)).qty
        }
        if (!Object.keys(cart).length) throw Error('تعداد حداقل یک محصول را وارد کنید.')
        state.cart = cart
      } else if (action === 'update') {
        if (event.submitter?.name === 'remove') delete state.cart[data.id]
        else state.cart[data.id] = line(data.id, Number(data.qty)).qty
      } else if (action === 'checkout') {
        const lines = linesOf(state.cart)
        if (!lines.length) throw Error('پیش‌فاکتور خالی است.')
        if (!data.address.trim()) throw Error('یک نشانی نمونه وارد کنید.')
        const id = (state.orders.at(-1)?.id || 0) + 1
        state.orders.push({ id, lines, address: data.address.trim(), delivery: data.delivery, shipping: data.shipping })
        state.cart = {}
        next = 'account/#order' + id
      } else if (action === 'reorder') {
        const order = state.orders.find(o => String(o.id) === data.id)
        state.cart = Object.fromEntries(order.lines.map(l => [l.id, l.qty]))
      } else if (action === 'quote') {
        state.quotes.push(data)
        write(state)
        form.reset()
        return notice('استعلام آزمایشی در این مرورگر ثبت شد.', form)
      } else return
      write(state)
      location.assign(url(next))
    } catch (error) {
      notice(error instanceof DOMException ? 'ذخیره‌سازی در مرورگر در دسترس نیست.' : error.message, form)
    }
  }
  document.addEventListener('submit', update)
  // Also refresh state when Back restores the page from the browser cache.
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
  if (route === 'products' || route === 'journal') filterCards()
  try {
    const state = read()
    if (route === 'cart') showCart(state)
    if (route === 'account') showOrders(state)
    if (route === 'order') {
      const form = main.querySelector('[data-calc]')
      for (const [id, qty] of Object.entries(state.cart)) if (form.elements['q' + id]) form.elements['q' + id].value = qty
      form.dispatchEvent(new Event('input'))
    }
    const count = Object.keys(state.cart).length
    if (count) {
      const badge = document.createElement('small')
      badge.textContent = fa(count)
      document.querySelector('.tool.cart').append(badge)
    }
  } catch { notice('دسترسی به داده‌های دمو در مرورگر امکان‌پذیر نیست.') }
})()
