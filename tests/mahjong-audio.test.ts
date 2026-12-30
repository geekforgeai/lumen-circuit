import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createGame,view,type View} from '../src/mahjong.ts'
import {bindMahjongAudio,createMahjongAudio,discardedTile,tableSounds} from '../src/mahjong-audio.ts'

function frame(phase:View['phase'],rev:number){
  return {...view(createGame(),0),phase,rev}
}

test('Opening prompts, discards and draws follow the public projection',()=>{
  const opening=frame('exchange',0),ding=frame('ding',4),turn=frame('play',8)
  assert.deepEqual(tableSounds(undefined,opening),['换三张'])
  assert.deepEqual(tableSounds(opening,opening),[])
  assert.deepEqual(tableSounds(opening,ding),['定缺'])
  assert.deepEqual(tableSounds(ding,turn),['整牌'])
  assert.deepEqual(tableSounds(undefined,turn),[],'do not narrate a mid-round reconnect')
  const next=frame('play',9)
  next.players[1].discards.push(3)
  next.left--
  assert.deepEqual(tableSounds(turn,next),['打牌','摸牌'])
  const pending={...next,left:turn.left,phase:'claim' as const}
  assert.deepEqual(tableSounds(turn,pending),['打牌'])
  assert.deepEqual(tableSounds(pending,{...next,rev:10}),['摸牌'])
  assert.deepEqual(tableSounds(pending,{...pending,phase:'over',rev:10}),['流局'])
})

test('Only settled claims are spoken, with one cue for simultaneous winners',()=>{
  const turn=frame('play',8),pong=frame('play',9),pending=frame('claim',10)
  pong.players[0].melds.push({type:'pong',tile:7})
  pending.players[0].melds.push({type:'pong',tile:7})
  pending.last={seat:0,kind:'added',tile:7}
  assert.deepEqual(tableSounds(turn,pong),['碰'])
  assert.deepEqual(tableSounds(pong,pending),[],'a proposed add-kong is not a kong yet')
  const kong=frame('play',11)
  kong.players[0].melds.push({type:'added',tile:7})
  assert.deepEqual(tableSounds(pending,kong),['杠'])
  const won=frame('play',11)
  won.players[1].won=true
  for(const title of ['胡','自摸','杠上花','杠上炮','抢杠胡']){
    won.players[1].result=title+'八万 · 碰碰胡'
    assert.deepEqual(tableSounds(pending,won),[title])
  }
  won.players[2].won=true
  assert.deepEqual(tableSounds(pending,won),['一炮多响'])
})

test('All 27 face calls require a new public discard and skip passes, reconnects and robbed kongs',()=>{
  for(let tile=0;tile<27;tile++){
    const seat=tile%4
    const turn={...frame('play',8),turn:seat}
    const after=frame(tile%2?'claim':'play',9)
    after.last={seat,tile,kind:'discard'}
    turn.players[seat].discards.push(tile)
    after.players[seat].discards.push(tile,tile)
    assert.equal(discardedTile(turn,after),tile,'identical consecutive discards still count')
    assert.equal(discardedTile(undefined,after),undefined)
    assert.equal(discardedTile(turn,{...after,rev:11}),undefined)
    assert.equal(discardedTile(after,{...after,rev:10,phase:'play'}),undefined)
    assert.equal(discardedTile(turn,{...after,phase:'over'}),undefined,'flow-end announcement takes priority')
    assert.equal(discardedTile(turn,{...after,last:{seat,tile,kind:'added'}}),undefined)
    assert.equal(discardedTile(turn,{...after,last:{seat,tile:(tile+1)%27,kind:'discard'}}),undefined)
    assert.equal(discardedTile({...turn,turn:(seat+1)%4},after),undefined)
  }
})

test('The shared effects bus honors mute, stale frames, rematches and disposal without speech',()=>{
  let plays=0,stops=0
  const context={
    sampleRate:24000,currentTime:0,state:'running',
    createGain:()=>({gain:{value:1},connect:()=>{}}),
    createBuffer:(_:number,n:number)=>({getChannelData:()=>new Float32Array(n),duration:n/24000}),
    createBufferSource:()=>({
      playbackRate:{value:1},connect:(node:unknown)=>node,start(){plays++},stop(){stops++}
    })
  }
  const bus={context,gain:{value:.55}} as unknown as GainNode
  bindMahjongAudio(()=>bus)
  const audio=createMahjongAudio()
  try{
    audio.setVoice(false)
    assert.equal(audio.voice,false)
    for(const text of ['要得！','慢慢来','巴适得板！','其他消息'])audio.say(text)
    assert.equal(plays,0)
    const first=frame('exchange',0)
    audio.update(first,1)
    assert.ok(plays>0,'shuffle persists when voice is disabled')
    const shuffle=plays
    audio.update(first,1)
    assert.equal(plays,shuffle)
    audio.update(first,2)
    assert.equal(plays,2*shuffle)
    assert.equal(stops,shuffle)
    audio.update(frame('ding',4),1)
    assert.equal(plays,2*shuffle)
    bus.gain.value=0
    audio.pick()
    assert.equal(plays,2*shuffle)
    bus.gain.value=.55
    audio.pick()
    assert.equal(plays,2*shuffle+1)
    bindMahjongAudio(()=>undefined)
    audio.update(first,3)
    audio.gesture()
    assert.equal(plays,2*shuffle+1)
    bindMahjongAudio(()=>bus)
    audio.gesture()
    audio.gesture()
    assert.equal(plays,3*shuffle+1,'start the first shuffle once after unlock')
    audio.dispose()
    assert.equal(stops,plays)
    audio.pick()
    audio.update(first,3)
    audio.say('要得！')
    assert.equal(stops,plays)
    assert.equal(plays,3*shuffle+1)
  }finally{audio.dispose();bindMahjongAudio(()=>undefined)}
})
