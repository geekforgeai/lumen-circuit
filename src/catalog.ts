export type CourseId='harbor'|'cape'|'port'|'bridge'|'sakura'|'citrus'|'bazaar'|'frost'|'neon'|'hanami'|'aurora'|'skyway'|'caldera'|'spine'
export const tracks:{id:CourseId,name:string,stars:number,tag:string}[]=[
  {id:'harbor',name:'白帆港',stars:2,tag:'海岸组合弯'},
  {id:'cape',name:'风机岬',stars:4,tag:'连续发夹弯'},
  {id:'port',name:'落日货港',stars:3,tag:'集装箱近道'},
  {id:'bridge',name:'星潮大桥',stars:1,tag:'高速缓弯'},
  {id:'sakura',name:'绯樱山道',stars:5,tag:'山路连续回头弯'},
  {id:'citrus',name:'晴橘海湾',stars:2,tag:'右侧花架近道'},
  {id:'bazaar',name:'金沙古城',stars:3,tag:'左切石门 · 连续直角'},
  {id:'frost',name:'霜峰天路',stars:4,tag:'右入雪棚 · 桥尾急左'},
  {id:'neon',name:'雾都叠环',stars:5,tag:'左进匝道 · 反向发夹'},
  {id:'hanami',name:'樱花山道',stars:3,tag:'湖畔电车 · 右进近道'},
  {id:'aurora',name:'极夜都市',stars:4,tag:'极光隧道 · 左切内线'},
  {id:'skyway',name:'云海天梯',stars:5,tag:'云端飞跃 · 右入岩洞'},
  {id:'caldera',name:'熔岩遗迹',stars:5,tag:'日轮石门 · 左入捷径'},
  {id:'spine',name:'九曲龙脊',stars:6,tag:'连续发夹 · 右入捷径'},
]

// Display ratings in the order top speed, acceleration, steering and drift stability.
export const vehicles:{id:number,name:string,style:string,stats:number[],color:number}[]=[
  {id:7,name:'海风',style:'均衡型',stats:[78,82,83,87],color:0xfff9ef},
  {id:12,name:'赤隼',style:'均衡型',stats:[80,86,76,78],color:0xfb3044},
  {id:23,name:'青柠',style:'灵活型',stats:[72,90,98,82],color:0xffcf08},
  {id:31,name:'潮汐',style:'灵活型',stats:[76,84,92,95],color:0x0adddb},
  {id:56,name:'辉刃',style:'高速型',stats:[94,77,70,74],color:0xff7111},
  {id:88,name:'夜航',style:'高速型',stats:[98,73,68,80],color:0x5140d7},
  {id:39,name:'霓羽',style:'漂移型',stats:[76,87,94,98],color:0xff72ac},
  {id:16,name:'青柑',style:'灵活型',stats:[73,92,98,81],color:0x71e6c0},
  {id:46,name:'砂狐',style:'均衡型',stats:[86,91,84,85],color:0xffe4b8},
  {id:62,name:'雪鸮',style:'漂移型',stats:[83,81,90,97],color:0xf1f4ff},
  {id:99,name:'烛龙',style:'高速型',stats:[99,80,75,79],color:0x252337},
  {id:28,name:'翠鸟',style:'灵活型',stats:[76,91,100,85],color:0x008c96},
  {id:53,name:'绛月',style:'漂移型',stats:[82,85,89,100],color:0xa60e38},
  {id:81,name:'星鳐',style:'高速型',stats:[100,82,72,80],color:0x194bdf},
  {id:35,name:'岩熊',style:'均衡型',stats:[86,90,83,88],color:0xf47123},
]

export function selection(raw:{course?:unknown,car?:unknown,paint?:unknown}){
  const course=tracks.find(t=>t.id===raw.course)??tracks[0]
  const car=vehicles.find(v=>v.id===raw.car)??vehicles[0]
  const paint=typeof raw.paint==='number'&&Number.isInteger(raw.paint)&&raw.paint>=0&&raw.paint<=0xffffff?raw.paint:undefined
  // Preserve all pre-0.8 personal bests and ghosts for the original combination.
  const scope=course.id==='harbor' && car.id===7?'':course.id+'-'+car.id
  return {course,car,paint,scope,label:car.name+' '+String(car.id).padStart(2,'0')}
}

export function gridCar(player:number,index:number){
  const start=Math.max(0,vehicles.findIndex(v=>v.id===player))
  return vehicles[(start+index)%vehicles.length]
}
