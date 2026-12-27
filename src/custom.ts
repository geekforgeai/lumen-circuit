import {vehicles} from './catalog.ts'

// Cosmetic options never go into a Drive or a record key. Keep the same
// validation for local saves, room joins, and mid-lobby car changes.
export type Kit={decal:number,rim:number,wing:number,flame:number}
export type Build={paint?:number,kit:Kit}
export type Builds=Record<number,Build>
export const stock:Readonly<Kit>={decal:0,rim:0,wing:0,flame:0}
export function readKit(value:unknown):Kit|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return
  const {decal,rim,wing,flame}=value as Kit
  if(![decal,rim,wing,flame].every(i=>Number.isInteger(i)&&i>=0&&i<=4))return
  return {decal,rim,wing,flame}
}
export function kitId(k:Kit=stock){
  return ((k.decal*5+k.rim)*5+k.wing)*5+k.flame
}
export function loadBuilds(raw:unknown):Builds{
  const builds:Builds={}
  if(!raw || typeof raw!=='object')return builds
  for(const {id} of vehicles){
    const data=(raw as Builds)[id],kit=readKit(data?.kit)
    if(!kit)continue
    const paint=data.paint
    if(paint!==undefined && (!Number.isInteger(paint)||paint<0||paint>0xffffff))continue
    builds[id]={paint,kit}
  }
  return builds
}
export const colors=[0x24e4ff,0xff6721,0xb958ff,0x44ffaa,0xff3085]
