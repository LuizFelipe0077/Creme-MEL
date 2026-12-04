import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { encode } from 'fast-png'
import { handle } from '../api.mjs'
import { saveUser } from '../auth.mjs'
import { activeFixture } from './active-fixture.mjs'
import { localEnv } from '../local-db.mjs'
import { one } from '../common.mjs'
import { defaultBanners } from '../home.mjs'

test('Home 3.0 no banco e na API', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-home-'))
  let env = localEnv(dir)
  await activeFixture(env.DB)
  t.after(async () => { env.close(); await rm(dir, {recursive: true, force: true}) })

  let owner = '', operator = ''
  async function api(method, path, data, { cookie = owner, headers = {} } = {}) {
    const init = { method, headers: {origin: 'http://localhost', cookie, ...headers} }
    if (data instanceof FormData) init.body = data
    else if (data !== undefined) {
      init.headers['content-type']='application/json'
      init.body=JSON.stringify(data)
    }
    const response=await handle(new Request('http://localhost/api/'+path,init),env)
    const payload=response.headers.get('content-type')?.includes('json') ? await response.json() : null
    return { status:response.status, payload, headers:response.headers, tag:response.headers.get('etag') }
  }
  const get=(path,opts)=>api('GET',path,undefined,opts)
  const patch=(path,data,tag)=>api('PATCH',path,data,{headers:tag?{'if-match':tag}:{}})
  async function signIn(role) {
    const username='teste-'+role,password=crypto.randomUUID()
    await saveUser(env.DB,'Teste',null,{username,password,role})
    const login=await api('POST','admin/login',{username,password})
    assert.equal(login.status,200)
    return login.headers.get('set-cookie').split(';')[0]
  }
  owner=await signIn('owner')
  operator=await signIn('operator')
  const bannersPath='admin/banners', featuredPath='admin/featured'
  const initial=await get('catalog')
  const originals=initial.payload.products
  let expectedBanners, artwork
  await t.test('permissões, três campanhas, produtos e ordem inicial', async()=>{
    assert.deepEqual(initial.payload.banners,defaultBanners)
    assert.equal(new Set(defaultBanners.map(b=>b.productId)).size,3)
    for(const b of defaultBanners) assert.ok(originals.some(p=>p.id===b.productId&&p.available))
    assert.deepEqual((await get(bannersPath)).payload,{banners:defaultBanners})
    for (const path of [bannersPath, featuredPath]) {
      const empty=path===bannersPath?{banners:[]}:{ids:[]}
      for (const [who,status] of [['',401],[operator,403]]) {
        assert.equal((await get(path,{cookie:who})).status,status)
        assert.equal((await api('PATCH',path,empty,{cookie:who})).status,status)
      }
    }
  })
  await t.test('upload confere nome, MIME e formato real antes de guardar', async()=>{
    const raw=encode({width:2,height:2,channels:4,data:new Uint8Array(16).fill(180)})
    async function send(fileName,mime) {
      const form=new FormData()
      form.set('file',new Blob([raw],{type:mime}),fileName)
      return api('POST','admin/uploads',form)
    }
    assert.equal((await send('foto.png','image/jpeg')).status,415)
    assert.equal((await send('foto.jpg','image/png')).status,415)
    assert.equal((await send('foto.html','image/png')).status,415)
    const result=await send('foto.PNG','image/png')
    assert.equal(result.status,201)
    artwork=result.payload.url
  })
  await t.test('reordenação publicada, campos opcionais, revisões e gravação idempotente',async()=>{
    const before=await get(bannersPath)
    const newBanner={...defaultBanners[1],id:'home-promocao',title:'',description:'',button:'',name:'',eyebrow:'',image:artwork,mobileImage:'',positionX:25,positionY:85,fit:'cover'}
    expectedBanners=[newBanner,defaultBanners[2],{...defaultBanners[0],active:false},defaultBanners[1]]
    const next=await patch(bannersPath,{banners:expectedBanners},before.tag)
    assert.equal(next.status,200,JSON.stringify(next.payload))
    assert.deepEqual(next.payload.banners,expectedBanners)
    assert.notEqual(next.tag,before.tag)
    const after=await get('catalog',{headers:{'if-none-match':initial.tag}})
    assert.equal(after.status,200)
    assert.deepEqual(after.payload.banners,expectedBanners.filter(b=>b.active))
    assert.deepEqual(after.payload.categories,initial.payload.categories)
    assert.deepEqual(after.payload.products,originals)
    assert.equal((await patch(bannersPath,{banners:defaultBanners},before.tag)).status,409)
    assert.equal((await patch(bannersPath,{banners:expectedBanners},before.tag)).status,200)
    assert.equal((await get('catalog',{headers:{'if-none-match':after.tag}})).status,304)
    assert.equal((await one(env.DB,"SELECT count(*) AS n FROM audit_logs WHERE action='home.banners.update'")).n,1)
    assert.equal((await patch('admin/settings',{about:'Sorveteria local'})).status,200)
    assert.deepEqual((await get(bannersPath)).payload.banners,expectedBanners)
  })
  await t.test('validação atômica de destino, mídia, identificadores e texto',async()=>{
    const draft=expectedBanners[0],tag=(await get(bannersPath)).tag
    const frame={layout:'inset',fit:'contain',x:0,y:0,zoom:100}
    for(const fields of [
      {productId:'produto-inexistente'}, {image:'/api/media/'+crypto.randomUUID()},
      {image:'/images/definitivamente-ausente.webp'}, {image:'https://outro.example/teste.png'},
      {image:''}, {title:'<b>Promoção</b>'}, {positionX:101}, {fit:'stretch'}, {productId:'https://outro.example'},
      {frames:{mobile:{...frame,zoom:251}}}, {frames:{tablet:{...frame,x:-51}}},
      {frames:{desktop:{...frame,fit:'stretch'}}}, {frames:{watch:frame}}
    ]) {
      const response=await patch(bannersPath,{banners:[{...draft,...fields}]},tag)
      assert.equal(response.status,422,JSON.stringify({fields,response}))
    }
    assert.equal((await patch(bannersPath,{banners:[draft,draft]})).status,422)
    assert.deepEqual((await get(bannersPath)).payload.banners,expectedBanners)
  })
  await t.test('salva zoom de 122% e explica erros de enquadramento', async () => {
    const before = await get(bannersPath)
    const banners = structuredClone(before.payload.banners)
    const frame = { layout: 'editorial', fit: 'contain', x: 0, y: 0, zoom: 122 }
    banners[0].frames = { desktop: frame }
    const saved = await patch(bannersPath, { banners }, before.tag)
    assert.equal(saved.status, 200)
    assert.deepEqual((await get(bannersPath)).payload.banners[0].frames.desktop, frame)

    const invalid = structuredClone(banners)
    invalid[0].frames.desktop.zoom = 251
    const response = await patch(bannersPath, { banners: invalid }, saved.tag)
    assert.equal(response.status, 422)
    assert.deepEqual(response.payload, {
      error: 'Banner 1 · Enquadramento · Desktop · Zoom da imagem. Use um zoom de 50% a 250%.',
      code: 'VALIDATION',
      fields: ['banners.0.frames.desktop.zoom'],
    })
    assert.deepEqual((await get(bannersPath)).payload.banners, banners)
    assert.equal((await patch(bannersPath, before.payload, saved.tag)).status, 200)
  })
  await t.test('dois editores simultâneos preservam o conteúdo da gravação vencedora',async()=>{
    const tag=(await get(bannersPath)).tag
    const candidates=['Primeira versão','Outra versão'].map(name=>expectedBanners.map((b,i)=>i===0?{...b,name}:b))
    const changes=await Promise.all(candidates.map(banners=>patch(bannersPath,{banners},tag)))
    assert.deepEqual(changes.map(r=>r.status).sort(),[200,409])
    expectedBanners=candidates[changes.findIndex(r=>r.status===200)]
    assert.deepEqual((await get(bannersPath)).payload.banners,expectedBanners)
  })
  await t.test('destaques ordenam referências sem modificar produtos, preços e categorias',async()=>{
    const initialIds=originals.filter(p=>p.featured>0).sort((a,b)=>a.featured-b.featured).map(p=>p.id)
    const prev=await get(featuredPath)
    assert.deepEqual(prev.payload.ids,initialIds)
    const ids=[originals.at(-1).id, originals[0].id]
    assert.equal((await patch(featuredPath,{ids:['produto-ausente']})).status,422)
    assert.equal((await patch(featuredPath,{ids:[ids[0],ids[0]]})).status,422)
    const saved=await patch(featuredPath,{ids},prev.tag)
    assert.equal(saved.status,200)
    assert.deepEqual((await get(featuredPath)).payload,{ids})
    const latest=await get('catalog')
    assert.deepEqual(latest.payload.products.filter(p=>p.featured>0).sort((a,b)=>a.featured-b.featured).map(p=>p.id),ids)
    const contents=rows=>rows.map(({updatedAt,featured,...product})=>product)
    assert.deepEqual(contents(latest.payload.products),contents(originals))
    assert.deepEqual(latest.payload.categories,initial.payload.categories)
    assert.equal((await patch(featuredPath,{ids:[]},prev.tag)).status,409)
    assert.equal((await patch(featuredPath,{ids:[]},saved.tag)).status,200)
    assert.deepEqual((await get(featuredPath)).payload,{ids:[]})
    assert.equal((await get('catalog')).payload.products.length,originals.length)
  })
  await t.test('modo consulta, produto indisponível, arquivo compartilhado e persistência',async()=>{
    assert.equal((await patch('admin/settings/table-ordering',{enabled:false})).status,200)
    assert.deepEqual((await get('catalog')).payload.banners,expectedBanners.filter(b=>b.active))
    const target=expectedBanners[0].productId
    assert.equal((await patch('admin/products/'+target,{imageUrl:artwork,available:false})).status,200)
    assert.ok(!(await get('catalog')).payload.banners.some(b=>b.productId===target))
    assert.deepEqual((await get(bannersPath)).payload.banners,expectedBanners)
    assert.equal((await api('DELETE','admin/products/'+target)).payload.archived,true)
    env.close()
    env=localEnv(dir)
    assert.deepEqual((await get(bannersPath)).payload.banners,expectedBanners)
    assert.deepEqual((await get(featuredPath)).payload.ids,[])
    assert.equal((await patch(bannersPath,{banners:[]})).status,200)
    env.close()
    env=localEnv(dir)
    assert.deepEqual((await get(bannersPath)).payload.banners,[])
    assert.deepEqual((await get('catalog')).payload.banners,[])
    assert.equal((await get(artwork.slice('/api/'.length))).status,200)
    const storedProduct=(await get('admin/products')).payload.products.find(p=>p.id===target)
    assert.equal(storedProduct.imageUrl,artwork)
    assert.equal(storedProduct.status,'archived')
  })
  await t.test('publica e remove a imagem dos destaques sem alterar os produtos selecionados', async () => {
    const before = await get(featuredPath)
    const imageFrame = { fit: 'cover', x: 12, y: -8, zoom: 120 }
    const appearance = { imageUrl: artwork, imageFrame }
    const payload = { ...before.payload, appearance }
    const missing = '/api/media/' + crypto.randomUUID()
    assert.equal((await patch(featuredPath, { ...payload, appearance: { imageUrl: missing, imageFrame } })).status, 422)
    const saved = await patch(featuredPath, payload, before.tag)
    assert.equal(saved.status, 200)
    assert.deepEqual((await get('catalog')).payload.featuredAppearance, appearance)
    assert.equal((await patch(featuredPath, { ...payload, appearance: { ...appearance, imageFrame: null } }, before.tag)).status, 409)
    assert.deepEqual((await patch(featuredPath, { ids: before.payload.ids })).payload, payload)
    env.close()
    env = localEnv(dir)
    assert.deepEqual((await get(featuredPath)).payload, payload)
    assert.equal((await patch(featuredPath, { ...payload, appearance: { imageUrl: '', imageFrame } }, saved.tag)).status, 200)
    assert.deepEqual((await get('catalog')).payload.featuredAppearance, { imageUrl: '', imageFrame: null })
  })
})
