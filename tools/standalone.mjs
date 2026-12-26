import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { extname, dirname, join } from 'node:path'

// A portable copy of the exact production build, for file:// use or sharing.
const mime={
  '.woff2':'font/woff2', '.woff':'font/woff', '.webp':'image/webp',
  '.png':'image/png', '.glb':'model/gltf-binary', '.svg':'image/svg+xml'
}
const url=src=>'data:'+mime[extname(src)]+';base64,'+read('dist/'+src).toString('base64')
const text=path=>read(path,'utf8')
const credits=['node_modules/three/LICENSE','node_modules/@fontsource/montserrat/LICENSE',
  'node_modules/@fontsource/lilita-one/LICENSE','dist/models/credits.txt']
  .map(file=>text(file)).join('\n\n')
write('dist/credits.txt',credits)
let html=text('dist/index.html')
  .replace('<link rel="icon" type="image/svg+xml" href="./art/icon.svg">',()=>'<link rel="icon" href="'+url('art/icon.svg')+'">')
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)">/,(_,path)=>{
    const css=text('dist/'+path).replace(/url\(([^)]+)\)/g,(_,src)=>'url('+url(join(dirname(path),src))+')')
    return '<style>'+css+'</style>'
  })
  .replace(/<script type="module"[^>]*src="([^"]+)"><\/script>/,(_,path)=>{
    const js=text('dist/'+path).replace('./models/boat.glb',()=>url('models/boat.glb'))
      .replace('./art/swell.png',()=>url('art/swell.png'))
      .replaceAll('</script','<\\/script')
    return '<script type="module">'+js+'</script>'
  })
const finalHtml = html+'\n<!--\n'+credits+'\n-->'
write('Water Endurance.html',finalHtml)

