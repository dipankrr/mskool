// Shared behaviour for the English content pages (modules, legal, support):
// glass nav, reveal-on-scroll, and the floating "Book a demo" dock.
const $ = (id) => document.getElementById(id);
const nav = $('nav'), dock = $('dock'), sentinel = $('topSentinel'), top = $('top'), cta = $('apply');
if (nav && sentinel) new IntersectionObserver(([e]) => nav.classList.toggle('solid', !e.isIntersecting)).observe(sentinel);
if (dock && top && cta) {
  let topIn = true, ctaIn = false;
  const sync = () => dock.classList.toggle('up', !topIn && !ctaIn);
  new IntersectionObserver(([e]) => { topIn = e.isIntersecting; sync(); }, { threshold: .1 }).observe(top);
  new IntersectionObserver(([e]) => { ctaIn = e.isIntersecting; sync(); }, { threshold: .05 }).observe(cta);
}
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12, rootMargin: '0px 0px -30px 0px' });
document.querySelectorAll('.rv').forEach((el) => io.observe(el));
