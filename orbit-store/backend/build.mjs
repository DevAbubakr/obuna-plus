import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const assets={};
for(const [file,type] of Object.entries({'index.html':'text/html','theme.js':'text/javascript','assets/obuna-plus.svg':'image/svg+xml','style.css':'text/css','app.js':'text/javascript','account.js':'text/javascript','wallet.js':'text/javascript','catalog.json':'application/json','assets/star.webp':'image/webp','assets/gem.webp':'image/webp'})){
  assets['/'+file]={type,data:readFileSync('dist/'+file).toString('base64')};
}
mkdirSync('dist/server',{recursive:true});
writeFileSync('dist/server/index.js','const assets='+JSON.stringify(assets)+';\n'+readFileSync('backend/payments.mjs','utf8')+'\n'+readFileSync('backend/worker.mjs','utf8'));
