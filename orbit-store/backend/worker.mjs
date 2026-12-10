const enc = new TextEncoder();
const now = () => Math.floor(Date.now()/1000);
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const rand = (size=24) => hex(crypto.getRandomValues(new Uint8Array(size)));
const hash = async value => hex(await crypto.subtle.digest('SHA-256',enc.encode(value)));
const eq = (a,b) => {
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length) return false;
  let diff=0;
  for(let i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
};
class ApiError extends Error {
  constructor(status,message){super(message);this.status=status}
}
function check(ok,status,msg){if(!ok) throw new ApiError(status,msg)}
function response(data,status=200,cookie){
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(cookie)headers['Set-Cookie']=cookie;
  return new Response(JSON.stringify(data),{status,headers});
}
function cookie(name,value,age,request){
  return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(new URL(request.url).protocol==='https:'?'; Secure':'');
}
function cookies(req){
  return Object.fromEntries((req.headers.get('Cookie')||'').split(';').map(s=>s.trim().split('=')));
}
async function derive(pass,salt){
  const key=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:enc.encode(salt)},key,256));
}
function codeValue(v){return typeof v==='string' && v.length>=1 && v.length<=160 && !/[\x00-\x1f\x7f]/.test(v)}
async function api(req,env,path){
  const db=env.DB, t=now(), jar=cookies(req);
  const sql=(q,...v)=>db.prepare(q).bind(...v);
  const first=(q,...v)=>sql(q,...v).first();
  const rows=async(q,...v)=>(await sql(q,...v).all()).results;
  const run=(q,...v)=>sql(q,...v).run();
  const conf=async key=>(await first('SELECT value FROM shop_config WHERE name=?',key))?.value||'';
  async function limit(key,max,span){
    const row=await first('INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING hits',key,t+span,t,t);
    check(row.hits<=max,429,'Urinishlar ko‘payib ketdi. Keyinroq qayta urinib ko‘ring.');
  }
  const account=async()=>jar.orbit_session?first('SELECT a.id,a.email,a.telegram FROM sessions s JOIN accounts a ON a.id=s.account WHERE s.token=? AND s.expires>?',await hash(jar.orbit_session),t):null;
  const admin=async a=>!!((env.OWNER_EMAIL && req.headers.get('oai-authenticated-user-id') && req.headers.get('oai-authenticated-user-email')?.toLowerCase()===env.OWNER_EMAIL.toLowerCase()) || (a?.telegram && a.telegram===await conf('admin')));
  async function login(id){
    const token=rand();
    await db.batch([sql('DELETE FROM sessions WHERE expires<=? OR token=?',t,await hash(jar.orbit_session||'')),sql('INSERT INTO sessions VALUES(?,?,?)',await hash(token),id,t+604800)]);
    return response({ok:true},200,cookie('orbit_session',token,604800,req));
  }
  const ctx={account,admin,first,rows,run,conf,t,limit};
  const rawCatalog=()=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(assets['/catalog.json'].data),v=>v.charCodeAt(0))));
  async function catalog(){
    const products=rawCatalog();
    const types=new Map(products.filter(p=>p.kind==='promo').map(p=>[p.id,{...p,title:'Obuna Plus promokodi'}]));
    for(const row of await rows('SELECT id,title,price FROM promo_types ORDER BY rowid'))types.set(row.id,{...row,kind:'promo',quantity:1});
    const counts=new Map((await rows('SELECT sku,count(*) n FROM stock GROUP BY sku')).map(r=>[r.sku,r.n]));
    return [...products.filter(p=>p.kind!=='promo'),...Array.from(types.values(),p=>({...p,stock:counts.get(p.id)||0}))];
  }
  const post=req.method==='POST';
  let b={};
  if(post){
    if(!path.startsWith('/bridge/')){
      check(req.headers.get('Origin')===new URL(req.url).origin,403,'Sahifani yangilang.');
    }else check(env.BRIDGE_KEY && eq(req.headers.get('Authorization'),'Bearer '+env.BRIDGE_KEY),403,'Ruxsat yo‘q.');
    if(path.startsWith('/wallet/receipt/'))return acceptReceipt(req,path,ctx);
    check(req.headers.get('content-type')?.includes('application/json'),415,'JSON talab qilinadi.');
    const body=await req.text();check(body.length<=48000,413,'Ma’lumot juda katta.');
    try{b=JSON.parse(body)}catch{throw new ApiError(400,'So‘rov xato.')}
    check(b && typeof b==='object' && !Array.isArray(b),400,'So‘rov xato.');
  }
  if(path.startsWith('/wallet/')||path.startsWith('/admin/payment')||path.startsWith('/admin/receipt/')||path.startsWith('/bridge/topup')){
    const result=await walletApi(path,req,b,ctx);if(result)return result;
  }
  if((path==='/catalog' && req.method==='GET')||(path==='/bridge/catalog' && post))return response(await catalog());
  if(path==='/me' && req.method==='GET'){
    const a=await account();
    return response({user:a?{email:a.email,telegram:a.telegram}:null,admin:await admin(a),bot:await conf('bot'),
      stock:(await first('SELECT count(*) n FROM stock')).n});
  }
  if(post && ['/register','/login'].includes(path)){
    const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
    check(email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && typeof b.password==='string' && b.password.length>=8 && b.password.length<=128,400,'Email va 8–128 belgili parol kiriting.');
    await limit('auth:'+await hash((req.headers.get('cf-connecting-ip')||'local')+'|'+path),40,600);
    await limit('mail:'+await hash(email),15,600);
    if(path==='/register'){
      const salt=rand(16),id=rand();
      const result=await run('INSERT OR IGNORE INTO accounts(id,email,password,salt) VALUES(?,?,?,?)',id,email,await derive(b.password,salt),salt);
      check(result.meta.changes,409,'Bu email bilan kirish menyusidan foydalaning.');
      return login(id);
    }
    const a=await first('SELECT * FROM accounts WHERE email=?',email);
    const candidate=await derive(b.password,a?.salt||'orbit-fallback-salt');
    check(a && eq(a.password,candidate),401,'Email yoki parol xato.');
    return login(a.id);
  }
  if(post && path==='/logout'){
    await run('DELETE FROM sessions WHERE token=?',await hash(jar.orbit_session||''));
    return response({ok:true},200,cookie('orbit_session','',0,req));
  }
  if(post && path==='/telegram/start'){
    const bot=await conf('bot');check(bot,503,'Telegram boti hali ulanmagan. Hozir email orqali kirishingiz mumkin.');
    await limit('tg:'+(req.headers.get('cf-connecting-ip')||'local'),30,600);
    const id=rand(16),browser=rand();
    await db.batch([sql('DELETE FROM challenges WHERE expires<=? OR browser=?',t,await hash(jar.orbit_login||'')),sql('INSERT INTO challenges(id,browser,pin,expires) VALUES(?,?,?,?)',id,await hash(browser),'',t+300)]);
    return response({url:'https://t.me/'+bot+'?start=login_'+id},200,cookie('orbit_login',browser,300,req));
  }
  if(post && path==='/telegram/finish'){
    const browser=await hash(jar.orbit_login||'');
    const ch=await first("UPDATE challenges SET attempts=attempts+1 WHERE browser=? AND state='approved' AND expires>? AND attempts<6 RETURNING *",browser,t);
    check(ch && eq(ch.pin,await hash(String(b.pin))),400,'Kod xato yoki so‘rov muddati tugagan.');
    const taken=await run("UPDATE challenges SET state='used' WHERE id=? AND state='approved'",ch.id);
    check(taken.meta.changes===1,409,'Bu kirish so‘rovi ishlatilgan.');
    await run('INSERT OR IGNORE INTO accounts(id,telegram) VALUES(?,?)',rand(),ch.telegram);
    return login((await first('SELECT id FROM accounts WHERE telegram=?',ch.telegram)).id);
  }
  if(post && path==='/intent'){
    const bot=await conf('bot');check(bot,503,'Telegram boti hali ulanmagan.');
    const sku=String(b.sku),recipient=String(b.recipient||'');
    const product=(await catalog()).find(p=>p.id===sku);
    const custom=/^stars_([1-9]\d{1,4})$/.exec(sku);
    check(product||(custom&&+custom[1]>=50&&+custom[1]<=35000),400,'Paket xato.');
    check(product?.kind==='promo'||/^@?[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/.test(recipient),400,'Username xato.');
    if(product?.kind==='promo')check(product.stock>0,409,'Promokodlar tugagan.');
    const token=rand(16),a=await account();
    await limit('intent:'+(req.headers.get('cf-connecting-ip')||'local'),60,600);
    await db.batch([sql('DELETE FROM intents WHERE expires<=? AND buyer IS NULL',t),sql('INSERT INTO intents(token,account,sku,recipient,expires) VALUES(?,?,?,?,?)',token,a?.id??null,sku,recipient,t+600)]);
    return response({url:'https://t.me/'+bot+'?start=buy_'+token});
  }
  if(req.method==='GET' && path==='/purchases'){
    const a=await account();check(a,401,'Avval hisobga kiring.');
    return response(await rows('SELECT order_id,code,sku,sold_at FROM sold WHERE account=? OR buyer=? ORDER BY sold_at DESC LIMIT 100',a.id,a.telegram||''));
  }
  if(path.startsWith('/admin/')){
    check(await admin(await account()),403,'Bu bo‘lim sotuvchiga tegishli.');
    if(path==='/admin/promo-type' && post){
      const title=String(b.title||'').trim(),id=b.id||'promo_'+rand(6);
      check(title.length>0&&title.length<=48&&!/[\x00-\x1f]/.test(title)&&Number.isSafeInteger(b.price)&&b.price>0&&b.price<=1000000,400,'Nom va musbat Stars narxini kiriting.');
      const types=(await catalog()).filter(p=>p.kind==='promo');
      check(!b.id||types.some(p=>p.id===id),404,'Promokod turi topilmadi.');
      check(!types.some(p=>p.id!==id&&p.title.toLowerCase()===title.toLowerCase()),409,'Bu nom avval kiritilgan.');
      await run('INSERT INTO promo_types VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,price=excluded.price',id,title,b.price);
      return response({id});
    }
    if(path==='/admin/stock' && req.method==='GET'){
      return response({available:(await first('SELECT count(*) n FROM stock')).n,sold:(await first('SELECT count(*) n FROM sold')).n,
        types:(await catalog()).filter(p=>p.kind==='promo'), recent:await rows('SELECT order_id,buyer,sku,sold_at FROM sold ORDER BY sold_at DESC LIMIT 20')});
    }
    if(path==='/admin/import' && post){
      const codes=b.codes,sku=b.sku||'promo1';
      check((await catalog()).some(p=>p.kind==='promo'&&p.id===sku),400,'Promokod turini tanlang.');
      check(Array.isArray(codes)&&codes.length>=1&&codes.length<=100&&codes.every(codeValue),400,'1–100 ta kod kiriting. Har bir kod 160 belgigacha bo‘lishi mumkin.');
      const unique=[...new Set(codes.map(x=>x.trim()))];check(unique.every(codeValue),400,'Bo‘sh kod kiritilgan.');
      const result=await db.batch(unique.map(code=>sql('INSERT OR IGNORE INTO stock(code,sku) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM sold WHERE code=?)',code,sku,code)));
      return response({added:result.reduce((n,r)=>n+r.meta.changes,0)});
    }
    if(path==='/admin/export' && req.method==='GET'){
      return new Response(JSON.stringify(await rows('SELECT order_id,sku,code,buyer,sold_at FROM sold ORDER BY sold_at,order_id'),null,2),{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="sold-promocodes.json"','Cache-Control':'no-store'}});
    }
  }
  if(post && path.startsWith('/bridge/')){
    const uid=String(b.uid||''),id=String(b.id||''),sku=String(b.sku||'promo1');
    if(path==='/bridge/config'){
      check(/^[A-Za-z0-9_]{5,32}$/.test(b.bot)&&/^\d+$/.test(String(b.admin)),400,'Bot sozlamasi xato.');
      await db.batch(['bot','admin'].map(k=>sql('INSERT OR REPLACE INTO shop_config VALUES(?,?)',k,String(b[k]))));
      return response({ok:true});
    }
    check(/^\d{1,20}$/.test(uid),400,'Telegram ID xato.');
    if(path==='/bridge/claim'){
      const ch=await first("UPDATE challenges SET telegram=? WHERE id=? AND expires>? AND state='pending' AND (telegram IS NULL OR telegram=?) RETURNING id",uid,id,t,uid);
      check(ch,410,'Kirish so‘rovi eskirgan.');return response({ok:true});
    }
    if(path==='/bridge/confirm'){
      const pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
      const state=b.approve===true?'approved':'denied';
      const result=await run("UPDATE challenges SET state=?,pin=? WHERE id=? AND telegram=? AND state='pending' AND expires>?",state,await hash(pin),id,uid,t);
      check(result.meta.changes===1,410,'So‘rov ishlatilgan yoki muddati tugagan.');
      return response({pin:state==='approved'?pin:null});
    }
    if(path==='/bridge/intent'){
      const intent=await first('UPDATE intents SET buyer=? WHERE token=? AND expires>? AND (buyer IS NULL OR buyer=?) RETURNING sku,recipient,account',uid,id,t,uid);
      check(intent,410,'Buyurtma havolasi eskirgan.');return response(intent);
    }
    if(path==='/bridge/reserve'){
      await db.batch([sql('DELETE FROM reservations WHERE expires<=?',t),sql('INSERT OR IGNORE INTO reservations(order_id,buyer,expires,sku) SELECT ?,?,?,? WHERE (SELECT count(*) FROM stock WHERE sku=?)>(SELECT count(*) FROM reservations WHERE sku=?)',id,uid,t+900,sku,sku,sku)]);
      return response({ok:!!(await first('SELECT 1 FROM reservations WHERE order_id=? AND buyer=? AND sku=?',id,uid,sku))});
    }
    if(path==='/bridge/deliver'){
      check(typeof b.charge==='string' && b.charge.length>0,400,'To‘lov ID kerak.');
      await db.batch([
        sql('INSERT OR IGNORE INTO sold(order_id,code,buyer,account,charge,sold_at,sku) SELECT ?,code,?,?,?,?,sku FROM stock WHERE sku=? ORDER BY seq LIMIT 1',id,uid,b.account||null,b.charge,t,sku),
        sql('DELETE FROM stock WHERE code=(SELECT code FROM sold WHERE order_id=? AND charge=? AND buyer=?)',id,b.charge,uid),
        sql('DELETE FROM reservations WHERE order_id=? AND buyer=?',id,uid)
      ]);
      const sale=await first('SELECT code FROM sold WHERE order_id=? AND charge=? AND buyer=? AND sku=?',id,b.charge,uid,sku);
      check(sale,409,'To‘langan buyurtma uchun kod mavjud emas.');return response(sale);
    }
  }
  throw new ApiError(404,'Bo‘lim topilmadi.');
}
export default {async fetch(req,env){
  const path=new URL(req.url).pathname;
  try{
    if(path.startsWith('/api/'))return await api(req,env,path.slice(4));
    const resource=assets[path==='/'?'/index.html':path];
    if(!resource)return new Response('Topilmadi',{status:404});
    return new Response(Uint8Array.from(atob(resource.data),s=>s.charCodeAt(0)),{headers:{'Content-Type':resource.type+(resource.type.startsWith('text/')?'; charset=utf-8':''),'X-Content-Type-Options':'nosniff'}});
  }catch(err){
    if(!err.status)console.error('Obuna Plus API:',err.name, String(err.message).slice(0,160));
    return response({error:err.status?err.message:'Xizmat vaqtincha band. Qayta urinib ko‘ring.'},err.status||500);
  }
}};
