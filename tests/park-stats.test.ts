import test from 'node:test'
import assert from 'node:assert/strict'
import {trackActivities} from '../src/park-stats.ts'
import type {Board} from '../src/gomoku.ts'
import {createGame,view} from '../src/mahjong.ts'

function fixture(){
  const events:string[]=[]
  const track=trackActivities({
    activity:game=>events.push(game??'idle'),
    notePlayers:players=>events.push(players.map(p=>p.uid).join(',')),
    played:(game,won)=>events.push(game+(won?' won':' completed'))
  })
  const players=['南风','星野','小满'].map((name,id)=>({name,id,uid:String(12345670+id)}))
  const mahjong={session:1,view:null,ids:[0,2,1,-1],bots:[false,false,true,true]}
  const room={players,self:0,table:{} as {board?:Board},mahjong}
  return {events,track,room}
}

test('only seated opponents count, including late cards, and duplicate endings are ignored',()=>{
  const {room,track,events}=fixture()
  const b:Board={id:2,black:0,white:2,moves:[],status:'offer'}
  room.table.board=b
  track(room)
  b.status='playing'
  track({...room,self:1})
  assert.deepEqual(events,[])
  const saved=room.players[2].uid
  room.players[2].uid=''
  track(room)
  room.players[2].uid=saved
  track(room)
  track(room)
  b.status='resigned';b.winner=0
  track(room)
  track(room)
  assert.deepEqual(events,['gomoku',saved,'gomoku won','idle'])
  track()
  track(room)
  assert.deepEqual(events.slice(-2),[saved,'gomoku won'])
})

test('a mahjong session credits one hand even on a draw or after a like, and ignores bot seats',()=>{
  const {room,track,events}=fixture()
  const state={...room,mahjong:{...room.mahjong,view:view(createGame(),0)}}
  track(state)
  state.mahjong.view.phase='over'
  track(state)
  track(state)
  state.mahjong.session++
  track(state)
  assert.deepEqual(events,['12345672','mahjong','mahjong completed','idle','12345672','mahjong completed'])
  state.mahjong.session++
  state.mahjong.bots[0]=true
  track(state)
  assert.equal(events.length,6)
})
