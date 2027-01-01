import test from 'node:test'
import assert from 'node:assert/strict'
import { getCourse } from '../src/courses.ts'
import { createCourse } from '../src/harbor.ts'

test('original harbor keeps the same centreline and ghost coordinates',()=>{
  const track=getCourse('harbor'), original=createCourse()
  assert.deepEqual(track.segments,original.segments)
  assert.equal(track.length,original.length)
  for(let s=-20;s<track.length+20;s+=7){
    assert.equal(track.height(s),0)
    assert.deepEqual(track.sample(s),original.sample(s))
  }
})

for(const id of ['cape','port','bridge','sakura','citrus','bazaar','frost','neon','hanami','aurora','skyway','caldera','spine'] as const){
  const track=getCourse(id)
  test(id+' joins every straight and arc tangentially, including the finish',()=>{
    const turns=new Set<number>()
    for(const seg of track.segments){
      assert.ok(seg.distance>0)
      const a=track.sample(seg.s-1e-5), b=track.sample(seg.s)
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<.00002)
      assert.ok(Math.hypot(a.tx-b.tx,a.tz-b.tz)<.000001)
      assert.ok(Math.abs(Math.hypot(b.tx,b.tz)-1)<.000001)
      const side=track.glowSide(seg.s+seg.distance/2)
      assert.equal(side,Math.sign(seg.k))
      turns.add(side)
    }
    assert.deepEqual(turns,new Set([-1,0,1]))
  })

  test(id+' keeps clear of nonadjacent sections and wraps its height profile',()=>{
    const {length,height,sample,halfWidth}=track
    const path:{x:number,z:number,s:number}[]=[]
    let low=Infinity, high=-Infinity
    for(let s=0;s<length;s+=7){
      const p=sample(s)
      assert.ok(Math.abs(height(s)-height(s-length))<1e-8)
      assert.equal(p.y??0,height(s))
      assert.ok(Math.abs(p.grade??0)<.14)
      low=Math.min(low,height(s))
      high=Math.max(high,height(s))
      for(const q of path){
        if(Math.min(s-q.s,length-s+q.s)<60)continue
        assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>2*halfWidth+7)
      }
      path.push({...p,s})
    }
    if(id==='hanami'||id==='aurora')assert.ok(high-low>18)
    else if(id==='spine')assert.ok(high-low>175)
    else if(id==='cape'||id==='sakura'||id==='frost'||id==='neon'||id==='skyway'||id==='caldera')assert.ok(high-low>30)
    else assert.equal(high-low,0)
  })
}

test('Sakura Pass has a right-hand entry, linked switchbacks and two long hairpins',()=>{
  const {length,segments}=getCourse('sakura')
  const bends=segments.filter(seg=>seg.k)
  assert.ok(length>2500 && length<3000)
  assert.ok(bends[0].k>0 && bends[0].s>=155)
  assert.ok(bends.filter(seg=>Math.abs(seg.distance*seg.k)>2.6).length>=2)
  assert.ok(bends.every(seg=>1/Math.abs(seg.k)>=60))
  for(let i=1;i<7;i++){
    const previous=bends[i-1]
    assert.ok(previous.k*bends[i].k<0)
    assert.ok(bends[i].s-previous.s-previous.distance<80)
  }
})

test('port has a narrow, shorter right lane with a straight approach',()=>{
  const {segments,divider,halfWidth}=getCourse('port')
  assert.ok(divider)
  const {left,right,start,end}=divider
  const firstTurn=segments.find(s=>s.k!==0)!
  assert.ok(start+36<firstTurn.s)
  assert.ok(firstTurn.s<end && end<firstTurn.s+firstTurn.distance)
  assert.ok(left<right && halfWidth-right>5)
  assert.ok(halfWidth-right<halfWidth+left)
  const inside=(end-firstTurn.s)*(1-firstTurn.k*(right+halfWidth)/2)
  const outside=(end-firstTurn.s)*(1-firstTurn.k*(left-halfWidth)/2)
  assert.ok(outside-inside>8)
})
