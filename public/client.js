const fa = v => Number(v).toLocaleString('fa-IR')

document.querySelector('#burger')?.addEventListener('click', e => {
  const open = document.querySelector('#nav').classList.toggle('open')
  e.currentTarget.setAttribute('aria-expanded', String(open))
})
document.querySelectorAll('[data-print]').forEach(b => b.addEventListener('click', () => window.print()))
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => history.back()))
document.querySelectorAll('form[data-confirm]').forEach(f => f.addEventListener('submit', e => { if (!confirm(f.dataset.confirm)) e.preventDefault() }))

// محاسبه زنده قیمت پلکانی
document.querySelectorAll('form[data-calc]').forEach(form => {
  const update = () => {
    let total = 0
    form.querySelectorAll('[data-tiers]').forEach(input => {
      const tiers = JSON.parse(input.dataset.tiers)
      const qty = Math.max(0, Math.floor(Number(input.value) || 0))
      const price = tiers.reduce((p, [min, value]) => (qty >= min ? value : p), tiers[0][1])
      total += qty * price
      const line = input.closest('tr')?.querySelector('[data-line]')
      if (line) line.textContent = qty ? fa(qty * price) : '—'
    })
    form.querySelector('[data-total]').textContent = fa(total) + ' تومان'
  }
  form.addEventListener('input', update)
  update()
})

// خواندن عکس انتخاب‌شده پیش از ارسال فرم مدیریت
document.querySelectorAll('form input[type=file]').forEach(field => field.addEventListener('change', () => {
  const file = field.files[0]
  const target = field.form.elements.photo
  target.value = ''
  if (!file) return
  if (file.size > 5000000) { field.value = ''; return alert('عکس باید کمتر از ۵ مگابایت باشد') }
  const button = field.form.querySelector('button')
  button.disabled = true
  const reader = new FileReader()
  reader.onload = () => { target.value = reader.result; button.disabled = false }
  reader.readAsDataURL(file)
}))
