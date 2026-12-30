import { readKit } from './custom.ts'
import { tracks, vehicles, type CourseId } from './catalog.ts'
import type { NetPlayer } from './net-race.ts'

type SeatRoute='direct'|'domestic'|'relay'|'lan'
export type Member=NetPlayer & {ready:boolean,online:boolean,ping:number,route?:SeatRoute}
export type Lobby={course:CourseId,laps:number,players:Member[]}
export const version=6
// The directory is unchanged. Drivers must agree on the ten-second cutoff
// before entering the same race, including a reconnect via another route.
export const roomVersion=7
// Optional public listing hint. Missing or unknown means try every local
// option. A listing can never select a server or grant permission to use one.
export type PublicRoutes='direct+relay'|'domestic+relay'|'relay'
export function publicRoutes(value:unknown):PublicRoutes|undefined{
  return value==='direct+relay'||value==='domestic+relay'||value==='relay'?value:undefined
}
export const capacity=6
export const randomKey=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
export const roomCode=()=>String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000)
export function invite(hash:string){return /^#room=(\d{6})$/.exec(hash)?.[1]??''}
export function cleanName(value:unknown){
  if(typeof value!=='string')return ''
  return Array.from(value.replace(/[\p{Cc}\p{Cf}<>]/gu,'').trim()).slice(0,8).join('')
}
export function object(value:unknown):value is Record<string,unknown>{
  return value!==null && typeof value==='object' && !Array.isArray(value)
}
export function validRace(course:unknown,laps:unknown){
  return tracks.some(t=>t.id===course) && (laps===1||laps===2||laps===3)
}
export function player(value:unknown,id:number):NetPlayer|undefined{
  if(!object(value))return
  const {car,paint,profile}=value
  const name=cleanName(value.name)
  if(!name || typeof car!=='number' || !vehicles.some(v=>v.id===car))return
  if(profile!=='sport' && profile!=='assist' && profile!=='deep')return
  if(paint!==undefined && (typeof paint!=='number'||!Number.isInteger(paint)||paint<0||paint>0xffffff))return
  const kit=readKit(value.kit)
  if(value.kit!==undefined&&!kit)return
  // Public card references are optional for older peers. They never grant
  // authority to perform an action on behalf of a player.
  const result:NetPlayer={id,name,car,paint,profile,kit}
  if(typeof value.uid==='string' && /^\d{8}$/.test(value.uid))result.uid=value.uid
  if(typeof value.avatar==='number' && Number.isInteger(value.avatar) && value.avatar>=0 && value.avatar<6)result.avatar=value.avatar
  return result
}
export function parseLobby(value:unknown,self:number):Lobby|undefined{
  if(!object(value)||!validRace(value.course,value.laps))return
  if(!Array.isArray(value.players)||value.players.length<1||value.players.length>capacity)return
  const players:Member[]=[]
  for(const m of value.players){
    if(!object(m) || typeof m.id!=='number' || !Number.isInteger(m.id) || m.id<0 || m.id>=capacity)return
    if(players.some(p=>p.id===m.id))return
    const p=player(m,m.id)
    if(!p || typeof m.ready!=='boolean'||typeof m.online!=='boolean'||typeof m.ping!=='number'||!Number.isFinite(m.ping))return
    const seat:Member={...p,ready:m.ready,online:m.online,ping:Math.max(0,Math.min(9999,Math.round(m.ping)))}
    // The host reports its own transport to each guest. Never take a route
    // from a player's join/card payload or use this label to choose a link.
    const route=m.route
    if(m.id&&m.online&&(route==='direct'||route==='domestic'||route==='relay'||route==='lan'))seat.route=route
    players.push(seat)
  }
  if(!players.some(p=>p.id===self)||!players.some(p=>p.id===0))return
  return {course:value.course as CourseId,laps:Number(value.laps),players:players.sort((a,b)=>a.id-b.id)}
}
export function canLaunch(room:Lobby){
  return room.players.length>=2 && room.players.length<=capacity &&
    room.players.some(p=>p.id===0) && room.players.every(p=>p.online&&(p.id===0||p.ready))
}
