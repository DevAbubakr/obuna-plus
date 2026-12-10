'use strict';
const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const paths = {
  ticket:'<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4Z"/><path d="M15 7v2m0 2v2m0 2v2"/>',
  wallet:'<rect x="3" y="6" width="18" height="14" rx="3"/><path d="m5 6 12-3v3m4 5h-6v4h6"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  bag:'<path d="M4 8h16l-1 13H5L4 8Z"/><path d="M8 9V7a4 4 0 0 1 8 0v2"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.4 9a2.7 2.7 0 1 1 4.2 2.2c-1.5.9-1.6 1.4-1.6 2.8m0 3h.01"/>',
  user:'<circle cx="12" cy="8" r="3.5"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/>',
  star:'<path d="m12 2.5 3 6.3 6.9 1-5 4.8 1.2 6.8-6.1-3.2-6.1 3.2 1.2-6.8-5-4.8 6.9-1Z"/>',
  plane:'<path d="m2 10 19-7-4 18-6.5-5-3.5 2v-5l10-7-12 6Z"/>',
  gem:'<path d="M3 8.5 7 3h10l4 5.5L12 21Z"/><path d="M3 8.5h18M8 8.5l4 12 4-12-4-5.5Z"/>'
};
const icon = key => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+paths[key]+'</svg>';
all('[data-icon]').forEach(el => el.outerHTML = icon(el.dataset.icon));
const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg && tg.platform !== 'unknown' && (tg.initData || location.hash.includes('tgWebAppPlatform') || tg.platform && tg.platform !== 'unknown'));
if(inTelegram){tg.ready();tg.expand();const name=tg.initDataUnsafe?.user?.first_name;if(name)$('#avatar').title=name}
let products=[], filter='all', slide=0;
const productTitle=p=>p.kind==='promo'?(p.title||'Obuna Plus promokodi'):p.kind==='stars'?p.quantity+' Stars':p.quantity+' oylik Premium';
const service=p=>p.kind==='promo'?'Raqamli promokod':p.kind==='stars'?'Telegram Stars':'Telegram Premium';
const asset=p=>'assets/'+(p.kind==='stars'?'star':'gem')+'.webp';
const money=n=>new Intl.NumberFormat('uz-UZ').format(n);
const storageKey='orbit-demo-orders-v1';
function historyItems(){try{const rows=JSON.parse(localStorage.getItem(storageKey)||'[]');return Array.isArray(rows)?rows:[]}catch{return []}}
for(let i=1;i<72;i++){const dot=document.createElement('i');dot.style.cssText='left:'+((i*43.31)%100)+'%;top:'+((i*73.13)%100)+'%;width:'+(i%5===0?2:1)+'px;height:'+(i%5===0?2:1)+'px;opacity:'+(0.15+(i%7)/11);$('.sky').append(dot)}
function renderCards(){
  $('#cards').replaceChildren();
  products.filter(p=>filter==='all'||p.kind===filter).forEach(p=>{
    const star=p.kind==='stars',group=products.filter(x=>x.kind===p.kind).indexOf(p);
    const card=document.createElement('button');card.className='card';
    card.innerHTML='<div class="art '+(star?'star'+(group+1):'gem')+'"><span class="spark">✦</span>'+(group>0?'<img class="satellite" alt="" src="'+asset(p)+'">':'')+(group>1?'<img class="third" alt="" src="'+asset(p)+'">':'')+'<img alt="" src="'+asset(p)+'"><span class="spark">✦</span></div><div class="card-copy"><span class="kind '+p.kind+'">'+icon(star?'star':'gem')+service(p)+'</span><h3></h3><div class="card-bottom"><span class="price" aria-label="'+p.price+' Stars">'+icon('star')+money(p.price)+'</span><span class="select">Tanlash</span></div></div>';
    card.querySelector('h3').textContent=productTitle(p);
    if(p.kind==='promo'){
      card.querySelector('.art').innerHTML='<div class="voucher"><b>OBUNA</b><span>+</span></div>';
      card.querySelector('.art').className='art promo-art';
      card.querySelector('.kind').innerHTML=icon('ticket')+' Raqamli promokod';
    }
    card.onclick=()=>order(p);$('#cards').append(card);
  });
}
function setFilter(value){filter=value;$('#customStars').hidden=value!=='stars';all('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.filter===filter));renderCards()}
all('[data-filter]').forEach(b=>b.onclick=()=>setFilter(b.dataset.filter));
all('.slides button').forEach((b,index)=>b.onclick=()=>{
  slide=index;$('#hero').classList.toggle('premium',!!slide);$('.hero em').textContent=slide?'Premium':'Stars';$('.hero-object').src=slide?'assets/gem.webp':'assets/star.webp';
  $('#pitch').textContent=slide?'Telegram imkoniyatlarini Premium bilan kengaytiring.':'O‘zingiz va yaqinlaringiz uchun yulduzlar.';
  all('.slides button').forEach((v,i)=>v.setAttribute('aria-pressed',i===index));
});
$('#explore').onclick=()=>{setFilter(slide?'premium':'stars');$('.catalog').scrollIntoView({behavior:'smooth'})};
const modal=$('#modal');
$('.close').onclick=()=>modal.close();
modal.addEventListener('click',event=>{if(event.target===modal && !event.target.matches(':hover'))modal.close()});
function customProduct(n){
  const base=products.find(p=>p.id==='stars50');
  if(!base||!Number.isInteger(n)||n<50||n>35000)return null;
  return {id:'stars_'+n,kind:'stars',quantity:n,price:Math.ceil(n*base.price/base.quantity)};
}
function pricePreview(){const p=customProduct($('#starAmount').valueAsNumber);$('#starPrice').textContent=p?money(p.price)+' ★':'—'}
$('#starAmount').oninput=pricePreview;
$('#customStars').onsubmit=e=>{e.preventDefault();const p=customProduct($('#starAmount').valueAsNumber);if(p)order(p)};
function order(p){
 const promo=p.kind==='promo', root=$('#detail'), viaBot=inTelegram || Boolean(profile.bot);
 const art=promo?'<div class="voucher mini"><b>OBUNA</b><span>+</span></div>':'<img class="modal-art" alt="" src="'+asset(p)+'">';
 root.innerHTML=art+'<h2></h2><p class="detail-note">'+(promo?'To‘lovdan keyin bitta kod Telegram’da beriladi.':'Paket kimga yetkazilsin?')+'</p><form>'+
 (promo?'':'<label for="recipient">Telegram username</label><input id="recipient" placeholder="@username" autocapitalize="none" autocomplete="off" required pattern="@?[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]" maxlength="33">')+
 '<div class="summary"><span>Narxi</span><strong>'+money(p.price)+' ★</strong></div><p class="fine"></p><p class="error" role="alert"></p><button class="primary block" type="submit"></button></form>';
 root.querySelector('h2').textContent=productTitle(p);
 const buy=root.querySelector('button'), input=$('#recipient');
 if(input)input.value=tg?.initDataUnsafe?.user?.username?'@'+tg.initDataUnsafe.user.username:'';
 root.querySelector('.fine').textContent=viaBot?'Narx va buyurtmani Telegram botida tasdiqlaysiz.':'Sinov rejimi. To‘lov olinmaydi.';
 buy.textContent=viaBot?'Botda davom etish':'Sinov buyurtmasini saqlash';
 if(promo && (p.stock??profile.stock)===0){root.querySelector('.fine').textContent='Sotuvchi hali zaxiraga kod qo‘shmagan.';buy.textContent='Zaxira tugagan';buy.disabled=true}
 root.querySelector('form').onsubmit=async e=>{
   e.preventDefault();buy.disabled=true;const recipient=input?'@'+input.value.trim().replace(/^@/,''):'';
   try{
     if(inTelegram){tg.sendData(JSON.stringify({sku:p.id,recipient,price:p.price}));modal.close();return}
     if(profile.bot){
       const result=await requestApi('intent',{sku:p.id,recipient});
       location.assign(result.url);return;
     }
     const rows=historyItems();rows.unshift({sku:p.id,recipient,date:Date.now(),price:p.price});
     localStorage.setItem(storageKey,JSON.stringify(rows.slice(0,100)));modal.close();view('orders');
   }catch(error){root.querySelector('.error').textContent=error.message}finally{buy.disabled=false}
 };
 modal.showModal();
}
const faqs=[['Buyurtma qanday beriladi?','Paketni tanlang va oluvchining @username manzilini kiriting. Telegram ichida bot sizga tafsilotlarni ko‘rsatadi.'],['Qanday to‘lanadi?','Bot to‘lovni Telegram Stars (★) orqali qabul qiladi. Sotuvchi to‘lovni yoqqanida bot hisob yuboradi.'],['Paket qachon yetkaziladi?','Tasdiqlangan buyurtmani sotuvchi bajaradi. Holatini botdagi /orders buyrug‘i orqali tekshiring.'],['Sotuvchi bilan qanday bog‘lanaman?','Botga /support yoki to‘lov masalasi uchun /paysupport buyrug‘ini yuboring.']];
function view(name){
 $('#shop').hidden=name!=='shop';$('#other').hidden=name==='shop';all('.nav').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
 const body=$('#otherBody');body.replaceChildren();
 if(['account','wallet','admin'].includes(name))renderSection(name);
 if(name==='help'){$('#otherTitle').textContent='Yordam markazi';faqs.forEach(([q,a])=>{const d=document.createElement('details');const s=document.createElement('summary');s.textContent=q;const p=document.createElement('p');p.textContent=a;d.append(s,p);body.append(d)})}
 if(name==='orders'){
 $('#otherTitle').textContent='Buyurtmalar';const info=document.createElement('p');info.textContent=inTelegram?'Barcha buyurtmalar va ularning joriy holati botda ko‘rsatiladi.':'Bu qurilmadagi sinov buyurtmalari';body.append(info);
 if(inTelegram){const b=document.createElement('button');b.className='primary';b.textContent='Botda buyurtmalarni ko‘rish';b.onclick=()=>tg.sendData(JSON.stringify({action:'orders'}));body.append(b)}
 else {const lookup=sku=>products.find(p=>p.id===sku)||(/^stars_\d+$/.test(sku)?customProduct(Number(sku.slice(6))):null);const rows=historyItems().filter(row=>row&&lookup(row.sku));for(const row of rows){const p=lookup(row.sku);const entry=document.createElement('div');entry.className='entry';const box=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('small'),state=document.createElement('span');title.textContent=productTitle(p);meta.textContent=row.recipient+' · '+new Date(row.date).toLocaleDateString('uz-UZ');state.textContent='Sinov';box.append(title,meta);entry.append(box,state);body.append(entry)}
 if(!rows.length){const div=document.createElement('div');div.className='blank';div.textContent='Hali buyurtma yo‘q.';body.append(div)}}
 }
 if(name==='orders' && profile.user)showCodes(body);
 window.scrollTo(0,0)
}
all('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));$('.brand[href]').onclick=()=>view('shop');
async function loadCatalog(){
  let r=await fetch('/api/catalog',{cache:'no-store'});
  if(r.status===404)r=await fetch('catalog.json',{cache:'no-store'});
  if(!r.ok)throw Error('Katalog yuklanmadi.');
  products=await r.json();renderCards();pricePreview();
}
loadCatalog().catch(()=>{$('#cards').textContent='Katalog yuklanmadi. Sahifani yangilang.'});
