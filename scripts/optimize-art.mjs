// Optional authoring step for changed artwork. The generated WebP files
// are tracked, so the build, offline game and CI do not need FFmpeg.
import {execFileSync} from 'node:child_process'
import {mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {tracks} from '../src/catalog.ts'

const cwd=fileURLToPath(new URL('../src/assets/',import.meta.url))
await mkdir(new URL('../src/assets/thumbs/',import.meta.url),{recursive:true})
function encode(input,output,quality,width){
  execFileSync('ffmpeg',['-v','error','-y','-i',input,
    ...(width?['-vf','scale='+width+':-2:flags=lanczos']:[]),
    '-c:v','libwebp','-quality',String(quality),'-compression_level','6','-frames:v','1',output],
    {cwd,stdio:'inherit'})
}
encode('sky.png','sky.webp',93)
for(const {id} of tracks)encode(id+'.webp','thumbs/'+id+'.webp',81,384)
