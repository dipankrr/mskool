// The first screen: nav, rotating headline, feature chips. Runs right after the headline is painted.
import { PAGE, lang, reduce } from './page-data.js';

const nav=document.getElementById('nav');
new IntersectionObserver(([e])=>nav.classList.toggle('solid',!e.isIntersecting)).observe(document.getElementById('topSentinel'));
let heroIn=true;
new IntersectionObserver(([e])=>{heroIn=e.isIntersecting},{threshold:.1}).observe(document.getElementById('hero'));

/* ================= rotating hero line ================= */
const HERO={[lang]:PAGE.hero};
const LIT=['.o-reg','.o-rcpt','.o-rc','.o-hw',null];
const h1=document.getElementById('h1');let hi=0,heroTimer=null,wordEls=[];
const svgNS='http://www.w3.org/2000/svg';
function renderHero(){
  const H=HERO[lang], rot=h1.querySelector('.rot');rot.innerHTML='';
  wordEls=H.words.map(w=>{const s=document.createElement('span');s.className='w'+(H.split?'':' whole');
    if(H.split){[...w].forEach((c,i)=>{const ch=document.createElement('span');ch.className='ch';ch.style.setProperty('--i',i);ch.textContent=c;s.appendChild(ch)})}else s.textContent=w;
    rot.appendChild(s);return s});
  const svg=document.createElementNS(svgNS,'svg');svg.setAttribute('viewBox','0 0 100 10');svg.setAttribute('preserveAspectRatio','none');
  const p=document.createElementNS(svgNS,'path');p.setAttribute('d','M2 6 C 20 2, 35 9, 52 5 S 85 2, 98 6');p.setAttribute('pathLength','1');p.setAttribute('vector-effect','non-scaling-stroke');svg.appendChild(p);rot.appendChild(svg);
  fitWords();hi=0;showWord(0,true);
}
function fitWords(){const rot=h1.querySelector('.rot'),cw=rot.clientWidth;wordEls.forEach(s=>{s.style.fontSize='';const w=s.scrollWidth;if(w>cw)s.style.fontSize=(cw/w)+'em'})}
function showWord(i,first){
  const prev=wordEls[hi];
  if(!first&&prev&&prev!==wordEls[i]){prev.classList.remove('on');prev.classList.add('out');setTimeout(()=>prev.classList.remove('out'),900)}
  wordEls[i].classList.remove('out');wordEls[i].classList.add('on');
  const svg=h1.querySelector('.rot svg'),txt=wordEls[i];
  const w=txt.getBoundingClientRect().width;
  svg.style.width=Math.max(40,w*.92)+'px';svg.classList.remove('draw');void svg.getBoundingClientRect();svg.classList.add('draw');
  document.querySelectorAll('.obj').forEach(o=>o.classList.remove('lit'));if(LIT[i])document.querySelector(LIT[i])?.classList.add('lit');
  hi=i;
}
function startHero(){if(reduce||heroTimer)return;heroTimer=setInterval(()=>{if(heroIn)showWord((hi+1)%wordEls.length)},2700)}
addEventListener('resize',()=>{fitWords()});
renderHero();startHero();

