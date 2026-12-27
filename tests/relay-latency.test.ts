import assert from 'node:assert/strict'
import test from 'node:test'
import {getCourse} from '../src/courses.ts'
import {createDrive} from '../src/drive.ts'
import {createNetRace,startCompensation,type NetPlayer} from '../src/net-race.ts'

const track=getCourse('cape')
const host:NetPlayer={id:0,name:'房主',profile:'sport',car:7}
const guest:NetPlayer={id:3,name:'朋友',profile:'sport',car:7}
const relayIds=new Set([guest.id])
const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false}
function connect(p:NetPlayer){
  const drive=createDrive(track,p.profile,p.car)
  const race=createNetRace(track,[host,guest],p.id,1,drive,relayIds)
  return {drive,race}
}

for(const rtt of [680,900]){
  test('relay prediction and official movement survive '+rtt+' ms RTT with jitter',()=>{
    const a=connect(host),b=connect(guest)
    const reference=createDrive(track,guest.profile,guest.car)
    reference.grid(0,b.drive.offset)
    const distances=[0]
    const inputs:{at:number,data:unknown}[]=[],snapshots:{at:number,data:unknown}[]=[]
    const jitter=[0,15,0,-10,0,0,20,0,-15]
    const wire=(data:unknown):unknown=>JSON.parse(JSON.stringify(data))
    let accepted=0,applied=0,rollback=0
    // Both drivers simulate 60 Hz. Send a batch every third frame (50 ms).
    // Offset the two jitter patterns while preserving WebSocket ordering.
    for(let frame=1;frame<=600;frame++){
      const now=frame*1000/60
      while(inputs.length&&inputs[0].at<=now){
        if(a.race.receive(guest.id,inputs.shift()!.data))accepted++
      }
      while(snapshots.length&&snapshots[0].at<=now){
        const before=b.drive.raceDistance
        assert.ok(b.race.apply(snapshots.shift()!.data))
        rollback=Math.max(rollback,before-b.drive.raceDistance)
        applied++
      }
      // An acceleration, brake and coast sequence distinguishes the actual
      // commands from holding the last known throttle through a gap.
      const command={...gas,throttle:frame<=144||(frame>300&&frame<=414),brake:frame>144&&frame<=174}
      reference.step(command)
      distances.push(reference.raceDistance)
      a.race.tick(now,()=>gas)
      b.race.tick(now,()=>command)
      if(frame%3===0){
        const n=frame/3,arrival=now+rtt/2
        inputs.push({at:arrival+jitter[n%jitter.length],data:wire(b.race.inputs())})
        snapshots.push({at:arrival+jitter[(n+4)%jitter.length],data:wire(a.race.snapshot(guest.id))})
      }
    }

    const official=a.race.snapshot(guest.id).rows.find(r=>r.id===guest.id)!
    const remote=b.race.standings().find(r=>r.id===host.id)!
    const info=JSON.stringify({accepted,applied,rollback,frame:official.frame,
      distance:official.distance,prediction:b.drive.raceDistance,reference:reference.raceDistance})
    assert.ok(a.drive.raceDistance>100&&remote.distance>100,'host did not move on both clients: '+info)
    assert.ok(accepted>180&&applied>180,'missing input batches or checkpoints: '+info)
    // Compare at the acknowledged frame, not at the guest's newer prediction.
    assert.ok(official.frame>=555&&official.distance>100,'host lost the relayed car: '+info)
    assert.ok(Math.abs(official.distance-distances[official.frame])<.01,'wrong inputs on host: '+info)
    assert.ok(Math.abs(b.drive.raceDistance-reference.raceDistance)<.01,'lost predicted input: '+info)
    assert.ok(rollback<1,'late checkpoints repeatedly rewind the guest: '+info)
  })
}

test('a stale 900 ms lobby ping cannot make all input appear to be from the future',()=>{
  const a=connect(host),b=connect(guest)
  const oneWay=50,lead=startCompensation(900)-oneWay
  for(let t=50;t<=10000;t+=50){
    b.race.tick(t+lead,()=>gas)
    // The host may also be up to 65 ms behind its local clock.
    a.race.tick(t+oneWay-65,()=>gas)
    assert.ok(a.race.receive(guest.id,b.race.inputs()))
  }
  assert.ok(a.race.standings().find(s=>s.id===guest.id)!.distance>100)
})

test('a relayed guest does not change the deadline for direct racers in the same grid',()=>{
  const direct={...guest,id:1,name:'直连'}
  const roster=[host,direct,guest]
  const start=(ids?:ReadonlySet<number>)=>
    createNetRace(track,roster,host.id,1,createDrive(track,host.profile,host.car),ids)
  const mixed=start(relayIds),standard=start()
  const sender=connect(guest)
  sender.race.tick(50,()=>gas)
  const packet=sender.race.inputs()
  // The first three frames arrive 350 ms late, past a direct driver's grace.
  for(const race of [mixed,standard])race.tick(400,()=>gas)
  assert.equal(standard.receive(guest.id,packet),false)
  assert.equal(mixed.receive(direct.id,packet),false)
  assert.equal(mixed.receive(guest.id,packet),true)
})
