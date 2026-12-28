import test from 'node:test'
import assert from 'node:assert/strict'
import {tracks} from '../src/catalog.ts'
import {createDrive, type DriveInput} from '../src/drive.ts'
import {sampleGhost} from '../src/ghost.ts'
import {earned} from '../src/medal.ts'
import {officialRuns} from '../src/medal-runs.ts'
import {replayGhost,verifyLap} from '../src/rank-replay.ts'
import {onShortcut} from '../src/tour.ts'
import {getCourse} from '../src/track-layout.ts'

test('every medal target is a complete reproducible lap with a playable ghost',()=>{
  for(const {id} of tracks){
    const track=getCourse(id)
    for(const kind of ['manual','assist'] as const){
      const runs=officialRuns(id,kind)
      assert.equal(runs.length,4,id)
      for(const [tier,{car,profile,time,tape}] of runs.entries()){
        const label=`${id} ${kind} tier ${tier}`
        assert.equal(profile==='assist',kind==='assist',label)
        assert.equal(earned(runs,time),tier,label)
        assert.equal(verifyLap(id,car,profile,tape),time,label)
        const ghost=replayGhost(id,car,profile,tape)
        assert.ok(ghost,label)
        assert.equal(ghost.time,time,label)
        assert.equal(sampleGhost(ghost,0)?.s,0,label)
        assert.equal(sampleGhost(ghost,time)?.s,0,label)
        let shortcut=false
        for(let seconds=.5;seconds<time;seconds+=.5){
          const pose=sampleGhost(ghost,seconds)
          assert.ok(pose&&pose.speed>1,label)
          if(onShortcut(track.shortcut,pose.s,pose.offset))shortcut=true
        }
        assert.equal(shortcut,!!track.shortcut&&tier>=2,label)
      }
    }
  }
})

test('holding the throttle alone in car 07 cannot earn bronze on any board',()=>{
  const throttle:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false,autoSpray:true}
  for(const {id} of tracks){
    const track=getCourse(id)
    for(const profile of ['assist','sport','deep'] as const){
      const runs=officialRuns(id,profile==='assist'?'assist':'manual')
      const car=createDrive(track,profile,7)
      const limit=Math.ceil((runs[0].time+.01)*60)
      for(let tick=0;tick<limit&&car.lap===1;tick++)car.step(throttle)
      assert.equal(earned(runs,car.lastLap),undefined,`${id} ${profile}`)
    }
  }
})
