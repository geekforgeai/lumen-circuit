import test from 'node:test'
import assert from 'node:assert/strict'
import {getCourse} from '../src/courses.ts'
import {createDrive,wallLimit} from '../src/drive.ts'
import {onShortcut} from '../src/tour.ts'
import {tracks} from '../src/catalog.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false}
const ids=['citrus','bazaar','frost','neon'] as const
test('the four tour routes increase the challenge and the reward for a clean shortcut',()=>{
  let length=0,bends=0,gain=0,width=Infinity
  for(const [i,id] of ids.entries()){
    const t=getCourse(id),c=t.shortcut!
    const n=t.segments.filter(seg=>seg.k).length
    const delta=c.end-c.start-c.length
    assert.equal(tracks.find(r=>r.id===id)?.stars,2+i)
    assert.ok(t.length>length && n>bends && delta>gain && c.width<width)
    assert.ok(c.width>4.8 && c.ratio<1 && c.ratio>.7)
    length=t.length;bends=n;gain=delta;width=c.width
  }
})
for(const id of [...ids,'hanami','aurora','skyway','caldera','spine'] as const){
  const t=getCourse(id),c=t.shortcut!
  test(id+' connects the alternate deck at both ends with no jump or heading change',()=>{
    for(const [s,u] of [[c.start,0],[c.end,c.length]]){
      const main=t.sample(s),alt=c.sample(u)
      assert.ok(Math.hypot(main.x+c.center-alt.x,main.z-alt.z,main.y!-alt.y!)<1e-6)
      assert.ok(Math.hypot(main.tx-alt.tx,main.tz-alt.tz)<1e-6)
    }
    for(let u=0;u<c.length;u+=1){
      const p=c.sample(u)
      assert.ok(Math.abs(p.grade!)<.16)
      for(let s=0;s<t.length;s+=6){
        if(s>=c.start-30&&s<=c.end+30)continue
        const q=t.sample(s)
        assert.ok(Math.hypot(q.x-p.x,q.z-p.z)>t.halfWidth+c.width/2)
      }
    }
  })
  for(const profile of ['sport','assist'] as const){
    test(id+' '+profile+' covers real metres on the short road and rejoins without a collision',()=>{
      const d=createDrive(t,profile,99)
      d.commitStep(c.start-5)
      d.offset=c.center
      d.speed=46
      let metres=0
      for(let i=0;i<600 && d.s<c.end+2;i++){
        d.step(gas)
        metres+=d.speed/60
        assert.equal(d.hit,0)
        assert.ok(Math.abs(d.offset-c.center)<.01)
      }
      assert.ok(d.s>c.end)
      assert.ok(Math.abs(metres-(5+c.length+d.s-c.end))<.5)
      assert.equal(d.lap,1)
    })
    test(id+' '+profile+' cannot cross the divider by impact or respawn',()=>{
      for(const short of [true,false]){
        const d=createDrive(t,profile)
        d.commitStep(c.start-5)
        d.offset=short?c.center:-c.side*4
        d.commitStep(40)
        const ds=d.prepareStep(gas)
        d.offset=short?-c.side*4:c.center
        d.commitStep(ds)
        assert.equal(onShortcut(c,d.s,d.offset),short)
        assert.ok(Math.abs(d.offset-c.split)>=-wallLimit(0,d.heading))
        const before=d.raceDistance
        d.respawn()
        assert.equal(d.raceDistance,before)
        assert.equal(onShortcut(c,d.s,d.offset),short)
      }
    })
  }
}
