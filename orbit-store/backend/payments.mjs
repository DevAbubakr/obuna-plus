async function acceptReceipt(req, path, ctx){
  const {account,first,run,t} = ctx;
  const user=await account();
  check(user,401,'Hisobni to‘ldirish uchun avval kiring.');
  const id=path.split('/').pop();
  const hit=await first('SELECT status FROM topups WHERE id=? AND account=?',id,user.id);
  check(hit,404,'So‘rov topilmadi.');
  if(hit.status!=='draft')return response({status:hit.status});
  const maxSize=750000;
  check(Number(req.headers.get('content-length')||0)<=maxSize,413,'Chek rasmi juda katta.');
  const reader=req.body?.getReader();
  check(reader,400,'Chek rasmini tanlang.');
  const chunks=[];
  let length=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>maxSize){await reader.cancel();throw new ApiError(413,'Chek rasmi juda katta.')}
    chunks.push(value);
  }
  const data=new Uint8Array(length);
  let offset=0;
  for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length}
  const mime=data[0]===255&&data[1]===216&&data[2]===255?'image/jpeg':
    [137,80,78,71,13,10,26,10].every((v,i)=>data[i]===v)?'image/png':null;
  check(mime&&length>=32,400,'JPG yoki PNG rasm yuboring.');
  const digest=hex(await crypto.subtle.digest('SHA-256',data));
  const result=await run("UPDATE OR IGNORE topups SET receipt=?,mime=?,digest=?,submitted=?,status='pending' WHERE id=? AND account=? AND status='draft'",data.buffer,mime,digest,t,id,user.id);
  if(!result.meta.changes){
    const current=await first('SELECT status FROM topups WHERE id=? AND account=?',id,user.id);
    check(current?.status!=='draft',409,'Ushbu chek avval yuborilgan.');
    return response({status:current.status});
  }
  return response({status:'pending'});
}
async function walletApi(path,req,b,ctx){
  const {account,admin,first,rows,run,conf,t,limit}=ctx;
  if(path.startsWith('/wallet/')){
    const user=await account();check(user,401,'Hisobni to‘ldirish uchun avval kiring.');
    if(path==='/wallet/overview' && req.method==='GET'){
      const balance=await first("SELECT COALESCE(sum(amount),0) n FROM topups WHERE account=? AND status='approved'",user.id);
      const items=await rows("SELECT id,amount,status,created FROM topups WHERE account=? ORDER BY created DESC,rowid DESC LIMIT 30",user.id);
      return response({balance:balance.n,items,configured:!!await conf('transfer_card')});
    }
    if(path==='/wallet/start' && req.method==='POST'){
      check(Number.isSafeInteger(b.amount)&&b.amount>=1000&&b.amount<=10000000,400,'1 000 dan 10 000 000 so‘mgacha butun summa kiriting.');
      check(typeof b.id==='string'&&/^[a-f0-9]{32}$/.test(b.id),400,'So‘rov raqami xato.');
      const prior=await first('SELECT id,account,amount,card,status FROM topups WHERE id=?',b.id);
      if(prior){check(prior.account===user.id && prior.amount===b.amount,409,'So‘rov mos kelmadi.');return response({id:prior.id,amount:prior.amount,card:prior.card,status:prior.status})}
      const card=await conf('transfer_card');check(card,409,'Sotuvchi qabul kartasini hali kiritmagan.');
      await limit('transfer:'+user.id,24,3600);
      await run("INSERT INTO topups(id,account,amount,card,created) VALUES(?,?,?,?,?)",b.id,user.id,b.amount,card,t);
      return response({id:b.id,amount:b.amount,card,status:'draft'});
    }
    if(path.startsWith('/wallet/draft/') && req.method==='GET'){
      const item=await first("SELECT id,amount,card,status FROM topups WHERE id=? AND account=?",path.split('/').pop(),user.id);
      check(item,404,'So‘rov topilmadi.');return response(item);
    }
  }
  const bridge=path.startsWith('/bridge/topup');
  if(!bridge && !path.startsWith('/admin/payment') && !path.startsWith('/admin/receipt/'))return null;
  const user=await account();
  const operator=bridge?String(b.uid||''):(user?.telegram||req.headers.get('oai-authenticated-user-id'));
  if(bridge)check(operator && operator!=='0' && operator===await conf('admin'),403,'Admin ruxsati kerak.');
  else check(await admin(user),403,'Admin ruxsati kerak.');
  if(path==='/admin/payments' && req.method==='GET'){
    return response({card:await conf('transfer_card'),pending:await rows("SELECT p.id,p.amount,p.submitted,a.email,a.telegram FROM topups p JOIN accounts a ON a.id=p.account WHERE p.status='pending' ORDER BY p.submitted LIMIT 100")});
  }
  if(path==='/admin/payment-card' && req.method==='POST'){
    const card=String(b.card||'').replace(/[ -]/g,'');
    check(/^\d{16}$/.test(card),400,'O‘tkazma uchun 16 xonali karta raqamini kiriting.');
    await run("INSERT OR REPLACE INTO shop_config VALUES('transfer_card',?)",card);
    return response({ok:true});
  }
  if(path.startsWith('/admin/receipt/') && req.method==='GET'){
    const item=await first('SELECT mime,receipt FROM topups WHERE id=? AND receipt IS NOT NULL',path.split('/').pop());
    check(item,404,'Chek topilmadi.');
    return new Response(new Uint8Array(item.receipt),{headers:{'Content-Type':item.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }
  if(path==='/bridge/topup-queue' && req.method==='POST'){
    return response(await rows("SELECT id,amount FROM topups WHERE status='pending' AND notified IS NULL ORDER BY submitted LIMIT 5"));
  }
  if(path==='/bridge/topup-notified' && req.method==='POST'){
    await run("UPDATE topups SET notified=? WHERE id=? AND status='pending'",t,b.id);
    return response({ok:true});
  }
  if((path==='/admin/payment-review'||path==='/bridge/topup-review') && req.method==='POST'){
    check(['approved','rejected'].includes(b.decision),400,'Qaror xato.');
    const changed=await run("UPDATE topups SET status=?,reviewed=?,reviewer=? WHERE id=? AND status='pending'",b.decision,t,operator,b.id);
    const item=await first('SELECT status,amount FROM topups WHERE id=?',b.id);
    check(item,404,'So‘rov topilmadi.');
    check(item.status===b.decision,409,'Bu chek bo‘yicha boshqa qaror allaqachon saqlangan.');
    return response({status:item.status,changed:changed.meta.changes===1});
  }
  return null;
}
