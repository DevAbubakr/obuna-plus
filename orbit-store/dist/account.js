'use strict';
let profile={bot:'',admin:false,user:null,stock:null};
async function requestApi(path,data){
  const options={cache:'no-store',credentials:'same-origin'};
  if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const res=await fetch('/api/'+path,options);
  let result;try{result=await res.json()}catch{throw Error('Do‘kon serveri bilan aloqa o‘rnatilmadi.')}
  if(!res.ok)throw Error(result.error||'So‘rov bajarilmadi.');
  return result;
}
async function refreshProfile(){
  profile=await requestApi('me');
  $('#avatar span').textContent=profile.user?'Hisobim':'Kirish';
}
function panel(name){
  const title={wallet:'Balans to‘ldirish',account:'Shaxsiy hisob',admin:'Admin paneli'};
  $('#otherTitle').textContent=title[name];
  const el=document.createElement('section');el.className='surface';$('#otherBody').append(el);return el;
}
function onForm(form,fn){
  form.onsubmit=async event=>{
    event.preventDefault();const btn=form.querySelector('[type=submit]'),error=form.querySelector('[role=alert]');
    btn.disabled=true;if(error)error.textContent='';
    try{await fn(new FormData(form))}catch(e){if(error)error.textContent=e.message}finally{btn.disabled=false}
  };
}
function clearLogin(){sessionStorage.removeItem('orbit-tg-login')}
function afterLogin(){const target=sessionStorage.getItem('orbit-after-login');sessionStorage.removeItem('orbit-after-login');view(target==='wallet'?'wallet':'account')}
function loginForm(root,register=false){
  root.innerHTML='<h2>Obuna Plus hisobingiz</h2><button class="tg-login" type="button">Telegram orqali kirish</button><p class="error" id="tgError" role="alert"></p><div class="divider">yoki email orqali</div><div class="mode"><button type="button">Kirish</button><button type="button">Ro‘yxatdan o‘tish</button></div><form><label for="email">Email manzil</label><input type="email" id="email" name="email" autocomplete="email" maxlength="254" required placeholder="siz@example.com"><label for="password">Parol</label><input type="password" id="password" name="password" minlength="8" maxlength="128" required><p class="fine">Kamida 8 belgi.</p><p role="alert" class="error"></p><button class="primary block" type="submit"></button></form>';
  root.querySelector('#password').autocomplete=register?'new-password':'current-password';
  root.querySelector('[type=submit]').textContent=register?'Hisob yaratish':'Hisobga kirish';
  [...root.querySelectorAll('.mode button')].forEach((b,i)=>{b.setAttribute('aria-pressed',String(Boolean(i)===register));b.onclick=()=>loginForm(root,Boolean(i))});
  onForm(root.querySelector('form'),async values=>{
    await requestApi(register?'register':'login',Object.fromEntries(values));clearLogin();await refreshProfile();afterLogin();
  });
  root.querySelector('.tg-login').onclick=async event=>{
    const btn=event.currentTarget;btn.disabled=true;
    try{
      const result=await requestApi('telegram/start',{});
      sessionStorage.setItem('orbit-tg-login',JSON.stringify({url:result.url,until:Date.now()+300000}));
      telegramForm(root,result.url);
      if(inTelegram)tg.openTelegramLink(result.url);else location.assign(result.url);
    }catch(e){root.querySelector('#tgError').textContent=e.message}finally{btn.disabled=false}
  };
}
function telegramForm(root,url){
  root.innerHTML='<h2>Telegram orqali tasdiqlash</h2><p>Botda Start tugmasini bosing va kirishni tasdiqlang. Bot yuborgan olti xonali kodni shu yerga kiriting.</p><a target="_blank" rel="noopener noreferrer">Botni ochish</a><form><label for="tgPin">Tasdiqlash kodi</label><input id="tgPin" name="pin" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="000000" required><p class="error" role="alert"></p><button class="primary" type="submit">Kirish</button></form><button class="secondary" type="button">Orqaga</button>';
  root.querySelector('a').href=url;
  onForm(root.querySelector('form'),async f=>{await requestApi('telegram/finish',{pin:f.get('pin')});clearLogin();await refreshProfile();afterLogin()});
  root.querySelector('.secondary').onclick=()=>{clearLogin();loginForm(root)};
}
async function adminPanel(root,selected=''){
  root.textContent='Panel yuklanmoqda…';
  try{
    const stats=await requestApi('admin/stock');
    root.innerHTML='<h2>Promokodlar ombori</h2><div class="stats"><div><small>Zaxirada</small><b></b></div><div><small>Sotilgan</small><b></b></div></div><form><label for="stockSku">Promokod turi</label><select id="stockSku" name="sku" required></select><label for="codeList">Yangi promokodlar</label><textarea id="codeList" name="codes" rows="5" required placeholder="Har bir qatorga bitta kod"></textarea><p class="fine">Kodlar kiritilgan tartibda sotiladi. Bir safarda 100 tagacha kod qo‘shing.</p><p role="alert" class="error"></p><button class="primary" type="submit">Zaxiraga qo‘shish</button><output aria-live="polite"></output></form><h2 class="section-title">Sotuvlar arxivi</h2><div class="recent"></div><a href="/api/admin/export" download="sold-promocodes.json">Sotilgan kodlar faylini yuklash</a>';
    const counts=root.querySelectorAll('.stats b');counts[0].textContent=stats.available;counts[1].textContent=stats.sold;
    for(const r of stats.recent){const p=document.createElement('p');p.textContent='#'+r.order_id+' · '+(stats.types.find(t=>t.id===r.sku)?.title||r.sku)+' · Telegram ID '+r.buyer+' · '+new Date(r.sold_at*1000).toLocaleDateString('uz-UZ');root.querySelector('.recent').append(p)}
    if(!stats.recent.length)root.querySelector('.recent').textContent='Hali sotuv yo‘q.';
    const form=root.querySelector('form');
    promoOptions(form.elements.sku,stats.types);
    if(selected)form.elements.sku.value=selected;
    promoEditor(root,stats.types,id=>adminPanel(root,id));
    onForm(form,async f=>{
      const codes=f.get('codes').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      const result=await requestApi('admin/import',{codes,sku:f.get('sku')});form.querySelector('textarea').value='';
      const latest=await requestApi('admin/stock');counts[0].textContent=latest.available;counts[1].textContent=latest.sold;profile.stock=latest.available;const selected=form.elements.sku.value;promoOptions(form.elements.sku,latest.types);form.elements.sku.value=selected;await loadCatalog();
      form.querySelector('output').textContent=result.added+' ta yangi kod qo‘shildi.';
    });
  }catch(e){root.replaceChildren();const msg=document.createElement('p');msg.textContent=e.message;const b=document.createElement('button');b.className='secondary';b.textContent='Hisobga kirish';b.onclick=()=>view('account');root.append(msg,b)}
}
function renderSection(name){
  const root=panel(name);
  if(name==='admin'){
    const tabs=element('div',undefined,'mode'),content=element('div');
    const show=target=>{const pane=element('div');content.replaceChildren(pane);Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===target)));if(target)paymentAdmin(pane);else adminPanel(pane)};
    tabs.append(action('Promokodlar',()=>show(0)),action('To‘lovlar',()=>show(1)));root.append(tabs,content);
    return show(location.hash==='#admin-payments'?1:0);
  }
  if(name==='wallet')return wallet(root);
  if(!profile.user){
    let pending;try{pending=JSON.parse(sessionStorage.getItem('orbit-tg-login'))}catch{}
    if(pending?.until>Date.now() && /^https:\/\/t\.me\/[a-zA-Z0-9_]+\?start=login_[a-f0-9]{32}$/.test(pending.url))return telegramForm(root,pending.url);
    return loginForm(root);
  }
  root.innerHTML='<h2>Hisob ma’lumotlari</h2><p class="identity"></p><div class="linebuttons"><button class="secondary ordersLink">Buyurtmalarim</button><button class="secondary exit">Chiqish</button></div><p role="alert" class="error"></p>';
  root.querySelector('.identity').textContent=profile.user.email||'Telegram ID '+profile.user.telegram;
  root.querySelector('.ordersLink').onclick=()=>view('orders');
  root.querySelector('.exit').onclick=async()=>{try{await requestApi('logout',{});await refreshProfile();view('account')}catch(e){root.querySelector('.error').textContent=e.message}};
}
async function showCodes(body){
  const box=document.createElement('section');box.className='surface';body.prepend(box);
  try{
    const items=await requestApi('purchases');const h=document.createElement('h2');h.textContent='Promokodlarim';box.append(h);
    if(!items.length){const p=document.createElement('p');p.textContent='Hali promokod xarid qilmagansiz.';box.append(p)}
    for(const item of items){const entry=document.createElement('div');entry.className='entry';const id=document.createElement('strong');id.textContent=(products.find(p=>p.id===item.sku)?.title||'Promokod')+' · #'+item.order_id;const code=document.createElement('code');code.textContent=item.code;entry.append(id,code);box.append(entry)}
  }catch(e){box.textContent=e.message}
}
refreshProfile().then(()=>{if(location.hash==='#admin-payments')view('admin');else if(sessionStorage.getItem('orbit-tg-login')&&!profile.user)view('account')}).catch(()=>{});