/* ================= feature chips: two rows that drift, and can be swiped ================= */
(async function(){
  const C={att:['var(--att)','var(--att-bg)'],fee:['var(--fee)','var(--fee-bg)'],ex:['var(--ex)','var(--ex-bg)'],hw:['var(--hw)','var(--hw-bg)'],stu:['var(--stu)','var(--stu-bg)'],tch:['var(--tch)','var(--tch-bg)'],tr:['var(--trust)','#EFE9F7'],fam:['#1D63C7','#E8F1FD']};
  const F={
   att:[['list-checks','Daily attendance'],['clock','Period attendance'],['hourglass','Late and leave'],['calendar-check','Attendance calendar'],['clock-counter-clockwise','Corrections with history'],['chart-bar','Live school totals']],
   fee:[['squares-four','Fee structures'],['seal-percent','Concessions'],['calendar-blank','Instalments'],['timer','Late fees'],['wallet','Cash, UPI and cheque'],['bank','Cheque clearing'],['printer','58 mm thermal receipts'],['file-text','A4 and half-page receipts'],['qr-code','Due notices with UPI QR'],['book-bookmark','Day book'],['warning-circle','Who owes'],['arrow-u-up-left','Refunds'],['certificate','No-dues certificate'],['receipt','Fee statements']],
   ex:[['pencil-line','Marks entry'],['medal','Grading'],['file-pdf','Report cards'],['paper-plane-tilt','Publish results']],
   hw:[['book-open-text','Homework'],['check-square','Auto-checked quizzes'],['fire','Homework streaks']],
   stu:[['user-plus','Admissions'],['identification-badge','Student profiles'],['users-three','Guardians and siblings'],['camera','Photo day'],['identification-card','ID cards'],['flag','Student status']],
   tch:[['user-gear','Staff roles'],['chalkboard-teacher','Class teachers'],['chalkboard','Subject teachers'],['graph','Teaching assignments']],
   tr:[['buildings','Multi-branch trusts'],['swap','Branch switching'],['calendar','Academic sessions'],['sliders','Academic setup']],
   fam:[['house-line','Family app'],['users','One login for all children'],['whatsapp-logo','WhatsApp sharing'],['translate','Bengali and Hindi headings'],['device-mobile','Android and iPhone'],['desktop','Web for the office']]};
  // round-robin across areas so colours mix
  const keys=Object.keys(F),all=[];let k=0;while(all.length<keys.reduce((n,x)=>n+F[x].length,0)){const key=keys[k%keys.length],arr=F[key],idx=Math.floor(k/keys.length);if(arr[idx])all.push([key,...arr[idx]]);k++}
  const rows=[...document.querySelectorAll('.chiprow')],half=[all.filter((_,i)=>i%2===0),all.filter((_,i)=>i%2===1)];
  const chip=([a,ic,l])=>`<span class="fc" style="--f:${C[a][0]};--b:${C[a][1]}"><i class="ph ph-${ic}"></i>${l}</span>`;
  // One row per step, and the drift starts once the phone and papers have landed.
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  for(const [ri,r] of rows.entries()){await pause(30);const html=half[ri].map(chip).join('');r.innerHTML=html+html;r.setAttribute('aria-label',half[ri].map(x=>x[2]).join(', '))}
  if(reduce)return;
  await pause(1200);
  const state=rows.map((r,ri)=>({r,dir:ri?-1:1,idle:0,pos:0,half:0}));
  // Measure only when the size can change, never per frame.
  const measure=()=>state.forEach(s=>{s.half=s.r.scrollWidth/2});
  addEventListener('resize',measure);document.fonts?.ready.then(measure);
  requestAnimationFrame(()=>{measure();state.forEach(s=>{if(s.dir<0)s.r.scrollLeft=s.half/2;s.pos=s.r.scrollLeft})});
  const hold=s=>{s.idle=performance.now()+2500};
  state.forEach(s=>['pointerdown','touchstart','wheel'].forEach(ev=>s.r.addEventListener(ev,()=>hold(s),{passive:true})));
  state.forEach(s=>s.r.addEventListener('scroll',()=>{if(performance.now()<s.idle)s.pos=s.r.scrollLeft},{passive:true}));
  // The loop runs only while the hero is on screen.
  let last=0,raf=0;
  function tick(t){const dt=Math.min(50,t-last);last=t;
    state.forEach(s=>{if(t<s.idle||!s.half)return;s.pos+=s.dir*dt*.035;if(s.pos>=s.half)s.pos-=s.half;if(s.pos<=0)s.pos+=s.half;s.r.scrollLeft=s.pos});
    raf=requestAnimationFrame(tick)}
  new IntersectionObserver(([e])=>{cancelAnimationFrame(raf);if(e.isIntersecting){last=performance.now();raf=requestAnimationFrame(tick)}}).observe(document.getElementById('hero'));
})();

