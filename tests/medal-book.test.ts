import test from 'node:test'
import assert from 'node:assert/strict'
import {createMedalBook} from '../src/medal-book.ts'
import {earned,nextTier,medalTime,type OfficialRun} from '../src/medal.ts'

function fixture(){
  const values=new Map<string,string>()
  const store={
    get length(){return values.size},
    getItem:(k:string)=>values.get(k)??null,
    setItem:(k:string,v:string)=>{values.set(k,v)},
    key:(i:number)=>Array.from(values.keys())[i]??null
  }
  return {values,store}
}
test('medal thresholds follow the displayed hundredth and award every lower tier',()=>{
  const runs:OfficialRun[]=[60,54,50.001,48].map(time=>({car:7,profile:'deep',time,tape:''}))
  assert.equal(medalTime(60.559),'01:00.55')
  assert.equal(earned(runs,50.0099),2)
  assert.equal(earned(runs,50.011),1)
  assert.equal(earned(runs,60.1),undefined)
  assert.equal(earned(runs,0),undefined)
  assert.equal(earned(runs,NaN),undefined)
  assert.equal(nextTier(runs),0)
  assert.equal(nextTier(runs,50.7),2)
  assert.equal(nextTier(runs,47.777),3)
})
test('medal book imports existing trials from every car and practice board without mutating the originals',()=>{
  const {values,store}=fixture()
  values.set('lumen.harbor.trial.v1','{"best":44}')
  values.set('lumen.harbor.trial.deep.v1','{"best":42}')
  values.set('lumen.harbor.trial.sport.v1.harbor-62','{"best":40}')
  values.set('lumen.harbor.trial.deep.v1.harbor-99','invalid')
  values.set('lumen.harbor.sprint.deep.v1','{"best":20}')
  values.set('lumen.harbor.trial.v1.bridge-62','{"best":62}')
  values.set('lumen.harbor.trial.v1.bridge-100','{"best":10}')
  values.set('lumen.rank.v1.bridge.manual','{"course":"bridge","me":{"time":51}}')
  values.set('lumen.rank.v1.weekly','{"course":"bridge","me":{"time":41}}')
  const before=new Map(values)
  const progress=createMedalBook(()=>store)
  assert.equal(progress.best('harbor','manual'),40)
  assert.equal(progress.best('harbor','assist'),44)
  assert.equal(progress.best('bridge','assist'),62)
  assert.equal(progress.best('bridge','manual'),51)
  assert.equal(progress.best('cape','manual'),undefined)
  assert.deepEqual(values,before)
})
test('a slower run in a second tab retains the faster time and a reload restores progress',()=>{
  const {store}=fixture()
  const first=createMedalBook(()=>store)
  const second=createMedalBook(()=>store)
  first.record('bridge','manual',53)
  second.record('bridge','manual',50)
  assert.deepEqual(first.record('bridge','manual',51),{previous:50,best:50,saved:true})
  assert.equal(createMedalBook(()=>store).best('bridge','manual'),50)
  assert.equal(first.best('bridge','assist'),undefined)
})
test('failed persistent storage keeps a session best without claiming it was saved',()=>{
  const book=createMedalBook(()=>{throw Error('disabled')})
  assert.equal(book.best('bridge','manual'),undefined)
  assert.equal(book.record('bridge','manual',50).saved,false)
  assert.deepEqual(book.record('bridge','manual',62),{previous:50,best:50,saved:false})
})
