'use strict';
const walletStates={draft:'Chek kutilmoqda',pending:'Tekshirilmoqda',approved:'Tasdiqlandi',rejected:'Rad etildi'};
const cash=n=>new Intl.NumberFormat('ru-RU').format(n)+' so‘m';
function element(tag,text,cls){
  const item=document.createElement(tag);
  if(text!==undefined)item.textContent=text;
  if(cls)item.className=cls;
  return item;
}
function action(text,fn){
  const b=element('button',text,'secondary');b.type='button';b.onclick=fn;return b;
}
async function wallet(root){
  root.replaceChildren();
  if(!profile.user){
    root.append(element('h2','Avval hisobingizga kiring'),element('p','To‘ldirilgan summa shaxsiy balansingizga yoziladi.'));
    root.append(action('Hisobga kirish',()=>{sessionStorage.setItem('orbit-after-login','wallet');view('account')}));
    return;
  }
  try{
    const data=await requestApi('wallet/overview');
    root.append(element('h2','Mening balansim'),element('strong',cash(data.balance),'wallet-amount'));
    if(data.configured){
      const form=document.createElement('form');
      form.innerHTML='<label for="walletAmount">To‘ldirish summasi (so‘m)</label><input id="walletAmount" name="amount" type="number" inputmode="numeric" min="1000" max="10000000" step="1" placeholder="50 000" required><p class="error" role="alert"></p><button type="submit" class="primary">Karta raqamini olish</button>';
      let id=crypto.randomUUID().replaceAll('-','');
      form.elements.amount.oninput=()=>{id=crypto.randomUUID().replaceAll('-','')};
      onForm(form,async fields=>paymentInstructions(root,await requestApi('wallet/start',{amount:Number(fields.get('amount')),id})));
      root.append(form);
    }else root.append(element('p','Sotuvchi karta raqamini kiritgach, hisobni to‘ldirish ochiladi.'));
    if(data.items.length){
      root.append(element('h3','To‘ldirishlar tarixi'));
      for(const row of data.items){
        const item=element('div',undefined,'entry'),box=element('div');
        box.append(element('strong',cash(row.amount)),element('small',new Date(row.created*1000).toLocaleString('uz-UZ')));
        item.append(box,element('span',walletStates[row.status]));
        if(row.status==='draft')item.append(action('Davom etish',async()=>{try{paymentInstructions(root,await requestApi('wallet/draft/'+row.id))}catch(e){item.append(element('p',e.message,'error'))}}));
        root.append(item);
      }
      root.append(action('Holatni yangilash',()=>wallet(root)));
    }
  }catch(e){root.append(element('p',e.message,'error'))}
}
function paymentInstructions(root,item){
  if(item.status!=='draft')return wallet(root);
  root.replaceChildren(element('h2','Kartaga o‘tkazish'),element('p','Quyidagi kartaga aynan '+cash(item.amount)+' o‘tkazing.'));
  const card=element('div',undefined,'transfer-card');
  card.append(element('small','Qabul qiluvchi karta'),element('strong',item.card.match(/.{1,4}/g).join(' ')));
  root.append(card);
  const next=action('Tashladim',()=>receiptForm(root,item));next.className='primary';
  root.append(next,action('Balansga qaytish',()=>wallet(root)));
}
async function receiptImage(file){
  if(!(file instanceof File)||!file.size||file.size>12*1024*1024)throw Error('12 MB gacha bo‘lgan chek rasmini tanlang.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('JPG, PNG yoki WebP rasm tanlang.');
  const url=URL.createObjectURL(file),img=new Image();
  try{
    img.src=url;await img.decode();
    const ratio=Math.min(1,1800/Math.max(img.width,img.height));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
    const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);
    for(const quality of [.88,.74,.56,.38]){
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if(blob && blob.size<=750000)return blob;
    }
    throw Error('Rasm katta. Chek qismini kesib, qayta yuboring.');
  }finally{URL.revokeObjectURL(url)}
}
function receiptForm(root,item){
  root.replaceChildren(element('h2','Chekni yuklash'),element('p',cash(item.amount)+' o‘tkazma chekini yuboring. Admin bankdagi tushumni tekshirgach, balans yangilanadi.'));
  const form=document.createElement('form');
  form.innerHTML='<label for="receiptFile">Chek skrinshoti</label><input id="receiptFile" name="receipt" type="file" accept="image/jpeg,image/png,image/webp" required><p class="fine">JPG, PNG yoki WebP · 12 MB gacha</p><p class="error" role="alert"></p><button type="submit" class="primary">Chekni yuborish</button>';
  root.append(form,action('Orqaga',()=>paymentInstructions(root,item)));
  onForm(form,async f=>{
    const blob=await receiptImage(f.get('receipt'));
    const res=await fetch('/api/wallet/receipt/'+item.id,{method:'POST',credentials:'same-origin',body:blob});
    const result=await res.json();if(!res.ok)throw Error(result.error||'Chekni yuborib bo‘lmadi.');
    root.replaceChildren(element('h2',walletStates[result.status]),element('p',result.status==='pending'?'Chek adminga tekshirish uchun topshirildi. Holatini balans bo‘limida ko‘rasiz.':'Arizangiz bo‘yicha qaror saqlangan.'),action('Balansimni ko‘rish',()=>wallet(root)));
  });
}
function promoOptions(select,types){
  select.replaceChildren(...types.map(type=>new Option(type.title+' · '+money(type.price)+' ★ · '+type.stock+' ta',type.id)));
}
function promoEditor(root,types,onSaved){
  const section=document.createElement('details');
  section.innerHTML='<summary>Promokod turini yaratish yoki tahrirlash</summary><form><label for="editSku">Tur</label><select id="editSku"></select><label for="promoTitle">Nomi</label><input id="promoTitle" name="title" maxlength="48" required placeholder="Masalan, 1 oylik obuna"><label for="promoPrice">Narxi (Stars)</label><input id="promoPrice" name="price" type="number" min="1" max="1000000" step="1" required><p class="error" role="alert"></p><button class="primary" type="submit">Saqlash</button></form>';
  const form=section.querySelector('form'),sel=section.querySelector('select');
  promoOptions(sel,types);sel.prepend(new Option('Yangi tur',''));sel.value='';
  sel.onchange=()=>{const product=types.find(t=>t.id===sel.value);form.elements.title.value=product?.title||'';form.elements.price.value=product?.price||''};
  onForm(form,async f=>{const result=await requestApi('admin/promo-type',{id:sel.value,title:f.get('title'),price:Number(f.get('price'))});await loadCatalog();await onSaved(result.id)});
  root.prepend(section);
}
async function paymentAdmin(root){
  root.textContent='To‘lovlar yuklanmoqda…';
  try{
    const data=await requestApi('admin/payments');
    root.replaceChildren(element('h2','Qo‘lda to‘lovlar'));
    const cardForm=document.createElement('form');
    cardForm.innerHTML='<label for="transferCard">O‘tkazmalarni qabul qiluvchi karta</label><input id="transferCard" name="card" type="text" inputmode="numeric" autocomplete="off" maxlength="19" required placeholder="16 xonali karta raqami"><p role="alert" class="error"></p><button type="submit" class="primary">Kartani saqlash</button><output aria-live="polite"></output>';
    cardForm.elements.card.value=data.card.match(/.{1,4}/g)?.join(' ')||'';
    onForm(cardForm,async f=>{await requestApi('admin/payment-card',{card:f.get('card')});cardForm.querySelector('output').textContent='Karta saqlandi.'});
    root.append(cardForm,element('h3','Tekshirish kutilmoqda'),action('Ro‘yxatni yangilash',()=>paymentAdmin(root)));
    if(!data.pending.length)root.append(element('p','Hozircha tekshiriladigan chek yo‘q.'));
    for(const item of data.pending){
      const box=element('article',undefined,'review-card');
      const link=element('a','Chekni ochish');link.href='/api/admin/receipt/'+item.id;link.target='_blank';link.rel='noopener';
      box.append(element('strong',cash(item.amount)),element('p',(item.email||'Telegram ID '+item.telegram)+' · '+new Date(item.submitted*1000).toLocaleString('uz-UZ')),link);
      const buttons=element('div',undefined,'linebuttons'),notice=element('p','','error');
      for(const [label,decision] of [['Tasdiqlash','approved'],['Rad etish','rejected']]){
        buttons.append(action(label,async()=>{
          Array.from(buttons.children).forEach(b=>b.disabled=true);
          try{await requestApi('admin/payment-review',{id:item.id,decision});await paymentAdmin(root)}
          catch(e){notice.textContent=e.message;Array.from(buttons.children).forEach(b=>b.disabled=false)}
        }));
      }
      box.append(buttons,notice);root.append(box);
    }
  }catch(e){root.textContent=e.message}
}
