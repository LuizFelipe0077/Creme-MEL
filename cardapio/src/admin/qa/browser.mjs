// Run from cardapio after npm run build. Uses a private test store and ephemeral account.
import { chromium, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { randomBytes } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import {createServer} from 'node:net'
import { PDFDocument } from 'pdf-lib'
import {PNG} from 'pngjs'
import jsQR from 'jsqr'
import {build,preview} from 'vite'
import {localEnv} from '../../../server/local-db.mjs'
import {activeFixture} from '../../../server/tests/active-fixture.mjs'
import {saveUser} from '../../../server/auth.mjs'
import { verifyHomeContent } from './home-content.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..')
const home = process.argv.includes('--home')
const temp=await mkdtemp(join(tmpdir(),'creme-admin-qa-')),folder=join(root,'docs','visual',home?'home3':'admin')
async function allocatePort(){const socket=createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));return port}
const port=process.env.CREME_ADMIN_QA_PORT||String(await allocatePort()),url='http://127.0.0.1:'+port,password=randomBytes(28).toString('base64url')
const env=localEnv(temp);await activeFixture(env.DB);await saveUser(env.DB,{username:'homologacao'},null,{username:'qa-admin',password,role:'owner'});env.close()
await mkdir(folder,{recursive:true})
const apiPort=String(await allocatePort()),apiOrigin='http://127.0.0.1:'+apiPort
const service=spawn(process.execPath,['server/local.mjs'],{cwd:root,env:{...process.env,CREME_DATA_DIR:temp,CREME_PORT:apiPort},stdio:['ignore','pipe','pipe'],windowsHide:true})
let browser,site
try{
  let online=false
  for(let i=0;i<60;i++){if(service.exitCode!==null)throw Error('Falha ao iniciar API de homologação.');try{if((await fetch(apiOrigin+'/api/health')).ok){online=true;break}}catch{}await new Promise(r=>setTimeout(r,200))}
  if(!online)throw Error('A API não iniciou.')
  const outDir=join(temp,'dist')
  await build({root,logLevel:'error',build:{outDir,emptyOutDir:false}})
  site=await preview({root,logLevel:'error',build:{outDir},preview:{port:Number(port),strictPort:true,host:'127.0.0.1',proxy:{'/api':{target:apiOrigin,changeOrigin:false}}}})
  browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true})
  const context=await browser.newContext({viewport:{width:1440,height:960},locale:'pt-BR',reducedMotion:'reduce'})
  const page=await context.newPage()
  const errors=[],accessibility=[];page.on('pageerror',err=>errors.push(err.message))
  const button=(s)=>page.getByRole('button',{name:s,exact:true}),heading=(s)=>page.getByRole('heading',{name:s,exact:true})
  const confirm=(name='Confirmar')=>page.locator('.adm-confirm').getByRole('button',{name,exact:true}).click()
  const capture=async name=>{
    await page.evaluate(()=>document.fonts.ready)
    await page.screenshot({path:join(folder,name+'.png')})
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()
    for(const violation of result.violations)accessibility.push({screen:name,id:violation.id,selectors:violation.nodes.slice(0,3).map(n=>n.target)})
  }
  async function visit(path){await page.goto(url+'/admin'+(path?'/'+path:''))}
  if (home) {
    await verifyHomeContent({page,url,password,root,capture})
    expect(errors).toEqual([])
    expect(accessibility).toEqual([])
    console.log('PASS · gestão de banners, três prévias, destino, uploads, visibilidade, ordem, exclusão, curadoria, persistência, permissões e acessibilidade.')
  } else {
  await visit('')
  await expect(heading('Acesso à administração')).toBeVisible({timeout:15000});await capture('01-login')
  await page.getByLabel('Usuário',{exact:true}).fill('qa-admin');await page.getByLabel('Senha',{exact:true}).fill(password);await button('Entrar').click()
  await expect(heading('Pedidos de hoje')).toBeVisible()
  await visit('produtos');await expect(page.getByRole('row').filter({hasText:'Açaí Tropical'})).toBeVisible();await capture('02-produtos')
  await button('Novo produto').click();await page.getByLabel('Nome do produto').fill('Produto de homologação')
  await page.getByLabel('Preço (R$) 1',{exact:true}).fill('12,50')
  await page.locator('input[type=file]').first().setInputFiles(join(root,'public','images','kitkat-sm.webp'))
  await button('Aplicar imagem').click();await confirm('Confirmar envio');await expect(button('Aplicar imagem')).toHaveCount(0)
  await button('Salvar produto').click();await confirm();await expect(page.getByRole('dialog')).toHaveCount(0)
  const catalog=await (await page.request.get(url+'/api/catalog')).json(),product=catalog.products.find(p=>p.name==='Produto de homologação')
  expect(product.variants[0].cents).toBe(1250);expect(product.imageUrl).toContain('/api/media/')
  await visit('mesas');await button('Cadastrar mesas').click();await page.getByLabel('Número da mesa').fill('12');await button('Cadastrar').click();await confirm();
  await expect(page.getByRole('dialog')).toHaveCount(0);await button('QR Code').click()
  await expect(page.getByRole('img',{name:'Arte do QR Code para Mesa 12'})).toBeVisible();await capture('03-qr')
  const table=await (await page.request.get(url+'/api/admin/tables')).json().then(x=>x.tables[0])
  let waiting=page.waitForEvent('download');await button('PNG').click();const png=PNG.sync.read(await readFile(await (await waiting).path()))
  const decoded=jsQR(new Uint8ClampedArray(png.data),png.width,png.height);expect(decoded?.data).toBe(url+'/mesa/'+table.token)
  waiting=page.waitForEvent('download');await button('PDF').click();expect((await PDFDocument.load(await readFile(await (await waiting).path()))).getPageCount()).toBe(1)
  await button('Fechar').click()
  await page.request.post(url+'/api/guest-session')
  const accepted=await page.request.post(url+'/api/orders',{data:{tableToken:table.token,idempotencyKey:randomBytes(15).toString('hex'),lines:[{productId:product.id,variant:'Unidade',expectedUnitCents:1250,quantity:2,choices:{},note:'Pedido de homologação'}]}})
  expect(accepted.ok()).toBe(true)
  await visit('pedidos');await button('Ver pedido').click();await button('Finalizar pedido').click();await expect(page.getByText('Finalizado',{exact:true}).last()).toBeVisible()
  await capture('04-pedido')
  await visit('');await expect(page.locator('.adm-bars')).toContainText('Produto de homologação');await capture('05-visao-geral')
  await visit('impressoras');await button('Testar conexão').click();await button('Enviar à fila').click();await expect(page.getByRole('cell',{name:'Teste de conexão',exact:true})).toBeVisible();await capture('06-impressao')
  await visit('');await expect(heading('Pedidos de hoje')).toBeVisible();await capture('07-visao-geral')
  await page.setViewportSize({width:375,height:812});await visit('pedidos');await expect(button('Ver pedido')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture('08-pedidos-mobile')
  await button('Abrir navegação').click();await page.getByRole('link',{name:'Configurações',exact:true}).click();await button('Segurança').click();await expect(page.getByText('qa-admin',{exact:true}).last()).toBeVisible();await capture('09-seguranca-mobile')
  await button('Sair da administração').click();await expect(heading('Acesso à administração')).toBeVisible()
  expect(errors).toEqual([]);expect(accessibility).toEqual([]);console.log('Administração homologada. Login, cadastro com upload, QR decodificado, PDF, pedido, impressão, indicadores diários, mobile e auditoria axe aprovados.')
  }
}catch(err){
  throw Error(String(err?.stack||err).replaceAll(password,'[credencial de teste omitida]'))
}finally{
  await browser?.close()
  if(site)await new Promise(resolve=>site.httpServer.close(resolve))
  if(service.exitCode===null){const gone=once(service,'exit');service.kill();await gone}
  const expected=resolve(tmpdir());if(dirname(resolve(temp))===expected && temp.startsWith(join(expected,'creme-admin-qa-')))await rm(temp,{force:true,recursive:true,maxRetries:4,retryDelay:100})
}

